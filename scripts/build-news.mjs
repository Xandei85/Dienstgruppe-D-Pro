// Holt alle Feeds aus news/feeds.json und schreibt news/data/news.json.
// Läuft per GitHub Action alle ~20 Minuten (keine Abhängigkeiten, Node >= 18).
//  1. Feeds abrufen (Google News nacheinander, alle anderen parallel)
//  2. Google-News-Weiterleitungen in die echte Artikeladresse auflösen
//  3. Vorschaubild und Anreißer der Artikel ergänzen (og:image / og:description)
//  4. Webcams aus der Region suchen und prüfen
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(await readFile(join(root, "news/feeds.json"), "utf8"));
const OUT = join(root, "news/data/news.json");
const UA = "Mozilla/5.0 (compatible; WatzmannPost/1.0; RSS reader)";
const PAID_RE = new RegExp(cfg.paidPattern, "i");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let previous = { items: [], webcams: [] };
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch {}
// Bereits bekannte Infos wiederverwenden, damit nicht jedes Mal alles neu abgefragt wird
const known = new Map();
for (const i of previous.items || []) {
  known.set(i.link, i);
  if (i.gnLink) known.set(i.gnLink, i);
}

async function get(url, ms = 15000, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: "follow", ...opts, headers: { "User-Agent": UA, Accept: "*/*", "Accept-Language": "de-DE,de;q=0.9", ...(opts.headers || {}) } });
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
const meta = (html, prop) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i")) ||
            html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, "i"));
  return m ? decode(m[1]).trim() : "";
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
    const isGoogle = feed.url.includes("news.google.com");
    const ts = Date.parse(date);
    return {
      feed: feed.id, cat: feed.cat, source, title, link,
      date: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
      summary: isGoogle ? "" : stripTags(rawDesc).slice(0, 400), // Google liefert nur Linklisten
      image: image || "",
      paid: PAID_RE.test(title) || /\/plus\//i.test(link),
    };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
}

// ---------- 1. Feeds abrufen ----------
const isGoogleFeed = (f) => f.url.includes("news.google.com");
const results = new Array(cfg.feeds.length);
const runOne = async (f, k) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try { results[k] = { status: "fulfilled", value: parseFeed(await get(f.url), f) }; return; }
    catch (e) { results[k] = { status: "rejected", reason: e }; if (!/429/.test(e.message)) return; await sleep(8000); }
  }
};
const googleChain = (async () => { for (const [k, f] of cfg.feeds.entries()) if (isGoogleFeed(f)) { await runOne(f, k); await sleep(3000); } })();
await Promise.all([googleChain, ...cfg.feeds.map((f, k) => (isGoogleFeed(f) ? null : runOne(f, k)))]);

let items = [];
const status = {};
results.forEach((r, i) => {
  const f = cfg.feeds[i];
  if (r?.status === "fulfilled") { items.push(...r.value); status[f.id] = r.value.length; }
  else { status[f.id] = "Fehler: " + (r?.reason?.message || "unbekannt"); }
});
items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

// ---------- 2. Google-News-Links auflösen ----------
// Google News liefert nur Weiterleitungslinks. Die echte Artikeladresse wird über die
// gleiche Abfrage ermittelt, die news.google.com im Browser selbst ausführt.
async function decodeGoogle(link) {
  const id = new URL(link).pathname.split("/").pop();
  const page = await get(`https://news.google.com/articles/${id}?hl=de&gl=DE&ceid=DE:de`, 12000);
  const sg = page.match(/data-n-a-sg="([^"]+)"/)?.[1];
  const ts = page.match(/data-n-a-ts="([^"]+)"/)?.[1];
  if (!sg || !ts) throw new Error("keine Signatur");
  const req = ["Fbv4je", `["garturlreq",[["X","X",["X","X"],null,null,1,1,"DE:de",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${ts},"${sg}"]`];
  const body = "f.req=" + encodeURIComponent(JSON.stringify([[req]]));
  const txt = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", 12000, {
    method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
  });
  const parsed = JSON.parse(txt.split("\n\n")[1]);
  const url = JSON.parse(parsed[0][2])[1];
  if (!/^https?:\/\//.test(url)) throw new Error("ungültig");
  return url;
}
let decoded = 0, decodeFail = 0;
for (const it of items) {
  if (!it.link.includes("news.google.com/rss/articles/")) continue;
  const prev = known.get(it.link);
  if (prev?.gnLink === it.link && !prev.link.includes("news.google.com")) { it.gnLink = it.link; it.link = prev.link; continue; }
  if (decoded + decodeFail >= 80) continue; // Rest beim nächsten Lauf
  try { const real = await decodeGoogle(it.link); it.gnLink = it.link; it.link = real; decoded++; }
  catch { decodeFail++; }
  await sleep(700);
}

// Dubletten (gleicher Link oder gleicher Titel) entfernen – nach dem Auflösen der Links
const seen = new Set();
items = items.filter((i) => {
  const k1 = i.link.split("?")[0], k2 = i.title.toLowerCase().replace(/[^a-zäöüß0-9]/g, "");
  if (seen.has(k1) || seen.has(k2)) return false;
  seen.add(k1); seen.add(k2); return true;
});

// ---------- 3. Bild, Anreißer und Bezahl-Kennzeichnung ergänzen ----------
const needsEnrich = (i) => cfg.feeds.find((f) => f.id === i.feed)?.enrich;
let enriched = 0;
{
  const todo = [];
  for (const it of items) {
    const prev = known.get(it.link);
    if (prev?.enriched) {
      it.image ||= prev.image; it.summary ||= prev.summary; it.paid = it.paid || prev.paid; it.enriched = true;
    } else if (needsEnrich(it) && !it.link.includes("news.google.com")) todo.push(it);
  }
  let idx = 0;
  const worker = async () => {
    while (idx < todo.length && idx < 70) {
      const it = todo[idx++];
      try {
        const html = await get(it.link, 10000);
        const img = meta(html, "og:image") || meta(html, "twitter:image");
        if (img && /^https?:\/\//.test(img)) it.image ||= img;
        it.summary ||= (meta(html, "og:description") || meta(html, "description")).slice(0, 300);
        if (/"isAccessibleForFree"\s*:\s*"?false/i.test(html)) it.paid = true;
        it.enriched = true; enriched++;
      } catch { it.enriched = false; }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}
items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

// ---------- 4. Webcams aus der Region ----------
async function findWebcams() {
  const re = new RegExp(cfg.webcamSearch, "i");
  const found = new Map();
  for (const c of cfg.webcams || []) found.set(c.img, c);
  // foto-webcam.eu listet alle Kameras auf der Startseite – passende anhand des Namens wählen
  try {
    const html = await get("https://www.foto-webcam.eu/", 15000);
    const links = [...html.matchAll(/href=["'](?:https?:\/\/www\.foto-webcam\.eu)?\/webcam\/([a-z0-9-]+)\/["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)];
    for (const [, id, label] of links) {
      const name = stripTags(label) || id;
      if (re.test(id) || re.test(name)) {
        const img = `https://www.foto-webcam.eu/webcam/${id}/current/1200.jpg`;
        if (!found.has(img)) found.set(img, { name: name.slice(0, 60) || id, img, page: `https://www.foto-webcam.eu/webcam/${id}/` });
      }
    }
  } catch (e) { console.log("foto-webcam.eu nicht erreichbar:", e.message); }
  // Nur Kameras behalten, deren Bild wirklich abrufbar ist
  const ok = [];
  for (const c of [...found.values()].slice(0, 30)) {
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 8000);
      const r = await fetch(c.img, { method: "GET", signal: ctrl.signal, headers: { "User-Agent": UA, Range: "bytes=0-1024" } });
      clearTimeout(t);
      if ((r.ok || r.status === 206) && /image/.test(r.headers.get("content-type") || "")) ok.push(c);
      try { await r.body?.cancel(); } catch {}
    } catch {}
  }
  return ok;
}
let webcams = await findWebcams();
if (!webcams.length) webcams = previous.webcams || [];

// ---------- Morgen-Briefing ----------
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
};

await mkdir(dirname(OUT), { recursive: true });
const out = { generated: new Date().toISOString(), status, briefing, webcams, items };
if (process.env.VAPID_PUBLIC_KEY) out.vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
await writeFile(OUT, JSON.stringify(out, null, 0));
console.log("Feeds:", status);
console.log(`Artikel: ${items.length} · Google-Links aufgelöst: ${decoded} (fehlgeschlagen: ${decodeFail}) · Bilder ergänzt: ${enriched} · mit Bild: ${items.filter((i) => i.image).length} · Bezahlartikel: ${items.filter((i) => i.paid).length}`);
console.log("Webcams:", webcams.map((w) => w.name).join(", ") || "keine");
