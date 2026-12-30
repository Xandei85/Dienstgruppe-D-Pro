// Watzmann-Ticker – persönliches Nachrichtenportal. Zeigt sofort den zuletzt gespeicherten Stand und lädt im Hintergrund nach.
// Die Daten (data/ticker.json) erzeugt der Server alle 15 Minuten; hier läuft keine KI und kein Schlüssel.
"use strict";

const DATA_URL = "data/ticker.json";
const STORE = "ticker-v2";
const TABS = ["top", "bgl", "polizei", "wetter", "webcams"];
const VIEWS = ["suche", "merkliste", "einstellungen"];
// "bayern" ist eine Rubrik auf der Startseite (kein eigener Reiter); "welt" gibt es nur noch für alte Daten
const NEWS_TABS = ["top", "bayern", "welt", "bgl", "polizei"];
const READ_ONLY = ["bayern", "welt"]; // Artikel lesbar, Übersicht = Startseite
const TAB_NAMES = { top: "Schlagzeilen", bayern: "Bayern", welt: "Welt", bgl: "Berchtesgaden", polizei: "Polizei", wetter: "Wetter", webcams: "Webcams" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");
const load$ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save$ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

let data = null;
let tab = "top";
let loading = false;
let lastError = "";
let sealedSample = null; // verschlüsselte Daten, solange dieses Gerät noch nicht entsperrt ist
let query = "";
// Persönliche Einstellungen (nur auf diesem Gerät gespeichert)
const settings = Object.assign({ start: "top", hidden: [], ticker: false, scale: 1, newMarks: true, lage: true, voice: "" }, load$("ticker-settings", {}));
const saveSettings = () => save$("ticker-settings", settings);
// Merkliste: ganze Meldungen speichern, damit sie auch nach dem Verschwinden aus dem Ticker lesbar bleiben
let bookmarks = load$("ticker-bm", []);
// „Neu“-Markierung: was beim letzten Besuch schon da war
const seenBefore = new Set(load$("ticker-seen", []));
const firstVisit = seenBefore.size === 0;

const TITLES = {
  top: ["Schlagzeilen", "Deutschland, Welt und Bayern – eigene Berichte aus freien und Abo-Quellen"],
  bgl: ["Berchtesgadener Land", "Meldungen aus Ort und Landkreis"],
  polizei: ["Polizeimeldungen", "Berchtesgaden · Schönau a. Königssee · Ramsau · Marktschellenberg · Bischofswiesen"],
  wetter: ["Wetter", "Berchtesgaden und Berge · Morgenbericht mit Flugwetter"],
  webcams: ["Webcams", "Live-Bilder aus der Region"],
  suche: ["Suche", "In allen Meldungen und deiner Merkliste"],
  merkliste: ["Merkliste", "Gespeicherte Artikel – bleiben auch offline lesbar"],
  einstellungen: ["Einstellungen", "Mach den Ticker zu deinem – gespeichert nur auf diesem Gerät"],
};
const EMPTY = {
  top: "Gerade keine Schlagzeilen verfügbar. Gleich nochmal probieren.",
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
  const main = $("#main");
  main.className = "wrap" + (tab === "top" ? " front" : "");
  const [title, sub] = TITLES[tab];
  // Lagebericht-Video ganz oben auf der Startseite (und bei den Schlagzeilen)
  const lage = settings.lage && window.Lage && (tab === "top" || tab === settings.start) ? `<div class="lageSlot">${Lage.cardHtml()}</div>` : "";
  const head = lage + (tab === "top" ? `<h1 class="vh">${esc(title)}</h1>` : `<div class="secHead"><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>`);
  if (tab === "webcams") { main.innerHTML = head + renderCams(); renderFoot(); return; }
  if (tab === "wetter") { main.innerHTML = head + (window.Wetter ? Wetter.html() : ""); $("#foot").innerHTML = ""; return; }
  if (tab === "einstellungen") { main.innerHTML = head + renderSettings(); $("#foot").innerHTML = ""; return; }
  if (tab === "merkliste") { main.innerHTML = head + renderBookmarks(); $("#foot").innerHTML = ""; return; }
  if (tab === "suche") { main.innerHTML = head + `<div class="searchBox"><input id="q" type="search" placeholder="Suchbegriff, z. B. Königssee" value="${esc(query)}" autocomplete="off" enterkeyhint="search"></div><div id="results">${renderResults()}</div>`; $("#foot").innerHTML = ""; const q = $("#q"); q.oninput = () => { query = q.value; $("#results").innerHTML = renderResults(); }; if (!matchMedia("(pointer: coarse)").matches || !query) q.focus(); return; }
  if (!data && sealedSample) { main.innerHTML = lockHtml(); $("#foot").innerHTML = ""; bindLock(); return; }
  if (!data) {
    main.innerHTML = head + `<div class="loading">${loading ? "Lade Meldungen …" : esc(lastError || "Noch keine Daten.")}</div>`;
    $("#foot").innerHTML = "";
    return;
  }
  const stories = data.tabs?.[tab] || [];
  let html = head;
  if (!stories.length) html += `<div class="empty">${EMPTY[tab]}</div>`;
  else if (tab === "top") html += renderFront(stories);
  else if (tab === "polizei") {
    html += `<div class="rows">${stories.map((s, i) => row(s, i)).join("")}</div>`;
    html += `<p class="hint">Meldungen der Polizei und Berichte regionaler Medien über Unfälle, Straftaten und Einsätze, jeweils mit Quelle. Im Notfall immer <a href="tel:110">110</a>.</p>`;
  } else {
    const [first, ...rest] = stories;
    html += hero(first);
    if (rest.length) html += `<div class="grid">${rest.map((s, i) => card(s, i + 1)).join("")}</div>`;
  }
  if (tab === "polizei" && !stories.length) html = head + `<div class="empty">${EMPTY[tab]}</div><p class="hint">Im Notfall immer <a href="tel:110">110</a>.</p>`;
  main.innerHTML = html;
  renderFoot();
}

const openAttr = (i, t = tab) => `href="#${t}/${i}"`;

// ---------------------------------------------------------------- Startseite im Zeitungs-Layout
const RESSORTS = [
  ["Politik", ["Politik", "Konflikte", "Justiz"]],
  ["Wirtschaft & Wissen", ["Wirtschaft", "Wissenschaft", "Gesundheit", "Verkehr"]],
  ["Panorama", null],
];
function secBar(name, sub = "", href = "") {
  return `<div class="secBar"><h2>${href ? `<a href="${href}">${esc(name)}</a>` : esc(name)}</h2>${sub ? `<span>${esc(sub)}</span>` : ""}</div>`;
}
function fKick(s, t) {
  const lbl = s.breaking ? `<span class="eil">Eilmeldung</span>` : "";
  return `<div class="fKick">${lbl}${isNew(s) ? `<span class="newDot">NEU</span>` : ""}<span class="dz">${esc(categoryOf(s, t))}</span></div>`;
}
const fMeta = (s) => `<div class="fMeta"><time datetime="${esc(s.time)}">${esc(timeLabel(s.time, s.dateOnly))}</time>${s.sourceCount > 1 ? `<span>${s.sourceCount} Quellen</span>` : ""}</div>`;
function teaserCard(s, i, t, cls = "fCard", withText = true) {
  return `<a class="${cls}" href="#${t}/${i}">${pic(s, t, cls === "fLead")}<div class="fBody">${fKick(s, t)}<h3>${esc(s.headline)}</h3>${withText ? `<p>${esc(teaserOf(s))}</p>` : ""}${fMeta(s)}</div></a>`;
}
function renderFront(stories) {
  const idx = new Map(stories.map((s, i) => [s, i]));
  const [lead, ...rest] = stories;
  const side = rest.slice(0, 3), row = rest.slice(3, 7), more = rest.slice(7);
  let h = `<section class="fTop">${teaserCard(lead, 0, "top", "fLead")}<div class="fSide">${side.map((s) => teaserCard(s, idx.get(s), "top", "fMini", false)).join("")}</div></section>`;
  if (row.length) h += secBar("Top-Themen") + `<section class="fRow">${row.map((s) => teaserCard(s, idx.get(s), "top")).join("")}</section>`;
  // Bayern
  const bay = data?.tabs?.bayern || [];
  if (bay.length) {
    const [b0, ...bRest] = bay;
    h += secBar("Bayern", "Nachrichten aus dem Freistaat");
    h += `<section class="fBay">${teaserCard(b0, 0, "bayern", "fLead small")}<div class="fList">${bRest.slice(0, 6).map((s, k) => `<a href="#bayern/${k + 1}">${fKick(s, "bayern")}<h3>${esc(s.headline)}</h3>${fMeta(s)}</a>`).join("")}</div></section>`;
  }
  // Ressorts mit den übrigen Schlagzeilen
  if (more.length) {
    const used = new Set();
    const cols = RESSORTS.map(([name, cats]) => {
      const list = more.filter((s) => !used.has(s) && (!cats || cats.includes(categoryOf(s, "top"))));
      list.forEach((s) => used.add(s));
      return [name, list];
    }).filter(([, l]) => l.length);
    h += `<section class="fCols">${cols.map(([name, list]) => `<div class="fCol">${secBar(name)}${list.map((s, k) => k === 0 ? teaserCard(s, idx.get(s), "top", "fCard") : `<a class="fLine" href="#top/${idx.get(s)}">${fKick(s, "top")}<h3>${esc(s.headline)}</h3></a>`).join("")}</div>`).join("")}</section>`;
  }
  // Meistbeachtet: Themen, über die die meisten unabhängigen Quellen berichten
  const most = [...stories].sort((a, b) => (b.sourceCount || 0) - (a.sourceCount || 0)).slice(0, 5).filter((s) => s.sourceCount > 1);
  if (most.length >= 3) h += secBar("Meistbeachtet", "worüber die meisten Medien berichten") + `<ol class="fMost">${most.map((s) => `<li><a href="#top/${idx.get(s)}"><h3>${esc(s.headline)}</h3><span>${s.sourceCount} Quellen</span></a></li>`).join("")}</ol>`;
  return h;
}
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
      <label><input type="checkbox" data-set="newMarks"${settings.newMarks ? " checked" : ""}> „Neu“ bei Meldungen seit dem letzten Besuch</label>
      <label>Schriftgröße im Artikel: <select data-set="scale">${[[0.9, "klein"], [1, "normal"], [1.15, "groß"], [1.3, "sehr groß"]].map(([v, n]) => `<option value="${v}"${+settings.scale === v ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    </div>
    <div class="setGroup"><h3>Auf dem Handy installieren</h3><p class="hint">iPhone: in Safari auf „Teilen“ → „Zum Home-Bildschirm“. Android: im Chrome-Menü „App installieren“. Dann startet der Ticker wie eine eigene App.</p></div>
    ${window.Sealed?.hasKey() ? `<div class="setGroup"><h3>Zugang</h3><p class="hint">Dieses Gerät ist entsperrt.</p><button class="btn" id="lockNow">Gerät sperren</button></div>` : ""}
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
  const ln = $("#lockNow");
  if (ln) ln.onclick = () => { Sealed.lock(); data = null; try { localStorage.removeItem(STORE); localStorage.removeItem("lage-v1"); } catch {} location.hash = "#top"; load(); };
  const c = $("#bmClear");
  if (c) c.onclick = () => { bookmarks = []; save$("ticker-bm", bookmarks); updateBmCount(); render(); bindSettings(); };
  const vt = $("#voiceTest");
  if (vt) vt.onclick = () => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance("Guten Morgen. Hier ist Ihr Lagebericht für die letzten zwölf Stunden.");
    u.lang = "de-DE"; u.rate = 1.12; u.pitch = 1;
    const v = (window.Lage?.voices() || []).find((x) => x.name === settings.voice); if (v) u.voice = v;
    speechSynthesis.speak(u);
  };
}
const applyScale = () => document.documentElement.style.setProperty("--reader", settings.scale || 1);

// ---------------------------------------------------------------- Zugangsschutz
function lockHtml() {
  return `<form class="lock" id="lockForm" autocomplete="on">
    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
    <h1>Privater Ticker</h1>
    <p>Bitte einmal das Passwort eingeben. Dieses Gerät bleibt danach entsperrt.</p>
    <input type="text" name="username" value="Watzmann-Ticker" autocomplete="username" hidden>
    <input id="lockPw" type="password" autocomplete="current-password" placeholder="Passwort" required enterkeyhint="go">
    <button class="btn primary" type="submit">Entsperren</button>
    <p class="err" id="lockErr" aria-live="polite"></p>
  </form>`;
}
function bindLock() {
  const f = $("#lockForm");
  if (!f) return;
  if (!matchMedia("(pointer: coarse)").matches) $("#lockPw").focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button");
    btn.disabled = true; btn.textContent = "Prüfe …"; $("#lockErr").textContent = "";
    try {
      data = await Sealed.unlock($("#lockPw").value, sealedSample);
      sealedSample = null;
      try { localStorage.setItem(STORE, JSON.stringify(data)); } catch {}
      window.Lage?.load();
      route();
    } catch {
      btn.disabled = false; btn.textContent = "Entsperren";
      $("#lockErr").textContent = "Das Passwort stimmt nicht.";
    }
  };
}

// ---------------------------------------------------------------- Wetter im Kopf
function loadWeatherMini() { $("#wxMini").textContent = window.Wetter?.mini() || ""; }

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
  const credit = img && s.image.press ? `Foto: ${esc(s.image.author)} · <a href="${esc(safeUrl(s.image.page))}" target="_blank" rel="noopener">zum Originalartikel</a>` : img ? `Foto: ${s.image.author && s.image.author !== "unbekannt" ? esc(s.image.author) + " · " : ""}<a href="${esc(safeUrl(s.image.licenseUrl) || safeUrl(s.image.page))}" target="_blank" rel="noopener">${esc(s.image.license)}</a> · <a href="${esc(safeUrl(s.image.page))}" target="_blank" rel="noopener">Wikimedia Commons</a>${s.background ? ` · Symbolbild: ${esc(s.background.title)}` : ""}` : "";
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
      <div class="rByline"><b>Watzmann-Ticker-Redaktion</b>${s.ai ? " · mit KI erstellt" : ""}<br><time datetime="${esc(s.time)}">Stand: ${esc(timeLabel(s.time, s.dateOnly))}</time> · ${esc(Math.max(1, Math.round([teaserOf(s), ...paras].join(" ").split(/\s+/).length / 200)))} Min. Lesezeit</div>
      <div class="rMeta">${s.breaking ? `<span class="chip new">Eilmeldung</span>` : ""}${s.singleSource ? `<span class="chip">Eine Quelle</span>` : `<span class="chip ok">${s.sourceCount} unabhängige Quellen</span>`}${(s.sources || []).some((l) => l.paid) ? `<span class="chip abo">Auch aus Abo-Artikeln zusammengefasst</span>` : ""}</div>
      ${img ? `<figure class="rFig">${pic(s, t, true)}<figcaption>${credit}</figcaption></figure>` : ""}
      ${s.contradiction ? `<div class="box warnBox"><h4>Achtung</h4><p>Die Quellen widersprechen sich in einzelnen Angaben. Details im Text.</p></div>` : ""}
      <div class="rText">${paras.map((p) => `<p>${esc(p)}</p>`).join("") || (s.headlineOnly ? `<p class="hint">Bisher liegt nur die Überschrift der Quelle vor. Mehr steht in der Originalmeldung.</p>` : "")}</div>
      ${s.background?.text ? `<aside class="box bg"><h4>Hintergrund: ${esc(s.background.title)}</h4><p>${esc(s.background.text)}</p><small>Aus <a href="${esc(safeUrl(s.background.url))}" target="_blank" rel="noopener">Wikipedia</a>, Lizenz <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a></small></aside>` : ""}
      <section class="srcBox"><h4>Grundlage dieses Artikels</h4>
      <ul class="srcList">${(s.sources || []).map((l) => `<li><a href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">${esc(l.name)} ↗</a>${l.paid ? `<span class="abo">Abo</span>` : ""}</li>`).join("")}</ul>
      ${(s.sources || []).some((l) => l.paid) ? `<p class="hint">Bei Abo-Quellen wurden nur die frei sichtbaren Angaben (Überschrift, Anreißer) genutzt und mit frei zugänglichen Berichten zu einem eigenen Text zusammengeführt. Der Originalartikel kann ein Abo erfordern.</p>` : ""}</section>
      ${s.ai ? `<p class="aiNote">Dieser Bericht wurde mit KI (${esc(data?.ai?.model || "Claude")}) ausschließlich aus den genannten Quellen eigenständig formuliert. Fehler sind möglich – im Zweifel gilt die Originalquelle.</p>` : ""}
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
    u.lang = "de-DE"; u.rate = 1.1;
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
  if (READ_ONLY.includes(back)) back = "top";
  if ($("#reader").hidden) return;
  stopSpeaking();
  $("#reader").hidden = true;
  document.body.classList.remove("noScroll");
  document.title = "Watzmann-Ticker";
  if (nav) location.hash = "#" + back;
}

// ---------------------------------------------------------------- Webcams & Bergwetter
const DEFAULT_CAMS = [
  { name: "Ramsau – Malerwinkel mit Kirche", img: "https://www.ramsau.de/webcam/ramsau-kirche.jpg", page: "https://www.ramsau.de/de/webcam-malerwinkel.html", credit: "ramsau.de" },
  { name: "Ramsau – Hintersee", img: "https://www.ramsau.de/webcam/hintersee_p.jpg", page: "https://www.ramsau.de/de/webcam-luitpoldweg.html", credit: "ramsau.de" },
  ...[["Jenner Süd", "jenner-sued"], ["Jenner Ost", "jenner-ost"], ["Funtensee", "funtensee"], ["Funtenseetauern", "funtenseetauern"], ["Bischofswiesen – Vorderloiplsau", "vorderloiplsau"], ["Hochstaufen / Bad Reichenhall", "hochstaufen"]]
    .map(([name, id]) => ({ name, img: `https://www.foto-webcam.eu/webcam/${id}/current/1200.jpg`, page: `https://www.foto-webcam.eu/webcam/${id}/`, credit: "foto-webcam.eu" })),
];

const camSrc = (c) => c.img + (c.img.includes("?") ? "&" : "?") + "_=" + Math.floor(Date.now() / 600000); // eigener Parameter, damit vorhandene Parameter der Kamera-Adresse unberührt bleiben
function renderCams() {
  // alte Daten vom Server enthalten noch die Kamera „Ramsau“ am Dachstein (Österreich) – die gehört nicht hierher
  const fromServer = (data?.webcams || []).filter((c) => !/hotel-lindenhof/.test(c.img));
  const cams = (fromServer.some((c) => /ramsau\.de/.test(c.img)) ? fromServer : [...DEFAULT_CAMS.slice(0, 2), ...fromServer]).filter((c) => safeUrl(c.img));
  return `<div class="cams">${cams.map((c) => `<figure class="cam" data-img="${esc(c.img)}" data-name="${esc(c.name)}"><img src="${esc(camSrc(c))}" alt="Webcam ${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('broken')"><figcaption><span>${esc(c.name)}</span><span class="live">Live</span></figcaption></figure>`).join("")}</div>
    <p class="hint">Bilder direkt von den Kamerabetreibern (u. a. <a href="https://www.berchtesgaden.de/webcams" target="_blank" rel="noopener">feratel / berchtesgaden.de</a>, <a href="https://www.foto-webcam.eu/" target="_blank" rel="noopener">foto-webcam.eu</a>, <a href="https://www.ramsau.de/" target="_blank" rel="noopener">ramsau.de</a>), Rechte bei den Kamerabetreibern. Tippen für Vollbild. Bergwetter und Flugwetter stehen im Reiter <a href="#wetter">Wetter</a>.</p>`;
}

function renderFoot() {
  if (!data) { $("#foot").innerHTML = ""; return; }
  const used = (data.sources || []).filter((s) => s.tab === tab || (tab === "top" && (s.tab === "welt" || s.tab === "bayern")));
  const down = used.filter((s) => !s.ok);
  $("#foot").innerHTML = `
    <p><b>Mit KI erstellt:</b> Die Berichte formuliert eine KI (${esc(data.ai?.model || "Claude")}) eigenständig aus den verlinkten Quellen; bei Abo-Artikeln nur aus den frei sichtbaren Angaben. Fehler sind möglich – im Zweifel gilt die Originalquelle. Fotos und Hintergrundtexte stammen aus Wikipedia und Wikimedia Commons (freie Lizenzen, Urheber jeweils am Bild) und sind Symbolbilder zum Ort oder Thema.</p>
    <p>Der Server prüft die Quellen alle ${esc(data.intervalMinutes || 15)} Minuten. Keine Werbung, kein Tracking.</p>
    ${down.length ? `<p class="err">Gerade nicht erreichbar: ${down.map((s) => esc(s.name)).join(", ")} – der Rest läuft weiter.</p>` : ""}
    ${used.length ? `<details><summary>Quellen und Nutzungsrechte</summary>
      <ul>${used.map((s) => `<li><b>${esc(s.name)}</b>${s.ok ? "" : " (gerade nicht erreichbar)"} – ${esc(s.license || "")}</li>`).join("")}</ul>
      ${tab === "top" ? `<p>Von Bezahlartikeln (z. B. „Plus“-Artikeln) wird nichts hinter der Bezahlschranke abgerufen: genutzt werden nur Überschrift und Anreißer aus dem öffentlichen Feed als Faktenquelle, zusammen mit frei zugänglichen Berichten zum selben Thema. Texte auf Grundlage von Wikipedia stehen unter <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Daten von <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener">The GDELT Project</a>.</p>` : ""}
    </details>` : ""}`;
}


// ---------------------------------------------------------------- Kopf
function shortStand(iso) {
  const d = new Date(iso), min = Math.round((Date.now() - d) / 60000);
  if (min < 60) return min < 1 ? "jetzt" : `vor ${min} Min.`;
  const hm = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? hm + " Uhr" : d.toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) + ", " + hm;
}
function renderTop() {
  $("#today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#updated").innerHTML = loading ? "wird aktualisiert …" : lastError && data ? `<span class="err">${esc(lastError)}</span>` : data?.generated ? `Stand <b>${esc(shortStand(data.generated))}</b>` : "";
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
    const j = await r.json();
    const open = window.Sealed ? await Sealed.open(j) : j;
    if (!open) { sealedSample = j; data = null; try { localStorage.removeItem(STORE); } catch {} }
    else {
      sealedSample = null; data = open;
      try { localStorage.setItem(STORE, JSON.stringify(data)); } catch {}
      markSeenLater();
    }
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
  // Bayern (und alte Welt-Links): Artikel über der Startseite öffnen
  if (READ_ONLY.includes(t)) {
    const changedRO = tab !== "top";
    tab = "top";
    if (i === undefined) { location.replace("#top"); return; }
    if ($("#main").children.length === 0 || changedRO) render();
    openReader(t, Number(i));
    return;
  }
  const nt = all.includes(t) ? t : fallback;
  const changed = nt !== tab;
  tab = nt;
  if (i !== undefined && tab !== "webcams" && tab !== "wetter" && tab !== "einstellungen" && tab !== "suche") {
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
if (window.Wetter) { Wetter.onChange = () => { loadWeatherMini(); if (tab === "wetter" && $("#reader").hidden && !window.Lage?.isOpen()) render(); }; Wetter.load(); }

window.addEventListener("hashchange", route);
$("#reload").addEventListener("click", () => { load(); window.Wetter?.load(); });
document.addEventListener("keydown", (e) => {
  if (window.Lage?.isOpen()) { if (e.key === "Escape") Lage.close(true); return; }
  if (e.key === "Escape") { if (!$("#lightbox").hidden) $("#lightbox").hidden = true; else closeReader(true); }
  if (e.key === "/" && !/input|select|textarea/i.test(document.activeElement?.tagName || "")) { e.preventDefault(); location.hash = "#suche"; }
});
$("#main").addEventListener("click", (e) => {
  const cam = e.target.closest(".cam");
  if (!cam) return;
  $("#lbImg").src = camSrc({ img: cam.dataset.img.replace(/\/current\/\d+\.jpg/, "/current/1600.jpg").replace(/feratel\.com\/picture\/37\//, "feratel.com/picture/36/") });
  $("#lbImg").onerror = () => { $("#lbImg").onerror = null; $("#lbImg").src = cam.dataset.img; };
  $("#lbCap").textContent = cam.dataset.name;
  $("#lightbox").hidden = false;
});
$("#lightbox").addEventListener("click", () => { $("#lightbox").hidden = true; });
document.addEventListener("visibilitychange", () => { if (!document.hidden) { load(); window.Wetter?.load(); } });
setInterval(() => { if (!document.hidden) load(); }, 5 * 60e3);
setInterval(() => { renderTop(); if (tab === "webcams" && $("#reader").hidden) document.querySelectorAll(".cam img").forEach((img) => { const f = img.closest(".cam"); img.src = camSrc({ img: f.dataset.img }); }); }, 60e3);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
