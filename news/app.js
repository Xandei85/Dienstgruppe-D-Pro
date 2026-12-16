// Watzmann-Ticker – zeigt sofort den zuletzt gespeicherten Stand und lädt im Hintergrund nach.
// Die Daten (data/ticker.json) erzeugt der Server alle 15 Minuten; hier läuft keine KI und kein Schlüssel.
"use strict";

const DATA_URL = "data/ticker.json";
const STORE = "ticker-v2";
const TABS = ["welt", "bgl", "polizei", "webcams"];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");

let data = null;
let tab = "welt";
let loading = false;
let lastError = "";

const TITLES = {
  welt: ["Welt", "Die wichtigsten Ereignisse – zusammengefasst aus mehreren Quellen"],
  bgl: ["Berchtesgadener Land", "Meldungen aus Ort und Landkreis"],
  polizei: ["Polizeimeldungen", "Berchtesgaden · Schönau a. Königssee · Ramsau · Marktschellenberg · Bischofswiesen"],
  webcams: ["Webcams & Bergwetter", "Live-Bilder aus der Region, alle 10 Minuten neu"],
};
const EMPTY = {
  welt: "Gerade keine Meldungen verfügbar.",
  bgl: "Aktuell keine Meldungen aus dem Berchtesgadener Land. Es wird nichts erfunden – sobald eine Quelle etwas meldet, steht es hier.",
  polizei: "Aktuell keine Polizeimeldungen aus Berchtesgaden, Schönau a. Königssee, Ramsau, Marktschellenberg oder Bischofswiesen. Das ist eine gute Nachricht.",
};
// Farben für Platzhalter-Bilder je Rubrik
const COLORS = {
  Politik: ["#30415f", "#151d2c"], Konflikte: ["#5b2a2a", "#241010"], Wirtschaft: ["#1f4d4a", "#0d2221"], "Unglück": ["#5a3a1c", "#24160a"],
  Justiz: ["#3d3355", "#181325"], Gesellschaft: ["#4a3b5e", "#1e1728"], Umwelt: ["#2d5a35", "#102615"], Wetter: ["#2b5c86", "#0f2537"],
  Natur: ["#3d6b3a", "#142a13"], Verkehr: ["#5b5226", "#24200c"], Gesundheit: ["#26605f", "#0c2626"], Wissenschaft: ["#2f4a78", "#111d33"],
  Kultur: ["#6b2f4f", "#2a1120"], Sport: ["#2f6b4b", "#10291c"], Gemeinde: ["#3b5a6b", "#14232b"], Polizei: ["#1d3f8f", "#0b1a40"],
};
const MOUNTAIN = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 26 L11 11 L15 16 L21 5 L30 26 Z"/></svg>`;

// ---------------------------------------------------------------- Hilfen
function timeLabel(iso, dateOnly = false) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (dateOnly) { // Quelle nennt nur den Tag – keine Uhrzeit erfinden
    if (d.toDateString() === now.toDateString()) return "heute";
    if (new Date(now - 864e5).toDateString() === d.toDateString()) return "gestern";
    return d.toLocaleDateString("de-DE", { day: "numeric", month: "long" });
  }
  const min = Math.round((now - d) / 60000);
  const hhmm = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  if (d.toDateString() === now.toDateString()) return `heute, ${hhmm} Uhr`;
  if (new Date(now - 864e5).toDateString() === d.toDateString()) return `gestern, ${hhmm} Uhr`;
  return d.toLocaleDateString("de-DE", { day: "numeric", month: "short" }) + `, ${hhmm} Uhr`;
}
const teaserOf = (s) => s.teaser || (s.sentences || []).join(" ");
const paragraphsOf = (s) => (s.paragraphs?.length ? s.paragraphs : s.teaser ? [] : (s.sentences || []).slice(1).length ? [(s.sentences || []).slice(1).join(" ")] : []);
const categoryOf = (s, t) => s.category || (s.warning ? "Wetter" : t === "polizei" ? "Polizei" : t === "bgl" ? "Gemeinde" : "Nachrichten");

function pic(s, t, big = false) {
  const img = s.image && safeUrl(s.image.src);
  const badge = s.warning ? `<span class="badge">Warnung</span>` : "";
  if (img) return `<div class="pic"><img src="${esc(img)}" alt="" loading="${big ? "eager" : "lazy"}" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.remove()">${badge}</div>`;
  const [c1, c2] = COLORS[categoryOf(s, t)] || ["#3a4a63", "#1b2433"];
  return `<div class="pic ph" style="--c1:${c1};--c2:${c2}">${MOUNTAIN}<span>${esc(categoryOf(s, t))}</span>${badge}</div>`;
}
function kicker(s, t) {
  const cls = s.warning ? " warn" : t === "polizei" ? " police" : "";
  return `<div class="kicker${cls}"><span>${esc(s.warning ? "Unwetterwarnung" : categoryOf(s, t))}</span><time datetime="${esc(s.time)}">${esc(timeLabel(s.time, s.dateOnly))}</time></div>`;
}
function chips(s) {
  const c = [];
  c.push(s.singleSource ? `<span class="chip">Eine Quelle</span>` : `<span class="chip ok">${s.sourceCount} unabhängige Quellen</span>`);
  if (s.contradiction) c.push(`<span class="chip warn">Quellen widersprechen sich</span>`);
  return `<div class="meta">${c.join("")}</div>`;
}

// ---------------------------------------------------------------- Seiten
function render() {
  document.querySelectorAll(".tabs a").forEach((a) => a.setAttribute("aria-selected", a.dataset.tab === tab));
  renderTop();
  const main = $("#main");
  const [title, sub] = TITLES[tab];
  const head = `<div class="secHead"><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>`;
  if (tab === "webcams") { main.innerHTML = head + renderCams(); loadMountains(); renderFoot(); return; }
  if (!data) {
    main.innerHTML = head + `<div class="loading">${loading ? "Lade Meldungen …" : esc(lastError || "Noch keine Daten.")}</div>`;
    $("#foot").innerHTML = "";
    return;
  }
  const stories = data.tabs?.[tab] || [];
  let html = head;
  if (tab === "polizei") {
    html += `<p class="notice police">Im Notfall immer <a href="tel:110">110</a> wählen. Hier stehen nur Meldungen, die die Polizei bereits veröffentlicht hat.</p>`;
    html += stories.length ? `<div class="rows">${stories.map((s, i) => row(s, i)).join("")}</div>` : `<div class="empty">${EMPTY[tab]}</div>`;
  } else if (!stories.length) {
    html += `<div class="empty">${EMPTY[tab]}</div>`;
  } else {
    const [first, ...rest] = stories;
    html += hero(first);
    if (rest.length) html += `<div class="grid">${rest.map((s, i) => card(s, i + 1)).join("")}</div>`;
  }
  main.innerHTML = html;
  renderFoot();
}

const openAttr = (i) => `href="#${tab}/${i}" data-open="${i}"`;
function hero(s) {
  return `<a class="hero" ${openAttr(0)}>${pic(s, tab, true)}<div>${kicker(s, tab)}<h2>${esc(s.headline)}</h2><p class="teaser">${esc(teaserOf(s))}</p>${chips(s)}</div></a>`;
}
function card(s, i) {
  return `<a class="card" ${openAttr(i)}>${pic(s, tab)}${kicker(s, tab)}<h3>${esc(s.headline)}</h3><p class="teaser">${esc(teaserOf(s))}</p>${chips(s)}</a>`;
}
function row(s, i) {
  return `<a class="row" ${openAttr(i)}>${pic(s, tab)}<div>${kicker(s, tab)}<h3>${esc(s.headline)}</h3><p class="teaser">${esc(teaserOf(s))}</p></div></a>`;
}

// ---------------------------------------------------------------- Artikelansicht
function openReader(t, i) {
  const s = data?.tabs?.[t]?.[i];
  if (!s) return closeReader(false);
  const paras = paragraphsOf(s);
  const img = s.image && safeUrl(s.image.src);
  const credit = img ? `Foto: ${s.image.author && s.image.author !== "unbekannt" ? esc(s.image.author) + " · " : ""}<a href="${esc(safeUrl(s.image.licenseUrl) || safeUrl(s.image.page))}" target="_blank" rel="noopener">${esc(s.image.license)}</a> · <a href="${esc(safeUrl(s.image.page))}" target="_blank" rel="noopener">Wikimedia Commons</a>${s.background ? ` · Symbolbild: ${esc(s.background.title)}` : ""}` : "";
  const others = (data.tabs[t] || []).map((o, k) => ({ o, k })).filter(({ k }) => k !== i).slice(0, 5);
  $("#reader").innerHTML = `
    <div class="rBar">
      <button id="rBack"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>Zurück</button>
      ${navigator.share ? `<button id="rShare"><svg viewBox="0 0 24 24"><path d="M12 3v13"/><path d="M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>Teilen</button>` : ""}
    </div>
    <div class="rBody">
      ${kicker(s, t)}
      <h1 id="readerTitle">${esc(s.headline)}</h1>
      <p class="lead">${esc(teaserOf(s))}</p>
      <div class="rMeta">${s.singleSource ? `<span class="chip">Eine Quelle</span>` : `<span class="chip ok">${s.sourceCount} unabhängige Quellen</span>`}${s.ai ? `<span>Mit KI erstellt</span>` : ""}</div>
      ${img ? `<figure class="rFig">${pic(s, t, true)}<figcaption>${credit}</figcaption></figure>` : ""}
      ${s.contradiction ? `<div class="box warnBox"><h4>Achtung</h4><p>Die Quellen widersprechen sich in einzelnen Angaben. Details im Text.</p></div>` : ""}
      <div class="rText">${paras.map((p) => `<p>${esc(p)}</p>`).join("") || (s.headlineOnly ? `<p class="hint">Bisher liegt nur die Überschrift der Quelle vor. Mehr steht in der Originalmeldung.</p>` : "")}</div>
      ${s.background?.text ? `<aside class="box bg"><h4>Hintergrund: ${esc(s.background.title)}</h4><p>${esc(s.background.text)}</p><small>Aus <a href="${esc(safeUrl(s.background.url))}" target="_blank" rel="noopener">Wikipedia</a>, Lizenz <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a></small></aside>` : ""}
      <h4 class="hint" style="margin:26px 0 4px;text-transform:uppercase;letter-spacing:.08em;font-size:12px">Quellen</h4>
      <ul class="srcList">${(s.sources || []).map((l) => `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.name)} ↗</a></li>`).join("")}</ul>
      ${s.ai ? `<p class="aiNote">Dieser Bericht wurde mit KI (${esc(data.ai?.model || "Claude")}) ausschließlich aus den verlinkten Quellen formuliert. Fehler sind möglich – im Zweifel gilt die Originalquelle.</p>` : ""}
      ${others.length ? `<nav class="more"><h4>Weitere Meldungen</h4>${others.map(({ o, k }) => `<a href="#${t}/${k}">${esc(o.headline)}</a>`).join("")}</nav>` : ""}
    </div>`;
  $("#reader").hidden = false;
  $("#reader").scrollTop = 0;
  document.body.classList.add("noScroll");
  document.title = s.headline + " – Watzmann-Ticker";
  $("#rBack").onclick = () => closeReader(true);
  if ($("#rShare")) $("#rShare").onclick = () => navigator.share({ title: s.headline, text: teaserOf(s), url: location.href }).catch(() => {});
}
function closeReader(nav) {
  if ($("#reader").hidden) return;
  $("#reader").hidden = true;
  document.body.classList.remove("noScroll");
  document.title = "Watzmann-Ticker";
  if (nav) location.hash = "#" + tab;
}

// ---------------------------------------------------------------- Webcams & Bergwetter
const PEAKS = [
  { name: "Berchtesgaden", lat: 47.6303, lon: 13.0013, elev: 572 }, { name: "Königssee", lat: 47.5937, lon: 12.9866, elev: 603 },
  { name: "Jenner", lat: 47.5772, lon: 13.0225, elev: 1874 }, { name: "Kehlstein", lat: 47.6114, lon: 13.0416, elev: 1834 },
  { name: "Watzmannhaus", lat: 47.5741, lon: 12.9358, elev: 1930 }, { name: "Predigtstuhl", lat: 47.6964, lon: 12.8856, elev: 1613 },
];
const WMO = { 0: ["☀️", "klar"], 1: ["🌤", "heiter"], 2: ["⛅", "wolkig"], 3: ["☁️", "bedeckt"], 45: ["🌫", "Nebel"], 48: ["🌫", "Reifnebel"], 51: ["🌦", "Niesel"], 53: ["🌦", "Niesel"], 55: ["🌦", "Niesel"], 61: ["🌧", "Regen"], 63: ["🌧", "Regen"], 65: ["🌧", "starker Regen"], 66: ["🌧", "Eisregen"], 67: ["🌧", "Eisregen"], 71: ["🌨", "Schnee"], 73: ["🌨", "Schnee"], 75: ["❄️", "starker Schnee"], 77: ["🌨", "Graupel"], 80: ["🌦", "Schauer"], 81: ["🌦", "Schauer"], 82: ["⛈", "Starkregen"], 85: ["🌨", "Schneeschauer"], 86: ["🌨", "Schneeschauer"], 95: ["⛈", "Gewitter"], 96: ["⛈", "Gewitter"], 99: ["⛈", "Gewitter"] };
const DEFAULT_CAMS = [["Jenner Süd", "jenner-sued"], ["Jenner Ost", "jenner-ost"], ["Funtensee", "funtensee"], ["Funtenseetauern", "funtenseetauern"], ["Ramsau", "hotel-lindenhof"], ["Hochstaufen / Bad Reichenhall", "hochstaufen"]]
  .map(([name, id]) => ({ name, img: `https://www.foto-webcam.eu/webcam/${id}/current/1200.jpg`, page: `https://www.foto-webcam.eu/webcam/${id}/` }));
let mountain = null, mountainAt = 0;

const camSrc = (c) => c.img + (c.img.includes("?") ? "&" : "?") + "t=" + Math.floor(Date.now() / 600000);
function renderCams() {
  const cams = (data?.webcams?.length ? data.webcams : DEFAULT_CAMS).filter((c) => safeUrl(c.img));
  const peaks = mountain?.length ? `<div class="peaks">${mountain.map((m, k) => {
    const c = m.current, w = WMO[c.weather_code] || ["", ""], p = PEAKS[k];
    return `<div class="peak"><div class="n">${esc(p.name)} <small>${p.elev} m</small></div><div class="v">${w[0]} ${Math.round(c.temperature_2m)}°</div>
      <p>${esc(w[1])} · gefühlt ${Math.round(c.apparent_temperature)}°</p><p>Wind ${Math.round(c.wind_speed_10m)} km/h, Böen ${Math.round(c.wind_gusts_10m)}</p>
      <p>${c.snow_depth ? `Schnee ${Math.round(c.snow_depth * 100)} cm` : "kein Schnee"}${m.daily?.snowfall_sum?.[0] > 0 ? ` · +${m.daily.snowfall_sum[0]} cm neu` : ""}</p></div>`;
  }).join("")}</div>` : `<p class="hint">${mountain ? "Bergwetter gerade nicht verfügbar." : "Bergwetter wird geladen …"}</p>`;
  const first = mountain?.[0];
  const sun = first?.daily ? ` · Sonne ${first.daily.sunrise[0].slice(11, 16)}–${first.daily.sunset[0].slice(11, 16)} Uhr` : "";
  return `<div class="cams">${cams.map((c) => `<figure class="cam" data-img="${esc(c.img)}" data-name="${esc(c.name)}"><img src="${esc(camSrc(c))}" alt="Webcam ${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('broken')"><figcaption><span>${esc(c.name)}</span><span class="live">Live</span></figcaption></figure>`).join("")}</div>
    <p class="hint">Bilder von <a href="https://www.foto-webcam.eu/" target="_blank" rel="noopener">foto-webcam.eu</a>, Rechte bei den Kamerabetreibern. Tippen für Vollbild.</p>
    <div class="secHead"><h1>Bergwetter</h1><p>Aktuelle Modellwerte${esc(sun)}</p></div>${peaks}
    <p class="hint">Daten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0). Keine Gewähr – vor Touren immer den Lawinenlagebericht prüfen.</p>
    <div class="secHead"><h1>Sicherheit am Berg</h1></div>
    <div class="links"><a class="sos" href="tel:112">Notruf Bergwacht 112</a><a href="https://www.lawinenwarndienst.bayern.de/" target="_blank" rel="noopener">Lawinenlagebericht</a><a href="https://www.nationalpark-berchtesgaden.bayern.de/" target="_blank" rel="noopener">Nationalpark – Sperrungen</a><a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html?ort=Berchtesgaden" target="_blank" rel="noopener">DWD-Warnungen</a></div>`;
}
async function loadMountains() {
  if (mountain && Date.now() - mountainAt < 15 * 60e3) return;
  mountainAt = Date.now();
  const q = (k) => PEAKS.map((p) => p[k]).join(",");
  try {
    const d = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${q("lat")}&longitude=${q("lon")}&elevation=${q("elev")}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snow_depth&daily=sunrise,sunset,snowfall_sum&forecast_days=1&timezone=Europe%2FBerlin`)).json();
    mountain = Array.isArray(d) ? d : d?.current ? [d] : [];
  } catch { mountain = []; }
  if (tab === "webcams") render();
}

// ---------------------------------------------------------------- Kopf und Fuß
function renderTop() {
  $("#today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#updated").innerHTML = loading ? "wird aktualisiert …" : lastError && data ? `<span class="err">${esc(lastError)}</span>` : data?.generated ? `Stand: <b>${esc(timeLabel(data.generated))}</b>` : "";
  $("#reload").classList.toggle("busy", loading);
}
function renderFoot() {
  if (!data) { $("#foot").innerHTML = ""; return; }
  const used = (data.sources || []).filter((s) => s.tab === tab);
  const down = used.filter((s) => !s.ok);
  $("#foot").innerHTML = `
    <p><b>Mit KI erstellt:</b> Die Berichte formuliert eine KI (${esc(data.ai?.model || "Claude")}) nur aus den verlinkten, frei zugänglichen Quellen. Fehler sind möglich – im Zweifel gilt die Originalquelle. Fotos und Hintergrundtexte stammen aus Wikipedia und Wikimedia Commons (freie Lizenzen, Urheber jeweils am Bild) und sind Symbolbilder zum Ort oder Thema.</p>
    <p>Der Server prüft die Quellen alle ${esc(data.intervalMinutes || 15)} Minuten. Keine Werbung, kein Tracking.</p>
    ${down.length ? `<p class="err">Gerade nicht erreichbar: ${down.map((s) => esc(s.name)).join(", ")} – der Rest läuft weiter.</p>` : ""}
    ${used.length ? `<details><summary>Quellen und Nutzungsrechte</summary>
      <ul>${used.map((s) => `<li><b>${esc(s.name)}</b>${s.ok ? "" : " (gerade nicht erreichbar)"} – ${esc(s.license || "")}</li>`).join("")}</ul>
      ${tab === "welt" ? `<p>Texte auf Grundlage von Wikipedia stehen unter <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Daten von <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener">The GDELT Project</a>.</p>` : ""}
    </details>` : ""}`;
}

// ---------------------------------------------------------------- Laden und Navigation
async function load() {
  if (loading) return;
  loading = true; lastError = ""; renderTop();
  try {
    const r = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    data = await r.json();
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch {}
  } catch {
    lastError = navigator.onLine === false ? "Offline – gespeicherter Stand" : "Aktualisieren fehlgeschlagen – gespeicherter Stand";
  } finally { loading = false; route(); }
}

function route() {
  const [t, i] = location.hash.replace(/^#/, "").split("/");
  const nt = TABS.includes(t) ? t : (localStorage.getItem("ticker-tab") || "welt");
  const changed = nt !== tab;
  tab = TABS.includes(nt) ? nt : "welt";
  localStorage.setItem("ticker-tab", tab);
  if (i !== undefined && tab !== "webcams") { if ($("#main").children.length === 0 || changed) render(); openReader(tab, Number(i)); return; }
  closeReader(false);
  render();
  if (changed) window.scrollTo({ top: 0 });
}

// 1. sofort den letzten Stand zeigen …
try { data = JSON.parse(localStorage.getItem(STORE) || "null"); } catch {}
route();
// 2. … dann im Hintergrund aktualisieren
load();

window.addEventListener("hashchange", route);
$("#reload").addEventListener("click", () => { load(); if (tab === "webcams") { mountainAt = 0; loadMountains(); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$("#lightbox").hidden) $("#lightbox").hidden = true; else closeReader(true); } });
$("#main").addEventListener("click", (e) => {
  const cam = e.target.closest(".cam");
  if (!cam) return;
  $("#lbImg").src = cam.dataset.img.replace(/\/current\/\d+\.jpg/, "/current/1600.jpg") + "?t=" + Math.floor(Date.now() / 600000);
  $("#lbImg").onerror = () => { $("#lbImg").onerror = null; $("#lbImg").src = cam.dataset.img; };
  $("#lbCap").textContent = cam.dataset.name;
  $("#lightbox").hidden = false;
});
$("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 5 * 60e3);
setInterval(() => { renderTop(); if (tab === "webcams" && $("#reader").hidden) document.querySelectorAll(".cam img").forEach((img) => { const f = img.closest(".cam"); img.src = camSrc({ img: f.dataset.img }); }); }, 60e3);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
