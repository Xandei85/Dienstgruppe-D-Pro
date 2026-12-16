// Watzmann-Ticker – zeigt sofort den zuletzt gespeicherten Stand und lädt im Hintergrund nach.
// Die Daten (data/ticker.json) erzeugt der Server alle 15 Minuten; hier läuft keine KI und kein Schlüssel.
"use strict";

const DATA_URL = "data/ticker.json";
const STORE = "ticker-v1";
const TAB_KEY = "ticker-tab";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let data = null;
let tab = localStorage.getItem(TAB_KEY) === "bgl" ? "bgl" : "welt";
let loading = false;
let lastError = "";

const EMPTY = {
  welt: "Gerade keine Meldungen verfügbar.",
  bgl: "Aktuell keine Meldungen aus dem Berchtesgadener Land. Es wird nichts erfunden – sobald eine Quelle etwas meldet, steht es hier.",
};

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
  if (min < 60) return `vor ${min} Min. · ${hhmm} Uhr`;
  if (d.toDateString() === now.toDateString()) return `heute, ${hhmm} Uhr`;
  if (new Date(now - 864e5).toDateString() === d.toDateString()) return `gestern, ${hhmm} Uhr`;
  return d.toLocaleDateString("de-DE", { day: "numeric", month: "short" }) + `, ${hhmm} Uhr`;
}

function render() {
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
  renderStatus();
  const list = $("#list");
  if (!data) {
    list.innerHTML = `<li class="note">${loading ? "Lade Meldungen …" : esc(lastError || "Noch keine Daten.")}</li>`;
    $("#foot").innerHTML = "";
    return;
  }
  const stories = data.tabs?.[tab] || [];
  list.innerHTML = stories.length ? stories.map(card).join("") : `<li class="note">${EMPTY[tab]}</li>`;
  renderFoot();
}

function card(s, n) {
  const tags = [];
  if (s.warning) tags.push(`<span class="tag warn">Warnung</span>`);
  tags.push(s.singleSource ? `<span class="tag">Bisher eine Quelle</span>` : `<span class="tag ok">${s.sourceCount} unabhängige Quellen</span>`);
  if (s.contradiction) tags.push(`<span class="tag warn">Quellen widersprechen sich</span>`);
  const body = s.sentences?.length
    ? `<p class="text">${s.sentences.map(esc).join(" ")}</p>`
    : `<p class="text muted">Noch kein Kurzbericht – vorerst nur die Überschrift der Quelle.</p>`;
  const sources = s.sources.map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.name)}</a>`).join("");
  return `<li class="card${s.warning ? " isWarn" : ""}">
    <div class="meta"><span class="num">${n + 1}</span><time datetime="${esc(s.time)}">${esc(timeLabel(s.time, s.dateOnly))}</time></div>
    <h2>${esc(s.headline)}</h2>
    ${body}
    <div class="tags">${tags.join("")}</div>
    <div class="sources"><span>Quellen:</span>${sources}</div>
    ${s.ai ? `<div class="ai">Mit KI erstellt</div>` : ""}
  </li>`;
}

function renderStatus() {
  const parts = [];
  if (data?.generated) parts.push(`Zuletzt aktualisiert: <b>${esc(timeLabel(data.generated))}</b>`);
  if (loading) parts.push(`<span class="spin"></span> wird geladen …`);
  else if (lastError && data) parts.push(`<span class="err">${esc(lastError)}</span>`);
  $("#status").innerHTML = parts.join(" · ");
  $("#reload").disabled = loading;
}

function renderFoot() {
  const used = (data.sources || []).filter((s) => s.tab === tab);
  const down = used.filter((s) => !s.ok);
  $("#foot").innerHTML = `
    <p><b>Mit KI erstellt:</b> Die Kurzberichte formuliert eine KI (${esc(data.ai?.model || "Claude")}) nur aus den verlinkten, frei zugänglichen Quellen. Fehler sind möglich – im Zweifel gilt die Originalquelle.</p>
    <p>Der Server prüft die Quellen alle ${esc(data.intervalMinutes || 15)} Minuten. „Neu laden“ holt den neuesten Stand.</p>
    ${down.length ? `<p class="err">Gerade nicht erreichbar: ${down.map((s) => esc(s.name)).join(", ")} – der Rest läuft weiter.</p>` : ""}
    <details><summary>Quellen und Nutzungsrechte</summary>
      <ul>${used.map((s) => `<li><b>${esc(s.name)}</b>${s.ok ? "" : " (gerade nicht erreichbar)"} – ${esc(s.license || "")}</li>`).join("")}</ul>
      ${tab === "welt" ? `<p>Texte auf Grundlage von Wikipedia stehen unter <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.de" target="_blank" rel="noopener">CC BY-SA 4.0</a>. Daten von <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener">The GDELT Project</a>.</p>` : ""}
    </details>`;
}

async function load() {
  if (loading) return;
  loading = true; lastError = ""; render();
  try {
    const r = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    data = await r.json();
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch {}
  } catch {
    lastError = navigator.onLine === false ? "Offline – gespeicherter Stand" : "Aktualisieren fehlgeschlagen – gespeicherter Stand";
  } finally { loading = false; render(); }
}

// 1. sofort den letzten Stand zeigen …
try { data = JSON.parse(localStorage.getItem(STORE) || "null"); } catch {}
render();
// 2. … dann im Hintergrund aktualisieren
load();

document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => {
  tab = b.dataset.tab; localStorage.setItem(TAB_KEY, tab); render(); window.scrollTo({ top: 0 });
}));
$("#reload").addEventListener("click", load);
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 5 * 60e3);
setInterval(renderStatus, 60e3);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
