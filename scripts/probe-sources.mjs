// Prüft, ob die geplanten Quellen erreichbar sind, und sammelt Auszüge aus deren
// Nutzungsbedingungen und robots.txt. Ergebnis: news/data/probe.json
import { writeFile, mkdir } from "node:fs/promises";

const UA = "Mozilla/5.0 (compatible; WatzmannPost/2.0; news ticker; +https://github.com/Xandei85/Dienstgruppe-D-Pro)";
const T = (url, kind, note = "") => ({ url, kind, note });

const ROUND = process.env.PROBE_ROUND || "4";
const targets2 = {
  gdelt: [T("https://api.gdeltproject.org/api/v2/doc/doc?query=sourcelang:german&mode=ArtList&format=json&maxrecords=5&timespan=2h&sort=hybridrel", "data"),
          T("https://api.gdeltproject.org/api/v2/doc/doc?query=%28ukraine%29&mode=ArtList&format=json&maxrecords=5&timespan=3h", "data"),
          T("https://www.gdeltproject.org/about.html", "terms")],
  tonline: [T("https://www.t-online.de/finanzen/aktuelles/id_42025970/nutzungsbedingungen.html", "terms"), T("https://www.t-online.de/impressum", "terms")],
  bundesregierung: [T("https://www.bundesregierung.de/breg-de/service/rss-feeds", "page"), T("https://www.bundesregierung.de/breg-de/impressum", "terms"),
                    T("https://www.bundesregierung.de/breg-de/service/datenschutzerklaerung/nutzungsbedingungen", "terms")],
  un: [T("https://news.un.org/feed/subscribe/de/news/all/rss.xml", "data")],
  lra: [T("https://www.lra-bgl.de/t/presse/pressemitteilungen/", "page"), T("https://www.lra-bgl.de/aktuelles1/", "page"),
        T("https://www.lra-bgl.de/aktuelles1/?type=9818", "data"), T("https://www.lra-bgl.de/rss.xml", "data"), T("https://www.lra-bgl.de/t/impressum/", "terms")],
  ramsau: [T("https://www.ramsau.de/?format=feed&type=rss", "data"), T("https://www.ramsau.de/impressum.html", "terms")],
  freilassing: [T("https://www.freilassing.de/feed/", "data"), T("https://www.freilassing.de/pressemitteilungen/", "page"), T("https://www.freilassing.de/impressum/", "terms")],
  badreichenhall: [T("https://www.bad-reichenhall.de/presse", "page"), T("https://www.bad-reichenhall.de/impressum", "terms")],
  bischofswiesen: [T("https://www.gemeinde-bischofswiesen.de/", "page")],
  berchtesgaden: [T("https://www.markt-berchtesgaden.de/", "page"), T("https://www.berchtesgaden.de/", "page")],
  schoenau: [T("https://www.gemeinde-schoenau.de/", "page"), T("https://www.schoenau-koenigssee.de/", "page")],
  marktschellenberg: [T("https://www.marktschellenberg.de/startseite", "page")],
  nationalpark: [T("https://www.nationalpark-berchtesgaden.bayern.de/service/presse/pressemitteilungen/index.htm", "page"),
                 T("https://www.nationalpark-berchtesgaden.bayern.de/service/impressum/index.htm", "terms"), T("https://www.bayern.de/impressum/", "terms")],
  polizei: [T("https://www.polizei.bayern.de/suche/presse/index.html", "page"), T("https://www.polizei.bayern.de/aktuelles/pressemitteilungen/index.html", "page"),
            T("https://www.polizei.bayern.de/rss/pressemitteilungen.xml", "data"), T("https://www.polizei.bayern.de/impressum.html", "terms"), T("https://www.polizei.bayern.de/service/impressum/index.html", "terms")],
  lawinen: [T("https://lawinenwarndienst.bayern.de/feed/", "data"), T("https://lawinen-warnung.eu/bulletin/DE-BY/latest", "page"),
            T("https://static.lawinen-warnung.eu/bulletins/latest/DE-BY.json", "data"), T("https://lawinen-warnung.eu/", "page")],
};
const G = "https://api.gdeltproject.org/api/v2/doc/doc?mode=artlist&format=json&maxrecords=75&timespan=6h&sort=datedesc&query=";
const targets3 = {
  gdelt: [T(G + encodeURIComponent("sourcelang:german (regierung OR krieg OR wahl OR anschlag)"), "data"),
          T(G + encodeURIComponent("sourcelang:english (government OR war OR election OR attack)"), "data"),
          T(G + encodeURIComponent("sourcelang:german (regierung OR krieg OR wahl OR anschlag)"), "data")],
  lra: [T("https://www.lra-bgl.de/", "discover"), T("https://www.lra-bgl.de/aktuelles1/details/news/kunsteisbahn-am-koenigssee-wiedereroeffnet/", "text")],
  nationalpark: [T("https://www.nationalpark-berchtesgaden.bayern.de/", "discover"),
                 T("https://www.nationalpark-berchtesgaden.bayern.de/service/presse/pressemitteilungen/pressemitteilung.htm?PMNr=50/26", "text"),
                 T("https://www.nationalpark-berchtesgaden.bayern.de/service/presse/pressemitteilungen/index.htm", "text")],
  bundesregierung: [T("https://www.bundesregierung.de/breg-de/impressum", "text")],
  bayern: [T("https://www.bayern.de/presse/pressemitteilungen/", "page"), T("https://www.bayern.de/feed/", "data")],
  schoenau1: [T("https://www.gemeinde-schoenau.de/feed/", "data"), T("https://www.gemeinde-schoenau.de/", "discover")],
  schoenau2: [T("https://www.schoenau-koenigssee.com/aktuelles/aktuelles", "text"), T("https://www.schoenau-koenigssee.com/", "discover")],
  freilassing: [T("https://www.freilassing.de/pressemitteilungen/", "text"), T("https://www.freilassing.de/wp-json/wp/v2/posts?per_page=3", "data"), T("https://www.freilassing.de/", "discover")],
  badreichenhall: [T("https://www.bad-reichenhall.de/", "discover"), T("https://www.bad-reichenhall.de/aktuelles", "text")],
  marktschellenberg: [T("https://www.marktschellenberg.de/startseite", "discover"), T("https://www.marktschellenberg.de/startseite", "text")],
  berchtesgaden: [T("https://www.berchtesgaden.de/", "discover")],
  lawinen: [T("https://lawinenwarndienst.bayern.de/", "discover"),
            T("https://static.lawinen-warnung.eu/bulletins/latest/DE-BY_de_CAAMLv6.json", "data"),
            T("https://static.lawinen-warnung.eu/bulletins/latest/DE-BY_de.json", "data"),
            T("https://lawinen-warnung.eu/bulletin/latest?headless=1&province=DE-BY", "scripts")],
  bbc: [T("https://feeds.bbci.co.uk/news/world/rss.xml", "data"), T("https://feeds.bbci.co.uk/news/rss.xml", "data")],
  eu: [T("https://ec.europa.eu/commission/presscorner/api/rss?language=de", "data")],
  dwd: [T("https://api.brightsky.dev/alerts?warn_cell_id=809172116", "data")],
};
const targets4 = {
  lawinenjs: [T("https://lawinen-warnung.eu/assets/main-BJuEOAfc.js", "urls")],
  wikipedia: [T("https://en.wikipedia.org/w/api.php?action=parse&page=Portal:Current_events/2026_December_15&prop=text&format=json&formatversion=2", "raw"),
              T("https://de.wikipedia.org/w/api.php?action=parse&page=Wikipedia:Hauptseite/Aktuelles&prop=text&format=json&formatversion=2", "raw"),
              T("https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use", "terms")],
  lra: [T("https://www.lra-bgl.de/aktuelles1/details/news/kunsteisbahn-am-koenigssee-wiedereroeffnet/", "raw"), T("https://www.lra-bgl.de/aktuelles1/", "raw")],
  nationalpark: [T("https://www.nationalpark-berchtesgaden.bayern.de/service/presse/pressemitteilungen/pressemitteilung.htm?PMNr=50/26", "raw"),
                 T("https://www.nationalpark-berchtesgaden.bayern.de/service/presse/pressemitteilungen/index.htm", "raw")],
  freilassing: [T("https://www.freilassing.de/pressemitteilungen/", "raw"), T("https://www.freilassing.de/impressum/", "text")],
  dwd: [T("https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json", "raw")],
  lwdfeed: [T("https://lawinenwarndienst.bayern.de/feed/", "raw")],
};
const targets = ROUND === "4" ? targets4 : ROUND === "3" ? targets3 : targets2;
const MARKERS = /<h1|<time|news-text|itemprop="(?:articleBody|datePublished|headline)"|class="[^"]*(?:date|datum|teaser|news|content|artikel|article)[^"]*"|PMNr=|Böllerverbot|Berchtesgaden|Current events|<item/gi;
const LEGAL_RE = /impressum|nutzungsbeding|rechtliche|rechtshinweis|copyright|lizenz|terms/i;

const TERMS_RE = /(unrestricted|without fee|redistribut|citation|cite|pressemitteilung|rss|feed|nutzung|nutzungsbedingung|nicht[- ]?kommerziell|non-commercial|privat|vervielf|verbreit|urheber|copyright|licen[cs]e|lizenz|reuse|weiterverwend|quellenangabe|attribution|credit|geonutzv|datenlizenz|cc[- ]by|creative commons|frei verwend|abdruck|honorarfrei)/i;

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
    const r = await fetchOne(t.url, t.url.includes("gdelt") ? 45000 : 20000);
    const entry = { url: t.url, kind: t.kind, status: r.status, error: r.error, finalUrl: r.finalUrl !== t.url ? r.finalUrl : undefined, type: r.type, bytes: r.bytes, ms: r.ms };
    if (t.kind === "data") Object.assign(entry, sample(r));
    if (t.kind === "page" && r.body) entry.links = feedLinks(r.body, r.finalUrl || t.url);
    if (t.kind === "text" && r.body) entry.text = text(r.body).filter((l) => l.length > 25).slice(0, 80).map((l) => l.slice(0, 400));
    if (t.kind === "urls" && r.body) entry.urls = [...new Set([...r.body.matchAll(/["'`]((?:https?:)?\/\/[^"'`\s]{6,160}|\/[a-z0-9_\-\/]*(?:bulletin|caaml|json)[^"'`\s]{0,100})["'`]/gi)].map((m) => m[1]))].filter((u) => /bulletin|json|caaml|static|api/i.test(u)).slice(0, 60);
    if (t.kind === "raw" && r.body) {
      const b = r.body; const snips = []; let last = -2000;
      for (const m of b.matchAll(MARKERS)) { if (m.index - last < 1500) continue; last = m.index; snips.push(b.slice(Math.max(0, m.index - 200), m.index + 1300)); if (snips.length >= 6) break; }
      entry.snips = snips.length ? snips : [b.slice(0, 2500)];
    }
    if (t.kind === "scripts" && r.body) entry.scripts = [...r.body.matchAll(/(?:src|href)=["']([^"']+\.(?:js|json)[^"']*)["']/g)].map((m) => m[1]).slice(0, 20);
    if (t.kind === "discover" && r.body) {
      const legal = [...new Set([...r.body.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)].filter((m) => LEGAL_RE.test(m[1] + m[2])).map((m) => { try { return new URL(m[1], r.finalUrl || t.url).href; } catch { return null; } }).filter(Boolean))].slice(0, 3);
      entry.links = feedLinks(r.body, r.finalUrl || t.url);
      entry.legal = [];
      for (const u of legal) { const lr = await fetchOne(u); entry.legal.push({ url: u, status: lr.status, excerpts: lr.body ? text(lr.body).filter((l) => l.length > 30 && TERMS_RE.test(l)).slice(0, 25).map((l) => l.slice(0, 700)) : [] }); }
    }
    if (t.kind === "terms" && r.body) entry.termsExcerpts = text(r.body).filter((l) => l.length > 30 && TERMS_RE.test(l)).slice(0, 40).map((l) => l.slice(0, 900));
    entry.robots = await robots(t.url);
    result.sources[name].push(entry);
    await new Promise((res) => setTimeout(res, 400));
  }
}
await mkdir("news/data", { recursive: true });
await writeFile(`news/data/probe${ROUND === "1" ? "" : ROUND}.json`, JSON.stringify(result, null, 1));
for (const [n, l] of Object.entries(result.sources)) console.log(n.padEnd(16), l.map((e) => `${e.status}${e.feedItems != null ? `(${e.feedItems})` : ""}`).join(" "));
