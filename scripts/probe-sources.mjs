// Prüft, ob die geplanten Quellen erreichbar sind, und sammelt Auszüge aus deren
// Nutzungsbedingungen und robots.txt. Ergebnis: news/data/probe.json
import { writeFile, mkdir } from "node:fs/promises";

const UA = "Mozilla/5.0 (compatible; WatzmannPost/2.0; news ticker; +https://github.com/Xandei85/Dienstgruppe-D-Pro)";
const T = (url, kind, note = "") => ({ url, kind, note });

const targets = {
  gdelt: [T("https://api.gdeltproject.org/api/v2/doc/doc?query=sourcelang:german&mode=ArtList&format=json&maxrecords=5&timespan=2h&sort=hybridrel", "data"),
          T("https://www.gdeltproject.org/about.html", "terms")],
  bbc: [T("https://feeds.bbci.co.uk/news/world/rss.xml", "data"), T("https://www.bbc.co.uk/news/10628494", "terms"), T("https://www.bbc.co.uk/usingthebbc/terms/can-i-share-things-from-the-bbc", "terms")],
  tonline: [T("https://www.t-online.de/nachrichten/feed.rss", "data"), T("https://www.t-online.de/feed.rss", "data"),
            T("https://www.t-online.de/id_15610510/nachrichten-aus-aller-welt-rss-feeds-von-t-online-de.html", "terms"), T("https://www.t-online.de/finanzen/id_42025970/nutzungsbedingungen.html", "terms")],
  tagesschau: [T("https://www.tagesschau.de/index~rss2.xml", "data"), T("https://www.tagesschau.de/infoservices/rssfeeds", "terms"), T("https://www.tagesschau.de/impressum", "terms")],
  dw: [T("https://rss.dw.com/xml/rss-de-all", "data"), T("https://www.dw.com/de/rss-feeds/s-9832", "terms")],
  un: [T("https://news.un.org/feed/subscribe/de/news/all/rss.xml", "data"), T("https://news.un.org/feed/subscribe/en/news/all/rss.xml", "data"),
       T("https://www.un.org/en/about-us/copyright", "terms"), T("https://news.un.org/en/rss-feeds", "terms")],
  eu: [T("https://ec.europa.eu/commission/presscorner/api/rss?language=de", "data"), T("https://www.europarl.europa.eu/rss/doc/top-stories/de.xml", "data"),
       T("https://commission.europa.eu/legal-notice_en", "terms"), T("https://www.europarl.europa.eu/legal-notice/de/", "terms")],
  bundesregierung: [T("https://www.bundesregierung.de/breg-de/service/rss", "page"), T("https://www.bundesregierung.de/service/rss/breg-de/1151244/feed.xml", "data"),
                    T("https://www.bundesregierung.de/breg-de/service/impressum", "terms")],
  lra: [T("https://www.lra-bgl.de/", "page"), T("https://www.lra-bgl.de/aktuelles/", "page"), T("https://www.lra-bgl.de/impressum/", "terms")],
  gemeinden: [T("https://www.gemeinde-berchtesgaden.de/", "page"), T("https://www.koenigssee.com/", "page"), T("https://www.gemeinde-schoenau-am-koenigssee.de/", "page"),
              T("https://www.bischofswiesen.de/", "page"), T("https://www.ramsau.de/", "page"), T("https://www.marktschellenberg.de/", "page"),
              T("https://www.bad-reichenhall.de/", "page"), T("https://www.freilassing.de/", "page")],
  nationalpark: [T("https://www.nationalpark-berchtesgaden.bayern.de/", "page"), T("https://www.nationalpark-berchtesgaden.bayern.de/aktuelles/index.htm", "page"),
                 T("https://www.nationalpark-berchtesgaden.bayern.de/impressum/index.htm", "terms")],
  polizei: [T("https://www.polizei.bayern.de/aktuelles/pressemitteilungen/index.html", "page"), T("https://www.polizei.bayern.de/impressum/index.html", "terms")],
  dwd: [T("https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json", "data"), T("https://api.brightsky.dev/alerts?lat=47.6303&lon=13.0013", "data"),
        T("https://www.dwd.de/DE/service/rechtliche_hinweise/rechtliche_hinweise_node.html", "terms"), T("https://www.dwd.de/DE/service/copyright/copyright_node.html", "terms")],
  lawinen: [T("https://www.lawinenwarndienst.bayern.de/", "page"), T("https://www.lawinenwarndienst.bayern.de/impressum/", "terms"),
            T("https://static.avalanche.report/bulletins/latest/DE-BY.json", "data"), T("https://www.avalanche.report/", "page")],
};

const TERMS_RE = /(rss|feed|nutzung|nutzungsbedingung|nicht[- ]?kommerziell|non-commercial|privat|vervielf|verbreit|urheber|copyright|licen[cs]e|lizenz|reuse|weiterverwend|quellenangabe|attribution|credit|geonutzv|datenlizenz|cc[- ]by|creative commons|frei verwend|abdruck|honorarfrei)/i;

async function fetchOne(url, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const started = Date.now();
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: "follow", headers: { "User-Agent": UA, "Accept-Language": "de-DE,de;q=0.9,en;q=0.8" } });
    const body = await r.text();
    return { status: r.status, finalUrl: r.url, type: r.headers.get("content-type") || "", bytes: body.length, ms: Date.now() - started, body };
  } catch (e) {
    return { status: 0, error: String(e.cause?.code || e.message), ms: Date.now() - started, body: "" };
  } finally { clearTimeout(t); }
}
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").split(/\n+/).map((s) => s.trim()).filter(Boolean);
function feedLinks(html, base) {
  const out = new Set();
  for (const m of html.matchAll(/<(?:a|link)\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,120}?)(?:<\/a>)?/gi)) {
    const [, href, label] = m;
    if (/rss|feed|atom|\.xml|presse|pressemitteil|aktuelles|meldungen|news|api|json|bulletin|caaml/i.test(href + " " + label)) {
      try { out.add(new URL(href, base).href + "  ←  " + label.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)); } catch {}
    }
  }
  return [...out].slice(0, 40);
}
function sample(r) {
  const b = r.body;
  if (/json/.test(r.type) || /^\s*[[{]/.test(b)) { try { const j = JSON.parse(b.replace(/^[^({[]*\(|\);?\s*$/g, "")); return { json: JSON.stringify(j).slice(0, 700) }; } catch { return { head: b.slice(0, 500) }; } }
  if (/<(rss|feed|rdf)/i.test(b.slice(0, 2000))) {
    const items = [...b.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)];
    const first = items.slice(0, 2).map((m) => {
      const g = (n) => (m[0].match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`, "i")) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, " ").trim().slice(0, 300) || "";
      return { title: g("title"), description: g("description") || g("summary"), date: g("pubDate") || g("updated") || g("dc:date") };
    });
    return { feedItems: items.length, first };
  }
  return {};
}

const robotsCache = new Map();
async function robots(url) {
  const origin = new URL(url).origin;
  if (!robotsCache.has(origin)) {
    const r = await fetchOne(origin + "/robots.txt", 10000);
    const lines = r.status === 200 ? r.body.split("\n").map((l) => l.trim()).filter((l) => /^(user-agent|disallow|allow|crawl-delay)/i.test(l)) : [];
    robotsCache.set(origin, { status: r.status, rules: lines.slice(0, 40) });
  }
  return robotsCache.get(origin);
}

const result = { checked: new Date().toISOString(), sources: {} };
for (const [name, list] of Object.entries(targets)) {
  result.sources[name] = [];
  for (const t of list) {
    const r = await fetchOne(t.url);
    const entry = { url: t.url, kind: t.kind, status: r.status, error: r.error, finalUrl: r.finalUrl !== t.url ? r.finalUrl : undefined, type: r.type, bytes: r.bytes, ms: r.ms };
    if (t.kind === "data") Object.assign(entry, sample(r));
    if (t.kind === "page" && r.body) entry.links = feedLinks(r.body, r.finalUrl || t.url);
    if (t.kind === "terms" && r.body) entry.termsExcerpts = text(r.body).filter((l) => l.length > 30 && TERMS_RE.test(l)).slice(0, 25).map((l) => l.slice(0, 400));
    entry.robots = await robots(t.url);
    result.sources[name].push(entry);
    await new Promise((res) => setTimeout(res, 400));
  }
}
await mkdir("news/data", { recursive: true });
await writeFile("news/data/probe.json", JSON.stringify(result, null, 1));
for (const [n, l] of Object.entries(result.sources)) console.log(n.padEnd(16), l.map((e) => `${e.status}${e.feedItems != null ? `(${e.feedItems})` : ""}`).join(" "));
