const MAX_ITEMS = 40;
const HOUR_MS = 3600000;
const SKEW_LIMIT_MS = 3 * HOUR_MS;
const THUMB_MIN = 200;
const IMAGE_EXT = /\.(jpe?g|png|webp|avif|gif)(\?|#|$)/i;
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 2_000_000;
const HEAD_MAX_BYTES = 200_000;
const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15";
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const FEED_TYPES = /application\/(rss|atom)\+xml/i;
const GUESSES = ["/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/feed/"];
const ICON_REL = /(^|\s)(icon|apple-touch-icon(-precomposed)?)(\s|$)/;
const ICON_MIN = 48;
const BLOCK_RE = new Map();
const ATTR_RE = new Map();

function entities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? match;
    const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : match;
  });
}

function upTo(text, end) {
  const at = text.lastIndexOf(end);
  return at < 0 ? "" : text.slice(0, at + end.length);
}

function uncdata(text) {
  const head = upTo(text, "]]>");
  return head.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1") + text.slice(head.length);
}

function clean(value) {
  if (!value) return "";
  const text = entities(uncdata(value));
  const tagged = upTo(text, ">");
  return entities(tagged.replace(/<[^>]*>/g, " ") + text.slice(tagged.length)).replace(/\s+/g, " ").trim();
}

function blocks(text, name) {
  const [open, close] = BLOCK_RE.getOrInsertComputed(name, () => [new RegExp(`<${name}(?=[\\s>/])`, "gi"), new RegExp(`</${name}>`, "gi")]);
  open.lastIndex = 0;
  close.lastIndex = 0;
  const found = [];
  for (let match = open.exec(text); match; match = open.exec(text)) {
    const tagEnd = text.indexOf(">", match.index);
    if (tagEnd < 0) break;
    if (text[tagEnd - 1] === "/") {
      open.lastIndex = tagEnd + 1;
      continue;
    }
    const start = tagEnd + 1;
    close.lastIndex = start;
    const end = close.exec(text);
    if (!end) break;
    found.push(text.slice(start, end.index));
    open.lastIndex = close.lastIndex;
  }
  return found;
}

const tag = (block, name) => blocks(block, name)[0] ?? "";

function attribute(element, name) {
  const pattern = ATTR_RE.getOrInsertComputed(name, () => new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`, "i"));
  const match = element.match(pattern);
  return match ? entities(match[2] ?? match[3] ?? match[4] ?? "") : "";
}

const TRACKING_PARAM = /^(?:utm_[a-z0-9_]+|mc_[a-z]+|pk_[a-z]+|mtm_[a-z]+|fbclid|gclid|gclsrc|gbraid|wbraid|dclid|msclkid|twclid|yclid|igshid|igsh|srsltid|_hsenc|_hsmi|mkt_tok|guccounter|guce_referrer(?:_sig)?|ref_src|ref_url|cmpid|ncid|ocid|icid|fb_action_ids|fb_action_types|fb_source|fb_ref)$/i;

function isPublicHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (!host || host.includes(":") || !host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return false;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b, c, d] = ipv4.slice(1).map(Number);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return false;
  }
  return true;
}

function absolute(link, base) {
  try {
    const url = new URL(link, base);
    return (url.protocol === "https:" || url.protocol === "http:") && isPublicHost(url.hostname) ? url.href : "";
  } catch {
    return "";
  }
}

function canonical(link, base) {
  try {
    const url = new URL(link, base);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !isPublicHost(url.hostname)) return "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return "";
  }
}

function time(value, fallback) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function atomLink(entry) {
  const links = upTo(entry, ">").match(/<link\b[^>]*>/gi) || [];
  const preferred = links.find((link) => !/\srel\s*=/i.test(link) || /\srel\s*=\s*["']?alternate(?=["'\s/>])/i.test(link));
  return attribute(preferred || links[0] || "", "href");
}

function smallest(candidates) {
  const sized = candidates.filter((candidate) => candidate.width >= THUMB_MIN).sort((a, b) => a.width - b.width);
  return (sized[0] || candidates[0] || {}).url || "";
}

function fromSrcset(srcset) {
  return smallest(
    srcset
      .split(",")
      .map((part) => part.trim().split(/\s+/))
      .filter(([url, size]) => url && /^\d+w$/.test(size || ""))
      .map(([url, size]) => ({ url, width: parseInt(size, 10) }))
  );
}

function image(block, base) {
  const candidates = [];
  const tags = upTo(block, ">");
  for (const element of tags.match(/<media:(content|thumbnail)\b[^>]*>/gi) || []) {
    const url = attribute(element, "url");
    const media = /^<media:content/i.test(element) && !(attribute(element, "medium") === "image" || attribute(element, "type").startsWith("image/") || IMAGE_EXT.test(url));
    if (url && !media) candidates.push({ url, width: parseInt(attribute(element, "width"), 10) || 0 });
  }
  for (const element of tags.match(/<(enclosure|link)\b[^>]*>/gi) || []) {
    const url = attribute(element, "url") || attribute(element, "href");
    if (url && /^image\//i.test(attribute(element, "type"))) candidates.push({ url, width: 0 });
  }
  let picked = smallest(candidates);
  if (!picked) {
    const raw = uncdata(tag(block, "content:encoded") || tag(block, "description") || tag(block, "content") || tag(block, "summary"));
    const markup = raw.includes("&lt;") ? entities(raw) : raw;
    for (const element of upTo(markup, ">").match(/<img\b[^>]*>/gi) || []) {
      if (attribute(element, "width") === "1" || attribute(element, "height") === "1") continue;
      picked = fromSrcset(attribute(element, "srcset")) || attribute(element, "src") || attribute(element, "data-src");
      if (picked) break;
    }
  }
  const url = picked ? absolute(picked, base).replace(/^http:/, "https:") : "";
  return url.length <= 1000 ? url : "";
}

export const looksLikeFeed = (text) => /^\s*(?:<\?[\s\S]*?\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<(rss|feed|rdf:RDF)\b/i.test(text.slice(0, 4000));

export function parseFeed(text, base, now = Date.now()) {
  const atom = /<feed\b/i.test(text.slice(0, 4000)) && !/<rss\b/i.test(text.slice(0, 4000));
  const first = text.search(atom ? /<entry\b/i : /<item\b/i);
  const head = text.slice(0, first > 0 ? first : 5000);
  const title = clean(tag(head, "title"));
  const site = absolute(atom ? atomLink(head) : clean(tag(head, "link")), base);
  const entries = blocks(text, atom ? "entry" : "item").map((block) => ({ block, published: time(clean(atom ? tag(block, "published") || tag(block, "updated") : tag(block, "pubDate") || tag(block, "dc:date")), now) }));
  const newest = new Set(entries.toSorted((a, b) => b.published - a.published).slice(0, MAX_ITEMS));
  const items = [];
  for (const { block, published } of entries.filter((entry) => newest.has(entry))) {
    const heading = clean(tag(block, "title"));
    const link = canonical(atom ? atomLink(block) : clean(tag(block, "link")) || clean(tag(block, "guid")), base);
    if (!heading || !link) continue;
    items.push({ title: heading.slice(0, 300), url: link, image: image(block, base), published });
  }
  const ahead = Math.max(0, ...items.map((item) => item.published - now));
  const shift = ahead > 60000 && ahead <= SKEW_LIMIT_MS ? Math.ceil(ahead / HOUR_MS) * HOUR_MS : 0;
  for (const item of items) item.published = Math.min(item.published - shift, now);
  return { title: title.slice(0, 80), site, items };
}

export async function download(url, headers = {}, head = false) {
  const response = await fetch(url, {
    headers: { "user-agent": AGENT, accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5", ...headers },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (response.url && !absolute(response.url)) {
    await response.body?.cancel();
    return { status: 400, text: "", url };
  }
  if (response.status === 304) return { status: 304, text: "", url: response.url || url };
  const limit = head ? HEAD_MAX_BYTES : MAX_BYTES;
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || (!head && length > MAX_BYTES)) {
    await response.body?.cancel();
    return { status: response.status || 502, text: "", url: response.url || url };
  }
  const parts = [];
  const scanner = head ? new TextDecoder() : null;
  let size = 0;
  let tail = "";
  for await (const chunk of response.body ?? []) {
    parts.push(chunk);
    size += chunk.byteLength;
    if (head) {
      const piece = tail + scanner.decode(chunk, { stream: true });
      if (/<\/head>/i.test(piece)) break;
      tail = piece.slice(-7);
    }
    if (size >= limit) break;
  }
  const text = decode((await new Blob(parts).bytes()).subarray(0, limit), response.headers.get("content-type"));
  return { status: response.status, text, url: response.url || url, etag: response.headers.get("etag"), modified: response.headers.get("last-modified") };
}

function decode(bytes, type) {
  const declared = new TextDecoder().decode(bytes.subarray(0, 1024)).match(/<\?xml[^>]*\bencoding\s*=\s*["']?([\w.:-]+)|<meta\b[^>]*\bcharset\s*=\s*["']?([\w.:-]+)/i);
  const label = (type || "").match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1] || declared?.[1] || declared?.[2] || "utf-8";
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

const headOf = (html) => html.slice(0, Math.max(html.search(/<\/head>/i), 0) || HEAD_MAX_BYTES);

function alternates(html, base) {
  const found = [];
  for (const element of upTo(headOf(html), ">").match(/<link\b[^>]*>/gi) || []) {
    if (!/\srel\s*=\s*["']?[^"'>]*alternate/i.test(element) || !FEED_TYPES.test(attribute(element, "type"))) continue;
    const href = absolute(attribute(element, "href"), base);
    if (href) found.push(href);
  }
  return found;
}

function pickIcon(html, base) {
  const found = [];
  for (const element of upTo(headOf(html), ">").match(/<link\b[^>]*>/gi) || []) {
    const rel = attribute(element, "rel").toLowerCase();
    const href = ICON_REL.test(rel) ? absolute(attribute(element, "href"), base) : "";
    if (href) found.push({ href, size: parseInt(attribute(element, "sizes"), 10) || (rel.startsWith("apple") ? 180 : 0) });
  }
  const fitting = found.filter((entry) => entry.size >= ICON_MIN).sort((a, b) => a.size - b.size);
  const largest = found.filter((entry) => entry.size).sort((a, b) => b.size - a.size);
  const url = (fitting[0] || largest[0] || found[0] || { href: new URL("/favicon.ico", base).href }).href.replace(/^http:/, "https:");
  return url.length <= 1000 ? url : new URL("/favicon.ico", base).href.replace(/^http:/, "https:");
}

const PAGE_IMAGE = /\s(property|name)\s*=\s*["']?(og:image(:secure_url)?|twitter:image(:src)?)(?=["'\s/>])/i;

export async function pageImage(url) {
  try {
    const page = await download(url, {}, true);
    if (page.status !== 200) return "";
    for (const element of upTo(headOf(page.text), ">").match(/<meta\b[^>]*>/gi) || []) {
      if (!PAGE_IMAGE.test(element)) continue;
      const found = absolute(attribute(element, "content"), page.url).replace(/^http:/, "https:");
      if (found && found.length <= 1000) return found;
    }
  } catch {}
  return "";
}

export async function siteIcon(site) {
  const home = new URL("/", site).href;
  try {
    const page = await download(home, {}, true);
    if (page.status === 200 && !looksLikeFeed(page.text)) return pickIcon(page.text, page.url);
  } catch {}
  return new URL("/favicon.ico", home).href.replace(/^http:/, "https:");
}

export function normalizeSite(input) {
  const text = String(input || "").trim();
  if (!text || text.length > 500) return "";
  return absolute(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`, undefined);
}

function siteName(html) {
  const head = html.slice(0, 200000);
  for (const element of upTo(head, ">").match(/<meta\b[^>]*>/gi) || []) {
    if (/\s(property|name)\s*=\s*["']og:site_name["']/i.test(element)) return clean(attribute(element, "content"));
  }
  return "";
}

const tidy = (title) => title.replace(/\s*[-–|:·]?\s*\b(rss|atom|feeds?)\b\s*[-–|:·]?\s*/gi, " ").trim();

async function tryFeed(url) {
  try {
    const page = await download(url);
    if (page.status !== 200 || !looksLikeFeed(page.text)) return null;
    const parsed = parseFeed(page.text, page.url);
    return parsed.items.length ? { feed: page.url, ...parsed } : null;
  } catch {
    return null;
  }
}

export async function discover(input) {
  const start = normalizeSite(input);
  if (!start) return null;
  let page;
  try {
    page = await download(start);
  } catch {
    return null;
  }
  if (page.status === 200 && looksLikeFeed(page.text)) {
    const parsed = parseFeed(page.text, page.url);
    if (parsed.items.length) return { feed: page.url, ...parsed, title: tidy(parsed.title) };
  }
  const origin = new URL(page.url || start).origin;
  const candidates = page.status === 200 ? alternates(page.text, page.url) : [];
  for (const guess of GUESSES) candidates.push(`${origin}${guess}`);
  const named = page.status === 200 ? siteName(page.text) : "";
  const pageTitle = page.status === 200 ? clean(tag(page.text.slice(0, 200000), "title")) : "";
  const icon = page.status === 200 ? pickIcon(page.text, page.url) : null;
  for (const candidate of [...new Set(candidates)].slice(0, 8)) {
    const found = await tryFeed(candidate);
    if (found) return { ...found, title: named || tidy(found.title) || pageTitle, site: found.site || origin, icon };
  }
  return null;
}
