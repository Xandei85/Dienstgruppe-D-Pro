// Profistimme „Helmut“ (ElevenLabs v4 über Creative Claw) für den aktuellen Lagebericht.
// Creative Claw lässt sich nur über den Claude-Konnektor nutzen, nicht aus GitHub Actions.
// Deshalb vertont eine geplante Claude-Aufgabe morgens und abends den fertigen Bericht:
//
//   node scripts/apply-voice.mjs --texts
//       → JSON { key, done, scenes: ["Text Szene 1", …] }  (done = Helmut spricht schon)
//   node scripts/apply-voice.mjs --apply <ordner>
//       → nimmt <ordner>/s0.mp3, s1.mp3 … (eine Datei je Szene, gleiche Reihenfolge),
//         baut daraus die Sprecherdatei mit Zeitmarken und trägt sie in news/data/briefing.json ein.
import { readData, writeData, sealing } from "./sealed.mjs";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { synthesize, speakable } from "./tts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "news/data/briefing.json");
const PROVIDER = "creativeclaw";
const LABEL = "ElevenLabs v4 · Helmut (Creative Claw)";

const state = await readData(OUT);
const b = state.current;
if (!b) { console.error("Kein aktueller Lagebericht."); process.exit(1); }
// gleiche Szenen wie build-briefing.mjs: Meldungen + Schluss (ohne Einleitung)
const texts = (b.segments.length ? b.segments.map((s) => s.narration) : [b.intro]).concat(b.outro).map(speakable);

if (process.argv.includes("--texts")) {
  console.log(JSON.stringify({ key: b.key, done: b.audio?.provider === PROVIDER, chars: texts.join(" ").length, scenes: texts }, null, 1));
  process.exit(0);
}

const i = process.argv.indexOf("--apply");
if (i < 0 || !process.argv[i + 1]) { console.error("Aufruf: --texts oder --apply <ordner>"); process.exit(1); }
const dir = process.argv[i + 1];
const files = texts.map((_, k) => join(dir, `s${k}.mp3`));
const missing = files.filter((f) => !existsSync(f));
if (missing.length) { console.error("Es fehlen:", missing.join(", ")); process.exit(1); }

const name = `${b.key}-${Date.now().toString(36)}-helmut.mp3`;
const res = await synthesize(texts.map((text) => ({ text })), join(root, "news/data/audio", name), { provider: "files", files, filesLabel: LABEL });
if (!res) { console.error("Zusammenbau fehlgeschlagen."); process.exit(1); }
const old = b.audio?.src?.split("/").pop();
b.audio = { src: `data/audio/${name}`, duration: res.duration, voice: LABEL, provider: PROVIDER, scenes: res.scenes };
delete b.audioTried;
await writeData(OUT, state, 1);
if (old && old !== name && !state.archive?.some((a) => a.audio?.src?.endsWith(old))) await unlink(join(root, "news/data/audio", old)).catch(() => {});
console.log(`Lagebericht ${b.key}: Helmut eingetragen, ${res.duration.toFixed(0)} s, ${res.scenes.length} Szenen.`);
