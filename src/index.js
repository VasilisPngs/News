import { checkAccess } from "./access.js";
import { parseFeed, download, discover, looksLikeFeed, siteIcon, pageImage, normalizeSite } from "./feeds.js";
import { quantize, encodeVector, decodeVector, encodeProfile, decodeProfile, learn, affinity, tokens, grouper, invLength } from "./rank.js";
import { createKey, publicKey, pushEndpoint, keyLength, sendPush } from "./push.js";

const EMBED_MODEL = "@cf/google/embeddinggemma-2";
const TITLE_TASK = "task: clustering | query: ";
const TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const SUGGEST_COUNT = 12;
const SUGGEST_ROUNDS = 3;
const POOL_MIN = 3;
const JUDGE_ITEMS = 15;
const POOL_PER_RUN = 2;
const POOL_RETRY_MS = 6 * 3600000;
const STARVE_RETRY_MS = 7 * 86400000;
const EMBED_BATCH = 32;
const FEEDS_PER_RUN = 6;
const FEED_INTERVAL_MS = 20 * 60000;
const MAX_BACKOFF = 7;
const DEAD_FAILURES = 10;
const MUTED_NEXT_FETCH = 9999999999999;
const WINDOW_MS = 48 * 3600000;
const STORY_SCAN = 600;
const RECENT_CACHE_TTL_MS = 6 * 3600000;
const RETENTION_MS = 14 * 86400000;
const POSTERS_PER_RUN = 3;
const RESCORE_LIMIT = 400;
const FOR_YOU_LIMIT = 60;
const EXPLORE_EVERY = 5;
const VIEW_PENALTY = 0.12;
const VIEW_CAP = 6;
const VIEW_GAP_MS = 30 * 60000;
const PULL_STALE_MS = 2 * 60000;
const SAME_SOURCE = 0.08;
const SAME_WORDS = 0.12;
const VARIETY_WINDOW = 6;
const SOURCES_LIMIT = 120;
const NOTIFY_DAILY = 3;
const NOTIFY_FROM_MINUTE = 8 * 60;
const NOTIFY_PART_MINUTES = (24 * 60 - NOTIFY_FROM_MINUTE) / NOTIFY_DAILY;
const NOTIFY_COVERAGE = 4;
const NOTIFY_MIN_COVERAGE = 2;
const NOTIFY_SPAN_MS = 12 * 3600000;
const NOTIFY_FRESH_MS = 6 * 3600000;
const NOTIFY_PERCENTILE = 0.7;
const THRESHOLD_MS = 3600000;
const NAME_MAX = 60;
const SEARCH_MAX = 100;
const MAX_PARAMS = 90;
const WEIGHTS = { open: 0.5, read: 1.5, bounce: -1, save: 1, less: -1.5 };
const BOUNCE_SECONDS = 10;
const READ_SECONDS = 60;
const THUMBNAIL = 288;
const PICTURE = /^\/api\/image\/([0-9a-f]{32})$/;
const ARTICLE_OPEN = /^\/api\/open\/([0-9a-f]{32})$/;
const BOOKMARK_COOKIE = "__Secure-d1_bookmark";
const BOOKMARK_MAX_AGE = 60;

const API_HEADERS = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "cross-origin-resource-policy": "same-origin",
  "referrer-policy": "no-referrer",
  vary: "sec-fetch-dest, sec-fetch-mode, sec-fetch-site",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY"
};

const json = (body, status = 200) => Response.json(body, { status, headers: API_HEADERS });

const sessionRoot = new WeakMap();

function readBookmark(request) {
  const header = request.headers.get("cookie") || "";
  const match = header.match(/(?:^|;\s*)__Secure-d1_bookmark=([0-9a-zA-Z_-]{8,128})(?:;|$)/);
  return match ? match[1] : null;
}

function openSession(env, constraint) {
  if (typeof env.DB?.withSession !== "function") return env;
  const session = env.DB.withSession(constraint);
  sessionRoot.set(session, env.DB);
  return { ...env, DB: session };
}

function withBookmark(response, db) {
  const bookmark = typeof db?.getBookmark === "function" ? db.getBookmark() : null;
  if (!bookmark) return response;
  const out = new Response(response.body, response);
  out.headers.append("set-cookie", `${BOOKMARK_COOKIE}=${bookmark}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${BOOKMARK_MAX_AGE}`);
  return out;
}

const primaryEnv = (env) => (sessionRoot.has(env.DB) ? { ...env, DB: sessionRoot.get(env.DB) } : env);

const readJson = async (request) => (await request.json().catch(() => null)) || {};

const cleanName = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

const ATHENS_DAY_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Athens" });
const ATHENS_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const athensDay = (time) => ATHENS_DAY_FORMAT.format(time);

function athensMinute(time) {
  const [hour, minute] = ATHENS_TIME_FORMAT.format(time).split(":").map(Number);
  return hour * 60 + minute;
}

const slots = (count, from = 1) => Array.from({ length: count }, (_, index) => `?${index + from}`).join(", ");

function chunks(list, size) {
  const out = [];
  for (let start = 0; start < list.length; start += size) out.push(list.slice(start, start + size));
  return out;
}

async function hashId(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return digest.slice(0, 16).toHex();
}

const metaQuery = (db, key) => db.prepare("SELECT value FROM meta WHERE key = ?1").bind(key);

const getMeta = (env, key) => metaQuery(env.DB, key).first("value");

const setMeta = (env, key, value) => env.DB.prepare("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, String(value));

async function embed(env, texts) {
  if (!env.AI || texts.length === 0) return [];
  try {
    const vectors = [];
    for (const batch of chunks(texts, EMBED_BATCH)) {
      const result = await env.AI.run(EMBED_MODEL, { input: batch });
      for (const item of result.data) vectors.push(quantize(item.embedding));
    }
    return vectors;
  } catch (error) {
    console.error(JSON.stringify({ embed_failed: String(error && error.message).slice(0, 200) }));
    return [];
  }
}

async function vapidKey(env) {
  const stored = await getMeta(env, "vapid");
  if (stored) return JSON.parse(stored);
  const created = JSON.stringify(await createKey());
  await env.DB.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('vapid', ?1)").bind(created).run();
  return JSON.parse(await getMeta(env, "vapid"));
}

async function state(env) {
  const [topics, sources, discovered, vapid] = await env.DB.batch([
    env.DB.prepare("SELECT id, name FROM topics ORDER BY position, created_at"),
    env.DB.prepare("SELECT s.id, s.title, s.site, COALESCE((SELECT MAX(f.failures) FROM feeds f WHERE f.owner = s.id), 0) AS failures FROM sources s WHERE s.hidden = 0 ORDER BY s.position, s.created_at"),
    env.DB.prepare("SELECT id, title, site, topic, muted FROM sources WHERE hidden = 1 ORDER BY muted, created_at"),
    metaQuery(env.DB, "vapid")
  ]);
  const stored = vapid.results[0]?.value;
  const key = stored ? JSON.parse(stored) : await vapidKey(env);
  return {
    topics: topics.results,
    sources: sources.results,
    discovered: discovered.results.map((row) => ({ ...row, muted: Boolean(row.muted) })),
    pushKey: publicKey(key)
  };
}

function background(ctx, work, route) {
  ctx.waitUntil(work.catch((error) => logError({ kind: "background", message: String(error && error.message), route })));
}

const unpool = (env, topic) => [
  env.DB.prepare("DELETE FROM candidates WHERE topic = ?1").bind(topic),
  env.DB.prepare("DELETE FROM articles WHERE +saved_at IS NULL AND owner IN (SELECT id FROM sources WHERE hidden = 1 AND topic = ?1)").bind(topic),
  env.DB.prepare("DELETE FROM feeds WHERE owner IN (SELECT id FROM sources WHERE hidden = 1 AND topic = ?1)").bind(topic),
  env.DB.prepare("DELETE FROM sources WHERE hidden = 1 AND topic = ?1").bind(topic)
];

function targets(text) {
  const found = [];
  for (const [match] of String(text || "").matchAll(/https?:\/\/[^\s"'<>()[\]{}|\\^`]+|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi)) {
    const target = /^https?:/i.test(match) ? normalizeSite(match.replace(/[.,;:!?*]+$/, "")) : match.toLowerCase().replace(/^www\./, "");
    if (target && !found.includes(target)) found.push(target);
  }
  return found;
}

function replyText(result) {
  const message = result?.choices?.[0]?.message ?? {};
  const read = (...parts) =>
    parts
      .flatMap((part) => (Array.isArray(part) ? part.map((piece) => piece?.text ?? "") : [part]))
      .filter((part) => typeof part === "string" && part)
      .join("\n");
  return read(message.content, result?.response) || read(message.reasoning_content, message.reasoning);
}

const FEED_LIST = { name: "feeds", schema: { type: "object", properties: { feeds: { type: "array", items: { type: "string" } } }, required: ["feeds"] }, strict: true };

const HEADLINE_LIST = { name: "headlines", schema: { type: "object", properties: { numbers: { type: "array", items: { type: "integer" } } }, required: ["numbers"] }, strict: true };

async function suggest(env, topic, now) {
  const [triedRows, topicRows, sourceRows] = await env.DB.batch([
    env.DB.prepare("SELECT target FROM candidates WHERE topic = ?1").bind(topic.id),
    env.DB.prepare("SELECT id, name FROM topics ORDER BY position, created_at"),
    env.DB.prepare("SELECT feed FROM sources")
  ]);
  const tried = triedRows.results.map((row) => row.target);
  const others = topicRows.results.filter((row) => row.id !== topic.id).map((row) => row.name);
  const skipped = [...new Set([...tried, ...sourceRows.results.map((row) => row.feed)])];
  const context = others.length ? ` The user's other interests include ${others.join(", ")} (use these only to understand which sense of "${topic.name}" is meant).` : "";
  const avoid = skipped.length ? ` Leave out these, which are already used or tried: ${skipped.join(", ")}.` : "";
  let text;
  let raw;
  try {
    const result = await env.AI.run(TEXT_MODEL, {
      messages: [
        {
          role: "user",
          content: `List ${SUGGEST_COUNT} RSS or Atom feeds of established news websites whose articles are mainly about "${topic.name}".${context} Where a site has a section or tag feed for that subject, give that feed instead of the site's main feed. Mix Greek sites with major international sites, all publishing in Greek or English.${avoid} Give the full feed URLs.`
        }
      ],
      response_format: { type: "json_schema", json_schema: FEED_LIST },
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: 2048,
      temperature: 0.2
    });
    raw = result;
    text = replyText(result);
  } catch (error) {
    console.error(JSON.stringify({ suggest_failed: String(error && error.message).slice(0, 200) }));
    return 0;
  }
  const listed = targets(text);
  if (!listed.length && raw) console.error(JSON.stringify({ suggest_empty: JSON.stringify(raw).slice(0, 600) }));
  const found = listed.filter((target) => !skipped.includes(target)).slice(0, SUGGEST_COUNT);
  await env.DB.batch([
    env.DB.prepare("UPDATE topics SET pooled_at = ?2 WHERE id = ?1").bind(topic.id, now),
    ...found.map((target) => env.DB.prepare("INSERT OR IGNORE INTO candidates (topic, target) VALUES (?1, ?2)").bind(topic.id, target))
  ]);
  return found.length;
}

async function judge(env, topic, items, now, others = []) {
  const recent = items
    .filter((item) => item.published > now - RETENTION_MS)
    .toSorted((a, b) => b.published - a.published)
    .slice(0, JUDGE_ITEMS);
  if (recent.length === 0) return false;
  const context = others.length ? ` (in the context of the user's other interests: ${others.join(", ")})` : "";
  try {
    const result = await env.AI.run(TEXT_MODEL, {
      messages: [
        {
          role: "user",
          content: `These are the latest headlines of a news feed:\n${recent.map((item, index) => `${index + 1}. ${item.title}`).join("\n")}\n\nWhich of them are mainly about "${topic}"${context} and written in Greek or English? Give their numbers.`
        }
      ],
      response_format: { type: "json_schema", json_schema: HEADLINE_LIST },
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: 256,
      temperature: 0
    });
    const picked = new Set((replyText(result).match(/\d+/g) || []).map(Number).filter((number) => number >= 1 && number <= recent.length));
    return picked.size * 2 >= recent.length;
  } catch (error) {
    console.error(JSON.stringify({ judge_failed: String(error && error.message).slice(0, 200) }));
    return null;
  }
}

const reopen = (env, topic) =>
  env.DB.prepare(
    "UPDATE topics SET pooled_at = NULL WHERE id = ?1 AND (SELECT COUNT(*) FROM sources WHERE hidden = 1 AND muted = 0 AND topic = ?1) < ?2 AND (SELECT COUNT(*) FROM candidates WHERE topic = ?1) < ?3"
  )
    .bind(topic, POOL_MIN, SUGGEST_ROUNDS * SUGGEST_COUNT)
    .run();

async function tryCandidates(env, now = Date.now(), topic = null, preloaded = null) {
  const rows =
    preloaded ??
    (
      await (topic
        ? env.DB.prepare("SELECT c.topic, c.target, t.name FROM candidates c JOIN topics t ON t.id = c.topic WHERE c.tried = 0 AND c.topic = ?2 ORDER BY c.rowid LIMIT ?1").bind(POOL_PER_RUN, topic)
        : env.DB.prepare("SELECT c.topic, c.target, t.name FROM candidates c JOIN topics t ON t.id = c.topic WHERE c.tried = 0 ORDER BY c.rowid LIMIT ?1").bind(POOL_PER_RUN)
      ).all()
    ).results;
  if (rows.length === 0) return [];
  const allTopics = (await env.DB.prepare("SELECT id, name FROM topics ORDER BY position, created_at").all()).results;
  const added = [];
  for (const row of rows) {
    const found = await discover(row.target).catch(() => null);
    const fresh = found && !(await env.DB.prepare("SELECT 1 AS hit FROM sources WHERE feed = ?1").bind(found.feed).first("hit"));
    const others = allTopics.filter((item) => item.id !== row.topic).map((item) => item.name);
    const fits = fresh ? await judge(env, row.name, found.items, now, others) : false;
    if (fits === null) break;
    const statements = [env.DB.prepare("UPDATE candidates SET tried = 1 WHERE topic = ?1 AND target = ?2").bind(row.topic, row.target)];
    let candidateId = null;
    if (fits) {
      candidateId = crypto.randomUUID();
      const site = found.site || new URL(found.feed).origin;
      statements.push(
        env.DB.prepare(
          "INSERT OR IGNORE INTO sources (id, title, site, feed, position, created_at, icon, hidden, topic) SELECT ?1, ?2, ?3, ?4, 0, ?5, ?6, 1, ?7 WHERE EXISTS (SELECT 1 FROM topics WHERE id = ?7)"
        ).bind(candidateId, cleanName(found.title) || new URL(site).hostname.replace(/^www\./, ""), site, found.feed, now, found.icon || null, row.topic),
        env.DB.prepare("INSERT OR IGNORE INTO feeds (url, owner, fetched_at, next_fetch_at) SELECT ?1, ?2, 0, 0 WHERE EXISTS (SELECT 1 FROM sources WHERE id = ?2)").bind(found.feed, candidateId)
      );
    }
    await env.DB.batch(statements);
    if (candidateId && (await env.DB.prepare("SELECT 1 AS hit FROM sources WHERE id = ?1").bind(candidateId).first("hit"))) added.push(candidateId);
    if (!(await env.DB.prepare("SELECT 1 AS hit FROM candidates WHERE topic = ?1 AND tried = 0 LIMIT 1").bind(row.topic).first("hit"))) await reopen(env, row.topic);
  }
  return added;
}

async function seed(env, id) {
  const now = Date.now();
  const topic = await env.DB.prepare("SELECT id, name FROM topics WHERE id = ?1").bind(id).first();
  if (!topic) return;
  await suggest(env, topic, now);
  for (const owner of await tryCandidates(env, now, id)) await refresh(env, now, { owner });
  await Promise.all([icons(env), posters(env), rescore(env, now)]);
}

async function topicsRoute(request, env, ctx) {
  const body = await readJson(request);
  const bg = primaryEnv(env);
  if (body.action === "delete") {
    const id = String(body.id || "");
    await env.DB.batch([...unpool(env, id), env.DB.prepare("DELETE FROM topics WHERE id = ?1").bind(id)]);
    background(ctx, rescore(bg, Date.now()), "/topics");
    return json(await state(env));
  }
  if (body.action !== "add" && body.action !== "rename") return json({ error: "invalid_action" }, 400);
  const name = cleanName(body.name);
  if (!name) return json({ error: "invalid_name" }, 400);
  const existing = (await env.DB.prepare("SELECT id, name FROM topics").all()).results;
  const id = body.action === "add" ? crypto.randomUUID() : String(body.id || "");
  if (body.action === "rename" && !existing.some((topic) => topic.id === id)) return json({ error: "not_found" }, 404);
  if (existing.some((topic) => topic.id !== id && sameName(topic.name, name))) return json({ error: "duplicate" }, 409);
  const [vector] = await embed(env, [name]);
  const encoded = vector ? encodeVector(vector) : null;
  await env.DB.batch(
    body.action === "add"
      ? [env.DB.prepare("INSERT INTO topics (id, name, vector, position, created_at) VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position) + 1, 0) FROM topics), ?4)").bind(id, name, encoded, Date.now())]
      : [...unpool(env, id), env.DB.prepare("UPDATE topics SET name = ?2, vector = ?3, pooled_at = NULL WHERE id = ?1").bind(id, name, encoded)]
  );
  background(ctx, seed(bg, id), "/topics");
  return json(await state(env));
}

async function sourcesRoute(request, env, ctx) {
  const body = await readJson(request);
  const bg = primaryEnv(env);
  const id = String(body.id || "");
  if (body.action === "delete") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sources WHERE id = ?1").bind(id),
      env.DB.prepare("DELETE FROM feeds WHERE owner = ?1").bind(id),
      env.DB.prepare("DELETE FROM articles WHERE owner = ?1 AND +saved_at IS NULL").bind(id)
    ]);
    return json(await state(env));
  }
  if (body.action === "mute") {
    const row = await env.DB.prepare("SELECT id, topic FROM sources WHERE id = ?1 AND hidden = 1").bind(id).first();
    if (row) {
      await env.DB.batch([
        env.DB.prepare("UPDATE sources SET muted = 1 WHERE id = ?1").bind(id),
        env.DB.prepare("UPDATE feeds SET next_fetch_at = ?2 WHERE owner = ?1").bind(id, MUTED_NEXT_FETCH),
        env.DB.prepare("DELETE FROM articles WHERE owner = ?1 AND +saved_at IS NULL").bind(id)
      ]);
      if (row.topic) await reopen(env, row.topic);
    }
    return json(await state(env));
  }
  if (body.action === "unmute") {
    const row = await env.DB.prepare("SELECT id FROM sources WHERE id = ?1 AND hidden = 1").bind(id).first();
    if (row) {
      await env.DB.batch([
        env.DB.prepare("UPDATE sources SET muted = 0 WHERE id = ?1").bind(id),
        env.DB.prepare("UPDATE feeds SET next_fetch_at = 0, failures = 0 WHERE owner = ?1").bind(id)
      ]);
      background(
        ctx,
        refresh(bg, Date.now(), { owner: id }).then(() => posters(bg)),
        "/sources"
      );
    }
    return json(await state(env));
  }
  if (body.action === "rename") {
    const title = cleanName(body.title);
    if (!title) return json({ error: "invalid_name" }, 400);
    await env.DB.prepare("UPDATE sources SET title = ?2 WHERE id = ?1").bind(id, title).run();
    return json(await state(env));
  }
  if (body.action === "order") {
    const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 200) : [];
    if (ids.length) await env.DB.batch(ids.map((value, position) => env.DB.prepare("UPDATE sources SET position = ?2 WHERE id = ?1").bind(value, position)));
    return json(await state(env));
  }
  if (body.action !== "add") return json({ error: "invalid_action" }, 400);
  const found = await discover(body.url);
  if (!found) return json({ error: "no_feed" }, 422);
  const duplicate = await env.DB.prepare("SELECT id, hidden, topic FROM sources WHERE feed = ?1").bind(found.feed).first();
  if (duplicate && duplicate.hidden) {
    await env.DB.batch([
      env.DB.prepare("UPDATE sources SET hidden = 0, muted = 0, topic = NULL, position = (SELECT COALESCE(MAX(position) + 1, 0) FROM sources WHERE hidden = 0) WHERE id = ?1").bind(duplicate.id),
      env.DB.prepare("UPDATE feeds SET next_fetch_at = 0 WHERE owner = ?1").bind(duplicate.id)
    ]);
    if (duplicate.topic) await reopen(env, duplicate.topic);
  }
  if (duplicate) return json(await state(env));
  const created = crypto.randomUUID();
  const site = found.site || new URL(found.feed).origin;
  const title = cleanName(found.title) || new URL(site).hostname.replace(/^www\./, "");
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO sources (id, title, site, feed, position, created_at, icon) VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(position) + 1, 0) FROM sources WHERE hidden = 0), ?5, ?6)").bind(
      created,
      title,
      site,
      found.feed,
      Date.now(),
      found.icon || null
    ),
    env.DB.prepare("INSERT OR IGNORE INTO feeds (url, owner, fetched_at, next_fetch_at) SELECT ?1, ?2, 0, 0 WHERE EXISTS (SELECT 1 FROM sources WHERE id = ?2)").bind(found.feed, created)
  ]);
  if (await env.DB.prepare("SELECT 1 AS hit FROM sources WHERE id = ?1").bind(created).first("hit")) {
    background(
      ctx,
      refresh(bg, Date.now(), { owner: created }).then(() => Promise.all([icons(bg), posters(bg)])),
      "/sources"
    );
  }
  return json(await state(env));
}

const item = (row) => ({
  id: row.id,
  title: row.title,
  url: row.url,
  source: row.source,
  published: row.published_at,
  opened: Boolean(row.opened_at),
  saved: Boolean(row.saved_at),
  image: row.image ? `/api/image/${row.id}` : null,
  icon: row.icon || null
});

function closeness(row, other) {
  const words = new Set(String(other.tokens || "").split(" ").filter(Boolean));
  const shared = String(row.tokens || "").split(" ").some((word) => words.has(word));
  return (row.source && row.source === other.source ? SAME_SOURCE : 0) + (shared ? SAME_WORDS : 0);
}

function next(pool, value, previous) {
  if (!previous) return 0;
  let best = 0;
  let bestValue = -Infinity;
  for (let index = 0; index < Math.min(pool.length, VARIETY_WINDOW); index += 1) {
    const candidate = value(pool[index]) - closeness(pool[index], previous);
    if (candidate > bestValue) {
      best = index;
      bestValue = candidate;
    }
  }
  return best;
}

function pick(rows, now) {
  const sorted = rows.map((row) => row.affinity).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const quartile = sorted.length ? sorted[Math.floor(sorted.length / 4)] : 0;
  const spread = (sorted.at(-1) ?? 0) - median || 1;
  const novelty = (row) => Math.min(row.coverage - 1, 5) * 0.05 - (now - row.published_at) / WINDOW_MS - Math.min(row.views || 0, VIEW_CAP) * VIEW_PENALTY;
  const score = (row) => (row.affinity - median) / spread + novelty(row);
  const usual = rows.filter((row) => row.affinity >= median).sort((a, b) => score(b) - score(a));
  const fresh = rows.filter((row) => row.affinity >= quartile && row.affinity < median).sort((a, b) => novelty(b) - novelty(a));
  const picked = [];
  while (picked.length < FOR_YOU_LIMIT && usual.length) {
    const exploring = (picked.length + 1) % EXPLORE_EVERY === 0 && fresh.length > 0;
    const pool = exploring ? fresh : usual;
    picked.push(pool.splice(next(pool, exploring ? novelty : score, picked.at(-1)), 1)[0]);
  }
  return picked;
}

async function feedRoute(request, env) {
  const body = await readJson(request);
  const now = Date.now();
  if (body.tab === "saved") {
    const rows = await env.DB
      .prepare(
        "SELECT a.id, a.title, a.url, COALESCE(s.title, a.source) AS source, s.icon, a.published_at, a.opened_at, a.saved_at, a.image FROM articles a LEFT JOIN sources s ON s.id = a.owner WHERE a.saved_at IS NOT NULL ORDER BY a.saved_at DESC"
      )
      .all();
    return json({ items: rows.results.map(item) });
  }
  if (body.tab === "sources") {
    const owner = typeof body.source === "string" && body.source ? body.source : null;
    const before = body.before && Number.isFinite(body.before.at) && typeof body.before.id === "string" ? body.before : null;
    const query = String(body.q ?? "").replace(/\s+/g, " ").trim().slice(0, SEARCH_MAX);
    const clauses = [owner ? "a.owner = ?2 AND s.hidden = 0" : "a.owner IN (SELECT id FROM sources WHERE hidden = 0)"];
    const params = [SOURCES_LIMIT, ...(owner ? [owner] : [])];
    if (query) {
      const words = tokens(query).slice(0, 6);
      const lowered = query.toLocaleLowerCase("el-GR");
      const variants = [...new Set([query, lowered, query.toLocaleUpperCase("el-GR"), query[0].toLocaleUpperCase("el-GR") + query.slice(1).toLocaleLowerCase("el-GR")])];
      const titleMatch = variants.map((variant) => {
        params.push(variant);
        return `instr(a.title, ?${params.length}) > 0`;
      });
      params.push(lowered);
      titleMatch.push(`instr(lower(a.title), ?${params.length}) > 0`);
      if (words.length > 0) {
        const tokenMatch = words.map((word) => {
          params.push(word);
          return `instr(a.tokens, ?${params.length}) > 0`;
        });
        clauses.push(`((${tokenMatch.join(" AND ")}) OR ${titleMatch.join(" OR ")})`);
      } else {
        clauses.push(`(${titleMatch.join(" OR ")})`);
      }
    }
    if (before) {
      clauses.push(`(a.published_at, a.id) < (?${params.length + 1}, ?${params.length + 2})`);
      params.push(before.at, before.id);
    }
    const rows = await env.DB
      .prepare(
        `SELECT a.id, a.title, a.url, s.title AS source, s.icon, a.published_at, a.opened_at, a.saved_at, a.image FROM articles a JOIN sources s ON s.id = a.owner WHERE ${clauses.join(" AND ")} ORDER BY a.published_at DESC, a.id DESC LIMIT ?1`
      )
      .bind(...params)
      .all();
    return json({ items: rows.results.map(item), more: rows.results.length === SOURCES_LIMIT });
  }
  const stories = await env.DB
    .prepare(
      `SELECT MAX(printf('%.17f|%d|%s|%s|%s', affinity + 1, published_at, id, owner, tokens)) AS pick, COUNT(DISTINCT owner) AS coverage, MAX(saved_at) AS saved, MAX(views) AS views
      FROM articles INDEXED BY articles_time
      WHERE vector IS NOT NULL AND published_at > ?1 AND owner IN (SELECT id FROM sources WHERE muted = 0)
      GROUP BY story
      HAVING MAX(opened_at) IS NULL AND story NOT IN (SELECT story FROM articles WHERE hidden_at IS NOT NULL)`
    )
    .bind(now - WINDOW_MS)
    .all();
  const rows = stories.results
    .map((row) => {
      const [score, published, id, owner, words] = row.pick.split("|");
      return { id, affinity: Number(score) - 1, published_at: Number(published), source: owner, tokens: words, coverage: row.coverage, saved_at: row.saved, views: row.views };
    })
    .sort((a, b) => b.published_at - a.published_at);
  const picked = pick(rows, now);
  if (picked.length === 0) return json({ items: [] });
  const leads = await env.DB
    .prepare(`SELECT a.id, a.title, a.url, s.title AS source, s.icon, a.image FROM articles a JOIN sources s ON s.id = a.owner WHERE a.id IN (${slots(picked.length)})`)
    .bind(...picked.map((row) => row.id))
    .all();
  const shown = new Map(leads.results.map((row) => [row.id, row]));
  return json({ items: picked.filter((row) => shown.has(row.id)).map((row) => item({ ...row, ...shown.get(row.id) })) });
}

async function articleRoute(request, env) {
  const body = await readJson(request);
  const row = await env.DB.prepare("SELECT id, vector, opened_at, saved_at, dwell FROM articles WHERE id = ?1").bind(String(body.id || "")).first();
  if (!row) return json({ error: "not_found" }, 404);
  if (body.action === "dwell") return dwellRoute(env, row, body.seconds);
  const now = Date.now();
  const column = { open: "opened_at", save: "saved_at", less: "hidden_at" }[body.action];
  const statements = [];
  if (body.action === "unsave") statements.push(env.DB.prepare("UPDATE articles SET saved_at = NULL WHERE id = ?1").bind(row.id));
  else if (column) statements.push(env.DB.prepare(`UPDATE articles SET ${column} = COALESCE(${column}, ?2) WHERE id = ?1`).bind(row.id, now));
  else return json({ error: "invalid_action" }, 400);
  const repeat = (body.action === "open" && row.opened_at) || (body.action === "save" && row.saved_at);
  const vector = decodeVector(row.vector);
  if (vector && WEIGHTS[body.action] && !repeat) {
    const profile = learn(decodeProfile(await getMeta(env, "profile")), vector, WEIGHTS[body.action]);
    statements.push(setMeta(env, "profile", encodeProfile(profile)), setMeta(env, "rescore", "1"));
  }
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function dwellRoute(env, row, value) {
  const seconds = Math.round(Number(value));
  if (!Number.isFinite(seconds) || seconds < 0) return json({ error: "invalid_seconds" }, 400);
  if (!row.opened_at || row.dwell !== null) return json({ ok: true });
  const statements = [env.DB.prepare("UPDATE articles SET dwell = ?2 WHERE id = ?1 AND dwell IS NULL").bind(row.id, Math.min(seconds, 86400))];
  const weight = seconds < BOUNCE_SECONDS ? WEIGHTS.bounce : seconds >= READ_SECONDS ? WEIGHTS.read : 0;
  const vector = decodeVector(row.vector);
  if (weight && vector) {
    statements.push(setMeta(env, "profile", encodeProfile(learn(decodeProfile(await getMeta(env, "profile")), vector, weight))), setMeta(env, "rescore", "1"));
  }
  await env.DB.batch(statements);
  return json({ ok: true });
}

async function seenRoute(request, env) {
  const body = await readJson(request);
  const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).filter((id) => typeof id === "string" && id))].slice(0, FOR_YOU_LIMIT);
  if (ids.length) {
    const now = Date.now();
    await env.DB.prepare(`UPDATE articles SET views = views + 1, viewed_at = ?1 WHERE id IN (${slots(ids.length, 3)}) AND (viewed_at IS NULL OR viewed_at < ?2)`)
      .bind(now, now - VIEW_GAP_MS, ...ids)
      .run();
  }
  return json({ ok: true });
}

async function refreshRoute(request, env) {
  const body = await readJson(request);
  const now = Date.now();
  const { added } = await refresh(env, now, { pull: true, hidden: body.tab === "foryou" ? null : 0 });
  await posters(env);
  return json({ added });
}

const IMAGE_SKIP_MS = 6 * 3600000;
const IMAGE_CACHE_MAX = 200;
const imageFails = new Map();

function imageHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

function skipResize(host, now) {
  const until = host && imageFails.get(host);
  if (!until) return false;
  if (now >= until) {
    imageFails.delete(host);
    return false;
  }
  return true;
}

function noteResizeFail(host, now) {
  if (!host) return;
  if (!imageFails.has(host) && imageFails.size >= IMAGE_CACHE_MAX) imageFails.delete(imageFails.keys().next().value);
  imageFails.delete(host);
  imageFails.set(host, now + IMAGE_SKIP_MS);
}

async function imageRoute(request, env) {
  const [, id] = new URL(request.url).pathname.match(PICTURE);
  const source = await env.DB.prepare("SELECT image FROM articles WHERE id = ?1").bind(id).first("image");
  if (!source) return json({ error: "not_found" }, 404);
  const host = imageHost(source);
  const now = Date.now();
  const redirect = () => new Response(null, { status: 302, headers: { location: source, "cache-control": "private, max-age=86400", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
  if (skipResize(host, now)) return redirect();
  const accept = request.headers.get("accept") || "";
  const format = /image\/avif/.test(accept) ? "avif" : /image\/webp/.test(accept) ? "webp" : null;
  const resized = await fetch(source, {
    cf: { image: { width: THUMBNAIL, height: THUMBNAIL, fit: "cover", ...(format && { format }) } },
    signal: AbortSignal.timeout(8000)
  }).catch(() => null);
  const outcome = resized && resized.headers.get("cf-resized");
  if (resized && resized.ok && outcome && !outcome.includes("err=")) {
    if (host) imageFails.delete(host);
    const type = resized.headers.get("content-type");
    return new Response(resized.body, {
      headers: {
        ...(type ? { "content-type": type } : {}),
        "cache-control": `private, max-age=${RETENTION_MS / 1000}, immutable`,
        "cross-origin-resource-policy": "same-origin",
        "referrer-policy": "no-referrer",
        vary: "accept",
        "x-content-type-options": "nosniff"
      }
    });
  }
  await resized?.body?.cancel();
  if (outcome && outcome.includes("err=9408")) noteResizeFail(host, now);
  console.error(JSON.stringify({ thumbnail_failed: outcome || resized?.status || "unreachable" }));
  return redirect();
}

async function pushRoute(request, env) {
  const body = await readJson(request);
  if (body.action === "unsubscribe") {
    const endpoint = pushEndpoint(body.endpoint);
    if (endpoint) await env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?1").bind(endpoint).run();
    return json({ ok: true });
  }
  if (body.action !== "subscribe") return json({ error: "invalid_action" }, 400);
  const subscription = body.subscription || {};
  const keys = subscription.keys || {};
  const endpoint = pushEndpoint(subscription.endpoint);
  if (!endpoint || keyLength(keys.p256dh) !== 65 || keyLength(keys.auth) !== 16) return json({ error: "invalid_push" }, 400);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO subscriptions (endpoint, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth").bind(
      endpoint,
      keys.p256dh,
      keys.auth,
      Date.now()
    ),
    setMeta(env, "origin", new URL(request.url).origin)
  ]);
  return json({ ok: true });
}

const REPORT_WINDOW_MS = 60000;
const REPORT_LIMIT = 20;
let reportWindow = 0;
let reportCount = 0;

function logError(entry) {
  console.error(
    JSON.stringify({
      error: {
        kind: String(entry.kind || "error").slice(0, 20),
        message: String(entry.message || "").slice(0, 300),
        stack: String(entry.stack || "").slice(0, 1000) || null,
        route: String(entry.route || "").slice(0, 120) || null,
        agent: String(entry.agent || "").slice(0, 200) || null
      }
    })
  );
}

async function reportRoute(request) {
  const now = Date.now();
  if (now - reportWindow > REPORT_WINDOW_MS) {
    reportWindow = now;
    reportCount = 0;
  }
  if (reportCount >= REPORT_LIMIT) return json({ ok: true });
  reportCount += 1;
  const payload = await readJson(request);
  const message = typeof payload.message === "string" ? payload.message.trim() : "";
  if (message) logError({ ...payload, message, agent: request.headers.get("user-agent") });
  return json({ ok: true });
}

function parseInterests(topics, profile) {
  return { topics: topics.results.map((topic) => decodeVector(topic.vector)).filter(Boolean), profile: decodeProfile(profile.results[0]?.value) };
}

const recentVectors = new WeakMap();
const dbKey = (db) => sessionRoot.get(db) || db;

function mergeRecent(env, now, rows, full) {
  const cutoff = now - WINDOW_MS;
  const key = dbKey(env.DB);
  const previous = full ? null : recentVectors.get(key);
  const byId = new Map();
  if (previous) {
    for (const entry of previous.members) {
      if (entry.published > cutoff) byId.set(entry.id, entry);
    }
  }
  let lastSeen = previous ? previous.lastSeen : 0;
  for (const row of rows) {
    if (row.seen_at > lastSeen) lastSeen = row.seen_at;
    if (row.published_at <= cutoff || byId.has(row.id)) continue;
    const vector = decodeVector(row.vector);
    if (!vector) continue;
    byId.set(row.id, { id: row.id, story: row.story, vector, inv: invLength(vector), published: row.published_at });
  }
  const members = [...byId.values()].sort((a, b) => b.published - a.published).slice(0, STORY_SCAN);
  const entry = { loadedAt: full || !previous ? now : previous.loadedAt, lastSeen, members };
  recentVectors.set(key, entry);
  return entry;
}

async function enrich(env, now, list) {
  const cached = recentVectors.get(dbKey(env.DB));
  const warm = Boolean(cached && now - cached.loadedAt < RECENT_CACHE_TTL_MS);
  const recentQuery = warm
    ? env.DB.prepare("SELECT id, story, vector, published_at, seen_at FROM articles WHERE saved_at IS NULL AND seen_at > ?1 AND vector IS NOT NULL ORDER BY seen_at DESC LIMIT ?2").bind(cached.lastSeen, STORY_SCAN)
    : env.DB.prepare("SELECT id, story, vector, published_at, seen_at FROM articles WHERE vector IS NOT NULL AND published_at > ?1 ORDER BY published_at DESC LIMIT ?2").bind(now - WINDOW_MS, STORY_SCAN);
  const [vectors, [topics, profile, recent]] = await Promise.all([
    embed(env, list.map((entry) => TITLE_TASK + entry.title)),
    env.DB.batch([env.DB.prepare("SELECT vector FROM topics"), metaQuery(env.DB, "profile"), recentQuery])
  ]);
  if (vectors.length !== list.length) return null;
  const taste = parseInterests(topics, profile);
  const state = mergeRecent(env, now, recent.results, !warm);
  const group = grouper(state.members);
  const scored = list.map((entry, index) => ({
    story: group(entry.id, vectors[index]),
    words: tokens(entry.title).join(" "),
    vector: encodeVector(vectors[index]),
    affinity: affinity(vectors[index], taste.profile, taste.topics)
  }));
  for (let index = 0; index < list.length; index += 1) {
    state.members.push({ id: list[index].id, story: scored[index].story, vector: vectors[index], inv: invLength(vectors[index]), published: list[index].published ?? now });
  }
  if (state.members.length > STORY_SCAN) state.members = state.members.sort((a, b) => b.published - a.published).slice(0, STORY_SCAN);
  if (now > state.lastSeen) state.lastSeen = now;
  return scored;
}

async function ingest(env, now, additions) {
  const scored = await enrich(env, now, additions.map((entry) => ({ id: entry.id, title: entry.item.title, published: entry.item.published })));
  const touched = new Set();
  const statements = additions.map((entry, index) => {
    const extra = scored ? scored[index] : { story: entry.id, words: tokens(entry.item.title).join(" "), vector: null, affinity: 0 };
    if (scored) touched.add(extra.story);
    return env.DB.prepare(
      "INSERT OR IGNORE INTO articles (id, owner, story, title, url, source, published_at, seen_at, tokens, vector, affinity, image) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)"
    ).bind(
      entry.id,
      entry.feed.owner,
      extra.story,
      entry.item.title,
      entry.item.url,
      new URL(entry.item.url).hostname.replace(/^www\./, ""),
      entry.item.published,
      now,
      extra.words,
      extra.vector,
      extra.affinity,
      entry.item.image || null
    );
  });
  return { touched, statements };
}

async function backfill(env, now, preloaded = null) {
  let topicsEmbedded = false;
  const unembeddedTopics = preloaded ? preloaded.topics : (await env.DB.prepare("SELECT id, name FROM topics WHERE vector IS NULL").all()).results;
  if (unembeddedTopics.length > 0) {
    const topicVectors = await embed(env, unembeddedTopics.map((topic) => topic.name));
    if (topicVectors.length === unembeddedTopics.length) {
      await env.DB.batch(
        unembeddedTopics.map((topic, index) => env.DB.prepare("UPDATE topics SET vector = ?2 WHERE id = ?1").bind(topic.id, encodeVector(topicVectors[index])))
      );
      topicsEmbedded = true;
    }
  }
  const rows = preloaded ? preloaded.articles : (await env.DB.prepare("SELECT id, title, published_at AS published FROM articles WHERE vector IS NULL AND published_at > ?1 ORDER BY published_at DESC LIMIT ?2").bind(now - WINDOW_MS, EMBED_BATCH).all()).results;
  if (rows.length === 0) {
    if (topicsEmbedded) await rescore(env, now);
    return 0;
  }
  const scored = await enrich(env, now, rows);
  if (!scored) {
    if (topicsEmbedded) await rescore(env, now);
    return 0;
  }
  await env.DB.batch(
    rows.map((row, index) =>
      env.DB.prepare("UPDATE articles SET story = ?2, tokens = ?3, vector = ?4, affinity = ?5 WHERE id = ?1").bind(row.id, scored[index].story, scored[index].words, scored[index].vector, scored[index].affinity)
    )
  );
  if (topicsEmbedded) await rescore(env, now);
  return rows.length;
}

async function posters(env, preloaded = null) {
  const rows = preloaded ?? (await env.DB.prepare("SELECT id, url FROM articles WHERE image IS NULL ORDER BY published_at DESC LIMIT ?1").bind(POSTERS_PER_RUN).all()).results;
  if (rows.length === 0) return 0;
  const found = await Promise.all(rows.map((row) => pageImage(row.url)));
  await env.DB.batch(rows.map((row, index) => env.DB.prepare("UPDATE articles SET image = ?2 WHERE id = ?1 AND image IS NULL").bind(row.id, found[index])));
  return rows.length;
}

async function icons(env) {
  const rows = (await env.DB.prepare("SELECT id, site FROM sources WHERE icon IS NULL LIMIT 2").all()).results;
  if (rows.length === 0) return 0;
  const found = await Promise.all(rows.map((row) => siteIcon(row.site)));
  await env.DB.batch(rows.map((row, index) => env.DB.prepare("UPDATE sources SET icon = ?2 WHERE id = ?1").bind(row.id, found[index])));
  return rows.length;
}

async function rescore(env, now) {
  const [topics, profile, rows] = await env.DB.batch([
    env.DB.prepare("SELECT vector FROM topics"),
    metaQuery(env.DB, "profile"),
    env.DB.prepare("SELECT id, vector, affinity FROM articles WHERE vector IS NOT NULL AND published_at > ?1 ORDER BY published_at DESC LIMIT ?2").bind(now - WINDOW_MS, RESCORE_LIMIT)
  ]);
  const taste = parseInterests(topics, profile);
  const updates = [];
  for (const row of rows.results) {
    const next = affinity(decodeVector(row.vector), taste.profile, taste.topics);
    if (Math.abs(next - row.affinity) > 1e-4) updates.push(env.DB.prepare("UPDATE articles SET affinity = ?2 WHERE id = ?1").bind(row.id, next));
  }
  const count = updates.length;
  updates.push(setMeta(env, "rescore", "0"));
  for (const batch of chunks(updates, 50)) await env.DB.batch(batch);
  return count;
}

function failure(url, page) {
  let landed = "";
  try {
    landed = new URL(page.url || url).host;
  } catch {}
  const reason = page.status === 200 ? `not a feed: ${page.text.slice(0, 120).replace(/\s+/g, " ")}` : page.status ? `http ${page.status}` : page.error || "unreachable";
  logError({ kind: "feed", message: `${reason} (${landed})`, route: url });
}

function conditional(feed) {
  const headers = {};
  if (feed.etag) headers["if-none-match"] = feed.etag;
  if (feed.modified) headers["if-modified-since"] = feed.modified;
  return headers;
}

const nextFetch = (now, failures) => now + FEED_INTERVAL_MS * (1 << Math.min(failures, MAX_BACKOFF));

async function refresh(env, now, { owner = null, hidden = null, pull = false } = {}) {
  const due = owner
    ? await env.DB.prepare("SELECT * FROM feeds WHERE owner = ?1").bind(owner).all()
    : pull
      ? hidden !== null
        ? await env.DB.prepare("SELECT f.* FROM feeds f JOIN sources s ON s.id = f.owner WHERE s.muted = 0 AND s.hidden = ?1 AND f.failures = 0 AND f.fetched_at <= ?2 ORDER BY f.fetched_at LIMIT ?3")
            .bind(hidden, now - PULL_STALE_MS, FEEDS_PER_RUN)
            .all()
        : await env.DB.prepare("SELECT f.* FROM feeds f JOIN sources s ON s.id = f.owner WHERE s.muted = 0 AND f.failures = 0 AND f.fetched_at <= ?1 ORDER BY f.fetched_at LIMIT ?2")
            .bind(now - PULL_STALE_MS, FEEDS_PER_RUN)
            .all()
      : await env.DB.prepare("SELECT * FROM feeds WHERE next_fetch_at <= ?1 ORDER BY next_fetch_at LIMIT ?2").bind(now, FEEDS_PER_RUN).all();
  const feeds = due.results;
  if (feeds.length === 0) return { added: 0, touched: new Set() };
  const [pages, followedRows] = await Promise.all([
    Promise.all(feeds.map((feed) => download(feed.url, conditional(feed)).catch((error) => ({ status: 0, text: "", error: String(error && error.message) })))),
    env.DB.prepare("SELECT id FROM sources WHERE hidden = 0").all()
  ]);
  const followed = new Set(followedRows.results.map((row) => row.id));
  const updates = [];
  const found = new Map();
  for (const [index, feed] of feeds.entries()) {
    const page = pages[index];
    if (page.status === 304) {
      updates.push(env.DB.prepare("UPDATE feeds SET fetched_at = ?2, next_fetch_at = ?3, failures = 0 WHERE url = ?1").bind(feed.url, now, nextFetch(now, 0)));
      continue;
    }
    if (page.status !== 200 || !looksLikeFeed(page.text)) {
      const failures = (feed.failures || 0) + 1;
      updates.push(env.DB.prepare("UPDATE feeds SET fetched_at = ?2, next_fetch_at = ?3, failures = ?4 WHERE url = ?1").bind(feed.url, now, nextFetch(now, failures), failures));
      if (feed.failures < 2) failure(feed.url, page);
      continue;
    }
    const hash = await hashId(page.text);
    if (feed.content_hash && feed.content_hash === hash) {
      updates.push(
        env.DB.prepare("UPDATE feeds SET fetched_at = ?2, next_fetch_at = ?3, failures = 0, etag = ?4, modified = ?5 WHERE url = ?1").bind(
          feed.url,
          now,
          nextFetch(now, 0),
          page.etag || null,
          page.modified || null
        )
      );
      continue;
    }
    updates.push(
      env.DB.prepare("UPDATE feeds SET fetched_at = ?2, next_fetch_at = ?3, failures = 0, etag = ?4, modified = ?5, content_hash = ?6 WHERE url = ?1").bind(
        feed.url,
        now,
        nextFetch(now, 0),
        page.etag || null,
        page.modified || null,
        hash
      )
    );
    for (const entry of parseFeed(page.text, page.url, now).items) {
      const id = await hashId(entry.url);
      const existing = found.get(id);
      if (!existing || (!followed.has(existing.feed.owner) && followed.has(feed.owner))) {
        found.set(id, { id, feed, item: entry });
      }
    }
  }
  const known = new Map();
  const idChunks = chunks([...found.keys()], MAX_PARAMS);
  if (idChunks.length > 0) {
    const batches = await env.DB.batch(idChunks.map((ids) => env.DB.prepare(`SELECT id, owner, image FROM articles WHERE id IN (${slots(ids.length)})`).bind(...ids)));
    for (const rows of batches) for (const row of rows.results) known.set(row.id, row);
  }
  const additions = [...found.values()].filter((entry) => !known.has(entry.id));
  for (const entry of found.values()) {
    const stored = known.get(entry.id);
    if (!stored) continue;
    if (!stored.image && entry.item.image) {
      updates.push(env.DB.prepare("UPDATE articles SET image = ?2 WHERE id = ?1 AND (image IS NULL OR image = '')").bind(entry.id, entry.item.image));
    }
    if (!followed.has(stored.owner) && followed.has(entry.feed.owner)) {
      updates.push(
        env.DB.prepare("UPDATE articles SET owner = ?2, source = ?3 WHERE id = ?1").bind(
          entry.id,
          entry.feed.owner,
          new URL(entry.item.url).hostname.replace(/^www\./, "")
        )
      );
    }
  }
  const { touched, statements } = additions.length ? await ingest(env, now, additions) : { touched: new Set(), statements: [] };
  for (const batch of chunks([...statements, ...updates], 50)) await env.DB.batch(batch);
  return { added: additions.length, touched };
}

async function percentile(env, now) {
  const { results } = await env.DB.prepare("SELECT affinity FROM articles WHERE vector IS NOT NULL AND published_at > ?1").bind(now - WINDOW_MS).all();
  const values = results.map((row) => row.affinity).sort((a, b) => a - b);
  return values.length ? values[Math.min(values.length - 1, Math.floor(values.length * NOTIFY_PERCENTILE))] : Infinity;
}

async function threshold(env, now) {
  const [at, value] = String((await getMeta(env, "threshold")) || "").split(" ");
  if (now - Number(at) < THRESHOLD_MS) return Number(value);
  const bar = await percentile(env, now);
  await setMeta(env, "threshold", `${now} ${bar}`).run();
  return bar;
}

async function notify(env, now, touched) {
  const part = Math.floor((athensMinute(now) - NOTIFY_FROM_MINUTE) / NOTIFY_PART_MINUTES);
  if (touched.size === 0 || part < 0) return null;
  const counter = `sent:${athensDay(now)}`;
  const [subscriptions, neededRow, usedRow] = await env.DB.batch([
    env.DB.prepare("SELECT endpoint, p256dh, auth FROM subscriptions"),
    env.DB.prepare("SELECT COUNT(*) AS n FROM (SELECT 1 FROM sources WHERE muted = 0 LIMIT ?1)").bind(NOTIFY_COVERAGE),
    metaQuery(env.DB, counter)
  ]);
  const needed = neededRow.results[0]?.n || 0;
  if (subscriptions.results.length === 0 || needed < NOTIFY_MIN_COVERAGE) return null;
  const used = Number(usedRow.results[0]?.value) || 0;
  if (part < used) return null;
  const stories = [...touched].slice(0, MAX_PARAMS);
  const covered = await env.DB.prepare(
    `SELECT a.story, COUNT(DISTINCT a.owner) AS coverage FROM articles a WHERE a.story IN (${slots(stories.length, 3)}) AND a.published_at > ?1 AND NOT EXISTS (SELECT 1 FROM articles x WHERE x.story = a.story AND x.notified_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM articles x WHERE x.story = a.story AND x.hidden_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM articles x WHERE x.story = a.story AND x.opened_at IS NOT NULL) GROUP BY a.story HAVING coverage >= ?2`
  )
    .bind(now - NOTIFY_SPAN_MS, needed, ...stories)
    .all();
  if (covered.results.length === 0) return null;
  const bar = await threshold(env, now);
  const leads = await env.DB.batch(
    covered.results.map(({ story }) =>
      env.DB.prepare(
        "SELECT a.id, a.title, COALESCE(s.title, a.source) AS source, a.affinity, a.published_at FROM articles a LEFT JOIN sources s ON s.id = a.owner WHERE a.story = ?1 AND a.vector IS NOT NULL ORDER BY a.affinity DESC LIMIT 1"
      ).bind(story)
    )
  );
  let best = null;
  covered.results.forEach(({ story }, index) => {
    const lead = leads[index].results[0];
    if (!lead || lead.affinity <= 0 || lead.affinity < bar || now - lead.published_at > NOTIFY_FRESH_MS) return;
    if (!best || lead.affinity > best.lead.affinity) best = { story, lead };
  });
  if (!best) return null;
  const [jwk, origin] = await Promise.all([vapidKey(env), getMeta(env, "origin")]);
  if (!origin) return null;
  const notification = {
    title: best.lead.title,
    body: best.lead.source,
    lang: "el",
    tag: best.story,
    navigate: `${origin}/api/open/${best.lead.id}`,
    silent: false
  };
  const gone = [];
  let delivered = 0;
  await Promise.all(
    subscriptions.results.map(async (subscription) => {
      try {
        const response = await sendPush(jwk, subscription, notification, origin);
        await response.body?.cancel();
        if (response.ok) delivered += 1;
        else if (response.status === 404 || response.status === 410) gone.push(subscription.endpoint);
        else console.error(JSON.stringify({ push_failed: response.status }));
      } catch (error) {
        console.error(JSON.stringify({ push_failed: String(error && error.message).slice(0, 200) }));
      }
    })
  );
  if (delivered === 0 && gone.length === 0) return null;
  const statements = gone.map((endpoint) => env.DB.prepare("DELETE FROM subscriptions WHERE endpoint = ?1").bind(endpoint));
  if (delivered > 0) {
    statements.unshift(
      env.DB.prepare("UPDATE articles SET notified_at = ?2 WHERE story = ?1").bind(best.story, now),
      setMeta(env, counter, part + 1)
    );
  }
  await env.DB.batch(statements);
  return delivered > 0 ? best.story : null;
}

async function openRoute(request, env, ctx) {
  const url = new URL(request.url);
  const [, id] = url.pathname.match(ARTICLE_OPEN);
  const row = await env.DB.prepare("SELECT id, url, vector, opened_at FROM articles WHERE id = ?1").bind(id).first();
  if (!row) return Response.redirect(new URL("/", url), 302);
  const target = /^https?:\/\//i.test(row.url) ? row.url : new URL("/", url).href;
  if (!row.opened_at) {
    ctx.waitUntil(
      (async () => {
        const statements = [env.DB.prepare("UPDATE articles SET opened_at = COALESCE(opened_at, ?2) WHERE id = ?1").bind(row.id, Date.now())];
        const vector = decodeVector(row.vector);
        if (vector) {
          const profile = learn(decodeProfile(await getMeta(env, "profile")), vector, WEIGHTS.open);
          statements.push(setMeta(env, "profile", encodeProfile(profile)), setMeta(env, "rescore", "1"));
        }
        await env.DB.batch(statements);
      })().catch(() => {})
    );
  }
  return new Response(null, { status: 302, headers: { location: target, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
}

async function prune(env, now) {
  const dead = (await env.DB.prepare("SELECT s.id, s.topic FROM sources s JOIN feeds f ON f.owner = s.id WHERE s.hidden = 1 AND s.muted = 0 AND f.failures >= ?1").bind(DEAD_FAILURES).all()).results;
  const statements = [
    env.DB.prepare("DELETE FROM articles WHERE saved_at IS NULL AND seen_at < ?1").bind(now - RETENTION_MS),
    env.DB.prepare("DELETE FROM meta WHERE key LIKE 'sent:%' AND key < ?1").bind(`sent:${athensDay(now - 2 * 86400000)}`)
  ];
  for (const row of dead) {
    statements.push(
      env.DB.prepare("DELETE FROM articles WHERE owner = ?1 AND +saved_at IS NULL").bind(row.id),
      env.DB.prepare("DELETE FROM feeds WHERE owner = ?1").bind(row.id),
      env.DB.prepare("DELETE FROM sources WHERE id = ?1").bind(row.id)
    );
  }
  await env.DB.batch(statements);
  for (const topic of new Set(dead.map((row) => row.topic).filter(Boolean))) await reopen(env, topic);
}

const ROUTES = {
  "/api/state": async (request, env) => json(await state(env)),
  "/api/feed": feedRoute,
  "/api/topics": topicsRoute,
  "/api/sources": sourcesRoute,
  "/api/article": articleRoute,
  "/api/push": pushRoute,
  "/api/seen": seenRoute,
  "/api/refresh": refreshRoute,
  "/api/report": reportRoute
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/signin") return Response.redirect(new URL("/", url));
    const picture = PICTURE.test(url.pathname);
    const articleOpen = ARTICLE_OPEN.test(url.pathname);
    const route = picture ? imageRoute : articleOpen ? openRoute : Object.hasOwn(ROUTES, url.pathname) ? ROUTES[url.pathname] : null;
    if (!route) return json({ error: "not_found" }, 404);
    if (request.method !== (picture || articleOpen ? "GET" : "POST")) return json({ error: "method_not_allowed" }, 405);
    const site = request.headers.get("sec-fetch-site");
    const mode = request.headers.get("sec-fetch-mode");
    if (site && site !== "same-origin" && !(articleOpen && (site === "none" || mode === "navigate"))) return json({ error: "cross_site" }, 403);
    const access = await checkAccess(request, url, env);
    if (access === "unavailable") return json({ error: "access_unavailable" }, 503);
    if (access !== "ok") return json({ error: "forbidden" }, 403);
    const readOnly = picture || url.pathname === "/api/state" || url.pathname === "/api/feed";
    const mutating = !readOnly && !articleOpen && url.pathname !== "/api/report";
    const scoped = readOnly ? openSession(env, readBookmark(request) || "first-unconstrained") : mutating ? openSession(env, "first-primary") : env;
    try {
      const response = await route(request, scoped, ctx);
      return mutating ? withBookmark(response, scoped.DB) : response;
    } catch (error) {
      console.error(JSON.stringify({ api_failed: url.pathname, error: String(error && error.message).slice(0, 200) }));
      return json({ error: "request_failed" }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    const now = controller.scheduledTime;
    ctx.waitUntil(
      (async () => {
        const { touched } = await refresh(env, now);
        await notify(env, now, touched);
        const hourly = new Date(now).getUTCMinutes() < 2;
        const topicQuery = hourly
          ? env.DB.prepare(
              "SELECT t.id, t.name, (SELECT COUNT(*) FROM sources s WHERE s.hidden = 1 AND s.muted = 0 AND s.topic = t.id) AS active, (SELECT COUNT(*) FROM candidates c WHERE c.topic = t.id) AS tried FROM topics t WHERE t.pooled_at IS NULL OR (t.pooled_at < ?1 AND NOT EXISTS (SELECT 1 FROM candidates c WHERE c.topic = t.id)) OR (t.pooled_at < ?2 AND NOT EXISTS (SELECT 1 FROM sources s WHERE s.hidden = 1 AND s.muted = 0 AND s.topic = t.id)) ORDER BY t.created_at LIMIT 1"
            ).bind(now - POOL_RETRY_MS, now - STARVE_RETRY_MS)
          : env.DB.prepare("SELECT id, name FROM topics WHERE pooled_at IS NULL ORDER BY created_at LIMIT 1");
        const [unembeddedTopics, unembeddedArticles, imagelessArticles, nextTopic, openCandidates, rescoreRow] = await env.DB.batch([
          env.DB.prepare("SELECT id, name FROM topics WHERE vector IS NULL"),
          env.DB.prepare("SELECT id, title, published_at AS published FROM articles WHERE vector IS NULL AND published_at > ?1 ORDER BY published_at DESC LIMIT ?2").bind(now - WINDOW_MS, EMBED_BATCH),
          env.DB.prepare("SELECT id, url FROM articles WHERE image IS NULL ORDER BY published_at DESC LIMIT ?1").bind(POSTERS_PER_RUN),
          topicQuery,
          env.DB.prepare("SELECT c.topic, c.target, t.name FROM candidates c JOIN topics t ON t.id = c.topic WHERE c.tried = 0 ORDER BY c.rowid LIMIT ?1").bind(POOL_PER_RUN),
          ...(hourly ? [metaQuery(env.DB, "rescore")] : [])
        ]);
        await backfill(env, now, { topics: unembeddedTopics.results, articles: unembeddedArticles.results });
        await posters(env, imagelessArticles.results);
        const picked = nextTopic.results[0];
        if (picked && picked.active === 0 && picked.tried >= SUGGEST_ROUNDS * SUGGEST_COUNT) {
          await env.DB.prepare("DELETE FROM candidates WHERE topic = ?1 AND tried = 1").bind(picked.id).run();
        }
        const suggested = picked ? await suggest(env, picked, now) : 0;
        const pooled = await tryCandidates(env, now, null, suggested > 0 ? null : openCandidates.results);
        if (pooled.length || hourly) await icons(env);
        if (hourly) {
          if (rescoreRow?.results[0]?.value === "1") await rescore(env, now);
          await prune(env, now);
        }
      })().catch((error) => logError({ kind: "cron", message: String(error && error.message ? error.message : error), stack: error && error.stack, route: "/cron" }))
    );
  }
};
