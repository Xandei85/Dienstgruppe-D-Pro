// Testlauf ohne echten Schlüssel: simuliert die Claude-API lokal und prüft den KI-Teil des Tickers.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
let calls = 0;
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    calls++;
    const r = JSON.parse(body);
    if (r.model !== "claude-haiku-5-5" || !r.output_config?.format?.schema) { res.writeHead(400); return res.end("{}"); }
    const user = r.messages[0].content;
    let out;
    if (r.output_config.format.schema.properties.events) {
      const ids = [...user.matchAll(/^(g\d+) \|/gm)].map((m) => m[1]);
      out = { events: ids.slice(0, 20).map((g, k) => ({ groups: [g], importance: 10 - (k % 10) })) };
    } else {
      const head = (user.match(/Überschrift: (.*)/) || [])[1] || "Test";
      const topic = /Polizei/.test(user) ? "Schönau am Königssee" : /Berchtesgadener Land/.test(user) ? "Berchtesgaden" : "Asansol";
      out = { headline: "TEST: " + head.slice(0, 60), teaser: "Vorspann im Test.", paragraphs: ["Erster Testabsatz mit zwei Sätzen. Noch ein Satz.", "Zweiter Testabsatz."], contradiction: false, category: /Polizei/.test(user) ? "Polizei" : "Politik", imageTopic: topic };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: r.model, content: [{ type: "text", text: JSON.stringify(out) }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 200 } }));
  });
});
server.listen(8787, () => {
  const run = (n) => new Promise((ok) => {
    const p = spawn("node", [...(process.env.MOCK_FETCH ? ["--import", process.env.MOCK_FETCH] : []), "scripts/build-ticker.mjs"], { stdio: "inherit", env: { ...process.env, ANTHROPIC_API_KEY: "test", ANTHROPIC_BASE_URL: "http://127.0.0.1:8787" } });
    p.on("exit", (code) => { console.log(`--- Lauf ${n} beendet (${code}), KI-Aufrufe bisher: ${calls}`); ok(code); });
  });
  (async () => {
    const a = await run(1);
    const before = calls;
    const b = await run(2); // zweiter Lauf direkt danach: es dürfen keine neuen Texte entstehen
    server.close();
    console.log(`Zweiter Lauf erzeugte ${calls - before} KI-Aufrufe (erwartet: 0)`);
    process.exit(a || b || (calls - before > 0 ? 1 : 0));
  })();
});
