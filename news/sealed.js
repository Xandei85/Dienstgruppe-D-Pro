// Zugangsschutz: entschlüsselt die Datendateien (data/ticker.json, data/briefing.json), die der Server mit dem
// Passwort aus dem Actions-Secret TICKER_PASSWORD verschlüsselt (scripts/sealed.mjs, gleiche Parameter).
// Gespeichert wird nur der daraus abgeleitete Schlüssel, und nur auf diesem Gerät – nie das Passwort.
"use strict";
window.Sealed = (() => {
  const SALT = "watzmann-ticker/v1", ITER = 310000, KEY = "ticker-key";
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let keyP = null;
  const stored = () => { const raw = localStorage.getItem(KEY); return raw ? (keyP ||= crypto.subtle.importKey("raw", b64(raw), "AES-GCM", false, ["decrypt"])) : null; };
  const decrypt = async (obj, key) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(obj.iv) }, key, b64(obj.data))));
  return {
    hasKey: () => !!localStorage.getItem(KEY),
    // unverschlüsselt → unverändert zurück; verschlüsselt ohne (passenden) Schlüssel → null
    async open(obj) {
      if (!obj?.sealed) return obj;
      const k = stored();
      if (!k) return null;
      try { return await decrypt(obj, await k); } catch { this.lock(); return null; } // Passwort wurde geändert
    },
    // Passwort an einer verschlüsselten Datei prüfen und den Schlüssel auf dem Gerät merken (wirft bei falschem Passwort)
    async unlock(password, sample) {
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.trim()), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(SALT), iterations: ITER }, base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
      const data = await decrypt(sample, key);
      localStorage.setItem(KEY, btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("raw", key)))));
      keyP = null;
      return data;
    },
    lock() { localStorage.removeItem(KEY); keyP = null; },
  };
})();
