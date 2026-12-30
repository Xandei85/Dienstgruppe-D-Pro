// Watzmann-Ticker: holt die Quellen aus news/ticker-sources.json, fasst gleiche Ereignisse
// zusammen, sortiert sie und lässt die Kurzberichte per Claude-API formulieren.
// Läuft serverseitig in GitHub Actions (alle 15 Minuten). Der API-Schlüssel kommt nur aus
// dem Actions-Secret ANTHROPIC_API_KEY und landet nie im Browser.
//
// Ergebnis:  news/data/ticker.json        (das liest die App)
//            news/data/ticker-cache.json  (Zwischenspeicher: Texte, Ereignisse, Kosten)
import { readData, writeData, sealing } from "./sealed.mjs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(await readFile(join(root, "news/ticker-sources.json"), "utf8"));
const OUT = join(root, "news/data/ticker.json");
const CACHE = join(root, "news/data/ticker-cache.json");
const UA = "WatzmannTicker/1.0 (privater Nachrichtenticker; +https://github.com/Xandei85/Dienstgruppe-D-Pro)";
const NOW = Date.now();
const HOUR = 3600e3;
const MODEL = cfg.model || "claude-haiku-5-5";
const MAX_GENERATIONS = 26; // Obergrenze je Lauf (Kostenbremse)
const REGEN_MIN_AGE = 60 * 60e3; // Text frühestens nach 60 Min. neu erzeugen, außer es kommt eine neue Quelle dazu
const CLUSTER_EVERY = 30 * 60e3; // KI-Zusammenfassung gleicher Ereignisse höchstens alle 30 Min.
let generated = 0; // Zahl der KI-Aufrufe in diesem Lauf (wird in ask() hochgezählt)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 12);
const log = (...a) => console.log(...a);

let cache = {};
try { cache = await readData(CACHE); } catch (e) { if (/TICKER_PASSWORD/.test(e.message)) throw e; } // falsches Passwort: abbrechen statt Zwischenspeicher verlieren
cache.pages ||= {}; // Detailseiten (Landratsamt, Nationalpark)
cache.stories ||= {}; // erzeugte Texte je Ereignis
cache.cluster ||= { at: 0, events: [] };
cache.firstSeen ||= {};
cache.usage ||= {};
cache.images ||= {};
cache.police ||= {}; // Polizeimeldungen aus dem Raum Berchtesgaden 30 Tage aufheben (der Feed zeigt nur die neuesten) // Fotos + Hintergrund aus Wikipedia/Wikimedia Commons je Thema
const PLACES = new RegExp(cfg.places || "Berchtesgaden", "i");
const srcCfg = (id) => cfg.sources.find((s) => s.id === id) || {};

// Leerzeichen/Zeilenumbrüche entfernen, die beim Einfügen am Handy oft mitkommen
const API_KEY = (process.env.ANTHROPIC_API_KEY || "").replace(/[^\x21-\x7E]/g, ""); // auch unsichtbare Zeichen
let client = API_KEY ? new Anthropic({ apiKey: API_KEY, maxRetries: 3, timeout: 90e3 }) : null;
log(client ? `KI aktiv (${MODEL})` : "Kein ANTHROPIC_API_KEY gesetzt – Ticker läuft ohne KI-Texte.");

// ---------------------------------------------------------------- Abrufen
const robotsCache = new Map();
// robots.txt nach RFC 9309: Gruppen mit mehreren User-agent-Zeilen, Allow/Disallow, * und $ als Platzhalter,
// die längste passende Regel gilt (bei Gleichstand Allow).
async function allowedByRobots(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    const groups = [];
    try {
      const r = await fetch(u.origin + "/robots.txt", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        let g = null, lastWasAgent = false;
        for (const raw of (await r.text()).split("\n")) {
          const line = raw.replace(/#.*/, "").trim();
          const i = line.indexOf(":");
          if (i < 0) continue;
          const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
          if (k === "user-agent") {
            if (!lastWasAgent) groups.push((g = { agents: [], rules: [] }));
            g.agents.push(v.toLowerCase());
            lastWasAgent = true;
            continue;
          }
          lastWasAgent = false;
          if (g && (k === "allow" || k === "disallow") && v) g.rules.push({ allow: k === "allow", len: v.length, re: new RegExp("^" + v.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")) });
        }
      }
    } catch {}
    const own = groups.filter((g) => g.agents.some((a) => a.includes("watzmann")));
    robotsCache.set(u.origin, (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules));
  }
  // RFC 9309: die längste passende Regel gewinnt, bei Gleichstand „Allow“
  const path = u.pathname + u.search;
  let best = null;
  for (const r of robotsCache.get(u.origin)) if (r.re.test(path) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
  return !best || best.allow;
}

async function get(url, ms = 15000) {
  if (!(await allowedByRobots(url))) throw new Error("robots.txt verbietet " + new URL(url).pathname);
  const r = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(ms), headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9,en;q=0.8" } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return await r.text();
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s = "") => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
});
const strip = (s) => decode(decode(s || "")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml, name) => (xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i")) || [])[1] || "";
const iso = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return ""; } };
const domainOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const fmt = (d) => new Date(d).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" });
const item = (src, o) => ({ id: hash(o.url + "|" + o.title), src: src.id, tab: src.tab, publisher: src.name, domain: domainOf(o.url), lang: src.lang, text: "", cites: [], ...o });

function parseRss(xml, src) {
  return (xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || []).slice(0, 40).map((b) => {
    const url = strip(tag(b, "link")) || (b.match(/<link[^>]+href=["']([^"']+)/i) || [])[1] || "";
    const body = strip(tag(b, "content:encoded")) || strip(tag(b, "description") || tag(b, "summary"));
    // Titelbild der Quelle (media:content, media:thumbnail, enclosure oder <img> in der Beschreibung)
    const media = [...b.matchAll(/<(?:media:content|media:thumbnail|enclosure)\b[^>]*\burl=["']([^"']+)["'][^>]*>/gi)]
      .filter((m) => !/type=["'](?!image)/i.test(m[0])).map((m) => decode(m[1]))
      .concat([...decode(tag(b, "description") + tag(b, "content:encoded")).matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]))
      .find((u) => /^https:\/\//.test(u) && !/(pixel|tracking|logo|1x1|spacer)/i.test(u)) || "";
    return item(src, {
      media, paid: !!src.paid,
      title: strip(tag(b, "title")), url,
      text: body.replace(/Der Beitrag .* erschien zuerst auf .*$/, "").slice(0, 2500),
      date: iso(strip(tag(b, "pubDate") || tag(b, "dc:date") || tag(b, "published") || tag(b, "updated"))),
    });
  }).filter((i) => i.title.length >= 15 && i.title !== i.domain && i.url && !(src.skip && new RegExp(src.skip, "i").test(i.title)));
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
async function fetchWikipedia(src) {
  const out = [];
  for (const back of [0, 1]) {
    const d = new Date(NOW - back * 24 * HOUR);
    const page = `Portal:Current_events/${d.getUTCFullYear()}_${MONTHS[d.getUTCMonth()]}_${d.getUTCDate()}`;
    // normale Artikelseite (/wiki/ ist laut robots.txt erlaubt, /w/api.php nicht)
    const pageUrl = "https://en.wikipedia.org/wiki/" + page;
    let html;
    try { html = await get(pageUrl); } catch (e) { if (back === 0 && /404/.test(e.message)) continue; throw e; }
    const { document } = parseHTML(html);
    const body = document.querySelector(".current-events-content") || document.querySelector(".mw-parser-output");
    if (!body) continue;
    // Wikipedia nennt nur den Tag: Mittag des Tages, aber nie später als jetzt
    const dateOnly = true;
    const date = new Date(Math.min(NOW, Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12))).toISOString();
    for (const li of body.querySelectorAll("li")) {
      if (li.querySelector("ul")) continue; // nur unterste Einträge = einzelne Meldungen
      const cites = [...li.querySelectorAll("a.external")].map((a) => ({ name: a.textContent.replace(/[()]/g, "").trim(), url: a.getAttribute("href"), domain: domainOf(a.getAttribute("href")) })).filter((c) => c.domain);
      if (!cites.length) continue;
      let text = li.textContent;
      for (const a of li.querySelectorAll("a.external")) text = text.replace(a.textContent, "");
      text = text.replace(/\(\s*[,;\s]*\)/g, "").replace(/\s+/g, " ").trim();
      if (text.length < 40) continue;
      const topic = li.parentElement?.closest("li")?.querySelector("a")?.textContent?.trim() || "";
      out.push(item(src, { title: (topic ? topic + ": " : "") + text.slice(0, 160), text, url: pageUrl, date, dateOnly, cites, domain: "wikipedia.org", id: hash(text) }));
    }
  }
  return out;
}

let gdeltLock = Promise.resolve();
function fetchGdelt(src) {
  // GDELT erlaubt eine Anfrage alle 5 Sekunden – deshalb nacheinander.
  const run = gdeltLock.then(async () => {
    const url = "https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&maxrecords=75&timespan=12h&sort=hybridrel&query=" + encodeURIComponent(src.query);
    const body = await get(url, 15000);
    const j = JSON.parse(body || "{}");
    return (j.articles || []).map((a) => item(src, {
      title: strip(a.title), url: a.url, domain: (a.domain || domainOf(a.url)).replace(/^www\./, ""), publisher: a.domain || domainOf(a.url),
      date: a.seendate ? iso(a.seendate.replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, "$1-$2-$3T$4:$5:$6Z")) : null, viaGdelt: true,
    })).filter((i) => i.title);
  });
  gdeltLock = run.catch(() => {}).then(() => sleep(5500));
  return run;
}

// Detailseiten von Amtsseiten: Text mit Readability herausziehen, im Zwischenspeicher behalten
const MONTH_DE = { januar: 1, februar: 2, märz: 3, april: 4, mai: 5, juni: 6, juli: 7, august: 8, september: 9, oktober: 10, november: 11, dezember: 12 };
function findDate(text) {
  const head = text.slice(0, 300);
  let m = head.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(20\d\d)/);
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 9)).toISOString();
  m = head.match(/\b(\d{1,2})\.\s*(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\s+(20\d\d)/i);
  if (m) return new Date(Date.UTC(+m[3], MONTH_DE[m[2].toLowerCase()] - 1, +m[1], 9)).toISOString();
  return null;
}
const PAGE_V = 5;
async function readPage(url) {
  const c = cache.pages[url];
  if (c && c.v === PAGE_V && NOW - c.fetched < 7 * 24 * HOUR) { c.used = NOW; return c; }
  const html = await get(url);
  const { document } = parseHTML(html);
  const meta = (n) => document.querySelector(`meta[name="${n}"], meta[property="${n}"]`)?.getAttribute("content") || "";
  const art = new Readability(document, { charThreshold: 200 }).parse() || {};
  const content = art.content || "";
  const text = strip(content.replace(/<\/?(p|h\d|li|div|br|tr|td)\b[^>]*>/gi, " $& ")).slice(0, 4000);
  // Überschrift: erste echte Zwischenüberschrift (manche Seiten haben nur einen allgemeinen Seitentitel)
  const generic = /^(Pressemitteilung(en)?\b|Aktuelles$)/i;
  let title = strip(art.title || meta("og:title")).replace(/\s*[-|–]\s*(Landratsamt BGL|Nationalpark Berchtesgaden).*$/i, "");
  if (!title || generic.test(title)) {
    const h = [...content.matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi)].map((m) => strip(m[1])).find((t) => t.length > 8 && !generic.test(t));
    if (h) title = h;
  }
  const textDate = findDate(text);
  const date = textDate || iso(art.publishedTime) || iso(meta("article:published_time")) || iso((html.match(/datetime=["']([^"']+)["']/) || [])[1]);
  // Titelbild und Anreißer, die die Seite selbst öffentlich angibt (auch bei Bezahlartikeln frei sichtbar)
  const image = /^https:\/\//.test(meta("og:image")) ? meta("og:image") : "";
  const description = strip(meta("og:description") || meta("description"));
  const page = { v: PAGE_V, title, text, description, image, date, dateOnly: !!textDate, fetched: NOW, used: NOW };
  cache.pages[url] = page;
  return page;
}
async function fetchListAndDetails(src, linkRe, max) {
  const html = await get(src.url);
  const links = [...new Set([...html.matchAll(linkRe)].map((m) => new URL(decode(m[1]), src.url).href))].slice(0, max);
  const out = [];
  for (const url of links) {
    try {
      const p = await readPage(url);
      if (p.title) out.push(item(src, { title: p.title, text: p.text, url, date: p.date, dateOnly: p.dateOnly }));
    } catch (e) { log(`  ${src.id}: ${url} → ${e.message}`); }
    await sleep(300);
  }
  return out;
}

// Unwetterwarnungen des DWD über Bright Sky (stellt die offenen DWD-Daten von opendata.dwd.de bereit).
// Die DWD-Webseite selbst verbietet das Abrufen ihrer warnings.json per robots.txt.
async function fetchDwd(src) {
  const seen = new Map();
  for (const [lat, lon] of src.points) {
    const j = JSON.parse(await get(`https://api.brightsky.dev/alerts?lat=${lat}&lon=${lon}`));
    const place = j.location?.name_short || j.location?.name || "";
    for (const a of j.alerts || []) {
      if (a.expires && Date.parse(a.expires) < NOW) continue;
      const prev = seen.get(a.id);
      if (prev) { if (place && !prev.places.includes(place)) prev.places.push(place); continue; }
      seen.set(a.id, { a, places: place ? [place] : [] });
    }
  }
  const level = { minor: 1, moderate: 2, severe: 3, extreme: 4 };
  const byEvent = new Map();
  for (const { a, places } of seen.values()) {
    const k = a.event_de || a.headline_de;
    if (byEvent.has(k)) { byEvent.get(k).places.push(...places.filter((p) => !byEvent.get(k).places.includes(p))); continue; }
    byEvent.set(k, { a, places: [...places] });
  }
  return [...byEvent.values()].map(({ a, places }) => {
    const when = `Gültig ${fmt(a.onset || a.effective)} bis ${a.expires ? fmt(a.expires) : "auf Weiteres"}.`;
    return item(src, {
      id: hash("dwd|" + (a.event_de || a.headline_de) + "|" + (a.onset || a.effective)),
      title: `${a.headline_de || a.event_de}${places.length ? " – " + places.join(", ") : ""}`, url: src.link,
      text: [a.description_de, a.instruction_de, when, places.length ? "Betroffene Orte: " + places.join(", ") + "." : ""].filter(Boolean).join(" "),
      date: iso(a.onset || a.effective), importance: 5 + (level[a.severity] || 1), warning: true,
    });
  });
}

// Polizei Bayern: Übersicht der Pressemitteilungen, Detailseiten lesen und nur Meldungen aus dem
// Raum Berchtesgaden behalten. robots.txt sperrt nur /mam/ (PDF-Ablage) und Fahndungen.
async function fetchPolizei(src) {
  const html = await get(src.url);
  const found = [...html.matchAll(/<a[^>]+href=["']([^"']*\/aktuelles\/pressemitteilungen\/[^"'#?]*\d[^"'#?]*)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)]
    .map((m) => ({ url: new URL(decode(m[1]), src.url).href, label: strip(m[2]) }));
  const uniq = [...new Map(found.map((f) => [f.url, f])).values()];
  // erst Meldungen, deren Titel schon einen Ort nennt, dann die neuesten übrigen (Detailseiten werden zwischengespeichert)
  const pick = [...uniq.filter((f) => PLACES.test(f.label)), ...uniq.filter((f) => !PLACES.test(f.label)).slice(0, 25)].slice(0, 40);
  const out = [];
  for (const f of pick) {
    try {
      const p = await readPage(f.url);
      if (p.title && PLACES.test(p.title + " " + p.text.slice(0, 1500))) out.push(item(src, { title: p.title, text: p.text, url: f.url, date: p.date, dateOnly: p.dateOnly, police: true }));
    } catch (e) { log(`  ${src.id}: ${f.url} → ${e.message}`); }
    if (!cache.pages[f.url] || cache.pages[f.url].fetched === NOW) await sleep(300);
  }
  if (!uniq.length) {
    // Hinweise für die Fehlersuche: wie lädt die Seite ihre Meldungen nach?
    const hints = [...new Set([...html.matchAll(/(?:src|href|data-[a-z-]+)=["']([^"']*(?:\.js|json|api|presse|suche)[^"']*)["']/gi)].map((m) => m[1]))].slice(0, 30);
    const pm = [...new Set([...html.matchAll(/href=["']([^"']*pressemitteil[^"']*)["']/gi)].map((m) => m[1]))].slice(0, 15);
    const around = (html.match(/.{0,300}(Berchtesgaden|Pressemitteilung vom|Oberbayern S(ü|&uuml;)d).{0,300}/s) || [""])[0].replace(/\s+/g, " ");
    log(`  ${src.id}: Übersicht ohne Links (${html.length} Zeichen). Verweise: ${hints.join(" ")} | Presse-Links: ${pm.join(" ")} | Ausschnitt: ${around}`);
    throw new Error("keine Meldungen in der Übersicht gefunden");
  }
  return out;
}

// Webcams: feste Liste (foto-webcam.eu per id oder eigene Bildadresse per img/page) + automatisch gefundene
// Kameras von foto-webcam.eu aus der Region. webcamExclude sperrt gleichnamige Kameras anderswo (z. B. Ramsau am Dachstein).
async function findWebcams() {
  const re = new RegExp(cfg.webcamSearch || "berchtesgaden", "i");
  const exclude = new Set(cfg.webcamExclude || []);
  const fw = (id) => ({ img: `https://www.foto-webcam.eu/webcam/${id}/current/1200.jpg`, page: `https://www.foto-webcam.eu/webcam/${id}/` });
  const cams = new Map((cfg.webcams || []).map((c) => [c.id || c.img, c.img ? { name: c.name, img: c.img, page: c.page || c.img, credit: c.credit || "" } : { name: c.name, ...fw(c.id), credit: "foto-webcam.eu" }]));
  try {
    const html = await get("https://www.foto-webcam.eu/", 15000);
    for (const [, id, label] of html.matchAll(/href=["'](?:https?:\/\/www\.foto-webcam\.eu)?\/webcam\/([a-z0-9-]+)\/["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
      const name = strip(label).slice(0, 60) || id;
      if (!cams.has(id) && !exclude.has(id) && (re.test(id) || re.test(name))) cams.set(id, { name, ...fw(id), credit: "foto-webcam.eu" });
    }
  } catch (e) { log("foto-webcam.eu nicht erreichbar:", e.message); }
  return [...cams.values()].filter((c) => /^https:\/\//.test(c.img)).slice(0, 40);
}

// presseportal.de: Übersichtsseite einer Dienststelle (der RSS-Feed ist per robots.txt gesperrt)
async function fetchPresseportal(src) {
  const html = await get(src.url);
  const found = [...html.matchAll(/<a[^>]+href=["']([^"']*\/blaulicht\/pm\/\d+\/\d+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi)]
    .map((m) => ({ url: new URL(decode(m[1]), src.url).href, label: strip(m[2]) }));
  const uniq = [...new Map(found.map((f) => [f.url, f])).values()];
  if (!uniq.length) throw new Error("keine Meldungen in der Übersicht gefunden");
  const out = [];
  for (const f of uniq.filter((f) => PLACES.test(f.label)).slice(0, 15)) {
    try {
      const p = await readPage(f.url);
      if (p.title && PLACES.test(p.title + " " + p.text.slice(0, 1500))) out.push(item(src, { title: p.title, text: p.text, url: f.url, date: p.date, dateOnly: p.dateOnly, police: true }));
    } catch (e) { log(`  ${src.id}: ${f.url} → ${e.message}`); }
    await sleep(300);
  }
  return out;
}

// Mehrere mögliche Adressen (urls): die erste, die antwortet, gewinnt
async function getFirst(src) {
  let last;
  for (const url of src.urls || [src.url]) {
    try { const body = await get(url); src.url = url; return body; } catch (e) { last = e; log(`  ${src.id}: ${url} → ${e.message}`); }
  }
  throw last || new Error("keine Adresse");
}

// Regionalzeitungen: Artikel-Detailseite nur nach dem frei sichtbaren Teil lesen (Überschrift, Anreißer,
// Titelbild aus den Meta-Angaben, frei lesbarer Text). Eine Bezahlschranke wird nicht umgangen.
async function addMeta(src, i) {
  try {
    const p = await readPage(i.url);
    const free = [p.description, p.text].filter(Boolean).join(" ").slice(0, 3000);
    if (free.length > (i.text || "").length) i.text = free;
    if (!i.media && p.image) i.media = p.image;
    if (p.date && !i.date) i.date = p.date;
  } catch (e) { log(`  ${src.id}: ${i.url} → ${e.message}`); }
}

// Webseite ohne Feed: Artikel-Links der Übersicht, deren Linktext einen der Orte nennt (danach die neuesten übrigen)
async function fetchHtmlList(src) {
  const re = src.linkPattern ? new RegExp(src.linkPattern) : /\/[^"'#?]*(\d{5,}|\.html?)(?:$|[?#])/;
  const found = [];
  let last;
  for (const listUrl of src.urls || [src.url]) { // alle Übersichtsseiten zusammen auswerten
    let html;
    try { html = await get(listUrl); } catch (e) { last = e; log(`  ${src.id}: ${listUrl} → ${e.message}`); continue; }
    const host = new URL(listUrl).hostname;
    const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi)]
      .map((m) => { try { return { url: new URL(decode(m[1]), listUrl).href, label: strip(m[2]) }; } catch { return null; } })
      .filter((f) => f && new URL(f.url).hostname === host && re.test(new URL(f.url).pathname) && f.label.length >= 20);
    log(`  ${src.id}: ${links.length} Artikel-Links auf ${listUrl}`);
    found.push(...links);
  }
  if (!found.length && last) throw last;
  const uniq = [...new Map(found.map((f) => [f.url, f])).values()];
  if (!uniq.length) throw new Error("keine Artikel-Links gefunden");
  const pick = [...uniq.filter((f) => PLACES.test(f.label)), ...uniq.filter((f) => !PLACES.test(f.label)).slice(0, 10)].slice(0, 20);
  const out = [];
  for (const f of pick) {
    const fresh = !cache.pages[f.url];
    const i = item(src, { title: f.label.slice(0, 200), url: f.url, text: "", date: null });
    await addMeta(src, i);
    const p = cache.pages[f.url];
    if (p?.title && p.title.length >= 15) i.title = p.title;
    if (p?.date) { i.date = p.date; i.dateOnly = p.dateOnly; }
    i.id = hash(i.url);
    if (PLACES.test(i.title + " " + i.text.slice(0, 1500))) out.push(i);
    if (fresh) await sleep(400);
  }
  return out;
}

const fetchers = {
  presseportal: fetchPresseportal,
  html: fetchHtmlList,
  rss: async (s) => {
    const list = parseRss(await getFirst(s), s);
    // Detailseiten zuerst lesen: Polizei-Überschriften nennen den Ort oft nicht, erst der Text („… Polizeiinspektion Berchtesgaden …“)
    if (s.readDetails) for (const i of list) {
      try { const p = await readPage(i.url); if (p.text.length > (i.text || "").length) i.text = p.text; } catch (e) { log(`  ${s.id}: ${i.url} → ${e.message}`); }
    }
    const keep = s.placesOnly ? list.filter((i) => PLACES.test(i.title + " " + i.text)) : list;
    if (s.readMeta) for (const i of keep.slice(0, 15)) { const fresh = !cache.pages[i.url]; await addMeta(s, i); if (fresh) await sleep(300); }
    if (s.placesOnly && s.tab === "bgl") log(`  ${s.id}: ${list.length} Meldungen im Feed, ${keep.length} aus den fünf Gemeinden`);
    if (s.tab === "polizei") log(`  ${s.id}: ${list.length} Meldungen im Feed, ${keep.length} aus dem Raum Berchtesgaden`);
    return keep;
  },
  polizei: fetchPolizei,
  wikipedia: fetchWikipedia,
  gdelt: fetchGdelt,
  lra: (s) => fetchListAndDetails(s, /href=["']([^"']*\/aktuelles1\/details\/news\/[^"'#?]+)["']/gi, 10),
  nationalpark: (s) => fetchListAndDetails(s, /href=["']([^"']*pressemitteilung\.htm\?PMNr=[^"']+)["']/gi, 8),
  dwd: fetchDwd,
};

const status = [];
const all = [];
await Promise.all(cfg.sources.map(async (s) => {
  const t = Date.now();
  try {
    const items = await fetchers[s.type](s);
    all.push(...items);
    status.push({ id: s.id, name: s.name, tab: s.tab, ok: true, count: items.length, ms: Date.now() - t });
  } catch (e) {
    // Fällt eine Quelle aus, läuft der Rest einfach weiter
    status.push({ id: s.id, name: s.name, tab: s.tab, ok: false, error: String(e.cause?.code || e.message).slice(0, 120), ms: Date.now() - t });
  }
}));
status.sort((a, b) => cfg.sources.findIndex((s) => s.id === a.id) - cfg.sources.findIndex((s) => s.id === b.id));
for (const s of status) log(`${s.ok ? "✓" : "✗"} ${s.id.padEnd(13)} ${s.ok ? s.count + " Einträge" : s.error} (${s.ms} ms)`);

// gleiche Adresse nur einmal, erstes Auftauchen merken
const items = [];
const seenIds = new Set();
for (const i of all) {
  if (seenIds.has(i.id)) continue;
  seenIds.add(i.id);
  cache.firstSeen[i.id] ||= NOW;
  i.date ||= new Date(cache.firstSeen[i.id]).toISOString();
  items.push(i);
}
const ageH = (i) => (NOW - Date.parse(i.date)) / HOUR;
const PAYWALL = new RegExp(cfg.paywallPattern || "(^|[/\\-_.])(plus|premium|abo|paid|paywall|subscriber)([/\\-_.]|$)", "i");
// Bezahl-Artikel werden nicht ausgefiltert: von ihnen nutzen wir nur die frei sichtbaren Fakten (Überschrift, Anreißer)
// und schreiben daraus zusammen mit frei zugänglichen Quellen einen eigenen Bericht. Nichts hinter der Schranke wird abgerufen.
const PAID_TITLE = /\b(plus|premium|abo)\b\s*[:|]|\+\s*$|^\s*\+|BILDplus|SPIEGEL\+|F\+|Z\+|SZ Plus|WELTplus/i;
for (const i of items) {
  if (PAYWALL.test(pathOf(i.url)) || PAID_TITLE.test(i.title)) i.paid = true;
  i.title = i.title.replace(/^\s*(SPIEGEL\+|Z\+|F\+|SZ Plus|WELTplus|BILDplus)\s*[:|–-]?\s*/i, "").replace(/\s*\+\s*$/, "");
}
// Schlagzeilen = Schlagzeilen + Weltnachrichten in einem Reiter (18 Std.); GDELT nur, wenn andere Quellen dasselbe melden
const welt = items.filter((i) => (i.tab === "top" || i.tab === "welt") && ageH(i) < 18 && ageH(i) > -2);
const top = welt;
// Bayern: eigene Rubrik auf der Startseite (2 Tage)
const bay = items.filter((i) => i.tab === "bayern" && ageH(i) < 48 && ageH(i) > -2);
const bgl = items.filter((i) => i.tab === "bgl" && !i.warning && ageH(i) < 24 * 21 && ageH(i) > -2);
// Polizei-Reiter: amtliche Meldungen plus Berichte der Regionalmedien über Unfälle, Straftaten,
// Ordnungswidrigkeiten und besondere Lagen (Einsätze von Feuerwehr, Bergwacht, Rettung) in den fünf Gemeinden
const POLICE_RE = new RegExp(cfg.policeKeywords || "Polizei|Unfall|unfall|Einbruch|Diebstahl|gestohlen|Betrug|Betrüger|Brand\\b|Feuer\\b|Feuerwehr|Bergwacht|Bergrettung|Rettungseinsatz|Großeinsatz|Hubschrauber|vermisst|Vermisste|Festnahme|festgenommen|Körperverletzung|Schlägerei|Trunkenheit|betrunken|alkoholisiert|Drogen|Fahrerflucht|Unfallflucht|Sachbeschädigung|Ermittlung|ermittelt|Täter|Straftat|Strafanzeige|angezeigt|Ordnungswidrigkeit|Bußgeld|Blitzer|Geschwindigkeitskontrolle|Verkehrskontrolle|Lawine|abgestürzt|Absturz|verletzt|tödlich|Leiche|Bombe|Evakuierung|Sperrung|gesperrt", "");
const POLICE_SKIP = new RegExp(cfg.policeSkip || "Versammlung|Ehrung|geehrt|Jubiläum|Übung|Spende|Neujahrsempfang|Fest\\b|Ausbildung|Nachwuchs|Kinderfeuerwehr|Jugendfeuerwehr", "i");
const policeLike = (i) => i.tab === "bgl" && !POLICE_SKIP.test(i.title) && !i.warning && !i.viaGnews && PLACES.test(i.title + " " + (i.text || "").slice(0, 1500)) && POLICE_RE.test(i.title + " " + (i.text || "").slice(0, 600));
for (const i of items.filter((i) => i.tab === "polizei" || policeLike(i))) {
  const { tok, image, ...rest } = i; // keine Zeitungsfotos, nur freie Bilder (Wikimedia)
  cache.police[i.id] = { ...rest, tab: "polizei", ...(i.tab === "polizei" ? {} : { viaMedia: true }) };
}
log(`Polizei-Reiter: ${items.filter((i) => i.tab === "polizei").length} amtliche Meldungen, ${items.filter(policeLike).length} passende Regionalberichte in diesem Lauf, ${Object.keys(cache.police).length} im 30-Tage-Speicher`);
for (const [k, v] of Object.entries(cache.police)) if (NOW - Date.parse(v.date) > 30 * 24 * HOUR) delete cache.police[k];
const pol = Object.values(cache.police).filter((i) => ageH(i) < 24 * 30 && ageH(i) > -2);

// ---------------------------------------------------------------- Gleiche Ereignisse finden
const STOP = new Set("the and for with from that this was were has have had will are after over into about amid says said than their they its his her not but more new who what when where how why der die das und mit von für auf den dem des ein eine einer eines ist sind wird werden wurde nach bei aus zum zur über unter auch sich nicht noch wie vor als bis gegen seit beim im in am an zu um es sie er".split(" "));
const tokens = (s) => new Set(s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ß ]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.slice(0, 6)));
const jaccard = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };

function pregroup(list) {
  const groups = [];
  for (const i of list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
    i.tok = tokens(i.title);
    const g = groups.find((g) => g.items.some((j) => jaccard(i.tok, j.tok) >= 0.4));
    if (g) g.items.push(i); else groups.push({ items: [i] });
  }
  return groups;
}

// Unabhängige Quellen = verschiedene Herausgeber (Domains). Wikipedia zählt über die dort zitierten Medien.
function independent(list) {
  const d = new Set();
  for (const i of list) {
    if (i.src === "wikipedia") i.cites.forEach((c) => d.add(c.domain.replace(/^(www|edition|amp|m)\./, "")));
    else d.add(i.domain.replace(/^(edition|amp|m)\./, "").replace(/^bbc\.com$/, "bbc.co.uk"));
  }
  return d.size;
}

const schema = (props, required = Object.keys(props)) => ({ type: "object", properties: props, required, additionalProperties: false });
function addUsage(u) {
  const m = new Date(NOW).toISOString().slice(0, 7);
  const e = (cache.usage[m] ||= { calls: 0, input: 0, output: 0 });
  e.calls++; e.input += u?.input_tokens || 0; e.output += u?.output_tokens || 0;
}
async function ask(system, user, outSchema, maxTokens = 3000) {
  if (!client) throw new Error("KI nicht verfügbar");
  const res = await client.messages.create({
    model: MODEL, max_tokens: maxTokens, system,
    output_config: { effort: "low", format: { type: "json_schema", schema: outSchema } },
    messages: [{ role: "user", content: user }],
  });
  addUsage(res.usage);
  generated++;
  if (res.stop_reason === "refusal") throw new Error("Anfrage von der KI abgelehnt");
  if (res.stop_reason === "max_tokens") throw new Error("Antwort zu lang abgebrochen");
  const txt = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(txt);
}

const WORLD_RUBRIC = "Menschenleben, Zahl der Betroffenen, internationale Politik, Sicherheit und Wirtschaft zählen viel; Sport, Unterhaltung, Prominente und Regionales wenig.";
async function clusterWorld(groups, pool = welt, key = "cluster", focus = "weltweit bedeutendsten", rubric = WORLD_RUBRIC) {
  cache[key] ||= { at: 0, events: [] };
  const state = cache[key];
  const byId = new Map(pool.map((i) => [i.id, i]));
  const known = new Set(state.events.flatMap((e) => e.ids));
  const fresh = pool.filter((i) => !known.has(i.id)).length;
  const due = client && groups.length > 1 && (NOW - state.at >= CLUSTER_EVERY || !state.events.length) && fresh > 0;
  if (due) {
    const cand = groups.map((g, k) => ({ g, k, score: independent(g.items) * 2 - ageH(g.items[0]) / 6 })).sort((a, b) => b.score - a.score).slice(0, 140);
    const lines = cand.map(({ g, k }) => `g${k} | ${[...new Set(g.items.map((i) => i.publisher))].slice(0, 3).join(", ")} | ${g.items[0].title.slice(0, 150)}`).join("\n");
    try {
      const r = await ask(
        "Du ordnest Nachrichtenmeldungen. Jede Zeile ist eine Gruppe: Kennung | Quellen | Überschrift (Deutsch oder Englisch). " +
        "Fasse Gruppen zusammen, die dasselbe konkrete Ereignis betreffen (auch über Sprachen hinweg). " +
        `Wähle dann die bis zu 20 ${focus} Ereignisse aus und bewerte ihre Tragweite mit importance von 1 (gering) bis 10 (sehr groß): ` +
        `${rubric} Nutze nur die Zeilen, erfinde nichts.`,
        lines,
        schema({ events: { type: "array", items: schema({ groups: { type: "array", items: { type: "string" } }, importance: { type: "integer" } }) } }),
        4000,
      );
      const events = [];
      for (const e of r.events || []) {
        const ids = e.groups.map((x) => groups[Number(String(x).replace(/\D/g, ""))]).filter(Boolean).flatMap((g) => g.items.map((i) => i.id));
        if (ids.length) events.push({ ids: [...new Set(ids)], importance: Math.max(1, Math.min(10, e.importance | 0)) });
      }
      if (events.length) { cache[key] = { at: NOW, events }; log(`KI-Zusammenfassung (${key}): ${events.length} Ereignisse aus ${cand.length} Gruppen`); }
    } catch (e) { log("Ereignis-Zusammenfassung fehlgeschlagen, nutze letzten Stand:", e.message); }
  }
  // Ereignisse aus gespeichertem Stand + neue Meldungen anhängen
  const used = new Set();
  const events = [];
  for (const e of cache[key].events) {
    const its = e.ids.map((id) => byId.get(id)).filter(Boolean).filter((i) => !used.has(i.id));
    if (!its.length) continue;
    its.forEach((i) => used.add(i.id));
    events.push({ items: its, importance: e.importance });
  }
  for (const g of groups) {
    const rest = g.items.filter((i) => !used.has(i.id));
    if (!rest.length) continue;
    const host = events.find((e) => e.items.some((j) => g.items.includes(j)) || rest.some((i) => e.items.some((j) => jaccard(i.tok, j.tok) >= 0.35)));
    rest.forEach((i) => used.add(i.id));
    if (host) host.items.push(...rest); else events.push({ items: rest, importance: client && cache[key].events.length ? 2 : 3 });
  }
  return events;
}

const score = (e, perHour) => {
  const newest = Math.min(...e.items.map(ageH));
  return e.importance + 2.5 * Math.log2(1 + independent(e.items)) - newest * perHour;
};

const BGL_RUBRIC = "Es geht nur um die Gemeinden Berchtesgaden, Ramsau bei Berchtesgaden, Marktschellenberg, Bischofswiesen und Schönau am Königssee: Unglücke, Gemeindepolitik, Verkehr, Bauprojekte, Wirtschaft und Tourismus vor Ort zählen viel; Mitteilungen von Landratsamt und Nationalpark, die die Region betreffen, mittel; Termine, Vereinsnachrichten und Meldungen, die die fünf Orte nur am Rande nennen, wenig.";
const bglEvents = await clusterWorld(pregroup(bgl), bgl, "clusterBgl", "für die fünf Gemeinden wichtigsten", BGL_RUBRIC);
const topEvents = (await clusterWorld(pregroup(top), top, "clusterTop", "aktuell wichtigsten (Welt, Deutschland, Politik, Wirtschaft, Panorama)")).filter((e) => !e.items.every((i) => i.viaGdelt) || independent(e.items) >= 3);
const topTop = topEvents.map((e) => ({ ...e, score: score(e, 0.35) })).sort((a, b) => b.score - a.score).slice(0, 20);
const bayEvents = await clusterWorld(pregroup(bay), bay, "clusterBayern", "für Menschen in Bayern wichtigsten bayerischen");
const topBay = bayEvents.map((e) => ({ ...e, score: score(e, 0.1) })).sort((a, b) => b.score - a.score).slice(0, 8);
const topBgl = bglEvents.map((e) => ({ ...e, score: score(e, 0.8 / 24) })).sort((a, b) => b.score - a.score).slice(0, cfg.bglMax || 10);
// Polizei: einfach die neuesten Meldungen
const topPol = pregroup(pol).map((g) => ({ items: g.items, importance: 4 })).sort((a, b) => Date.parse(b.items[0].date) - Date.parse(a.items[0].date)).slice(0, 12);

// ---------------------------------------------------------------- Texte schreiben
const STORY_V = 3;
const QUALITY = `\nStil: wie eine überregionale Qualitätszeitung – präzise, prägnante Überschrift (höchstens 70 Zeichen), klarer Vorspann, sachliche, gut lesbare Sätze. Nichts zuspitzen, keine Wertungen über Personen.`; // Version der Textform (2 = Vorspann + Absätze + Foto-Thema)
const CATEGORIES = ["Politik", "Konflikte", "Wirtschaft", "Unglück", "Justiz", "Gesellschaft", "Umwelt", "Wetter", "Natur", "Verkehr", "Gesundheit", "Wissenschaft", "Kultur", "Sport", "Gemeinde", "Polizei"];
const SYSTEM = `Du schreibst Berichte für ein deutschsprachiges Nachrichtenportal (Handy und Computer).
Regeln:
1. Verwende ausschließlich Fakten, die in den gelieferten Quellen stehen. Ergänze nichts aus eigenem Wissen: keine Vorgeschichte, keine Einordnung, keine Vermutungen, keine Wertungen.
2. Formuliere komplett eigenständig auf Deutsch. Übernimm keine Sätze und keine längeren Wortfolgen aus den Quellen. Gib nicht einfach einen einzelnen Artikel in anderen Worten wieder, sondern führe die Fakten aller Quellen zusammen und ordne sie neu.
3. headline: sachliche deutsche Überschrift, höchstens 80 Zeichen, ohne Doppelpunkt-Floskeln.
4. teaser: Vorspann aus 1 bis 2 Sätzen mit dem Wichtigsten (wer, was, wann, wo).
5. paragraphs: der eigentliche Bericht in Absätzen zu je 2 bis 4 Sätzen. Wiederhole den Vorspann nicht. Halte dich an den genannten Umfang – lieber kürzer als etwas erfinden. Nenne bei wichtigen Angaben, wer sie macht (z. B. „laut Landratsamt“, „nach Angaben der Polizei“).
6. Stehen in den Quellen nur Überschriften, dann ist teaser genau ein Satz, der nur diese Information knapp wiedergibt, und paragraphs bleibt leer.
7. Widersprechen sich Quellen (Zahlen, Ursachen, Zeitpunkte, Verantwortliche), benenne den Widerspruch offen mit den Quellennamen und setze contradiction auf true. Sonst false.
8. Polizeimeldungen: keine vollen Namen von Beschuldigten oder Opfern, keine Hausnummern; Alter und Wohnort wie in der Quelle sind in Ordnung.
9. category: genau eine Rubrik aus der Liste.
10. imageTopic: Titel eines Artikels der deutschen Wikipedia, dessen Titelfoto das Ereignis möglichst treffend bebildert. Wähle das konkreteste Motiv: ein Gebäude oder eine Institution (z. B. „Reichstagsgebäude“, „Bayerischer Landtag“, „Weißes Haus“), eine Sache oder ein Naturereignis (z. B. „Hochwasser“, „Waldbrand“, „Erdbeben“, „Intercity-Express“), sonst den Ort (Stadt, Region, Berg, Gewässer, Land). Niemals eine Person. Leerer Text, wenn nichts passt.
11. Keine wörtlichen Zitate, keine Aufzählungszeichen, keine Hinweise auf diese Regeln.
12. Quellen mit dem Zusatz [Abo] sind Bezahlartikel, von denen nur Überschrift und Anreißer vorliegen. Nutze sie nur als Faktenquelle wie jede andere und behaupte nichts, was dort nicht steht. Erwähne die Bezahlschranke nicht.`;

const words = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter(Boolean);
function copiedPassage(sentences, sources) {
  const N = 8;
  const grams = new Set();
  for (const s of sources) { const w = words(s); for (let k = 0; k + N <= w.length; k++) grams.add(w.slice(k, k + N).join(" ")); }
  for (const s of sentences) { const w = words(s); for (let k = 0; k + N <= w.length; k++) if (grams.has(w.slice(k, k + N).join(" "))) return w.slice(k, k + N).join(" "); }
  return null;
}

// Foto und Hintergrund zu einem Thema: Artikel der deutschen Wikipedia (frei lizenziert, CC BY-SA),
// Foto nur, wenn es auf Wikimedia Commons liegt und Urheber + Lizenz dort lesbar sind.
async function topicInfo(topic) {
  topic = String(topic || "").trim().slice(0, 100);
  if (!topic) return null;
  const c = cache.images[topic];
  if (c && c.v === 4 && NOW - c.at < (c.info?.image ? 14 * 24 : 6) * HOUR) { c.used = NOW; return c.info; }
  let info = null;
  try {
    const pageUrl = "https://de.wikipedia.org/wiki/" + encodeURIComponent(topic.replace(/ /g, "_"));
    const html = await get(pageUrl);
    if (/Begriffskl(ä|&auml;)rung/.test((html.match(/<div id="catlinks"[\s\S]*?<\/div>\s*<\/div>/) || [""])[0]) || /id="bkl"/.test(html)) throw new Error("Begriffsklärung");
    const { document } = parseHTML(html);
    const title = strip(document.querySelector("#firstHeading")?.textContent || topic);
    let text = "";
    for (const p of document.querySelectorAll(".mw-parser-output p")) {
      if (p.closest("table, .infobox, .navbox, .metadata, .hatnote, figure")) continue;
      const t = strip(p.innerHTML.replace(/<sup[\s\S]*?<\/sup>/gi, "").replace(/<span class="mw-empty-elt"><\/span>/g, ""));
      if (t.length > 80) { text = t; break; }
    }
    if (text.length > 700) text = text.slice(0, 700).replace(/\s+\S*$/, "") + " …";
    const finalUrl = "https://de.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_"));
    info = { title, url: finalUrl, text, image: null };
    // Titelbild: nur echte Fotos (JPEG) von Wikimedia Commons – Flaggen, Wappen und Karten (SVG/PNG) überspringen.
    // Erst das og:image der Seite, sonst das erste größere Foto im Artikel (z. B. in der Infobox).
    const COMMONS = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+\.jpe?g)(?:[/?#]|$)/i;
    const cands = [];
    const ogTag = document.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
    if (ogTag) cands.push(ogTag.replace(/\?.*$/, ""));
    for (const img of document.querySelectorAll(".mw-parser-output img")) {
      if ((+img.getAttribute("width") || 0) < 200 || img.closest(".navbox, .metadata, .noprint")) continue;
      const set = (img.getAttribute("srcset") || "").split(",").map((x) => x.trim().split(" ")[0]).filter(Boolean);
      cands.push((set.pop() || img.getAttribute("src") || "").replace(/^\/\//, "https://").replace(/\?.*$/, ""));
      if (cands.length > 8) break;
    }
    const og = cands.find((u) => COMMONS.test(u)) || "";
    const m = og.match(COMMONS);
    log(`  Thema „${topic}“: ${og ? "Foto " + decodeURIComponent(m[1]).slice(0, 80) : "kein passendes Foto"}`);
    if (m) {
      const file = decodeURIComponent(m[1]);
      const filePage = "https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(file.replace(/ /g, "_"));
      let fh;
      try { fh = await get(filePage); } catch (err) { throw new Error(`Commons-Seite ${filePage}: ${err.message}`); }
      const { document: fd } = parseHTML(fh);
      const license = strip(fd.querySelector(".licensetpl_short")?.textContent || "");
      const licenseUrl = fd.querySelector(".licensetpl_link")?.textContent?.trim() || "";
      const authorCell = fd.querySelector("#fileinfotpl_aut")?.nextElementSibling;
      const author = strip(authorCell?.textContent || "").replace(/\s*\(talk\)|\s*\(Diskussion\)/gi, "").slice(0, 80);
      if (!license) log(`  Foto ${file}: keine Lizenzangabe lesbar`);
      if (license && /public domain|gemeinfrei|^cc|pd|gfdl/i.test(license)) {
        info.image = { src: og, page: filePage, license, licenseUrl: /^https?:\/\//.test(licenseUrl) ? licenseUrl : "", author: author || "unbekannt" };
      }
    }
  } catch (e) { log(`  Thema „${topic}“: ${e.message}`); }
  cache.images[topic] = { v: 4, at: NOW, used: NOW, info };
  return info;
}

// Titelbild der Zeitung selbst (aus dem RSS-Feed). Nur wenn in ticker-sources.json "pressImages" eingeschaltet ist.
// Das Bild wird direkt vom Server der Zeitung geladen, verlinkt auf den Originalartikel und nennt die Zeitung.
function pressImage(its) {
  const mode = cfg.pressImages;
  if (!mode || !sealing) return null; // Zeitungsfotos nur, wenn die Daten verschlüsselt gespeichert werden
  const allow = Array.isArray(mode) ? new Set(mode) : null;
  const i = its.find((i) => i.media && (!allow || allow.has(i.src)));
  return i ? { src: i.media, page: i.url, author: i.publisher, license: "Foto: " + i.publisher, licenseUrl: "", press: true } : null;
}

let generations = 0;
const usedKeys = new Set();
async function writeStory(e, tab) {
  const its = [...e.items].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 8);
  const indep = independent(e.items);
  // Amtliche Pressemitteilungen (EU, Staatsregierung): ganzen Text lesen, damit der Bericht ausführlicher wird
  for (const i of its) {
    if (srcCfg(i.src).fullText && (i.text || "").length < 800) {
      try { const p = await readPage(i.url); if (p.text.length > (i.text || "").length) i.text = p.text; } catch (err) { log(`  Volltext ${i.url}: ${err.message}`); }
    }
  }
  const headlineOnly = its.every((i) => !i.text || i.text.length < 30);
  // Ereignis-Schlüssel: bleibt gleich, solange sich die Meldungen überschneiden
  let key = Object.keys(cache.stories).find((k) => !usedKeys.has(k) && cache.stories[k].tab === tab && cache.stories[k].ids.some((id) => e.items.some((i) => i.id === id)));
  key ||= hash(tab + its.map((i) => i.id).join());
  usedKeys.add(key);
  const old = cache.stories[key];
  const factsKey = hash(e.items.map((i) => i.id).sort().join());
  const sourceTexts = its.flatMap((i) => [i.title, i.text]);
  const story = {
    id: key, tab, factsKey, ids: e.items.map((i) => i.id), indep, headlineOnly, used: NOW,
    headline: old?.headline || its.find((i) => i.lang === "de")?.title || its[0].title,
    sentences: old?.sentences || [], teaser: old?.teaser || "", paragraphs: old?.paragraphs || [], category: old?.category || "", imageTopic: old?.imageTopic || "",
    contradiction: old?.contradiction || false, ai: old?.ai || false, aiAt: old?.aiAt || 0, v: old?.v || 1,
  };
  const needs = !old?.ai || old.v !== STORY_V || (old.factsKey !== factsKey && (indep > (old.indep || 0) || NOW - old.aiAt >= REGEN_MIN_AGE));
  if (client && needs && generations < MAX_GENERATIONS) {
    generations++;
    const perSource = tab === "welt" || tab === "top" || tab === "bayern" ? 2500 : 3500;
    const material = its.reduce((n, i) => n + Math.min(perSource, (i.text || "").length), 0);
    const size = headlineOnly ? "nur Vorspann, keine Absätze" : material < 400 ? "1 kurzer Absatz" : material < 1500 ? "2 Absätze" : material < 4000 ? "3 Absätze" : "4 bis 5 Absätze";
    const src = its.map((i, k) => {
      const cites = i.cites.length ? `\nZitierte Medien: ${i.cites.map((c) => c.name).join(", ")}` : "";
      return `[${k + 1}] ${i.publisher}${i.paid ? " [Abo]" : ""} – ${fmt(i.date)}\nÜberschrift: ${i.title}${i.text && i.text !== i.title ? `\nText: ${i.text.slice(0, perSource)}` : ""}${cites}`;
    }).join("\n\n");
    const user = `Jetzt: ${fmt(NOW)} (deutsche Zeit).\nBereich: ${tab === "top" ? "Schlagzeilen aus Deutschland und der Welt" : tab === "bayern" ? "Nachrichten aus Bayern" : tab === "welt" ? "Weltnachrichten" : tab === "polizei" ? "Polizeimeldungen Raum Berchtesgaden" : "Berchtesgadener Land"}\n${headlineOnly ? "Achtung: Es liegen nur Überschriften vor.\n" : ""}Umfang: ${size}.\nZahl unabhängiger Quellen: ${indep}\nRubriken: ${CATEGORIES.join(", ")}\n\nQuellen:\n${src}`;
    const out = schema({
      headline: { type: "string" }, teaser: { type: "string" }, paragraphs: { type: "array", items: { type: "string" } },
      contradiction: { type: "boolean" }, category: { type: "string", enum: CATEGORIES }, imageTopic: { type: "string" },
    });
    const all = (r) => [r.teaser || "", ...(r.paragraphs || [])];
    try {
      const system = tab === "top" || tab === "bayern" ? SYSTEM + QUALITY : SYSTEM;
      let r = await ask(system, user, out, 4000);
      let copied = copiedPassage(all(r), sourceTexts);
      if (copied) { r = await ask(system, user + `\n\nDein letzter Entwurf enthielt die wörtlich übernommene Passage „${copied}“. Formuliere alles neu und eigenständig.`, out, 4000); copied = copiedPassage(all(r), sourceTexts); }
      const teaser = (r.teaser || "").trim();
      const paragraphs = headlineOnly ? [] : (r.paragraphs || []).map((s) => s.trim()).filter(Boolean).slice(0, 6);
      if (copied || !teaser || !r.headline) throw new Error(copied ? "Text zu nah an der Quelle" : "leere Antwort");
      Object.assign(story, {
        headline: r.headline.trim(), teaser, paragraphs, sentences: [teaser], category: r.category || "", imageTopic: (r.imageTopic || "").trim(),
        contradiction: !!r.contradiction, ai: true, aiAt: NOW, v: STORY_V,
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || /header/i.test(err.message)) { log("Schlüssel ungültig – KI für diesen Lauf abgeschaltet:", err.message); client = null; }
      log(`  Text für „${story.headline.slice(0, 50)}“ nicht erzeugt: ${err.message}`);
    }
  }
  // gespeicherte Quellenzahl = Stand des letzten KI-Texts (damit eine neue Quelle sofort einen neuen Text auslöst)
  story.indep = story.ai && story.aiAt !== NOW ? old.indep : indep;
  cache.stories[key] = story;

  const fallbackTopic = tab === "welt" || tab === "top" ? "" : tab === "bayern" ? "Bayern" : (its.map((i) => (i.title + " " + i.text).match(PLACES)?.[0]).find(Boolean) || "Berchtesgaden");
  const topic = await topicInfo(story.imageTopic || (fallbackTopic && fallbackTopic.replace(/^Sch(ö|oe)nau$/i, "Schönau am Königssee").replace(/^K(ö|oe)nigs+ee$/i, "Königssee")));

  const links = [];
  const addLink = (name, url, paid = false) => { if (url && !links.some((l) => l.url === url || l.name === name)) links.push(paid ? { name, url, paid } : { name, url }); };
  for (const i of its) {
    addLink(i.publisher, i.url, !!i.paid);
    for (const c of i.cites) addLink(c.name || c.domain, c.url);
  }
  return {
    id: key, headline: story.headline, teaser: story.teaser || story.sentences.join(" "), paragraphs: story.paragraphs.length ? story.paragraphs : (story.teaser ? [] : story.sentences.slice(1)),
    category: story.category || (tab === "polizei" ? "Polizei" : its.some((i) => i.warning) ? "Wetter" : ""),
    ai: story.ai, aiAt: story.ai ? new Date(story.aiAt).toISOString() : null,
    time: its[0].date, dateOnly: !!its[0].dateOnly, sourceCount: indep, singleSource: indep <= 1, contradiction: story.contradiction, headlineOnly,
    warning: its.some((i) => i.warning), sources: links.slice(0, 8),
    importance: e.importance || 0,
    breaking: tab === "top" && (e.importance || 0) >= 7 && Math.min(...e.items.map(ageH)) < 1.5,
    image: pressImage(its) || topic?.image || null,
    paidSources: its.filter((i) => i.paid).length,
    background: topic?.text ? { title: topic.title, url: topic.url, text: topic.text } : null,
  };
}

const stories = { top: [], bayern: [], welt: [], bgl: [], polizei: [] };
for (const e of topTop) stories.top.push(await writeStory(e, "top"));
for (const e of topBay) stories.bayern.push(await writeStory(e, "bayern"));
for (const e of topBgl) stories.bgl.push(await writeStory(e, "bgl"));
for (const e of topPol) stories.polizei.push(await writeStory(e, "polizei"));
const webcams = await findWebcams();
log(`Schlagzeilen: ${stories.top.length}, Bayern: ${stories.bayern.length}, Berchtesgaden: ${stories.bgl.length}, Polizei: ${stories.polizei.length}, Webcams: ${webcams.length}, neue KI-Texte: ${Object.values(stories).flat().filter((x) => x.aiAt && Date.parse(x.aiAt) === NOW).length}`);

// ---------------------------------------------------------------- Speichern
// Zwischenspeicher aufräumen (alles, was 3 Tage nicht mehr gebraucht wurde)
for (const [k, v] of Object.entries(cache.stories)) if (NOW - (v.used || 0) > (v.tab === "welt" || v.tab === "top" || v.tab === "bayern" ? 3 : 31) * 24 * HOUR) delete cache.stories[k];
for (const [k, v] of Object.entries(cache.pages)) if (NOW - (v.used || 0) > 14 * 24 * HOUR) delete cache.pages[k];
for (const [k, v] of Object.entries(cache.firstSeen)) if (NOW - v > 31 * 24 * HOUR) delete cache.firstSeen[k];
for (const [k, v] of Object.entries(cache.images)) if (NOW - (v.used || 0) > 14 * 24 * HOUR) delete cache.images[k];
const month = new Date(NOW).toISOString().slice(0, 7);
const u = cache.usage[month] || { calls: 0, input: 0, output: 0 };
const costUsd = +(u.input / 1e6 * 0.10 + u.output / 1e6 * 0.50).toFixed(3);

const result = {
  generated: new Date(NOW).toISOString(),
  intervalMinutes: 15,
  ai: { enabled: !!client, model: MODEL },
  sealed: sealing,
  tabs: stories,
  webcams,
  webcamLicense: cfg.webcamLicense || "",
  sources: status.map((s) => ({ ...s, license: cfg.sources.find((c) => c.id === s.id)?.license })),
  excluded: cfg.excluded,
  costThisMonth: { ...u, usd: costUsd },
};
await mkdir(dirname(OUT), { recursive: true });
await writeData(OUT, result, 1);
await writeData(CACHE, cache);
log(`KI-Kosten diesen Monat: ${u.calls} Aufrufe, ca. ${costUsd} US-Dollar`);
