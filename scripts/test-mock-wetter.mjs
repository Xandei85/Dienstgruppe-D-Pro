// Testlauf ohne Internet: simuliert Open-Meteo und die Claude-API lokal und prüft den Wetterbericht.
// node scripts/test-mock-wetter.mjs   (überschreibt news/data/wetter.json – danach nicht committen)
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const hours = (days) => { const out = []; const d0 = new Date(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) + "T00:00"); for (let h = 0; h < days * 24; h++) { const d = new Date(d0.getTime() + h * 3600e3); out.push(d.toLocaleDateString("sv-SE") + "T" + String(d.getHours()).padStart(2, "0") + ":00"); } return out; };
const val = (v, i) => ({ temperature_2m: 2 + 6 * Math.sin((i % 24 - 8) / 24 * 6.28), dew_point_2m: -3, precipitation: i % 24 > 15 ? 0.4 : 0, precipitation_probability: 30, weather_code: i % 24 > 15 ? 61 : 2, cloud_cover: 50, cloud_cover_low: 20, cloud_cover_mid: 30, cloud_cover_high: 40,
  wind_speed_10m: 8, wind_direction_10m: 200, wind_gusts_10m: 25, freezing_level_height: 1800, cape: 20, lifted_index: 4, boundary_layer_height: 600, sunshine_duration: 1800, pressure_msl: 1015,
  temperature_850hPa: -1, wind_speed_850hPa: 18, wind_direction_850hPa: 220, temperature_700hPa: -9, wind_speed_700hPa: 35, wind_direction_700hPa: 240, relative_humidity_700hPa: 60 })[v] ?? 0;

const server = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/forecast") {
    const days = +u.searchParams.get("forecast_days") || 2;
    const t = hours(days);
    const lats = (u.searchParams.get("latitude") || "").split(",");
    const one = (k) => {
      const o = { latitude: +lats[k] };
      if (u.searchParams.get("hourly")) o.hourly = Object.fromEntries([["time", t], ...u.searchParams.get("hourly").split(",").map((v) => [v, t.map((_, i) => (v === "pressure_msl" ? 1015 + k * 2 : val(v, i)))])]);
      if (u.searchParams.get("daily")) { const dd = [...new Set(t.map((x) => x.slice(0, 10)))]; o.daily = Object.fromEntries([["time", dd], ...u.searchParams.get("daily").split(",").map((v) => [v, dd.map(() => (/sun(rise|set)/.test(v) ? dd[0] + "T07:50" : 3))])]); }
      return o;
    };
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(lats.length > 1 ? lats.map((_, k) => one(k)) : one(0)));
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const r = JSON.parse(body);
    const ok = r.model === "claude-sonnet-5-5" && /ICON-D2/.test(r.messages[0].content) && /Bozen–Innsbruck/.test(r.messages[0].content);
    const rep = { headline: "Wolkig, ab Nachmittag Regen", summary: "Test", today: { morning: "a", afternoon: "b", evening: "c" }, mountains: "m", flying: { rating: "schlecht", score: 1, summary: "Zu viel Höhenwind", wind: "w", foehn: "f", thermals: "t", cloudbase: "c", thunder: "keine", bestTime: "–", tips: ["x"] }, outlook: [{ day: "Freitag", text: "y" }], warnings: [], confidence: "mittel", modelNote: "n" };
    res.writeHead(ok ? 200 : 400, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: r.model, content: [{ type: "text", text: JSON.stringify(rep) }], stop_reason: "end_turn", usage: { input_tokens: 9000, output_tokens: 1200 } }));
  });
});
server.listen(8789, () => {
  const p = spawn("node", ["scripts/build-wetter.mjs"], { stdio: "inherit", env: { ...process.env, WETTER_FORCE: "1", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: "http://127.0.0.1:8789", OPEN_METEO_URL: "http://127.0.0.1:8789/forecast" } });
  p.on("exit", async (code) => {
    server.close();
    const w = JSON.parse(await readFile(new URL("../news/data/wetter.json", import.meta.url), "utf8"));
    const ok = code === 0 && w.ai && w.report?.flying?.rating && w.chart.length >= 24 && w.daily?.time?.length && w.models.length === 4 && w.foehn;
    console.log(ok ? `OK: Bericht „${w.report.headline}“, ${w.chart.length} Stundenwerte, ${w.models.length} Modelle` : "FEHLER", code);
    process.exit(ok ? 0 : 1);
  });
});
