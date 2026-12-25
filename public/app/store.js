import { readJson, writeJson, writeLocal } from "./storage.js";
import { report } from "./report.js";

const STALE_MS = 60000;
const REQUEST_TIMEOUT_MS = 15000;
const SLOW_TIMEOUT_MS = 30000;
const WARM_DELAYS = [2500, 7000, 15000];
const POOL_DELAYS = [5000, 15000, 30000, 60000, 120000];

export const storeEvents = new EventTarget();

let state = readJson("news.state") || { topics: [], sources: [], discovered: [], pushKey: null };
const feeds = new Map();
const loading = new Map();
const extending = new Map();
let auth = false;
let offline = false;

const changed = () => storeEvents.dispatchEvent(new CustomEvent("changed"));

class ApiError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function post(path, body = {}, timeout = REQUEST_TIMEOUT_MS) {
  let response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeout)
    });
  } catch {
    if (!offline) {
      offline = true;
      changed();
    }
    throw new ApiError("offline", 0);
  }
  if (offline) {
    offline = false;
    changed();
  }
  if (response.type === "opaqueredirect" || response.status === 401 || response.status === 403) {
    if (!auth) {
      auth = true;
      changed();
    }
    throw new ApiError("auth", response.status);
  }
  if (auth) {
    auth = false;
    changed();
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status >= 500) report("api", `${response.status} ${path}`, "");
    throw new ApiError(data.error || "failed", response.status);
  }
  return data;
}

export const status = () => ({ auth, offline });

export const appState = () => state;

function setState(next) {
  state = { topics: next.topics || [], sources: next.sources || [], discovered: next.discovered || [], pushKey: next.pushKey || null };
  writeJson("news.state", state);
  changed();
}

export async function loadState() {
  setState(await post("/api/state"));
}

const feedKey = (tab, source, q = "") => {
  const base = tab === "sources" && source ? `sources:${source}` : tab;
  return q ? `${base}?${q}` : base;
};

export function feed(tab, source = null, q = "") {
  const key = feedKey(tab, source, q);
  if (!q && !feeds.has(key)) {
    const stored = readJson(`news.feed.${key}`);
    if (stored) feeds.set(key, stored);
  }
  return feeds.get(key) || null;
}

const failed = new Set();
const generations = new Map();
const sessionOpened = new Set();

export const feedFailed = (tab, source = null, q = "") => failed.has(feedKey(tab, source, q));

export function loadFeed(tab, source = null, force = false, q = "", reset = false) {
  const key = feedKey(tab, source, q);
  const current = feed(tab, source, q);
  if (!force && current && current.fresh && Date.now() - current.at < STALE_MS) return Promise.resolve(current);
  if (!force && loading.has(key)) return loading.get(key);
  const gen = (generations.get(key) || 0) + 1;
  generations.set(key, gen);
  const request = post("/api/feed", q ? { tab, source, q } : { tab, source })
    .then(({ items = [], more }) => {
      if (generations.get(key) !== gen) return feeds.get(key);
      const previous = feeds.get(key);
      let loaded = tab === "foryou" && pendingLess.size ? items.filter((item) => !pendingLess.has(item.id)) : items;
      if (tab === "foryou" && reset) sessionOpened.clear();
      if (tab === "foryou" && !reset && previous && sessionOpened.size) {
        const incoming = new Set(loaded.map((item) => item.id));
        const merged = loaded.slice();
        previous.items.forEach((item, index) => {
          if (sessionOpened.has(item.id) && !incoming.has(item.id)) merged.splice(Math.min(index, merged.length), 0, item);
        });
        loaded = merged;
      }
      const last = loaded.at(-1);
      const older = !reset && !q && more !== undefined && previous && last ? previous.items.filter((item) => item.published < last.published || (item.published === last.published && item.id < last.id)) : [];
      const next = { items: [...loaded, ...older], at: Date.now(), fresh: true, more: older.length ? previous.more !== false : Boolean(more), stored: loaded.length };
      const recovered = failed.delete(key);
      feeds.set(key, next);
      if (!q) writeJson(`news.feed.${key}`, { items: loaded, at: next.at, more: Boolean(more) });
      if (recovered || !previous || JSON.stringify(previous.items) !== JSON.stringify(next.items)) changed();
      return next;
    })
    .catch((error) => {
      if (generations.get(key) === gen) {
        const existing = feeds.get(key);
        if (existing && existing.more === undefined) {
          feeds.set(key, { ...existing, more: false });
          changed();
        }
        if (!failed.has(key)) {
          failed.add(key);
          if (!feeds.has(key)) changed();
        }
      }
      throw error;
    })
    .finally(() => {
      if (loading.get(key) === request) loading.delete(key);
    });
  loading.set(key, request);
  return request;
}

export function loadMore(tab, source = null, q = "") {
  const key = feedKey(tab, source, q);
  const current = feed(tab, source, q);
  const last = current && current.items.at(-1);
  if (!last || current.more === false || extending.has(key) || loading.has(key)) return null;
  const gen = generations.get(key) || 0;
  const request = post("/api/feed", q ? { tab, source, q, before: { at: last.published, id: last.id } } : { tab, source, before: { at: last.published, id: last.id } })
    .then(({ items = [], more = false }) => {
      if ((generations.get(key) || 0) !== gen) return;
      const latest = feeds.get(key) || current;
      const known = new Set(latest.items.map((item) => item.id));
      feeds.set(key, { ...latest, items: [...latest.items, ...items.filter((item) => !known.has(item.id))], more });
      changed();
    })
    .catch(() => {})
    .finally(() => extending.delete(key));
  extending.set(key, request);
  return request;
}

let forYouWarmers = [];
let sourceWarmers = [];

function scheduleWarm(list, delays, work) {
  list.forEach(clearTimeout);
  return delays.map((delay) =>
    setTimeout(() => {
      if (document.visibilityState === "visible") work();
    }, delay)
  );
}

function warmForYou() {
  forYouWarmers = scheduleWarm(forYouWarmers, POOL_DELAYS, () => loadFeed("foryou", null, true).catch(() => {}));
}

function warmSources(source) {
  sourceWarmers = scheduleWarm(sourceWarmers, WARM_DELAYS, () => {
    loadFeed("sources", null, true).catch(() => {});
    if (source) loadFeed("sources", source, true).catch(() => {});
  });
}

export async function addTopic(name) {
  setState(await post("/api/topics", { action: "add", name }));
  warmForYou();
}

export async function renameTopic(id, name) {
  setState(await post("/api/topics", { action: "rename", id, name }));
  warmForYou();
}

export async function deleteTopic(id) {
  setState(await post("/api/topics", { action: "delete", id }));
  await loadFeed("foryou", null, true, "", true).catch(() => {});
}

export async function addSource(url) {
  const before = new Set(state.sources.map((source) => source.id));
  const next = await post("/api/sources", { action: "add", url }, SLOW_TIMEOUT_MS);
  const added = (next.sources || []).find((source) => !before.has(source.id));
  if (added) writeLocal("news.source", null);
  setState(next);
  warmSources(added && added.id);
  warmForYou();
  return added || null;
}

export async function renameSource(id, title) {
  const previous = state.sources.find((source) => source.id === id)?.title;
  setState(await post("/api/sources", { action: "rename", id, title }));
  const updated = state.sources.find((source) => source.id === id)?.title;
  if (previous && updated && previous !== updated) {
    patch((items) => items.map((item) => (item.source === previous ? { ...item, source: updated } : item)));
  }
  loadFeed("sources", null, true).catch(() => {});
  if (feeds.has(`sources:${id}`)) loadFeed("sources", id, true).catch(() => {});
  if (feeds.has("saved")) loadFeed("saved", null, true).catch(() => {});
  loadFeed("foryou", null, true).catch(() => {});
}

export async function deleteSource(id) {
  setState(await post("/api/sources", { action: "delete", id }));
  feeds.delete(`sources:${id}`);
  writeLocal(`news.feed.sources:${id}`, null);
  for (const key of [...feeds.keys()]) {
    if (key.includes("?")) feeds.delete(key);
  }
  await Promise.all([loadFeed("sources", null, true, "", true).catch(() => {}), loadFeed("foryou", null, true, "", true).catch(() => {})]);
}

export async function muteSource(id, muted) {
  setState(await post("/api/sources", { action: muted ? "mute" : "unmute", id }));
  if (!muted) warmForYou();
  await loadFeed("foryou", null, true, "", true).catch(() => {});
}

export async function orderSources(ids) {
  state = { ...state, sources: ids.map((id) => state.sources.find((source) => source.id === id)).filter(Boolean) };
  changed();
  setState(await post("/api/sources", { action: "order", ids }));
}

function patch(update) {
  for (const [key, current] of feeds) {
    const items = update(current.items.map((item) => ({ ...item })), key).filter(Boolean);
    feeds.set(key, { ...current, items });
    if (!key.includes("?")) writeJson(`news.feed.${key}`, { items: items.slice(0, current.stored ?? items.length), at: current.at, more: Boolean(current.more) });
  }
  changed();
}

const DWELL_KEY = "news.dwell";
const DWELL_MAX = 3600;

function beacon(payload, path = "/api/article") {
  if (!navigator.sendBeacon(path, new Blob([JSON.stringify(payload)], { type: "application/json" }))) post(path, payload).catch(() => {});
}

export const markSeen = (ids) => beacon({ ids }, "/api/seen");

export async function pullRefresh(tab, source) {
  if (tab === "foryou") sessionOpened.clear();
  await post("/api/refresh", { tab }, SLOW_TIMEOUT_MS).catch(() => {});
  for (const key of [...feeds.keys()]) {
    if (key.includes("?")) feeds.delete(key);
  }
  await Promise.all([loadFeed(tab, null, true, "", tab === "foryou").catch(() => {}), tab === "sources" && source ? loadFeed(tab, source, true).catch(() => {}) : null]);
}

export function markOpened(article) {
  sessionOpened.add(article.id);
  patch((items) => items.map((item) => (item.id === article.id ? { ...item, opened: true } : item)));
  beacon({ id: article.id, action: "open" });
  const now = Date.now();
  writeJson(DWELL_KEY, { id: article.id, openedAt: now, at: document.visibilityState === "hidden" ? now : null });
}

export function startDwell() {
  const pending = readJson(DWELL_KEY);
  if (!pending || typeof pending.id !== "string" || Number.isFinite(pending.at)) return;
  if (Date.now() - (pending.openedAt || 0) > 10000) {
    writeLocal(DWELL_KEY, null);
    return;
  }
  writeJson(DWELL_KEY, { ...pending, at: Date.now() });
}

export function finishDwell(minimum = 0) {
  const pending = readJson(DWELL_KEY);
  if (!pending || typeof pending.id !== "string") return;
  if (!Number.isFinite(pending.at)) {
    if (minimum && Date.now() - (pending.openedAt || 0) >= minimum) writeLocal(DWELL_KEY, null);
    return;
  }
  const elapsed = Date.now() - pending.at;
  if (elapsed < minimum) return;
  writeLocal(DWELL_KEY, null);
  beacon({ id: pending.id, action: "dwell", seconds: Math.min(DWELL_MAX, Math.max(0, Math.round(elapsed / 1000))) });
}

const pendingLess = new Map();

export function flushPendingLess(useBeacon = false) {
  for (const entry of [...pendingLess.values()]) entry.commit(useBeacon);
}

export function deferLess(article) {
  const previous = feeds.get("foryou");
  const index = previous ? previous.items.findIndex((item) => item.id === article.id) : -1;
  sessionOpened.delete(article.id);
  patch((items, key) => (key === "foryou" ? items.filter((item) => item.id !== article.id) : items));
  let settled = false;
  const entry = {
    commit: (useBeacon = false) => {
      if (settled) return;
      settled = true;
      pendingLess.delete(article.id);
      if (useBeacon) beacon({ id: article.id, action: "less" });
      else post("/api/article", { id: article.id, action: "less" }).catch(() => {});
    },
    undo: () => {
      if (settled) return;
      settled = true;
      pendingLess.delete(article.id);
      patch((items, key) => {
        if (key !== "foryou" || items.some((item) => item.id === article.id)) return items;
        const next = items.slice();
        next.splice(index >= 0 ? Math.min(index, next.length) : 0, 0, article);
        return next;
      });
    }
  };
  pendingLess.set(article.id, entry);
  return entry;
}

export async function articleAction(article, action) {
  const inserted = action === "save" && feeds.has("saved") && !feeds.get("saved").items.some((item) => item.id === article.id);
  if (action === "save") {
    patch((items, key) => (key === "saved" && !items.some((item) => item.id === article.id) ? [{ ...article, saved: true }, ...items] : items).map((item) => (item.id === article.id ? { ...item, saved: true } : item)));
  } else if (action === "unsave") {
    patch((items, key) => (key === "saved" ? items : items.map((item) => (item.id === article.id ? { ...item, saved: false } : item))));
  }
  try {
    await post("/api/article", { id: article.id, action });
  } catch (error) {
    if (action === "save") {
      patch((items, key) => (key === "saved" && inserted ? items.filter((item) => item.id !== article.id) : items).map((item) => (item.id === article.id ? { ...item, saved: false } : item)));
    } else if (action === "unsave") {
      patch((items, key) => (key === "saved" ? items : items.map((item) => (item.id === article.id ? { ...item, saved: true } : item))));
    }
    throw error;
  }
  if (action === "less") {
    sessionOpened.delete(article.id);
    patch((items, key) => (key === "foryou" ? items.filter((item) => item.id !== article.id) : items));
  } else if (action === "unsave") {
    patch((items, key) => (key === "saved" ? items.filter((item) => item.id !== article.id) : items));
  }
  if (action === "save" || action === "unsave") loadFeed("saved", null, true).catch(() => {});
}
