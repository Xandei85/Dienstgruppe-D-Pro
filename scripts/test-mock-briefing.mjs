// Testlauf ohne echten Schlüssel: simuliert die Claude-API lokal und prüft den Lagebericht.
// node scripts/test-mock-briefing.mjs   (überschreibt news/data/briefing.json – danach nicht committen)
import { readData, writeData, sealing } from "./sealed.mjs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const PLACES = [["Naher Osten", "Golanhöhen", 33.0, 35.8, 3], ["Golfregion", "Straße von Hormus", 26.6, 56.3, 3], ["Karibik", "Havanna", 23.1, -82.4, 3], ["Osteuropa", "Kiew", 50.45, 30.5, 2], ["Europa", "London", 51.5, -0.1, 3], ["Nordamerika", "New York", 40.7, -74.0, 4], ["Heimat", "Berchtesgaden", 47.63, 13.0, 4]];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const r = JSON.parse(body);
    if (r.model !== "claude-haiku-5-5" || !r.output_config?.format?.schema?.properties?.segments) { res.writeHead(400); return res.end("{}"); }
    const user = r.messages[0].content;
    const items = [...user.matchAll(/^(m\d+) \| Bereich (\w+).*\nÜberschrift: (.*)/gm)].map((m) => ({ ref: m[1], tab: m[2], head: m[3] }));
    const world = items.filter((i) => i.tab !== "bgl" && i.tab !== "polizei").slice(0, 6);
    const home = items.find((i) => i.tab === "bgl");
    const segs = [...world, ...(home ? [home] : [])].map((i, k) => {
      const p = i.tab === "bgl" ? PLACES[6] : PLACES[k % 6];
      return { refs: [i.ref], region: p[0], place: p[1], lat: p[2], lon: p[3], zoom: p[4], headline: i.head.slice(0, 55), facts: ["Erster Stichpunkt im Test", "Zweiter Stichpunkt mit Zahl 700"], narration: `Testmeldung ${k + 1}. ${i.head}. Weitere Angaben liegen im Test nicht vor.`, level: ["hoch", "mittel", "niedrig"][k % 3] };
    });
    const out = { title: "Spannungen im Nahen Osten", overall: "angespannt", intro: "Guten Morgen. Hier ist Ihr Lagebericht für die letzten 12 Stunden. Im Mittelpunkt stehen der Nahe Osten und die Golfregion.", outro: "Das war die Lage. Einen guten Start in den Tag.", segments: segs };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: r.model, content: [{ type: "text", text: JSON.stringify(out) }], stop_reason: "end_turn", usage: { input_tokens: 5000, output_tokens: 1500 } }));
  });
});
server.listen(8788, () => {
  const p = spawn("node", ["scripts/build-briefing.mjs"], { stdio: "inherit", env: { ...process.env, BRIEFING_FORCE: "1", ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: "http://127.0.0.1:8788" } });
  p.on("exit", async (code) => {
    server.close();
    const b = (await readData(new URL("../news/data/briefing.json", import.meta.url))).current;
    const ok = code === 0 && b.ai && b.segments.length >= 5 && b.segments.every((s) => s.lat != null && s.sources.length) && b.next;
    console.log(ok ? `OK: ${b.segments.length} Ereignisse mit Koordinaten und Quellen` : "FEHLER", code);
    process.exit(ok ? 0 : 1);
  });
});
