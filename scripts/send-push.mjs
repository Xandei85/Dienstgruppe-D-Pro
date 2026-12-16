// Verschickt Push-Nachrichten an die eigenen Geräte.
//   node scripts/send-push.mjs briefing  → Morgen-Briefing
//   node scripts/send-push.mjs polizei   → neue Polizeimeldungen aus den Radar-Orten
// Benötigt die GitHub-Secrets VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY und PUSH_SUBSCRIPTIONS.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import webpush from "web-push";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] || "briefing";
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SUBSCRIPTIONS, PUSH_RADAR } = process.env;
if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !PUSH_SUBSCRIPTIONS) {
  console.log("Push nicht eingerichtet (Secrets fehlen) – übersprungen.");
  process.exit(0);
}
webpush.setVapidDetails("mailto:push@example.invalid", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// Ein Abo oder mehrere (JSON-Array oder ein Abo pro Zeile)
let subs;
try { subs = JSON.parse(PUSH_SUBSCRIPTIONS); }
catch { subs = PUSH_SUBSCRIPTIONS.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l)); }
if (!Array.isArray(subs)) subs = [subs];

const news = JSON.parse(await readFile(join(root, "news/data/news.json"), "utf8"));
const cfg = JSON.parse(await readFile(join(root, "news/feeds.json"), "utf8"));
const WMO = { 0: "☀️ klar", 1: "🌤 heiter", 2: "⛅ wolkig", 3: "☁️ bedeckt", 45: "🌫 Nebel", 48: "🌫 Nebel", 61: "🌧 Regen", 63: "🌧 Regen", 65: "🌧 Starkregen", 71: "🌨 Schnee", 73: "🌨 Schnee", 75: "❄️ starker Schnee", 80: "🌦 Schauer", 81: "🌦 Schauer", 85: "🌨 Schneeschauer", 95: "⛈ Gewitter" };

async function send(payload) {
  let ok = 0;
  for (const s of subs) {
    try { await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 6 * 3600 }); ok++; }
    catch (e) { console.log("Push fehlgeschlagen:", e.statusCode || e.message, e.statusCode === 410 ? "(Abo abgelaufen – in der App neu aktivieren)" : ""); }
  }
  console.log(`Gesendet an ${ok}/${subs.length} Gerät(e):`, payload.title);
}

if (mode === "briefing") {
  const b = news.briefing || {};
  const w = b.weather;
  const parts = [];
  if (w) parts.push(`${WMO[w.code] || ""} ${Math.round(w.min)}° bis ${Math.round(w.max)}°${w.snow > 0 ? `, ${w.snow} cm Neuschnee` : ""}`);
  if (b.lokal?.[0]) parts.push("📍 " + b.lokal[0].title);
  if (b.polizei?.length) parts.push(`🚓 ${b.polizei.length} Polizeimeldung${b.polizei.length > 1 ? "en" : ""}`);
  if (b.welt?.[0]) parts.push("🌍 " + b.welt[0].title);
  await send({ title: "☕ Guten Morgen – dein Briefing", body: parts.join("\n"), url: "./#briefing", tag: "briefing" });
}

if (mode === "polizei") {
  const pushedFile = join(root, "news/data/pushed.json");
  let pushed = [];
  try { pushed = JSON.parse(await readFile(pushedFile, "utf8")); } catch {}
  const radar = (PUSH_RADAR || "Berchtesgaden, Schönau, Königssee, Ramsau, Bischofswiesen, Marktschellenberg")
    .split(",").map((w) => w.trim()).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const radarRe = new RegExp("(" + radar.join("|") + ")", "i");
  const policeRe = new RegExp(cfg.policeKeywords, "i");
  const fresh = news.items.filter((i) =>
    (i.cat === "polizei" || (i.cat === "lokal" && policeRe.test(i.title + " " + i.summary))) &&
    radarRe.test(i.title + " " + i.summary) &&
    i.date && Date.now() - Date.parse(i.date) < 90 * 60000 &&
    !pushed.includes(i.link));
  for (const i of fresh.slice(0, 3)) {
    await send({ title: "🚓 Polizei · " + (i.title.match(radarRe)?.[0] || "Region"), body: i.title, url: "./#polizei", tag: i.link });
  }
  if (!fresh.length) console.log("Keine neuen Polizeimeldungen für den Radar.");
  pushed = [...fresh.map((i) => i.link), ...pushed].slice(0, 300);
  await writeFile(pushedFile, JSON.stringify(pushed));
}
