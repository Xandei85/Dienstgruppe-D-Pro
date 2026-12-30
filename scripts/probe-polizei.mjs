const UA = "WatzmannTicker/1.0 (privater Nachrichtenticker; +https://github.com/Xandei85/Dienstgruppe-D-Pro)";
const g = async (u) => { try { const r = await fetch(u, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(15000) }); const t = await r.text(); return [r.status, r.url, t]; } catch (e) { return [0, u, String(e.cause?.code || e.message)]; } };
const robots = ["polizei.bayern.de","www.polizei.bayern.de","www.bgland24.de","news.google.com","www.berchtesgadener-anzeiger.de","www.pnp.de","www.br.de","www.presseportal.de","www.chiemgau24.de","www.rosenheim24.de","bergwacht-bayern.org","www.bergwacht-bayern.org","www.merkur.de","www.innsalzach24.de","www.suedostbayern.de","www.salzburg24.at","www.sn.at","www.reichenhaller-tagblatt.de","www.freilassinger-anzeiger.de","www.bayerische-staatszeitung.de"];
for (const h of robots) { const [s,,t] = await g(`https://${h}/robots.txt`); console.log(`\n===== ROBOTS ${h} ${s}\n` + t.slice(0, 1500)); }
const urls = [
 "https://www.polizei.bayern.de/rss/polizeiprasidium-oberbayern-sud.xml",
 "https://www.polizei.bayern.de/rss/",
 "https://www.polizei.bayern.de/rss/index.html",
 "https://www.polizei.bayern.de/aktuelles/pressemitteilungen/index.html",
 "https://www.polizei.bayern.de/wir-ueber-uns/organisation/polizeipraesidien/oberbayern-sued/index.html",
 "https://www.bgland24.de/bgland/polizei/",
 "https://www.bgland24.de/polizei/",
 "https://news.google.com/rss/search?q=Polizei+Berchtesgaden+when:14d&hl=de&gl=DE&ceid=DE:de",
];
for (const u of urls) { const [s, fin, t] = await g(u); console.log(`\n===== GET ${u} -> ${s} ${fin} len=${t.length}`); 
  if (/rss|xml/.test(u)) console.log(t.slice(0, 6000)); else {
   const links = [...new Set([...t.matchAll(/(?:href|src|data-[a-z-]+)=["']([^"']{4,200})["']/gi)].map(m=>m[1]))].filter(x=>/press|rss|json|api|such|filter|polizei|\.js/i.test(x)).slice(0,80);
   console.log(links.join("\n")); console.log((t.match(/.{0,400}(Berchtesgaden|Oberbayern S).{0,400}/s)||[""])[0].replace(/\s+/g," ").slice(0,1200)); } }
