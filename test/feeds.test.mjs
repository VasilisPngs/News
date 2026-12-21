import test from "node:test";
import assert from "node:assert/strict";
import { parseFeed, download, pageImage } from "../src/feeds.js";
import { network } from "./helpers.mjs";

const NOW = Date.parse("2026-10-14T10:00:00Z");

test("parses RSS and Atom items with plain text, absolute links and sane dates", () => {
  const xml = `<?xml version="1.0"?><rss><channel><title><![CDATA[Site &amp; More]]></title><link>https://site.example/</link>
    <item><title><![CDATA[Μπαρτσελόνα: <b>νίκη</b> με 4-1]]></title><link>https://site.example/nika</link><pubDate>Tue, 13 Oct 2026 21:36:48 GMT</pubDate></item>
    <item><title>Tom &#38; Jerry</title><link>/relative/path</link><pubDate>garbage</pubDate></item>
    <item><title>From the future</title><link>https://x.example/future</link><pubDate>Fri, 01 Jan 2100 00:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const feed = parseFeed(xml, "https://site.example/rss", NOW);
  assert.equal(feed.title, "Site & More");
  assert.deepEqual(feed.items.map((item) => item.title), ["Μπαρτσελόνα: νίκη με 4-1", "Tom & Jerry", "From the future"]);
  assert.equal(feed.items[1].url, "https://site.example/relative/path");
  assert.equal(feed.items[1].published, NOW);
  assert.equal(feed.items[2].published, NOW);

  const atom = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title><link href="https://blog.example/"/>
    <entry><title>First</title><link rel="alternate" href="https://blog.example/1"/><published>2026-10-14T08:00:00Z</published></entry>
  </feed>`;
  const parsed = parseFeed(atom, "https://blog.example/atom.xml", NOW);
  assert.equal(parsed.items[0].url, "https://blog.example/1");
  assert.equal(parsed.items[0].published, Date.parse("2026-10-14T08:00:00Z"));
});

test("a feed in a Greek legacy encoding is read in the charset it declares", async () => {
  const legacy = (text) => Uint8Array.from(text, (char) => (char.charCodeAt(0) < 128 ? char.charCodeAt(0) : char.charCodeAt(0) - 0x2d0));
  const title = "Νέα από την Αθήνα";
  const xml = (prolog) => `${prolog}<rss version="2.0"><channel><title>Ειδήσεις</title><link>https://old.example/</link><item><title>${title}</title><link>https://old.example/a</link><pubDate>${new Date(NOW).toUTCString()}</pubDate></item></channel></rss>`;
  network([
    ["https://old.example/declared.xml", () => new Response(legacy(xml('<?xml version="1.0" encoding="windows-1253"?>')), { headers: { "content-type": "application/rss+xml" } })],
    ["https://old.example/header.xml", () => new Response(legacy(xml("")), { headers: { "content-type": "text/xml; charset=ISO-8859-7" } })],
    ["https://old.example/unknown.xml", () => new Response(new TextEncoder().encode(xml('<?xml version="1.0" encoding="x-unknown"?>')), { headers: { "content-type": "application/rss+xml" } })]
  ]);
  for (const url of ["https://old.example/declared.xml", "https://old.example/header.xml", "https://old.example/unknown.xml"]) {
    const { text } = await download(url);
    const feed = parseFeed(text, url, NOW);
    assert.equal(feed.title, "Ειδήσεις", url);
    assert.equal(feed.items[0].title, title, url);
  }
});

test("a feed that sends no length is read only up to the size limit", async () => {
  const chunk = new Uint8Array(65536).fill(32);
  let pulled = 0;
  network([
    [
      "https://huge.example/feed",
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              if (pulled >= 50_000_000) return controller.close();
              pulled += chunk.length;
              controller.enqueue(chunk);
            }
          }),
          { headers: { "content-type": "application/rss+xml" } }
        )
    ]
  ]);
  const { text } = await download("https://huge.example/feed");
  assert.equal(text.length, 2_000_000);
  assert.ok(pulled < 2_200_000, `read ${pulled} bytes`);

  let pagePulled = 0;
  const headBytes = new TextEncoder().encode('<html><head><meta property="og:image" content="https://huge.example/pic.jpg"></head><body>');
  network([
    [
      "https://huge.example/article",
      () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              if (pagePulled === 0) {
                pagePulled += headBytes.length;
                return controller.enqueue(headBytes);
              }
              if (pagePulled >= 5_000_000) return controller.close();
              pagePulled += chunk.length;
              controller.enqueue(chunk);
            }
          }),
          { headers: { "content-type": "text/html", "content-length": "5000000" } }
        )
    ]
  ]);
  assert.equal(await pageImage("https://huge.example/article"), "https://huge.example/pic.jpg");
  assert.ok(pagePulled < 200_000, `read ${pagePulled} bytes`);
});

test("hostile feeds and pages are parsed in time that grows only with their size", async () => {
  const head = "<rss><channel><title>T</title><link>https://a.example/</link>";
  const feeds = [
    head + "<item>".repeat(40000),
    head + "<item ".repeat(40000) + "</item>",
    '<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>' + "<entry>".repeat(40000),
    `${head}<item><title>${"&lt;".repeat(60000)}</title><link>https://a.example/1</link></item>`,
    `${head}<item><title>${"<![CDATA[".repeat(30000)}</title><link>https://a.example/2</link></item>`,
    `${head}<item><title>Pic</title><link>https://a.example/3</link>${"<media:content ".repeat(30000)}${"<description>".repeat(30000)}</item>`
  ];
  for (const text of feeds) {
    const started = performance.now();
    parseFeed(text, "https://a.example/rss", NOW);
    assert.ok(performance.now() - started < 250);
  }
  network([["https://a.example/page", () => new Response(`<html><head>${"<meta ".repeat(40000)}</head></html>`)]]);
  const started = performance.now();
  assert.equal(await pageImage("https://a.example/page"), "");
  assert.ok(performance.now() - started < 250);
});
