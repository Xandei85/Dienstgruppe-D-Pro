// Sprecherstimme für den Lagebericht: macht aus den Texten der Szenen eine MP3-Datei mit Zeitmarken.
// Läuft nur in GitHub Actions (braucht ffmpeg, auf den GitHub-Rechnern vorinstalliert).
//
// Stimmen, in dieser Reihenfolge (die erste, die funktioniert, wird genommen):
//   1. ElevenLabs v4 (Profistimme)   – wenn das Secret ELEVENLABS_API_KEY gesetzt ist (Studio-Qualität, Guthaben/Abo nötig)
//   2. OpenAI  gpt-4o-mini-tts      – wenn das Secret OPENAI_API_KEY gesetzt ist (sehr natürlich, ca. 1–2 Cent je Lagebericht)
//   3. Piper „Thorsten“ (neuronal)   – kostenlos, läuft direkt auf dem GitHub-Rechner, kein Schlüssel nötig
// Welche genommen wird, lässt sich in news/ticker-sources.json → briefing.tts.provider festlegen ("auto" = obige Reihenfolge).
import { execFile } from "node:child_process";
import { mkdir, writeFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);
const log = (...a) => console.log("[Stimme]", ...a);

const DEFAULTS = {
  provider: "auto",
  // OpenAI
  openaiModel: "gpt-4o-mini-tts",
  openaiVoice: "onyx",
  openaiInstructions: "Sprich Deutsch wie ein erfahrener Nachrichtensprecher im Fernsehen: ruhig, klar, sachlich und souverän, in zügigem, flüssigem Tempo. Natürliche Betonung, kurze Pausen zwischen den Sätzen, keine Übertreibung.",
  // ElevenLabs
  elevenModel: "eleven_v4",
  elevenVoice: "JiW03c2Gt43XNUQAumRP", // die Profistimme aus dem Creative-Claw-Projekt (ElevenLabs-Bibliothek)
  // Piper (kostenlos)
  piperVoice: "de_DE-thorsten-high",
  lengthScale: 0.82, // < 1 = schneller sprechen
  sentenceSilence: 0.22,
  // Ausgabe
  gap: 0.7, // Sekunden Pause zwischen den Szenen
  bitrate: "48k",
};

async function ffprobeDuration(file) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return +(+stdout.trim()).toFixed(3);
}

// ---------------------------------------------------------------- Anbieter
async function openai(text, out, o) {
  const r = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: o.openaiModel, voice: o.openaiVoice, input: text, instructions: o.openaiInstructions, response_format: "wav", speed: 1.0 }),
    signal: AbortSignal.timeout(120e3),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 200)}`);
  await writeFile(out, Buffer.from(await r.arrayBuffer()));
}

async function eleven(text, out, o) {
  const voice = o.elevenVoice || "pNInz6obpgDQGcFmaJgB"; // „Adam“, männlich, spricht über Multilingual auch Deutsch
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY.trim(), "Content-Type": "application/json" },
    // v4 kennt nur stability und similarity_boost; ältere Modelle zusätzlich Stil und Tempo
    body: JSON.stringify({ text, model_id: o.elevenModel, language_code: "de", voice_settings: /v4/.test(o.elevenModel) ? { stability: 0.5, similarity_boost: 0.8 } : { stability: 0.55, similarity_boost: 0.8, style: 0.15, speed: 1.08 } }),
    signal: AbortSignal.timeout(120e3),
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const mp3 = out.replace(/\.wav$/, ".src.mp3");
  await writeFile(mp3, Buffer.from(await r.arrayBuffer()));
  await run("ffmpeg", ["-y", "-v", "error", "-i", mp3, out]);
}

// Piper: Programm (pip) und Stimme (Hugging Face) einmalig laden, danach aus dem Cache
let piperReady = null;
async function piperSetup(o, dir) {
  const bin = process.env.PIPER_BIN || "piper";
  try { await run(bin, ["--help"]); } catch { throw new Error("Piper ist nicht installiert (pip install piper-tts)"); }
  const vdir = process.env.PIPER_VOICES || join(dir, "voices");
  await mkdir(vdir, { recursive: true });
  const m = o.piperVoice.match(/^([a-z]{2})_([A-Z]{2})-(.+)-(x_low|low|medium|high)$/);
  if (!m) throw new Error("Ungültiger Piper-Stimmname: " + o.piperVoice);
  const [, fam, reg, name, q] = m;
  const model = join(vdir, o.piperVoice + ".onnx");
  for (const ext of [".onnx", ".onnx.json"]) {
    const f = join(vdir, o.piperVoice + ext);
    if (existsSync(f) && (await stat(f)).size > 1000) continue;
    const url = `https://huggingface.co/rhasspy/piper-voices/resolve/main/${fam}/${fam}_${reg}/${name}/${q}/${o.piperVoice}${ext}?download=true`;
    log("lade Stimme", o.piperVoice + ext);
    const r = await fetch(url, { signal: AbortSignal.timeout(180e3) });
    if (!r.ok) throw new Error(`Stimme nicht ladbar (${r.status})`);
    await writeFile(f, Buffer.from(await r.arrayBuffer()));
  }
  return { bin, model };
}
async function piper(text, out, o, dir) {
  piperReady ||= piperSetup(o, dir);
  const { bin, model } = await piperReady;
  const txt = out.replace(/\.wav$/, ".txt");
  await writeFile(txt, text.replace(/\s*\n\s*/g, " "));
  await run(bin, ["-m", model, "-i", txt, "-f", out, "--length-scale", String(o.lengthScale), "--sentence-silence", String(o.sentenceSilence)], { timeout: 180e3, maxBuffer: 1 << 24 });
}

// Fertige Sprecherdateien (z. B. von Creative Claw vertont): eine Datei je Szene, in o.files
async function files(text, out, o, dir, i) {
  if (!o.files?.[i]) throw new Error(`Sprecherdatei für Szene ${i + 1} fehlt`);
  await run("ffmpeg", ["-y", "-v", "error", "-i", o.files[i], out]);
}

const PROVIDERS = {
  files: { name: "Fertige Dateien", ok: (o) => !!o?.files?.length, fn: files, label: (o) => o.filesLabel || "Fertige Sprecherdateien" },
  openai: { name: "OpenAI gpt-4o-mini-tts", ok: () => !!process.env.OPENAI_API_KEY?.trim(), fn: openai, label: (o) => `OpenAI ${o.openaiModel} (${o.openaiVoice})` },
  elevenlabs: { name: "ElevenLabs", ok: () => !!process.env.ELEVENLABS_API_KEY?.trim(), fn: eleven, label: (o) => `ElevenLabs ${o.elevenModel}, Profistimme` },
  piper: { name: "Piper", ok: () => true, fn: piper, label: (o) => `Piper (${o.piperVoice}), freie neuronale Stimme` },
};

// Aussprache-Hilfen: Abkürzungen ausschreiben, damit keine Stimme „U-S-A“ buchstabiert oder Zeichen vorliest
export function speakable(t) {
  return String(t || "")
    .replace(/\bz\.\s?B\./g, "zum Beispiel").replace(/\bu\.\s?a\./g, "unter anderem").replace(/\bd\.\s?h\./g, "das heißt")
    .replace(/\bca\./g, "circa").replace(/\bNr\./g, "Nummer").replace(/\bMio\./g, "Millionen").replace(/\bMrd\./g, "Milliarden")
    .replace(/(\d)\s?%/g, "$1 Prozent").replace(/(\d)\s?°C?/g, "$1 Grad").replace(/(\d)\s?km\/h/g, "$1 Kilometer pro Stunde")
    .replace(/[„“"»«]/g, "").replace(/\s*[–—]\s*/g, ", ").replace(/\s+/g, " ").trim();
}

/**
 * scenes: [{ text }] → { file, duration, provider, scenes: [{ start, end }] } oder null, wenn keine Stimme klappt.
 * outFile: Ziel-MP3 (wird überschrieben)
 */
export async function synthesize(scenes, outFile, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  try { await run("ffmpeg", ["-version"]); } catch { log("ffmpeg fehlt – keine Sprecherdatei."); return null; }
  const dir = join(tmpdir(), "lage-tts-" + process.pid + "-" + Date.now());
  await mkdir(dir, { recursive: true });
  try {

  const order = o.provider === "files" ? ["files"] : o.provider && o.provider !== "auto" ? [o.provider, "piper"] : ["elevenlabs", "openai", "piper"];
  for (const id of [...new Set(order)]) {
    const p = PROVIDERS[id];
    if (!p || !p.ok(o)) continue;
    try {
      const parts = [];
      for (let i = 0; i < scenes.length; i++) {
        const text = speakable(scenes[i].text);
        const raw = join(dir, `s${i}.wav`), norm = join(dir, `n${i}.wav`);
        if (!text) { await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", "0.5", norm]); parts.push(norm); continue; }
        await p.fn(text, raw, o, dir, i);
        // einheitliches Format, Stille am Rand abschneiden
        await run("ffmpeg", ["-y", "-v", "error", "-i", raw, "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse", "-ar", "24000", "-ac", "1", norm]);
        parts.push(norm);
      }
      // Zeitmarken berechnen und alles mit Pausen zusammenfügen
      const gap = join(dir, "gap.wav");
      await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", String(o.gap), gap]);
      const marks = [];
      let t = 0.4;
      const list = [join(dir, "lead.wav")];
      await run("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", "0.4", list[0]]);
      for (const f of parts) {
        const d = await ffprobeDuration(f);
        marks.push({ start: +t.toFixed(2), end: +(t + d).toFixed(2) });
        t += d + o.gap;
        list.push(f, gap);
      }
      const listFile = join(dir, "list.txt");
      await writeFile(listFile, list.map((f) => `file '${f}'`).join("\n"));
      // Lautheit angleichen (Sendenorm), Mono-MP3 für kleine Dateien
      await run("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "24000", "-ac", "1", "-c:a", "libmp3lame", "-b:a", o.bitrate, outFile]);
      const duration = await ffprobeDuration(outFile);
      log(`${p.name}: ${scenes.length} Szenen, ${duration.toFixed(0)} s`);
      return { duration, provider: id, voice: p.label(o), scenes: marks };
    } catch (e) {
      log(`${p.name} fehlgeschlagen:`, e.message);
    }
  }
  return null;
  } finally { await rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

// Zum Ausprobieren: node scripts/tts.mjs "Guten Morgen." out.mp3
if (process.argv[1]?.endsWith("tts.mjs") && process.argv[2]) {
  const r = await synthesize([{ text: process.argv[2] }], process.argv[3] || "test.mp3");
  console.log(r);
}
