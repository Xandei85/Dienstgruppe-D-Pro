// Wetterbericht für Berchtesgaden: einmal am Morgen eine ausführliche Tagesprognose mit Flugwetter für Gleitschirm.
// Läuft in GitHub Actions nach jedem Ticker-Lauf, arbeitet aber nur, wenn die Uhrzeit aus
// news/ticker-sources.json → wetter.at erreicht ist und es für heute noch keinen Bericht gibt.
//
// Daten (alle frei, Open-Meteo, CC BY 4.0):
//   ICON-D2 (DWD, 2 km – das genaueste Modell für den Alpenrand, 2 Tage)
//   ICON-EU (DWD, 7 km)
//   ECMWF IFS (europäisches Zentrum, das weltweit führende klassische Modell)
//   ECMWF AIFS (KI-Wettermodell des ECMWF – lernt aus 40 Jahren Wetterdaten)
//   Luftdruck Bozen / Innsbruck / Salzburg / München für die Föhn-Einschätzung
// Claude vergleicht die Modelle, schreibt den Bericht und bewertet die Flugbedingungen.
// Ergebnis: news/data/wetter.json
// Sofort neu erzeugen: WETTER_FORCE=1 node scripts/build-wetter.mjs
import { readData, writeData, sealing } from "./sealed.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(await readFile(join(root, "news/ticker-sources.json"), "utf8"));
const W = Object.assign({ model: "claude-sonnet-5-5", at: "05:15", place: { name: "Berchtesgaden", lat: 47.6303, lon: 13.0013, elev: 572 } }, cfg.wetter || {});
const OUT = join(root, "news/data/wetter.json");
const TICKER = join(root, "news/data/ticker.json");
const TZ = "Europe/Berlin";
const NOW = Date.now();
const FORCE = /^(1|true|ja)$/i.test(process.env.WETTER_FORCE || "");
const BASE = process.env.OPEN_METEO_URL || "https://api.open-meteo.com/v1/forecast";
const log = (...a) => console.log("[Wetter]", ...a);

const berlinDate = (t) => new Date(t).toLocaleDateString("sv-SE", { timeZone: TZ });
const berlinHM = (t) => new Date(t).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const today = berlinDate(NOW);

let state = {};
try { state = JSON.parse(await readFile(OUT, "utf8")); } catch {}
if (!FORCE) {
  if (state.date === today && state.report) { log(`Bericht für ${today} gibt es schon – nichts zu tun.`); process.exit(0); }
  if (berlinHM(NOW) < W.at) { log(`Noch nicht ${W.at} Uhr – nichts zu tun.`); process.exit(0); }
}

// ---------------------------------------------------------------- Open-Meteo
const MODELS = [
  { id: "icon_d2", name: "ICON-D2 (DWD, 2 km)", days: 2 },
  { id: "icon_eu", name: "ICON-EU (DWD, 7 km)", days: 3 },
  { id: "ecmwf_ifs025", name: "ECMWF IFS (klassisch)", days: 3 },
  { id: "ecmwf_aifs025_single", name: "ECMWF AIFS (KI-Modell)", days: 3 },
];
const HOURLY = ["temperature_2m", "dew_point_2m", "precipitation", "weather_code", "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
  "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "freezing_level_height", "cape", "lifted_index", "boundary_layer_height", "sunshine_duration", "pressure_msl",
  "temperature_850hPa", "wind_speed_850hPa", "wind_direction_850hPa", "temperature_700hPa", "wind_speed_700hPa", "wind_direction_700hPa", "relative_humidity_700hPa"];
const HOURLY_MIN = ["temperature_2m", "dew_point_2m", "precipitation", "weather_code", "cloud_cover", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "pressure_msl"];

async function getJson(url, ms = 30000) {
  const r = await fetch(url, { headers: { "User-Agent": "watzmann-ticker (GitHub Actions)" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
  return r.json();
}
const p = W.place;
async function model(m) {
  for (const vars of [HOURLY, HOURLY_MIN]) {
    try {
      const d = await getJson(`${BASE}?latitude=${p.lat}&longitude=${p.lon}&elevation=${p.elev}&hourly=${vars.join(",")}&models=${m.id}&timezone=Europe%2FBerlin&forecast_days=${m.days}&wind_speed_unit=kmh`);
      if (d?.hourly?.time?.length) return { ...m, hourly: d.hourly };
    } catch (e) { log(m.id, "fehlgeschlagen:", e.message); }
  }
  return null;
}
const runs = (await Promise.all(MODELS.map(model))).filter(Boolean);
log("Modelle:", runs.map((r) => r.id).join(", ") || "keine");

let daily = null, hourlyBest = null;
try {
  const d = await getJson(`${BASE}?latitude=${p.lat}&longitude=${p.lon}&elevation=${p.elev}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,wind_gusts_10m_max,sunrise,sunset&hourly=temperature_2m,precipitation,precipitation_probability,weather_code,wind_gusts_10m,cloud_cover&timezone=Europe%2FBerlin&forecast_days=7`);
  daily = d.daily; hourlyBest = d.hourly;
} catch (e) { log("7-Tage-Vorhersage fehlgeschlagen:", e.message); }

// Föhn: Luftdruckunterschied über den Alpenhauptkamm (Süd-Föhn, wenn Bozen deutlich höher als Innsbruck)
const FOEHN_PTS = [["Bozen", 46.50, 11.35], ["Innsbruck", 47.26, 11.39], ["Salzburg", 47.80, 13.04], ["München", 48.14, 11.58]];
let foehn = null;
try {
  const d = await getJson(`${BASE}?latitude=${FOEHN_PTS.map((x) => x[1]).join(",")}&longitude=${FOEHN_PTS.map((x) => x[2]).join(",")}&hourly=pressure_msl&models=icon_eu&timezone=Europe%2FBerlin&forecast_days=2`);
  const arr = Array.isArray(d) ? d : [d];
  const pr = Object.fromEntries(FOEHN_PTS.map(([n], k) => [n, arr[k]?.hourly?.pressure_msl || []]));
  foehn = { time: arr[0].hourly.time, bzIbk: pr.Bozen.map((v, i) => v != null && pr.Innsbruck[i] != null ? +(v - pr.Innsbruck[i]).toFixed(1) : null), bzSbg: pr.Bozen.map((v, i) => v != null && pr.Salzburg[i] != null ? +(v - pr.Salzburg[i]).toFixed(1) : null), muIbk: pr["München"].map((v, i) => v != null && pr.Innsbruck[i] != null ? +(v - pr.Innsbruck[i]).toFixed(1) : null) };
} catch (e) { log("Föhn-Daten fehlgeschlagen:", e.message); }

if (!runs.length && !daily) { log("Keine Wetterdaten erreichbar – alter Bericht bleibt stehen."); process.exit(0); }

// ---------------------------------------------------------------- Kennzahlen für Gleitschirm
const DIRS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
const dir = (deg) => (deg == null ? "–" : DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]);
const r0 = (v) => (v == null || Number.isNaN(v) ? null : Math.round(v));
function derive(h, i) {
  const T = h.temperature_2m?.[i], Td = h.dew_point_2m?.[i];
  const t850 = h.temperature_850hPa?.[i], t700 = h.temperature_700hPa?.[i];
  return {
    t: r0(T), td: r0(Td), rr: h.precipitation?.[i] ?? null, ww: h.weather_code?.[i] ?? null,
    cl: r0(h.cloud_cover_low?.[i]), cm: r0(h.cloud_cover_mid?.[i]), ch: r0(h.cloud_cover_high?.[i]), cc: r0(h.cloud_cover?.[i]),
    w10: r0(h.wind_speed_10m?.[i]), d10: dir(h.wind_direction_10m?.[i]), gust: r0(h.wind_gusts_10m?.[i]),
    w850: r0(h.wind_speed_850hPa?.[i]), d850: dir(h.wind_direction_850hPa?.[i]), w700: r0(h.wind_speed_700hPa?.[i]), d700: dir(h.wind_direction_700hPa?.[i]),
    t850: r0(t850), t700: r0(t700), rh700: r0(h.relative_humidity_700hPa?.[i]),
    // Temperaturabnahme zwischen ca. 1500 und 3000 m in °C je 100 m – ab ca. 0,7 gute Thermik
    lapse: t850 != null && t700 != null ? +((t850 - t700) / 15.5).toFixed(2) : null,
    // Wolkenbasis (Kumulus) grob: 125 m je Grad Taupunktdifferenz über Talhöhe
    base: T != null && Td != null ? Math.round((125 * (T - Td) + p.elev) / 50) * 50 : null,
    blh: r0(h.boundary_layer_height?.[i]), cape: r0(h.cape?.[i]), li: h.lifted_index?.[i] ?? null,
    zero: h.freezing_level_height?.[i] != null ? Math.round(h.freezing_level_height[i] / 50) * 50 : null,
    sun: h.sunshine_duration?.[i] != null ? Math.round(h.sunshine_duration[i] / 60) : null,
  };
}
const fmtRow = (time, x) => `${time.slice(5, 10)} ${time.slice(11, 16)} | ${x.t ?? "–"}°/${x.td ?? "–"}° | RR ${x.rr ?? "–"} mm | Wcode ${x.ww ?? "–"} | Wolken ges ${x.cc ?? "–"}% (tief ${x.cl ?? "–"} mittel ${x.cm ?? "–"} hoch ${x.ch ?? "–"}) | Wind 10m ${x.d10} ${x.w10 ?? "–"} Böen ${x.gust ?? "–"} | 1500m ${x.d850} ${x.w850 ?? "–"} | 3000m ${x.d700} ${x.w700 ?? "–"} | T850 ${x.t850 ?? "–"} T700 ${x.t700 ?? "–"} Gradient ${x.lapse ?? "–"} | Basis≈${x.base ?? "–"} m | Grenzschicht ${x.blh ?? "–"} m | CAPE ${x.cape ?? "–"} LI ${x.li ?? "–"} | 0°-Grenze ${x.zero ?? "–"} m | Sonne ${x.sun ?? "–"} min`;

const table = (run, hours) => run.hourly.time.map((t, i) => [t, i]).filter(([t]) => hours(t)).map(([t, i]) => fmtRow(t, derive(run.hourly, i))).join("\n");
const isToday = (t) => t.startsWith(today) && +t.slice(11, 13) >= 6 && +t.slice(11, 13) <= 21;
const tomorrow = berlinDate(NOW + 24 * 3600e3);
const isTomorrowDay = (t) => t.startsWith(tomorrow) && [9, 12, 15, 18].includes(+t.slice(11, 13));

// Kompakte Stundenwerte für die Grafik in der App (bestes verfügbares Modell)
const main = runs.find((r) => r.id === "icon_d2") || runs[0];
const chart = main ? main.hourly.time.map((t, i) => [t, i]).filter(([t]) => t.startsWith(today) || t.startsWith(tomorrow)).map(([t, i]) => {
  const x = derive(main.hourly, i);
  return { t, temp: x.t, rr: x.rr, ww: x.ww, cc: x.cc, gust: x.gust, w850: x.w850, d850: x.d850, w700: x.w700, d700: x.d700, base: x.base, blh: x.blh, cape: x.cape, lapse: x.lapse, zero: x.zero };
}) : [];

// DWD-Warnungen aus dem Ticker (Reiter Berchtesgaden)
let warnings = [];
try { warnings = ((await readData(TICKER)).tabs?.bgl || []).filter((s) => s.warning).map((s) => s.headline).slice(0, 5); } catch {}

// ---------------------------------------------------------------- KI-Meteorologe
const API_KEY = (process.env.ANTHROPIC_API_KEY || "").replace(/[^\x21-\x7E]/g, "");
const client = API_KEY ? new Anthropic({ apiKey: API_KEY, maxRetries: 3, timeout: 180e3 }) : null;
const S = (props, required = Object.keys(props)) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = { type: "string" };

const SYSTEM = `Du bist ein erfahrener Alpen-Meteorologe und Gleitschirm-Fluglehrer im Berchtesgadener Land und schreibst den täglichen Wetterbericht für den Morgen auf Deutsch.
Grundlage sind ausschließlich die gelieferten Modelldaten (ICON-D2, ICON-EU, ECMWF IFS, ECMWF AIFS = KI-Modell), Föhn-Druckdifferenzen und amtlichen Warnungen. Nichts erfinden.
So arbeitest du:
1. Vergleiche die Modelle. Stimmen sie überein, ist die Prognose sicher; weichen sie ab, sag das und nenne die wahrscheinlichste Entwicklung. ICON-D2 ist für heute am Alpenrand meist das genaueste Modell, für morgen zählt der Vergleich IFS/AIFS.
2. Tagesprognose für Berchtesgaden (572 m) und die Berge: Bewölkung, Sonne, Niederschlag (Zeitpunkt, Menge), Temperaturen, Wind im Tal und auf den Gipfeln, Nullgradgrenze, Sicht/Nebel im Tal (Inversion), Glätte.
3. Flugwetter Gleitschirm/Drachen für die Region (Jenner, Untersberg, Predigtstuhl, Gaisberg): Höhenwind in 1500 und 3000 m (ab ca. 20 km/h in Starthöhe anspruchsvoll, ab ca. 25–30 km/h nicht fliegbar), Föhn (Druckdifferenz Bozen minus Innsbruck: ab ca. 4 hPa Südföhn-Gefahr, ab 6 hPa kräftiger Föhn; Werte stark negativ = Nordstau), Thermik (Temperaturgradient 850–700 hPa: unter 0,5 °C/100 m stabil, 0,6–0,7 gut, über 0,8 kräftig; Grenzschichthöhe; im Winter oft keine nutzbare Thermik), Wolkenbasis, Überentwicklung/Gewitter (CAPE über 300 J/kg und Lifted Index unter 0 = Gewittergefahr), Lee- und Talwindeffekte. Bewertung: "sehr gut", "gut", "mäßig", "schlecht" oder "nicht fliegbar", score 0–5. Wenn nicht fliegbar, sag klar warum.
4. Aussichten für die nächsten 2 Tage.
5. Sachlich, präzise, gut lesbar wie ein Profi-Wetterbericht. Zahlen mit Einheiten. Keine Hinweise auf diese Regeln. Kein Ersatz für die eigene Flugvorbereitung – das steht schon in der App.`;

async function ask() {
  const parts = [];
  for (const r of runs) {
    parts.push(`### ${r.name} – heute ${today}, 06–21 Uhr\n${table(r, isToday)}`);
    if (r.id !== "icon_d2") parts.push(`### ${r.name} – morgen ${tomorrow}\n${table(r, isTomorrowDay)}`);
  }
  if (daily) parts.push(`### 7 Tage (Open-Meteo Best Match)\n${daily.time.map((t, i) => `${t}: Wcode ${daily.weather_code[i]}, ${Math.round(daily.temperature_2m_min[i])}/${Math.round(daily.temperature_2m_max[i])} °C, Niederschlag ${daily.precipitation_sum[i]} mm (${daily.precipitation_probability_max[i] ?? "–"} %), Sonne ${Math.round((daily.sunshine_duration[i] || 0) / 3600)} h, Böen ${Math.round(daily.wind_gusts_10m_max[i])} km/h`).join("\n")}`);
  if (foehn) parts.push(`### Föhn-Druckdifferenzen (ICON-EU, hPa)\n${foehn.time.map((t, i) => [t, i]).filter(([t]) => [6, 9, 12, 15, 18, 21].includes(+t.slice(11, 13))).map(([t, i]) => `${t.slice(5, 16)}: Bozen–Innsbruck ${foehn.bzIbk[i]}, Bozen–Salzburg ${foehn.bzSbg[i]}, München–Innsbruck ${foehn.muIbk[i]}`).join("\n")}`);
  parts.push(`### Amtliche Warnungen (DWD)\n${warnings.length ? warnings.join("\n") : "keine"}`);
  const user = `Heute ist ${new Date(NOW).toLocaleDateString("de-DE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${berlinHM(NOW)} Uhr. Ort: ${p.name}, ${p.elev} m.\nLegende: Temperatur/Taupunkt, RR = Niederschlag je Stunde, Wcode = WMO-Wettercode, Wind in km/h, Gradient in °C/100 m, Basis = geschätzte Kumulusbasis über NN.\n\n${parts.join("\n\n")}`;
  const res = await client.messages.create({
    model: W.model, max_tokens: 8000, system: SYSTEM,
    output_config: { effort: "medium", format: { type: "json_schema", schema: S({
      headline: str, summary: str,
      today: S({ morning: str, afternoon: str, evening: str }),
      mountains: str,
      flying: S({ rating: { type: "string", enum: ["sehr gut", "gut", "mäßig", "schlecht", "nicht fliegbar"] }, score: { type: "integer" }, summary: str, wind: str, foehn: str, thermals: str, cloudbase: str, thunder: str, bestTime: str, tips: { type: "array", items: str } }),
      outlook: { type: "array", items: S({ day: str, text: str }) },
      warnings: { type: "array", items: str },
      confidence: { type: "string", enum: ["hoch", "mittel", "niedrig"] },
      modelNote: str,
    }) } },
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") throw new Error("abgelehnt");
  if (res.stop_reason === "max_tokens") throw new Error("zu lang");
  const u = res.usage || {};
  return { report: JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join("")), usage: { input: u.input_tokens || 0, output: u.output_tokens || 0 } };
}

let report = null, usage = null;
if (client && runs.length) {
  try { ({ report, usage } = await ask()); } catch (e) { log("KI-Bericht fehlgeschlagen:", e.message); }
}
if (!report && state.date === today) { log("Kein neuer Bericht – der von heute bleibt."); process.exit(0); }

const out = {
  date: today, generated: new Date(NOW).toISOString(), place: p,
  ai: !!report, model: report ? W.model : null, usage,
  report, // null = nur Daten, die App zeigt dann die Modellwerte
  models: runs.map((r) => r.name),
  chart, daily, hourly: hourlyBest, foehn: foehn ? { time: foehn.time, bzIbk: foehn.bzIbk, bzSbg: foehn.bzSbg } : null, warnings,
};
await writeFile(OUT, JSON.stringify(out));
log(`Wetterbericht ${today} geschrieben (${report ? "mit KI " + W.model : "nur Modelldaten"}, ${runs.length} Modelle).`);
