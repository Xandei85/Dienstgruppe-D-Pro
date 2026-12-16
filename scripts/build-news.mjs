// Holt alle Feeds aus news/feeds.json und schreibt news/data/news.json.
// Läuft per GitHub Action alle ~20 Minuten (keine Abhängigkeiten, Node >= 18).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(await readFile(join(root, "news/feeds.json"), "utf8"));
const OUT = join(root, "news/data/news.json");
const UA = "Mozilla/5.0 (compatible; WatzmannPost/1.0; RSS reader)";
const PAID_RE = new RegExp(cfg.paidPattern, "i");

let previous = { items: [] };
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch {}
const prevPaid = new Map(previous.items.filter((i) => i.paidChecked).map((i) => [i.link, i.paid]));

async function get(url, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": UA, Accept: "*/*" }, redirect: "follow" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
      return ENT[e.toLowerCase()] ?? m;
    });
}
const stripTags = (s) => decode(decode(s)).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
};
const attr = (xml, name, a) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*\\b${a}=["']([^"']+)["']`, "i"));
  return m ? decode(m[1]) : "";
};

function parseFeed(xml, feed) {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  return blocks.slice(0, 40).map((b) => {
    let title = stripTags(tag(b, "title"));
    let link = decode(tag(b, "link")).trim();
    if (!link || link.startsWith("<")) link = attr(b, "link[^>]*rel=[\"']alternate[\"']", "href") || attr(b, "link", "href");
    const rawDesc = tag(b, "description") || tag(b, "summary") || tag(b, "content:encoded") || tag(b, "content");
    const date = stripTags(tag(b, "pubDate") || tag(b, "dc:date") || tag(b, "published") || tag(b, "updated"));
    let image = attr(b, "media:content", "url") || attr(b, "media:thumbnail", "url") || attr(b, "enclosure", "url");
    if (!image) { const m = decode(decode(rawDesc)).match(/<img[^>]+src=["']([^"']+)["']/i); if (m) image = m[1]; }
    let source = feed.name;
    const src = stripTags(tag(b, "source"));
    if (src) { source = src; title = title.replace(new RegExp("\\s[-–]\\s" + src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), ""); }
    let summary = stripTags(rawDesc);
    if (feed.url.includes("news.google.com")) summary = ""; // Google liefert nur Linklisten
    const ts = Date.parse(date);
    return {
      feed: feed.id, cat: feed.cat, source, title, link,
      date: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
      summary: summary.slice(0, 400), image: image || "",
      paid: PAID_RE.test(title) || /\/plus\//i.test(link),
    };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
}

// Erkennt Bezahlartikel über die strukturierte Kennzeichnung der Verlage (schema.org isAccessibleForFree).
async function checkPaid(items) {
  const todo = items.filter((i) => cfg.feeds.find((f) => f.id === i.feed)?.paywallCheck);
  let idx = 0;
  async function worker() {
    while (idx < todo.length) {
      const it = todo[idx++];
      if (prevPaid.has(it.link)) { it.paid = it.paid || prevPaid.get(it.link); it.paidChecked = true; continue; }
      try {
        const html = await get(it.link, 10000);
        if (/"isAccessibleForFree"\s*:\s*"?false/i.test(html)) it.paid = true;
        it.paidChecked = true;
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
}

// Google News nacheinander mit Pause abrufen (sonst Fehler 429 wegen zu vieler Anfragen), alle anderen parallel
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isGoogle = (f) => f.url.includes("news.google.com");
const results = new Array(cfg.feeds.length);
const runOne = async (f, k) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { results[k] = { status: "fulfilled", value: parseFeed(await get(f.url), f) }; return; }
    catch (e) { results[k] = { status: "rejected", reason: e }; if (!/429/.test(e.message)) return; await sleep(8000); }
  }
};
const googleChain = (async () => { for (const [k, f] of cfg.feeds.entries()) if (isGoogle(f)) { await runOne(f, k); await sleep(3000); } })();
await Promise.all([googleChain, ...cfg.feeds.map((f, k) => (isGoogle(f) ? null : runOne(f, k)))]);
let items = [];
const status = {};
results.forEach((r, i) => {
  const f = cfg.feeds[i];
  if (r.status === "fulfilled") { items.push(...r.value); status[f.id] = r.value.length; }
  else { status[f.id] = "Fehler: " + r.reason?.message; }
});

// Dubletten (gleicher Link oder gleicher Titel) entfernen
const seen = new Set();
items = items.filter((i) => {
  const k1 = i.link.split("?")[0], k2 = i.title.toLowerCase().replace(/[^a-zäöüß0-9]/g, "");
  if (seen.has(k1) || seen.has(k2)) return false;
  seen.add(k1); seen.add(k2); return true;
});
items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
await checkPaid(items);

// Morgen-Briefing: Wetter + wichtigste Meldungen je Bereich (für App und Push)
const POLICE_RE = new RegExp(cfg.policeKeywords, "i");
const isPolice = (i) => i.cat === "polizei" || (i.cat === "lokal" && POLICE_RE.test(i.title + " " + i.summary));
const since = Date.now() - 24 * 3600e3;
const recent = items.filter((i) => !i.date || Date.parse(i.date) > since);
const pick = (fn, n) => recent.filter(fn).slice(0, n).map(({ title, link, source, paid }) => ({ title, link, source, paid }));
let weather = null;
try {
  const w = JSON.parse(await get("https://api.open-meteo.com/v1/forecast?latitude=47.6303&longitude=13.0013&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,precipitation_probability_max&timezone=Europe%2FBerlin&forecast_days=1"));
  weather = { code: w.daily.weather_code[0], max: w.daily.temperature_2m_max[0], min: w.daily.temperature_2m_min[0], snow: w.daily.snowfall_sum[0], rain: w.daily.precipitation_probability_max[0] };
} catch {}
const briefing = {
  weather,
  lokal: pick((i) => i.cat === "lokal" && !isPolice(i), 4),
  polizei: pick(isPolice, 4),
  welt: pick((i) => i.feed === "tagesschau", 5),
  technik: pick((i) => i.cat === "technik", 3),
  sport: pick((i) => i.cat === "sport", 3),
};

await mkdir(dirname(OUT), { recursive: true });
const out = { generated: new Date().toISOString(), status, briefing, items };
if (process.env.VAPID_PUBLIC_KEY) out.vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
await writeFile(OUT, JSON.stringify(out, null, 0));
console.log("Feeds:", status);
console.log("Artikel gesamt:", items.length, "– davon Bezahlartikel:", items.filter((i) => i.paid).length);
