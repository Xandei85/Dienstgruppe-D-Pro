// Watzmann-Ticker – persönliches Nachrichtenportal. Zeigt sofort den zuletzt gespeicherten Stand und lädt im Hintergrund nach.
// Die Daten (data/ticker.json) erzeugt der Server alle 15 Minuten; hier läuft keine KI und kein Schlüssel.
"use strict";

const DATA_URL = "data/ticker.json";
const STORE = "ticker-v2";
const TABS = ["top", "welt", "bgl", "polizei", "webcams"];
const VIEWS = ["suche", "merkliste", "einstellungen"];
const NEWS_TABS = ["top", "welt", "bgl", "polizei"];
const TAB_NAMES = { top: "Schlagzeilen", welt: "Welt", bgl: "Berchtesgaden", polizei: "Polizei", webcams: "Webcams" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");
const load$ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save$ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

let data = null;
let tab = "top";
let loading = false;
let lastError = "";
let query = "";
// Persönliche Einstellungen (nur auf diesem Gerät gespeichert)
const settings = Object.assign({ start: "top", hidden: [], ticker: true, scale: 1, newMarks: true, lage: true, voice: "" }, load$("ticker-settings", {}));
const saveSettings = () => save$("ticker-settings", settings);
// Merkliste: ganze Meldungen speichern, damit sie auch nach dem Verschwinden aus dem Ticker lesbar bleiben
let bookmarks = load$("ticker-bm", []);
// „Neu“-Markierung: was beim letzten Besuch schon da war
const seenBefore = new Set(load$("ticker-seen", []));
const firstVisit = seenBefore.size === 0;

const TITLES = {
  top: ["Schlagzeilen", "Die neuesten Nachrichten aus aller Welt – nur frei zugängliche Quellen, ohne Abo"],
  welt: ["Welt", "Die wichtigsten Ereignisse – zusammengefasst aus mehreren Quellen"],
  bgl: ["Berchtesgadener Land", "Meldungen aus Ort und Landkreis"],
  polizei: ["Polizeimeldungen", "Berchtesgaden · Schönau a. Königssee · Ramsau · Marktschellenberg · Bischofswiesen"],
  webcams: ["Webcams & Bergwetter", "Live-Bilder aus der Region, alle 10 Minuten neu"],
  suche: ["Suche", "In allen Meldungen und deiner Merkliste"],
  merkliste: ["Merkliste", "Gespeicherte Artikel – bleiben auch offline lesbar"],
  einstellungen: ["Einstellungen", "Mach den Ticker zu deinem – gespeichert nur auf diesem Gerät"],
};
const EMPTY = {
  top: "Gerade keine Schlagzeilen verfügbar. Gleich nochmal probieren.",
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
const isNew = (s) => settings.newMarks && !firstVisit && !seenBefore.has(s.id);
const isSaved = (s) => bookmarks.some((b) => b.story.id === s.id);

function pic(s, t, big = false) {
  const img = s.image && safeUrl(s.image.src);
  const badge = s.warning ? `<span class="badge">Warnung</span>` : "";
  if (img) return `<div class="pic"><img src="${esc(img)}" alt="" loading="${big ? "eager" : "lazy"}" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.remove()">${badge}</div>`;
  const [c1, c2] = COLORS[categoryOf(s, t)] || ["#3a4a63", "#1b2433"];
  return `<div class="pic ph" style="--c1:${c1};--c2:${c2}">${MOUNTAIN}<span>${esc(categoryOf(s, t))}</span>${badge}</div>`;
}
function kicker(s, t) {
  const cls = s.warning ? " warn" : t === "polizei" ? " police" : "";
  return `<div class="kicker${cls}">${isNew(s) ? `<span class="newDot">NEU</span>` : ""}<span>${esc(s.warning ? "Unwetterwarnung" : categoryOf(s, t))}</span><time datetime="${esc(s.time)}">${esc(timeLabel(s.time, s.dateOnly))}</time></div>`;
}
function bKick(s, t) {
  const lbl = s.breaking ? `<span class="lbl breaking">Eilmeldung</span>` : isNew(s) ? `<span class="lbl">Neu</span>` : `<span class="lbl">${esc(categoryOf(s, t))}</span>`;
  return `<div class="bKick">${lbl}<time datetime="${esc(s.time)}">${esc(timeLabel(s.time, s.dateOnly))}</time></div>`;
}
function chips(s) {
  const c = [];
  c.push(s.singleSource ? `<span class="chip">Eine Quelle</span>` : `<span class="chip ok">${s.sourceCount} unabhängige Quellen</span>`);
  if (s.contradiction) c.push(`<span class="chip warn">Quellen widersprechen sich</span>`);
  return `<div class="meta">${c.join("")}</div>`;
}

// ---------------------------------------------------------------- Seiten
function render() {
  document.querySelectorAll(".tabs a").forEach((a) => { a.setAttribute("aria-selected", a.dataset.tab === tab); a.hidden = settings.hidden.includes(a.dataset.tab) && a.dataset.tab !== tab; });
  document.querySelectorAll(".iconBtn[href]").forEach((a) => a.setAttribute("aria-current", a.getAttribute("href") === "#" + tab ? "page" : "false"));
  renderTop();
  renderTicker();
  const main = $("#main");
  main.className = "wrap" + (tab === "top" ? " blv" : "");
  const [title, sub] = TITLES[tab];
  // Lagebericht-Video ganz oben auf der Startseite (und bei den Schlagzeilen)
  const lage = settings.lage && window.Lage && (tab === "top" || tab === settings.start) ? `<div class="lageSlot">${Lage.cardHtml()}</div>` : "";
  const head = lage + `<div class="secHead"><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>`;
  if (tab === "webcams") { main.innerHTML = head + renderCams(); loadMountains(); renderFoot(); return; }
  if (tab === "einstellungen") { main.innerHTML = head + renderSettings(); $("#foot").innerHTML = ""; return; }
  if (tab === "merkliste") { main.innerHTML = head + renderBookmarks(); $("#foot").innerHTML = ""; return; }
  if (tab === "suche") { main.innerHTML = head + `<div class="searchBox"><input id="q" type="search" placeholder="Suchbegriff, z. B. Königssee" value="${esc(query)}" autocomplete="off" enterkeyhint="search"></div><div id="results">${renderResults()}</div>`; $("#foot").innerHTML = ""; const q = $("#q"); q.oninput = () => { query = q.value; $("#results").innerHTML = renderResults(); }; if (!matchMedia("(pointer: coarse)").matches || !query) q.focus(); return; }
  if (!data) {
    main.innerHTML = head + `<div class="loading">${loading ? "Lade Meldungen …" : esc(lastError || "Noch keine Daten.")}</div>`;
    $("#foot").innerHTML = "";
    return;
  }
  const stories = data.tabs?.[tab] || [];
  let html = head;
  if (!stories.length) html += `<div class="empty">${EMPTY[tab]}</div>`;
  else if (tab === "top") {
    const [first, ...rest] = stories;
    html += `<a class="bHero" ${openAttr(0)}>${pic(first, tab, true)}<div class="bOver">${bKick(first, tab)}<h2>${esc(first.headline)}</h2><p>${esc(teaserOf(first))}</p></div></a>`;
    const grid = rest.slice(0, 4), list = rest.slice(4);
    if (grid.length) html += `<div class="bGrid">${grid.map((s, k) => `<a class="bCard" ${openAttr(k + 1)}>${pic(s, tab)}<div class="bOver">${bKick(s, tab)}<h3>${esc(s.headline)}</h3></div></a>`).join("")}</div>`;
    if (list.length) html += `<div class="bList">${list.map((s, k) => `<a ${openAttr(k + 5)}><div>${bKick(s, tab)}<h3>${esc(s.headline)}</h3><p>${esc(teaserOf(s))}</p></div></a>`).join("")}</div>`;
  } else if (tab === "polizei") {
    html += `<p class="notice police">Im Notfall immer <a href="tel:110">110</a> wählen. Hier stehen nur Meldungen, die die Polizei bereits veröffentlicht hat.</p>`;
    html += `<div class="rows">${stories.map((s, i) => row(s, i)).join("")}</div>`;
  } else {
    const [first, ...rest] = stories;
    html += hero(first);
    if (rest.length) html += `<div class="grid">${rest.map((s, i) => card(s, i + 1)).join("")}</div>`;
  }
  if (tab === "polizei" && !stories.length) html = head + `<p class="notice police">Im Notfall immer <a href="tel:110">110</a> wählen.</p><div class="empty">${EMPTY[tab]}</div>`;
  main.innerHTML = html;
  renderFoot();
}

const openAttr = (i, t = tab) => `href="#${t}/${i}"`;
function hero(s) {
  return `<a class="hero" ${openAttr(0)}>${pic(s, tab, true)}<div>${kicker(s, tab)}<h2>${esc(s.headline)}</h2><p class="teaser">${esc(teaserOf(s))}</p>${chips(s)}</div></a>`;
}
function card(s, i) {
  return `<a class="card" ${openAttr(i)}>${pic(s, tab)}${kicker(s, tab)}<h3>${esc(s.headline)}</h3><p class="teaser">${esc(teaserOf(s))}</p>${chips(s)}</a>`;
}
function row(s, i, t = tab, href = null, extra = "") {
  return `<a class="row" href="${href || `#${t}/${i}`}">${pic(s, t)}<div>${kicker(s, t)}<h3>${extra || esc(s.headline)}</h3><p class="teaser">${esc(teaserOf(s))}</p></div></a>`;
}

// ---------------------------------------------------------------- Suche, Merkliste, Einstellungen
function hl(text, q) {
  const t = esc(text);
  if (!q) return t;
  return t.replace(new RegExp("(" + esc(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>");
}
function renderResults() {
  const q = query.trim();
  if (q.length < 2) return `<p class="hint">Mindestens zwei Buchstaben eingeben. Gesucht wird in allen Reitern und in deiner Merkliste.</p>`;
  const lc = q.toLowerCase();
  const hits = [];
  for (const t of NEWS_TABS) (data?.tabs?.[t] || []).forEach((s, i) => hits.push({ s, t, href: `#${t}/${i}` }));
  bookmarks.forEach((b, k) => { if (!hits.some((h) => h.s.id === b.story.id)) hits.push({ s: b.story, t: b.tab, href: `#merkliste/${k}` }); });
  const found = hits.filter(({ s }) => [s.headline, teaserOf(s), ...paragraphsOf(s)].join(" ").toLowerCase().includes(lc));
  if (!found.length) return `<div class="empty">Nichts gefunden zu „${esc(q)}“.</div>`;
  return `<p class="hint">${found.length} Treffer</p><div class="rows">${found.map(({ s, t, href }) => row(s, 0, t, href, `<small class="hint">${esc(TAB_NAMES[t] || "")} · </small>${hl(s.headline, q)}`)).join("")}</div>`;
}
function renderBookmarks() {
  if (!bookmarks.length) return `<div class="empty">Noch nichts gemerkt. Öffne einen Artikel und tippe oben auf „Merken“.</div>`;
  return `<div class="rows">${bookmarks.map((b, k) => row(b.story, k, b.tab, `#merkliste/${k}`)).join("")}</div>`;
}
function toggleBookmark(s, t) {
  if (isSaved(s)) bookmarks = bookmarks.filter((b) => b.story.id !== s.id);
  else bookmarks.unshift({ tab: t, story: s, savedAt: new Date().toISOString() });
  bookmarks = bookmarks.slice(0, 100);
  save$("ticker-bm", bookmarks);
  updateBmCount();
}
function updateBmCount() { const c = $("#bmCount"); c.hidden = !bookmarks.length; c.textContent = bookmarks.length; }
function renderSettings() {
  const tabOpts = TABS.map((t) => `<option value="${t}"${settings.start === t ? " selected" : ""}>${TAB_NAMES[t]}</option>`).join("");
  return `<div class="settings">
    <div class="setGroup"><h3>Start</h3><label>Beim Öffnen zeigen: <select data-set="start">${tabOpts}</select></label></div>
    <div class="setGroup"><h3>Reiter anzeigen</h3>${TABS.map((t) => `<label><input type="checkbox" data-hide="${t}"${settings.hidden.includes(t) ? "" : " checked"}> ${TAB_NAMES[t]}</label>`).join("")}</div>
    <div class="setGroup"><h3>Lagebericht</h3>
      <label><input type="checkbox" data-set="lage"${settings.lage ? " checked" : ""}> Lagebericht-Video oben auf der Startseite</label>
      ${voiceSelect()}
      <p class="hint">Zweimal am Tag (morgens und abends) fasst der Server die letzten 12 Stunden als Video-Briefing zusammen. Vorgelesen wird mit der Stimme deines Geräts.</p>
    </div>
    <div class="setGroup"><h3>Anzeige</h3>
      <label><input type="checkbox" data-set="ticker"${settings.ticker ? " checked" : ""}> Laufband mit den neuesten Schlagzeilen</label>
      <label><input type="checkbox" data-set="newMarks"${settings.newMarks ? " checked" : ""}> „Neu“ bei Meldungen seit dem letzten Besuch</label>
      <label>Schriftgröße im Artikel: <select data-set="scale">${[[0.9, "klein"], [1, "normal"], [1.15, "groß"], [1.3, "sehr groß"]].map(([v, n]) => `<option value="${v}"${+settings.scale === v ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    </div>
    <div class="setGroup"><h3>Auf dem Handy installieren</h3><p class="hint">iPhone: in Safari auf „Teilen“ → „Zum Home-Bildschirm“. Android: im Chrome-Menü „App installieren“. Dann startet der Ticker wie eine eigene App.</p></div>
    <div class="setGroup"><h3>Merkliste</h3><p class="hint">${bookmarks.length} gespeicherte Artikel.</p>${bookmarks.length ? `<button class="btn" id="bmClear">Merkliste leeren</button>` : ""}</div>
  </div>`;
}
function voiceSelect() {
  const vs = window.Lage?.voices() || [];
  if (!vs.length) return "";
  return `<label>Stimme: <select data-set="voice"><option value="">automatisch</option>${vs.map((v) => `<option value="${esc(v.name)}"${settings.voice === v.name ? " selected" : ""}>${esc(v.name)}</option>`).join("")}</select></label>
    <button class="btn" id="voiceTest" type="button">Stimme testen</button>`;
}
function bindSettings() {
  document.querySelectorAll("[data-set]").forEach((el) => el.addEventListener("change", () => {
    const k = el.dataset.set;
    settings[k] = el.type === "checkbox" ? el.checked : k === "scale" ? +el.value : el.value;
    saveSettings(); applyScale(); render(); bindSettings();
  }));
  document.querySelectorAll("[data-hide]").forEach((el) => el.addEventListener("change", () => {
    const t = el.dataset.hide;
    settings.hidden = el.checked ? settings.hidden.filter((x) => x !== t) : [...new Set([...settings.hidden, t])];
    if (settings.hidden.length >= TABS.length) settings.hidden = settings.hidden.filter((x) => x !== "top");
    saveSettings(); render(); bindSettings();
  }));
  const c = $("#bmClear");
  if (c) c.onclick = () => { bookmarks = []; save$("ticker-bm", bookmarks); updateBmCount(); render(); bindSettings(); };
  const vt = $("#voiceTest");
  if (vt) vt.onclick = () => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance("Guten Morgen. Hier ist Ihr Lagebericht für die letzten zwölf Stunden.");
    u.lang = "de-DE"; u.rate = 1.02; u.pitch = 0.95;
    const v = (window.Lage?.voices() || []).find((x) => x.name === settings.voice); if (v) u.voice = v;
    speechSynthesis.speak(u);
  };
}
const applyScale = () => document.documentElement.style.setProperty("--reader", settings.scale || 1);

// ---------------------------------------------------------------- Laufband und Wetter im Kopf
function renderTicker() {
  const el = $("#ticker");
  const list = (data?.tabs?.top?.length ? data.tabs.top : data?.tabs?.welt || []).slice(0, 10);
  const src = data?.tabs?.top?.length ? "top" : "welt";
  el.hidden = !settings.ticker || !list.length || tab === "top";
  if (el.hidden) return;
  const html = list.map((s, i) => `<a href="#${src}/${i}">${esc(s.headline)}</a>`).join("");
  if ($("#tkMove").dataset.h !== html) { $("#tkMove").innerHTML = html; $("#tkMove").dataset.h = html; $("#tkMove").style.setProperty("--tkDur", Math.max(30, list.length * 9) + "s"); }
}
async function loadWeatherMini() {
  try {
    const d = await (await fetch("https://api.open-meteo.com/v1/forecast?latitude=47.6303&longitude=13.0013&current=temperature_2m,weather_code&timezone=Europe%2FBerlin")).json();
    const w = WMO[d.current.weather_code] || [""];
    $("#wxMini").textContent = `${w[0]} ${Math.round(d.current.temperature_2m)}° Berchtesgaden`;
  } catch {}
}

// ---------------------------------------------------------------- Artikelansicht
let speaking = false;
function openReader(t, i) {
  let s, list, backTab = t;
  if (t === "merkliste") { const b = bookmarks[i]; if (!b) return closeReader(false); s = b.story; list = []; backTab = "merkliste"; t = b.tab; }
  else { list = data?.tabs?.[t] || []; s = list[i]; }
  if (!s) return closeReader(false);
  stopSpeaking();
  const paras = paragraphsOf(s);
  const img = s.image && safeUrl(s.image.src);
  const credit = img ? `Foto: ${s.image.author && s.image.author !== "unbekannt" ? esc(s.image.author) + " · " : ""}<a href="${esc(safeUrl(s.image.licenseUrl) || safeUrl(s.image.page))}" target="_blank" rel="noopener">${esc(s.image.license)}</a> · <a href="${esc(safeUrl(s.image.page))}" target="_blank" rel="noopener">Wikimedia Commons</a>${s.background ? ` · Symbolbild: ${esc(s.background.title)}` : ""}` : "";
  const others = list.map((o, k) => ({ o, k })).filter(({ k }) => k !== i).slice(0, 5);
  const canSpeak = "speechSynthesis" in window;
  $("#reader").innerHTML = `
    <div class="rBar">
      <button id="rBack"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>Zurück</button>
      <span class="rTools">
        ${canSpeak ? `<button id="rSpeak" title="Vorlesen"><svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg><span>Vorlesen</span></button>` : ""}
        <button id="rSize" title="Schriftgröße">Aa</button>
        <button id="rSave" class="${isSaved(s) ? "on" : ""}" title="Merken"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z" ${isSaved(s) ? 'fill="currentColor"' : ""}/></svg><span>${isSaved(s) ? "Gemerkt" : "Merken"}</span></button>
        ${navigator.share ? `<button id="rShare" title="Teilen"><svg viewBox="0 0 24 24"><path d="M12 3v13"/><path d="M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg></button>` : ""}
      </span>
    </div>
    <div class="rBody">
      ${kicker(s, t)}
      <h1 id="readerTitle">${esc(s.headline)}</h1>
      <p class="lead">${esc(teaserOf(s))}</p>
      <div class="rMeta">${s.breaking ? `<span class="chip new">Eilmeldung</span>` : ""}${s.singleSource ? `<span class="chip">Eine Quelle</span>` : `<span class="chip ok">${s.sourceCount} unabhängige Quellen</span>`}${s.ai ? `<span>Mit KI erstellt</span>` : ""}<span>${esc(Math.max(1, Math.round([teaserOf(s), ...paras].join(" ").split(/\s+/).length / 200)))} Min. Lesezeit</span></div>
      ${img ? `<figure class="rFig">${pic(s, t, true)}<figcaption>${credit}</figcaption></figure>` : ""}
      ${s.contradiction ? `<div class="box warnBox"><h4>Achtung</h4><p>Die Quellen widersprechen sich in einzelnen Angaben. Details im Text.</p></div>` : ""}
      <div class="rText">${paras.map((p) => `<p>${esc(p)}</p>`).join("") || (s.headlineOnly ? `<p class="hint">Bisher liegt nur die Überschrift der Quelle vor. Mehr steht in der Originalmeldung.</p>` : "")}</div>
      ${s.background?.text ? `<aside class="box bg"><h4>Hintergrund: ${esc(s.background.title)}</h4><p>${esc(s.background.text)}</p><small>Aus <a href="${esc(safeUrl(s.background.url))}" target="_blank" rel="noopener">Wikipedia</a>, Lizenz <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a></small></aside>` : ""}
      <h4 class="hint" style="margin:26px 0 4px;text-transform:uppercase;letter-spacing:.08em;font-size:12px">Quellen – Originalartikel frei lesbar</h4>
      <ul class="srcList">${(s.sources || []).map((l) => `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.name)} ↗</a></li>`).join("")}</ul>
      ${s.ai ? `<p class="aiNote">Dieser Bericht wurde mit KI (${esc(data?.ai?.model || "Claude")}) ausschließlich aus den verlinkten Quellen formuliert. Fehler sind möglich – im Zweifel gilt die Originalquelle.</p>` : ""}
      ${others.length ? `<nav class="more"><h4>Weitere Meldungen</h4>${others.map(({ o, k }) => `<a href="#${t}/${k}">${esc(o.headline)}</a>`).join("")}</nav>` : ""}
    </div>`;
  $("#reader").hidden = false;
  $("#reader").scrollTop = 0;
  document.body.classList.add("noScroll");
  document.title = s.headline + " – Watzmann-Ticker";
  $("#rBack").onclick = () => closeReader(true, backTab);
  $("#rSave").onclick = () => { toggleBookmark(s, t); const on = isSaved(s); $("#rSave").classList.toggle("on", on); $("#rSave span").textContent = on ? "Gemerkt" : "Merken"; $("#rSave path").setAttribute("fill", on ? "currentColor" : "none"); };
  $("#rSize").onclick = () => { const steps = [0.9, 1, 1.15, 1.3]; settings.scale = steps[(steps.indexOf(+settings.scale) + 1) % steps.length] || 1; saveSettings(); applyScale(); };
  if ($("#rShare")) $("#rShare").onclick = () => navigator.share({ title: s.headline, text: teaserOf(s), url: location.href }).catch(() => {});
  if ($("#rSpeak")) $("#rSpeak").onclick = () => {
    if (speaking) return stopSpeaking();
    const u = new SpeechSynthesisUtterance([s.headline, teaserOf(s), ...paras].join(". "));
    u.lang = "de-DE"; u.rate = 1;
    const v = speechSynthesis.getVoices().find((x) => x.lang?.startsWith("de"));
    if (v) u.voice = v;
    u.onend = u.onerror = () => stopSpeaking();
    speechSynthesis.speak(u); speaking = true;
    $("#rSpeak span").textContent = "Stopp"; $("#rSpeak").classList.add("on");
  };
}
function stopSpeaking() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  speaking = false;
  const b = $("#rSpeak"); if (b) { b.classList.remove("on"); b.querySelector("span").textContent = "Vorlesen"; }
}
function closeReader(nav, back = tab) {
  if ($("#reader").hidden) return;
  stopSpeaking();
  $("#reader").hidden = true;
  document.body.classList.remove("noScroll");
  document.title = "Watzmann-Ticker";
  if (nav) location.hash = "#" + back;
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
      ${tab === "top" ? `<p>Schlagzeilen kommen nur aus frei zugänglichen Quellen ohne Abo. Artikel hinter Bezahlschranken (z. B. „Plus“-Artikel) werden automatisch aussortiert. Zusätzlich fließen die Quellen des Reiters „Welt“ ein.</p>` : ""}
      ${tab === "welt" ? `<p>Texte auf Grundlage von Wikipedia stehen unter <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Daten von <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener">The GDELT Project</a>.</p>` : ""}
    </details>` : ""}`;
}


// ---------------------------------------------------------------- Kopf
function renderTop() {
  $("#today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#updated").innerHTML = loading ? "wird aktualisiert …" : lastError && data ? `<span class="err">${esc(lastError)}</span>` : data?.generated ? `Stand: <b>${esc(timeLabel(data.generated))}</b>` : "";
  $("#reload").classList.toggle("busy", loading);
}

// ---------------------------------------------------------------- Laden und Navigation
async function load() {
  if (loading) return;
  window.Lage?.load();
  loading = true; lastError = ""; renderTop();
  try {
    const r = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    data = await r.json();
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch {}
    markSeenLater();
  } catch {
    lastError = navigator.onLine === false ? "Offline – gespeicherter Stand" : "Aktualisieren fehlgeschlagen – gespeicherter Stand";
  } finally {
    loading = false;
    // Artikel offen oder Suche aktiv: nicht neu zeichnen, damit nichts springt
    if ($("#reader").hidden && tab !== "suche" && tab !== "einstellungen") route(); else renderTop();
  }
}
// Alles, was jetzt da ist, gilt beim nächsten Besuch als gesehen
let seenTimer = null;
function markSeenLater() {
  clearTimeout(seenTimer);
  seenTimer = setTimeout(() => {
    const ids = NEWS_TABS.flatMap((t) => (data?.tabs?.[t] || []).map((s) => s.id));
    save$("ticker-seen", [...new Set([...ids, ...seenBefore])].slice(0, 600));
  }, 4000);
}

function route() {
  const [t, i] = location.hash.replace(/^#/, "").split("/");
  const all = [...TABS, ...VIEWS];
  const fallback = all.includes(settings.start) ? settings.start : "top";
  // Lagebericht-Video: legt sich über die aktuelle Seite
  if (t === "lage" && window.Lage) {
    if (!all.includes(tab)) tab = fallback;
    closeReader(false);
    if ($("#main").children.length === 0) render();
    // noch kein Lagebericht auf dem Gerät (z. B. erster Aufruf über ein Lesezeichen): erst laden
    if (!Lage.open(i)) Lage.load().then(() => { if (/^#lage/.test(location.hash) && !Lage.open(i)) location.hash = "#" + tab; });
    return;
  }
  window.Lage?.close(false);
  const nt = all.includes(t) ? t : fallback;
  const changed = nt !== tab;
  tab = nt;
  if (i !== undefined && tab !== "webcams" && tab !== "einstellungen" && tab !== "suche") {
    if ($("#main").children.length === 0 || changed) render();
    openReader(tab, Number(i));
    return;
  }
  closeReader(false);
  render();
  if (tab === "einstellungen") bindSettings();
  if (changed) window.scrollTo({ top: 0 });
}

if (window.Lage) { Lage.getData = () => data; Lage.backTab = () => tab; }
// 1. sofort den letzten Stand zeigen …
try { data = JSON.parse(localStorage.getItem(STORE) || "null"); } catch {}
applyScale();
updateBmCount();
route();
// 2. … dann im Hintergrund aktualisieren
load();
loadWeatherMini();

window.addEventListener("hashchange", route);
$("#reload").addEventListener("click", () => { load(); loadWeatherMini(); if (tab === "webcams") { mountainAt = 0; loadMountains(); } });
document.addEventListener("keydown", (e) => {
  if (window.Lage?.isOpen()) { if (e.key === "Escape") Lage.close(true); return; }
  if (e.key === "Escape") { if (!$("#lightbox").hidden) $("#lightbox").hidden = true; else closeReader(true); }
  if (e.key === "/" && !/input|select|textarea/i.test(document.activeElement?.tagName || "")) { e.preventDefault(); location.hash = "#suche"; }
});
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
