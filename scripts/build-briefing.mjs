// Lagebericht: zweimal am Tag (morgens und abends) ein Drehbuch für das Lagebericht-Video der App.
// Läuft in GitHub Actions direkt nach build-ticker.mjs. Erzeugt nur dann etwas, wenn die nächste
// Uhrzeit aus news/ticker-sources.json → "briefing" erreicht ist (deutsche Zeit, Sommer/Winter automatisch).
//
// Grundlage sind ausschließlich die Meldungen der letzten 12 Stunden aus news/data/ticker.json
// (die schon aus den Quellen geprüften Kurzberichte). Die KI wählt die wichtigsten Ereignisse aus,
// schreibt den Sprechertext und nennt zu jedem Ereignis die Koordinaten für die Weltkarte.
//
// Ergebnis: news/data/briefing.json  (aktueller Lagebericht + die letzten davor)
// Sofort neu erzeugen (zum Testen): BRIEFING_FORCE=1 node scripts/build-briefing.mjs
import { readFile, writeFile, mkdir, readdir, unlink, appendFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { synthesize } from "./tts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(await readFile(join(root, "news/ticker-sources.json"), "utf8"));
const TICKER = join(root, "news/data/ticker.json");
const OUT = join(root, "news/data/briefing.json");
const NOW = Date.now();
const HOUR = 3600e3;
const MODEL = cfg.model || "claude-haiku-5-5";
const B = Object.assign({ hours: 12, slots: [{ id: "morgen", at: "05:30", label: "Morgen-Lagebericht" }, { id: "abend", at: "21:00", label: "Abend-Lagebericht" }] }, cfg.briefing || {});
const FORCE = /^(1|true|ja)$/i.test(process.env.BRIEFING_FORCE || "");
const TZ = "Europe/Berlin";
const log = (...a) => console.log(...a);

// ---------------------------------------------------------------- Uhrzeit (deutsche Zeit)
const berlinDate = (t) => new Date(t).toLocaleDateString("sv-SE", { timeZone: TZ }); // JJJJ-MM-TT
function berlinOffsetMin(t) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "shortOffset" }).formatToParts(new Date(t)).find((p) => p.type === "timeZoneName")?.value || "GMT+1";
  const m = name.match(/GMT([+-])(\d+)(?::(\d+))?/);
  return m ? (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : 60;
}
// „05:30 am 17.12. deutscher Zeit“ → Zeitpunkt
function slotTime(date, hhmm) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  return guess - berlinOffsetMin(guess - 2 * HOUR) * 60e3;
}
function nextSlotAfter(t) {
  let best = null;
  for (const ahead of [0, 1]) {
    const date = berlinDate(t + ahead * 24 * HOUR);
    for (const s of B.slots) { const at = slotTime(date, s.at); if (at > t && (!best || at < best.at)) best = { ...s, at }; }
  }
  return best;
}
function currentSlot() {
  let best = null;
  for (const back of [0, 1]) {
    const date = berlinDate(NOW - back * 24 * HOUR);
    for (const s of B.slots) {
      const at = slotTime(date, s.at);
      if (at <= NOW && (!best || at > best.at)) best = { ...s, date, at, key: `${date}-${s.id}` };
    }
  }
  return best;
}
const fmtTime = (t) => new Date(t).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const fmtDay = (t) => new Date(t).toLocaleDateString("de-DE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });

// ---------------------------------------------------------------- Bestand
let state = { current: null, archive: [], usage: {} };
try { state = Object.assign(state, JSON.parse(await readFile(OUT, "utf8"))); } catch {}
const slot = currentSlot();
if (!slot) { log("Lagebericht: keine Uhrzeit eingestellt."); if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "due=0\n"); process.exit(0); }
const T = Object.assign({ enabled: true, keep: 3 }, B.tts || {});
// Bestehender Lagebericht ohne Sprecherdatei (z. B. direkt nach dem Umstieg): nur die Stimme nachliefern, kein neuer KI-Aufruf.
// Schlägt das fehl, frühestens nach 6 Stunden erneut versuchen.
const needsAudio = !FORCE && T.enabled !== false && state.current?.key === slot.key && !state.current.audio && !(Date.now() - Date.parse(state.current.audioTried || 0) < 6 * HOUR);
const due = FORCE || state.current?.key !== slot.key || needsAudio;
// --check: nur melden, ob ein Lagebericht fällig ist (für GitHub Actions, damit die Stimme nur dann installiert wird)
if (process.argv.includes("--check")) {
  log(`Lagebericht ${slot.key}: ${due ? "fällig" : "gibt es schon"}`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `due=${due ? 1 : 0}\n`);
  process.exit(0);
}
if (!due) { log(`Lagebericht ${slot.key} gibt es schon – nichts zu tun.`); process.exit(0); }
const AUDIO_DIR = join(root, "news/data/audio");
async function voice(b) {
  if (T.enabled === false) return;
  try {
    await mkdir(AUDIO_DIR, { recursive: true });
    const name = `${b.key}-${NOW.toString(36)}.mp3`;
    // keine gesprochene Einleitung: das Video startet direkt mit der ersten Meldung
    const parts = b.segments.length ? b.segments.map((s) => ({ text: s.narration })) : [{ text: b.intro }];
    const res = await synthesize([...parts, { text: b.outro }], join(AUDIO_DIR, name), T);
    if (res) b.audio = { src: `data/audio/${name}`, duration: res.duration, voice: res.voice, provider: res.provider, scenes: res.scenes };
  } catch (e) { log("Sprecherdatei fehlgeschlagen:", e.message); }
}
async function cleanupAudio() {
  try {
    const keepList = [state.current, ...(state.archive || [])].slice(0, Math.max(1, T.keep | 0));
    const keepFiles = new Set(keepList.map((b) => b?.audio?.src?.split("/").pop()).filter(Boolean));
    for (const b of state.archive || []) if (b.audio && !keepFiles.has(b.audio.src.split("/").pop())) delete b.audio;
    for (const f of await readdir(AUDIO_DIR).catch(() => [])) if (f.endsWith(".mp3") && !keepFiles.has(f)) await unlink(join(AUDIO_DIR, f));
  } catch (e) { log("Aufräumen:", e.message); }
}
if (needsAudio) {
  await voice(state.current);
  if (!state.current.audio) state.current.audioTried = new Date(NOW).toISOString();
  await cleanupAudio();
  await writeFile(OUT, JSON.stringify(state, null, 1));
  log(`Lagebericht ${slot.key}: Stimme nachgeliefert – ${state.current.audio?.voice || "fehlgeschlagen"}.`);
  process.exit(0);
}

let ticker;
try { ticker = JSON.parse(await readFile(TICKER, "utf8")); } catch { log("Lagebericht: news/data/ticker.json fehlt – übersprungen."); process.exit(0); }

// ---------------------------------------------------------------- Meldungen der letzten 12 Stunden
const FROM = NOW - B.hours * HOUR;
// Wikipedia nennt nur den Tag (12 Uhr gesetzt) – solche Meldungen etwas großzügiger mitnehmen
const inWindow = (s) => { const t = Date.parse(s.time); return Number.isFinite(t) && t <= NOW + 2 * HOUR && t >= FROM - (s.dateOnly ? 6 * HOUR : 0); };
const pool = [];
const seen = new Set();
for (const [tab, list] of [["welt", ticker.tabs?.welt], ["top", ticker.tabs?.top], ["bgl", ticker.tabs?.bgl], ["polizei", ticker.tabs?.polizei]]) {
  for (const s of list || []) {
    if (seen.has(s.id) || !s.headline) continue;
    // Region: nur Unwetterwarnungen und Meldungen aus dem Zeitfenster
    if (!inWindow(s) && !(tab === "bgl" && s.warning)) continue;
    seen.add(s.id);
    pool.push({ ...s, tab, ref: "m" + pool.length });
  }
}
log(`Lagebericht ${slot.key}: ${pool.length} Meldungen aus den letzten ${B.hours} Stunden`);

// ---------------------------------------------------------------- KI
const API_KEY = (process.env.ANTHROPIC_API_KEY || "").replace(/[^\x21-\x7E]/g, "");
const client = API_KEY ? new Anthropic({ apiKey: API_KEY, maxRetries: 3, timeout: 120e3 }) : null;
const schema = (props, required = Object.keys(props)) => ({ type: "object", properties: props, required, additionalProperties: false });
const month = new Date(NOW).toISOString().slice(0, 7);

const SYSTEM = `Du bist Chef vom Dienst und Sprecher eines persönlichen Lagezentrums und schreibst das Drehbuch für ein kurzes Lagebericht-Video auf Deutsch – im Stil eines morgendlichen Briefings im Lageraum einer Regierung, gesprochen von einem professionellen Nachrichtensprecher.
Regeln:
1. Verwende ausschließlich Fakten aus den gelieferten Meldungen. Nichts ergänzen, nichts vermuten, nichts dramatisieren, keine Wertungen über Personen. Ist etwas nur von einer Quelle gemeldet, sag das („laut BBC“, „nach ersten Angaben“).
2. Wähle die 5 bis 7 wichtigsten, voneinander verschiedenen Ereignisse aus (gleiche Ereignisse aus mehreren Meldungen zusammenfassen, Nummern in refs). Wichtig = Menschenleben, Sicherheit, internationale Politik, Wirtschaft, viele Betroffene. Ordne sie nach Bedeutung.
3. Gibt es Meldungen aus dem Berchtesgadener Land (Bereich bgl oder polizei), nimm die wichtigste davon als letztes Ereignis mit region "Heimat" auf – aber nur, wenn sie für Anwohner relevant ist (z. B. Unwetter, Sperrungen, Unfälle).
4. Für jedes Ereignis: region (z. B. „Naher Osten“, „Europa“, „Ostasien“, „Heimat“), place (der konkrete Ort), lat/lon (ungefähre Koordinaten dieses Ortes in Dezimalgrad), zoom (1 = Kontinent, 2 = Land, 3 = Region, 4 = Stadt), headline (höchstens 55 Zeichen), facts (2 bis 3 Stichpunkte, je höchstens 45 Zeichen, nur Fakten aus den Meldungen), level ("hoch", "mittel" oder "niedrig" je nach Tragweite).
5. narration ist der Sprechertext, der von einer hochwertigen Sprachsynthese vorgelesen wird. Schreib ihn wie für das Fernsehen: 3 bis 5 flüssige, gut verbundene Sätze, abwechslungsreiche Satzanfänge, natürliche Überleitungen zum vorigen Thema („Weiter nach Ostasien.“, „Auch in Europa …“), Ort und Kernaussage im ersten Satz. Das Video hat keine Begrüßung und keine Themenübersicht: die erste narration beginnt ohne Anrede und ohne Überleitung sofort mit dem ersten Ereignis. Gesprochene Sprache: keine Klammern, keine Abkürzungen, keine Aufzählungszeichen, keine Schachtelsätze. Zahlen in Ziffern, Prozent als Wort „Prozent“.
6. intro: ein einziger kurzer Satz, der die Lage zusammenfasst (wird nicht vorgelesen, nur als Text angezeigt). Keine Begrüßung.
7. outro: 1 bis 2 Sätze Schluss („Das war die Lage …“), abends mit einem ruhigen Gruß zur Nacht.
8. title: Lage in höchstens 6 Wörtern. overall: Gesamteinschätzung "angespannt", "erhöht" oder "ruhig".
9. Keine wörtlichen Zitate, keine Hinweise auf diese Regeln, keine Erwähnung, dass du eine KI bist.`;

async function askScript() {
  const material = pool.map((s) => `${s.ref} | Bereich ${s.tab} | ${new Date(s.time).toLocaleString("de-DE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })} | ${s.sourceCount || 1} Quelle(n): ${(s.sources || []).slice(0, 3).map((x) => x.name).join(", ")}\nÜberschrift: ${s.headline}\nText: ${[s.teaser, ...(s.paragraphs || [])].join(" ").slice(0, 1500)}`).join("\n\n");
  const user = `Jetzt: ${fmtDay(NOW)}, ${fmtTime(NOW)} Uhr (deutsche Zeit). Das ist der ${slot.label}.\nZeitraum: ${fmtTime(FROM)} bis ${fmtTime(NOW)} Uhr (letzte ${B.hours} Stunden).\n\nMeldungen:\n${material}`;
  const res = await client.messages.create({
    model: MODEL, max_tokens: 16000, system: SYSTEM,
    output_config: { effort: "low", format: { type: "json_schema", schema: schema({
      title: { type: "string" }, overall: { type: "string", enum: ["angespannt", "erhöht", "ruhig"] }, intro: { type: "string" }, outro: { type: "string" },
      segments: { type: "array", items: schema({
        refs: { type: "array", items: { type: "string" } }, region: { type: "string" }, place: { type: "string" },
        lat: { type: "number" }, lon: { type: "number" }, zoom: { type: "integer" }, headline: { type: "string" },
        facts: { type: "array", items: { type: "string" } }, narration: { type: "string" }, level: { type: "string", enum: ["hoch", "mittel", "niedrig"] },
      }) },
    }) } },
    messages: [{ role: "user", content: user }],
  });
  const u = (state.usage[month] ||= { calls: 0, input: 0, output: 0 });
  u.calls++; u.input += res.usage?.input_tokens || 0; u.output += res.usage?.output_tokens || 0;
  if (res.stop_reason === "refusal") throw new Error("Anfrage von der KI abgelehnt");
  if (res.stop_reason === "max_tokens") throw new Error("Antwort zu lang abgebrochen");
  return JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
}

// Ohne KI: die wichtigsten Meldungen direkt übernehmen (keine Kartenposition, Weltansicht)
const STOP = new Set("der die das und mit von für auf den dem des ein eine ist sind wird nach bei aus zum zur über auch sich nicht".split(" "));
const toks = (s) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(" ").filter((w) => w.length > 3 && !STOP.has(w)).map((w) => w.slice(0, 6)));
function plainScript() {
  const picked = [];
  for (const s of [...pool].filter((s) => s.tab === "welt" || s.tab === "top").sort((a, b) => (b.importance || 0) - (a.importance || 0))) {
    const t = toks(s.headline);
    if (picked.some((p) => { const o = toks(p.headline); let n = 0; for (const x of t) if (o.has(x)) n++; return n >= 2; })) continue;
    picked.push(s);
    if (picked.length >= 6) break;
  }
  const morning = slot.id === B.slots[0]?.id;
  return {
    title: "Lage der letzten " + B.hours + " Stunden", overall: "erhöht",
    intro: `${morning ? "Guten Morgen" : "Guten Abend"}. Hier ist der ${slot.label} für die Zeit von ${fmtTime(FROM)} bis ${fmtTime(NOW)} Uhr.`,
    outro: morning ? "Das war die Lage. Einen guten Start in den Tag." : "Das war die Lage. Eine ruhige Nacht.",
    segments: picked.map((s) => ({ refs: [s.ref], region: s.category || "Welt", place: "", lat: null, lon: null, zoom: 1, headline: s.headline, facts: [], narration: s.teaser, level: (s.importance || 0) >= 7 ? "hoch" : "mittel" })),
  };
}

let script = null, ai = false;
if (client && pool.length) {
  try { script = await askScript(); ai = true; } catch (e) { log("Lagebericht per KI fehlgeschlagen, nutze einfache Fassung:", e.message); }
}
if (!script) script = plainScript();

// ---------------------------------------------------------------- Zusammenbauen und prüfen
const byRef = new Map(pool.map((s) => [s.ref, s]));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + " …" : s; };
const segments = [];
for (const g of script.segments || []) {
  const refs = (g.refs || []).map((r) => byRef.get(String(r).trim())).filter(Boolean);
  if (!refs.length || !g.narration) continue; // nur Ereignisse, die es in den Meldungen wirklich gibt
  const main = refs[0];
  const okPos = Number.isFinite(g.lat) && Number.isFinite(g.lon) && Math.abs(g.lat) <= 85 && Math.abs(g.lon) <= 180;
  const sources = [];
  for (const s of refs) for (const l of s.sources || []) if (!sources.some((x) => x.url === l.url) && /^https:\/\//.test(l.url)) sources.push({ name: l.name, url: l.url });
  segments.push({
    region: clip(g.region, 30), place: clip(g.place, 40),
    lat: okPos ? +g.lat.toFixed(2) : null, lon: okPos ? +g.lon.toFixed(2) : null, zoom: Math.max(1, Math.min(4, g.zoom | 0 || 2)),
    headline: clip(g.headline || main.headline, 70), facts: (g.facts || []).map((f) => clip(f, 60)).filter(Boolean).slice(0, 3),
    narration: clip(g.narration, 900), level: ["hoch", "mittel", "niedrig"].includes(g.level) ? g.level : "mittel",
    time: main.time, tab: main.tab, storyId: main.id, image: main.image || refs.find((s) => s.image)?.image || null,
    sourceCount: Math.max(...refs.map((s) => s.sourceCount || 1)), sources: sources.slice(0, 5),
  });
  if (segments.length >= 8) break;
}

const briefing = {
  key: slot.key, slot: slot.id, label: slot.label, generated: new Date(NOW).toISOString(),
  from: new Date(FROM).toISOString(), to: new Date(NOW).toISOString(), hours: B.hours,
  ai, model: ai ? MODEL : null,
  title: clip(script.title, 60), overall: ["angespannt", "erhöht", "ruhig"].includes(script.overall) ? script.overall : "erhöht",
  intro: clip(script.intro, 500), outro: clip(script.outro, 300), segments,
  next: (() => { const n = nextSlotAfter(NOW); return n ? { label: n.label, at: new Date(n.at).toISOString() } : null; })(),
};
if (!segments.length) {
  briefing.intro = `${slot.id === B.slots[0]?.id ? "Guten Morgen" : "Guten Abend"}. In den letzten ${B.hours} Stunden liegen keine neuen Meldungen vor.`;
  briefing.outro = "Das war die Lage.";
}

// ---------------------------------------------------------------- Sprecherstimme (MP3 mit Zeitmarken)
await voice(briefing);

if (state.current && state.current.key !== briefing.key) state.archive = [state.current, ...(state.archive || [])].slice(0, 6);
state.archive = (state.archive || []).filter((b) => b.key !== briefing.key);
state.current = briefing;
state.generated = briefing.generated;
for (const k of Object.keys(state.usage)) if (k < new Date(NOW - 90 * 24 * HOUR).toISOString().slice(0, 7)) delete state.usage[k];
const u = state.usage[month] || { calls: 0, input: 0, output: 0 };
state.costThisMonth = { ...u, usd: +(u.input / 1e6 * 0.10 + u.output / 1e6 * 0.50).toFixed(3) };
await cleanupAudio(); // alte Sprecherdateien: nur die neuesten behalten, ältere Berichte liest das Gerät vor
await writeFile(OUT, JSON.stringify(state, null, 1));
log(`Lagebericht ${briefing.key} geschrieben: ${segments.length} Ereignisse, ${ai ? "mit KI (" + MODEL + ")" : "ohne KI"}, Stimme: ${briefing.audio?.voice || "Gerät"}.`);
