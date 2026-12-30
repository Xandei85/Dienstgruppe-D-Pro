// Zugangsschutz für die Datendateien: Ist das Actions-Secret TICKER_PASSWORD gesetzt, werden ticker.json, briefing.json
// und der Zwischenspeicher mit AES-256-GCM verschlüsselt gespeichert. Das Repository ist öffentlich – ohne Passwort ist
// darin nichts lesbar. Die App entschlüsselt im Browser mit demselben Passwort (news/sealed.js, gleiche Parameter).
import { readFile, writeFile } from "node:fs/promises";
import { webcrypto as crypto } from "node:crypto";

export const SALT = "watzmann-ticker/v1";
export const ITER = 310000;
const PASSWORD = (process.env.TICKER_PASSWORD || "").trim();
export const sealing = PASSWORD.length > 0;

let keyP = null;
const key = () => (keyP ||= crypto.subtle.importKey("raw", new TextEncoder().encode(PASSWORD), "PBKDF2", false, ["deriveKey"])
  .then((k) => crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(SALT), iterations: ITER }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])));

export async function seal(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), new TextEncoder().encode(JSON.stringify(obj)));
  return { sealed: 1, iv: Buffer.from(iv).toString("base64"), data: Buffer.from(data).toString("base64") };
}
export async function unseal(obj) {
  if (!obj?.sealed) return obj;
  if (!sealing) throw new Error("Datei ist verschlüsselt, aber TICKER_PASSWORD fehlt");
  try {
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(obj.iv, "base64") }, await key(), Buffer.from(obj.data, "base64"))));
  } catch { throw new Error("Datei lässt sich mit TICKER_PASSWORD nicht entschlüsseln (Passwort geändert?)"); }
}
// Liest eine Datendatei, egal ob verschlüsselt oder nicht
export async function readData(path) { return unseal(JSON.parse(await readFile(path, "utf8"))); }
// Schreibt verschlüsselt, wenn ein Passwort gesetzt ist, sonst wie bisher als normales JSON
export async function writeData(path, obj, indent) { await writeFile(path, JSON.stringify(sealing ? await seal(obj) : obj, null, sealing ? 0 : indent)); }
