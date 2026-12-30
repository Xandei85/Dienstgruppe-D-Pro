// Lagebericht-Video: spielt das Drehbuch aus data/briefing.json als animiertes Briefing ab –
// Weltkarte im Stil eines Lageraums, Kamerafahrt zu jedem Ereignis, Stichpunkte, Symbolbild,
// Untertitel und Sprecherstimme. Die Stimme ist eine fertige MP3-Datei, die der Server mit einer neuronalen
// Sprachsynthese erzeugt (data/audio/…, Zeitmarken je Szene in briefing.json → audio). Fehlt sie, liest das Gerät vor.
// Das Drehbuch schreibt der Server zweimal am Tag (scripts/build-briefing.mjs).
"use strict";
(() => {
  const URL_ = "data/briefing.json";
  const STORE = "lage-v1";
  const SEEN = "lage-seen";
  const MAP = window.WORLD_MAP;
  const TZ = "Europe/Berlin";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https:\/\//i.test(String(u || "")) ? String(u) : "");
  const load$ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save$ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let state = load$(STORE, null); // { current, archive }
  const proj = (lat, lon) => [((lon + 180) / 360) * 1000, ((90 - lat) / 180) * 500];
  const hm = (iso) => new Date(iso).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const dayShort = (iso) => new Date(iso).toLocaleDateString("de-DE", { timeZone: TZ, weekday: "short", day: "numeric", month: "numeric" });
  const LEVEL = { hoch: ["HOCH", "#ff5a52"], mittel: ["MITTEL", "#ffb547"], niedrig: ["NIEDRIG", "#4fd6a5"] };
  const OVERALL = { angespannt: "#ff5a52", "erhöht": "#ffb547", ruhig: "#4fd6a5" };
  const words = (s) => String(s || "").split(/\s+/).filter(Boolean).length;
  const minutes = (b) => b.audio?.duration ? Math.max(1, Math.round(b.audio.duration / 60)) : Math.max(1, Math.round(([b.intro, b.outro, ...b.segments.map((s) => s.narration)].reduce((n, t) => n + words(t), 0) / 2.4 + b.segments.length * 3 + 6) / 60));
  const find = (key) => (!key || state?.current?.key === key ? state?.current : (state?.archive || []).find((b) => b.key === key)) || null;
  const coordTxt = (lat, lon) => `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "N" : "S"}  ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "O" : "W"}`;

  // ---------------------------------------------------------------- Karte
  let grat = "";
  for (let lon = -180; lon <= 180; lon += 15) grat += `M${((lon + 180) / 360) * 1000} 0V500`;
  for (let lat = -75; lat <= 75; lat += 15) grat += `M0 ${((90 - lat) / 180) * 500}H1000`;
  const mapSvg = (cls, vb, extra = "") => MAP ? `<svg class="${cls}" viewBox="${vb}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path class="grat" d="${grat}"/><path class="land" d="${MAP.land}"/><path class="bord" d="${MAP.borders}"/>${extra}</svg>` : "";

  // ---------------------------------------------------------------- Karte auf der Startseite
  function cardHtml() {
    const b = state?.current;
    if (!b) return "";
    const seen = load$(SEEN, "") === b.key;
    const dots = b.segments.filter((s) => s.lat != null).map((s) => { const [x, y] = proj(s.lat, s.lon); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="${LEVEL[s.level]?.[1] || "#ffb547"}"/><circle class="pulse" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" stroke="${LEVEL[s.level]?.[1] || "#ffb547"}"/>`; }).join("");
    const prev = (state.archive || [])[0];
    const old = (Date.now() - Date.parse(b.generated)) / 3600e3 > 13;
    return `<section class="lageCard${old ? " old" : ""}">
      <a class="lcMain" href="#lage/${esc(b.key)}" aria-label="${esc(b.label)} abspielen">
        <div class="lcMap">${mapSvg("lcSvg", "0 30 1000 360", dots)}<span class="lcRec"><i></i>LAGE</span><span class="lcBtn"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg></span></div>
        <div class="lcBody">
          <div class="lcKick"><b>${esc(b.label)}</b><span>${esc(dayShort(b.generated))} · ${esc(hm(b.generated))} Uhr</span>${seen ? "" : `<span class="newDot">NEU</span>`}</div>
          <h2>${esc(b.title || "Die Lage der letzten 12 Stunden")}</h2>
          <p>Zeitraum ${esc(hm(b.from))}–${esc(hm(b.to))} Uhr · ${b.segments.length} Ereignisse · ca. ${minutes(b)} Min. · Gesamtlage <b style="color:${OVERALL[b.overall] || "#ffb547"}">${esc(b.overall)}</b></p>
          <ol>${b.segments.slice(0, 4).map((s) => `<li>${esc(s.headline)}</li>`).join("")}</ol>
        </div>
      </a>
      <div class="lcFoot">${b.next ? `<span>Nächster Lagebericht: ${esc(b.next.label.replace(/-Lagebericht$/, ""))}, ${esc(hm(b.next.at))} Uhr</span>` : ""}${prev ? `<a href="#lage/${esc(prev.key)}">Vorheriger: ${esc(prev.label)} ${esc(dayShort(prev.generated))}</a>` : ""}</div>
    </section>`;
  }
  function refreshCard() { document.querySelectorAll(".lageSlot").forEach((el) => { el.innerHTML = cardHtml(); }); }

  async function load() {
    try {
      const r = await fetch(`${URL_}?t=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) return;
      let j = await r.json();
      if (j?.sealed) j = window.Sealed ? await Sealed.open(j) : null; // verschlüsselt: erst nach dem Entsperren lesbar
      if (!j?.current) return;
      const changed = j.current.key !== state?.current?.key || j.current.generated !== state?.current?.generated;
      state = { current: j.current, archive: j.archive || [] };
      save$(STORE, state);
      if (changed) refreshCard();
    } catch {}
  }

  // ---------------------------------------------------------------- Sprecher
  const canSpeak = "speechSynthesis" in window;
  let voices = [];
  const loadVoices = () => { if (canSpeak) voices = speechSynthesis.getVoices().filter((v) => /^de/i.test(v.lang)); };
  if (canSpeak) { loadVoices(); speechSynthesis.addEventListener?.("voiceschanged", loadVoices); }
  function pickVoice() {
    const want = load$("ticker-settings", {}).voice;
    if (want) { const v = voices.find((x) => x.name === want); if (v) return v; }
    const score = (v) => (/premium|enhanced|neural|natural|online/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 3 : 0) + (/anna|helena|petra|markus|yannick|katja|conrad|vicki/i.test(v.name) ? 2 : 0) + (v.lang === "de-DE" ? 1 : 0) + (v.localService ? 0 : 1);
    return [...voices].sort((a, b) => score(b) - score(a))[0] || null;
  }
  const splitSentences = (t) => String(t || "").replace(/([^\d\s][.!?])\s+(?=[A-ZÄÖÜ„"])/g, "$1\u0001").split("\u0001").map((s) => s.trim()).filter(Boolean);

  // ---------------------------------------------------------------- Ton (leises Brummen + Signal bei Szenenwechsel)
  let ac = null, drone = null;
  function audioOn() {
    try {
      ac ||= new (window.AudioContext || window.webkitAudioContext)();
      ac.resume?.();
      if (drone) return;
      const g = ac.createGain(); g.gain.value = 0; g.connect(ac.destination);
      const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 180; f.connect(g);
      const os = [55, 82.4, 110.3].map((hz, k) => { const o = ac.createOscillator(); o.type = k ? "sine" : "sawtooth"; o.frequency.value = hz; o.connect(f); o.start(); return o; });
      g.gain.linearRampToValueAtTime(0.035, ac.currentTime + 2);
      drone = { g, os };
    } catch {}
  }
  function audioOff() {
    if (!drone || !ac) return;
    const d = drone; drone = null;
    d.g.gain.linearRampToValueAtTime(0, ac.currentTime + 0.4);
    setTimeout(() => d.os.forEach((o) => { try { o.stop(); } catch {} }), 600);
  }
  function blip(freq = 880) {
    if (!ac || muted) return;
    try {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = freq; o.type = "sine"; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.06, ac.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.18);
      o.start(); o.stop(ac.currentTime + 0.2);
    } catch {}
  }

  // ---------------------------------------------------------------- Abspieler
  let el = null, b = null, scenes = [], si = 0, li = 0, playing = false, started = false, muted = load$("lage-muted", false);
  let token = 0, timer = null, watchdog = null;
  // Sprecherdatei vom Server (bevorzugt) – steuert Szenen und Untertitel über die Abspielzeit
  let au = null, useAudio = false;
  const cam = { x: 500, y: 230, w: 1000 }, from = { ...cam }, to = { ...cam };
  let camT0 = 0, camDur = 1, raf = 0, box = { w: 1, h: 1 }, lastFrame = 0;

  function build() {
    el = document.createElement("div");
    el.className = "lage";
    el.id = "lage";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Lagebericht");
    el.innerHTML = `
      <div class="lgHud">
        <div class="lgBrand"><i class="lgRec"></i><b>LAGEZENTRUM</b><span>WATZMANN</span></div>
        <div class="lgClass">VERTRAULICH · PERSÖNLICHES BRIEFING</div>
        <div class="lgClock" id="lgClock"></div>
        <button class="lgX" id="lgClose" aria-label="Schließen"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="lgStage">
        <div class="lgMapBox" id="lgMapBox">
          <svg class="lgMap" id="lgMap" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <defs><radialGradient id="lgGlow"><stop offset="0" stop-color="#5fd0ff" stop-opacity=".35"/><stop offset="1" stop-color="#5fd0ff" stop-opacity="0"/></radialGradient></defs>
            <rect x="-2000" y="-1000" width="5000" height="2500" class="sea"/>
            <path class="grat" d="${grat}"/>
            ${MAP ? `<path class="land" d="${MAP.land}"/><path class="bord" d="${MAP.borders}"/>` : ""}
            <g id="lgCross" class="cross" style="display:none"><circle id="lgHalo" r="60" fill="url(#lgGlow)"/><path id="lgCrossPath"/></g>
            <g id="lgMarks"></g>
          </svg>
          <div class="lgScan"></div>
          <div class="lgTag" id="lgTag"></div>
          <div class="lgCoord" id="lgCoord"></div>
          <figure class="lgFeed" id="lgFeed" hidden><div class="lgFeedHead"><i></i>BILD · SYMBOLBILD</div><div class="lgFeedImg"><img id="lgImg" alt="" referrerpolicy="no-referrer"></div><figcaption id="lgCredit"></figcaption></figure>
        </div>
        <div class="lgPanel" id="lgPanel" aria-live="polite"></div>
      </div>
      <div class="lgSub" id="lgSub"></div>
      <div class="lgBar">
        <div class="lgProg" id="lgProg"></div>
        <div class="lgCtl">
          <button id="lgPrev" aria-label="Zurück"><svg viewBox="0 0 24 24"><path d="M6 5v14M19 5l-10 7 10 7z" fill="currentColor"/></svg></button>
          <button id="lgPlay" class="main" aria-label="Abspielen"></button>
          <button id="lgNext" aria-label="Weiter"><svg viewBox="0 0 24 24"><path d="M18 5v14M5 5l10 7-10 7z" fill="currentColor"/></svg></button>
          <span class="lgCount" id="lgCount"></span>
          <button id="lgMute" aria-label="Ton"></button>
        </div>
      </div>
      <div class="lgStart" id="lgStart"></div>`;
    document.body.appendChild(el);
    $("#lgClose", el).onclick = () => close(true);
    $("#lgPlay", el).onclick = () => (playing ? pause() : play());
    $("#lgPrev", el).onclick = () => go(li > 0 && si > 0 ? si : si - 1);
    $("#lgNext", el).onclick = () => go(si + 1);
    $("#lgMute", el).onclick = () => { muted = !muted; save$("lage-muted", muted); if (muted) audioOff(); else if (playing) audioOn(); updateCtl(); if (useAudio) { au.muted = muted; return; } if (playing) { stopLine(); speakLine(); } };
    $("#lgImg", el).onerror = () => { $("#lgFeed", el).hidden = true; };
    $("#lgProg", el).onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); go(Math.floor(((e.clientX - r.left) / r.width) * scenes.length)); };
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.stopPropagation(); close(true); }
      else if (e.key === " " && !/button/i.test(e.target.tagName)) { e.preventDefault(); playing ? pause() : play(); }
      else if (e.key === "ArrowRight") go(si + 1);
      else if (e.key === "ArrowLeft") go(si - 1);
    });
    new ResizeObserver(measure).observe($("#lgMapBox", el));
  }
  function measure() { const r = $("#lgMapBox", el).getBoundingClientRect(); box = { w: Math.max(1, r.width), h: Math.max(1, r.height) }; applyCam(); }

  function open(key) {
    const nb = find(key) || state?.current;
    if (!nb) return false;
    if (!el) build();
    if (b && b.key === nb.key && !el.hidden) return true;
    stopAll();
    b = nb;
    // Ohne Einleitung: das Video beginnt direkt mit der ersten Meldung (nur ohne Meldungen bleibt der Hinweistext)
    const segScenes = b.segments.map((s, k) => ({ kind: "seg", s, k, text: s.narration }));
    scenes = segScenes.length ? [...segScenes, { kind: "outro", text: b.outro }] : [{ kind: "intro", text: b.intro }, { kind: "outro", text: b.outro }];
    scenes.forEach((sc) => (sc.lines = splitSentences(sc.text)));
    si = 0; li = 0; started = false;
    setupAudio();
    el.hidden = false;
    document.body.classList.add("noScroll");
    document.title = b.label + " – Watzmann-Ticker";
    $("#lgMarks", el).innerHTML = b.segments.map((s, k) => {
      if (s.lat == null) return "";
      const [x, y] = proj(s.lat, s.lon);
      const c = LEVEL[s.level]?.[1] || "#ffb547";
      return `<g class="mk" data-k="${k}" data-x="${x}" data-y="${y}" style="--c:${c}"><circle class="ring" r="9"/><circle class="ring r2" r="9"/><circle class="dot" r="4.5"/><text x="9" y="-8">${String(k + 1).padStart(2, "0")}</text></g>`;
    }).join("");
    $("#lgProg", el).innerHTML = scenes.map(() => `<i><b></b></i>`).join("");
    measure();
    setCam(worldView(), 0);
    showScene(0, false);
    $("#lgStart", el).hidden = false;
    $("#lgStart", el).innerHTML = `<div class="lgStartIn">
        <div class="lgStartKick">${esc(b.label.toUpperCase())} · ${esc(dayShort(b.generated))} · ${esc(hm(b.generated))} UHR</div>
        <h2>${esc(b.title || "Lage")}</h2>
        <p>Was in den letzten ${esc(b.hours || 12)} Stunden passiert ist · ${b.segments.length} Ereignisse · ca. ${minutes(b)} Min.</p>
        <div class="lgEndBtns"><button class="lgGo" id="lgGo"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>Briefing starten</button><button class="lgGo ghost" id="lgSilent">Ohne Ton, mit Untertiteln</button></div>
        <p class="lgHint">${useAudio ? `Ton einschalten – gesprochen von einer KI-Sprecherstimme.` : canSpeak ? "Ton einschalten – der Lagebericht wird vorgelesen." : "Dieses Gerät kann nicht vorlesen – der Lagebericht läuft mit Untertiteln."}</p>
      </div>`;
    $("#lgGo", el).onclick = () => { if (muted) { muted = false; save$("lage-muted", false); } play(); };
    $("#lgSilent", el).onclick = () => { muted = true; save$("lage-muted", true); play(); };
    updateCtl();
    cancelAnimationFrame(raf); lastFrame = performance.now(); raf = requestAnimationFrame(frame);
    tickClock();
    setTimeout(() => $("#lgGo", el)?.focus(), 50);
    save$(SEEN, b.key);
    return true;
  }
  function close(nav) {
    if (!el || el.hidden) return;
    stopAll();
    cancelAnimationFrame(raf);
    el.hidden = true;
    document.body.classList.remove("noScroll");
    document.title = "Watzmann-Ticker";
    refreshCard();
    if (nav && /^#lage/.test(location.hash)) location.hash = "#" + (window.Lage.backTab?.() || "top");
  }
  const isOpen = () => !!el && !el.hidden;

  // ---- Wiedergabe
  function play() {
    if (!b) return;
    $("#lgStart", el).hidden = true;
    if (!started) { started = true; si = 0; li = 0; }
    if (si >= scenes.length) { si = 0; li = 0; showScene(0, true); }
    playing = true;
    if (!muted) audioOn();
    updateCtl();
    if (useAudio) {
      au.muted = muted;
      const sc = scenes[si];
      if (sc?.t && (au.currentTime < sc.t.start - 0.3 || au.currentTime > sc.t.end + 1)) seekAudio(sc.t.start);
      au.play().catch(() => { useAudio = false; speakLine(); }); // Datei nicht abspielbar → Gerätestimme
      return;
    }
    speakLine();
  }
  function pause() { playing = false; if (au) au.pause(); stopLine(); audioOff(); updateCtl(); }

  // ---- Sprecherdatei
  // Springen geht erst, wenn die Datei ihre Länge kennt – sonst beim Laden nachholen
  function seekAudio(t) {
    au.currentTime = t;
    if (au.readyState < 1 || Math.abs(au.currentTime - t) > 0.5) au.addEventListener("loadedmetadata", () => { au.currentTime = t; }, { once: true });
  }
  function setupAudio() {
    if (au) { au.pause(); au.removeAttribute("src"); au.load(); }
    const a = b.audio;
    // ältere Sprecherdateien enthalten noch die gesprochene Einleitung: deren Zeitmarke überspringen
    const marks = a?.scenes?.length === scenes.length + 1 && b.segments.length ? a.scenes.slice(1) : a?.scenes;
    useAudio = !!(a && a.src && /^data\/audio\/[\w.-]+\.mp3$/.test(a.src) && marks?.length === scenes.length);
    if (!useAudio) return;
    scenes.forEach((sc, k) => {
      sc.t = marks[k];
      // Untertitel: Zeit der Szene nach Länge der Sätze aufteilen
      const total = sc.lines.reduce((n, l) => n + l.length + 12, 0) || 1;
      let acc = sc.t.start;
      sc.lineAt = sc.lines.map((l) => { const st = acc; acc += ((l.length + 12) / total) * (sc.t.end - sc.t.start); return st; });
    });
    au ||= new Audio();
    au.preload = "auto";
    au.src = a.src;
    au.ontimeupdate = onTime;
    au.onended = () => { if (playing) finish(); };
    au.onerror = () => { if (!useAudio) return; useAudio = false; if (playing) { stopLine(); speakLine(); } };
    if ("mediaSession" in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: b.title || b.label, artist: b.label + " · Watzmann-Ticker", album: "Lagebericht" });
        navigator.mediaSession.setActionHandler("play", () => play());
        navigator.mediaSession.setActionHandler("pause", () => pause());
        navigator.mediaSession.setActionHandler("nexttrack", () => go(si + 1));
        navigator.mediaSession.setActionHandler("previoustrack", () => go(si - 1));
      } catch {}
    }
  }
  function onTime() {
    if (!useAudio || !playing) return;
    const t = au.currentTime;
    let n = 0;
    for (let k = 0; k < scenes.length; k++) if (t >= scenes[k].t.start - 0.35) n = k;
    if (n !== si) { si = n; li = -1; showScene(si, true); }
    const sc = scenes[si];
    let l = 0;
    for (let k = 0; k < sc.lineAt.length; k++) if (t >= sc.lineAt[k]) l = k;
    if (l !== li) { li = l; $("#lgSub", el).innerHTML = sc.lines[li] ? `<span>${esc(sc.lines[li])}</span>` : ""; }
    const bars = el.querySelectorAll("#lgProg b");
    bars.forEach((x, k) => { const s2 = scenes[k].t; x.style.width = k < si ? "100%" : k > si ? "0%" : Math.max(0, Math.min(100, ((t - s2.start) / Math.max(0.1, s2.end - s2.start)) * 100)).toFixed(1) + "%"; });
  }
  function stopLine() { token++; clearTimeout(timer); clearTimeout(watchdog); if (canSpeak) speechSynthesis.cancel(); }
  function stopAll() { playing = false; if (au) au.pause(); stopLine(); audioOff(); }
  function go(n) {
    if (!b) return;
    n = Math.max(0, Math.min(scenes.length - 1, n));
    stopLine();
    if (!started) { started = true; $("#lgStart", el).hidden = true; }
    si = n; li = 0;
    showScene(si, true);
    if (useAudio) { seekAudio(scenes[si].t.start); li = -1; if (playing) au.play().catch(() => {}); else updateCtl(); return; }
    if (playing) speakLine(); else updateCtl();
  }
  function speakLine() {
    if (!playing) return;
    const sc = scenes[si];
    if (!sc) return finish();
    const line = sc.lines[li];
    if (line == null) return nextScene();
    $("#lgSub", el).innerHTML = `<span>${esc(line)}</span>`;
    progress();
    const my = ++token;
    const est = Math.max(1600, words(line) * 400);
    const done = () => { if (my !== token) return; clearTimeout(watchdog); li++; timer = setTimeout(() => my === token && speakLine(), 250); };
    if (muted || !canSpeak) { timer = setTimeout(done, est); return; }
    const u = new SpeechSynthesisUtterance(line);
    u.lang = "de-DE"; u.rate = 1.12; u.pitch = 1;
    const v = pickVoice(); if (v) u.voice = v;
    u.onend = done;
    u.onerror = (e) => { if (e.error === "interrupted" || e.error === "canceled") return; done(); };
    speechSynthesis.speak(u);
    watchdog = setTimeout(done, est * 2.2 + 4000); // falls die Stimme hängen bleibt
  }
  function nextScene() {
    if (si >= scenes.length - 1) return finish();
    si++; li = 0;
    showScene(si, true);
    const my = token;
    timer = setTimeout(() => my === token && speakLine(), 900);
  }
  function finish() {
    playing = false; stopLine(); audioOff(); updateCtl();
    si = scenes.length;
    progress();
    $("#lgSub", el).innerHTML = "";
    $("#lgStart", el).hidden = false;
    $("#lgStart", el).innerHTML = `<div class="lgStartIn"><div class="lgStartKick">ENDE DES LAGEBERICHTS</div><h2>${esc(b.title || "")}</h2>
      ${b.next ? `<p>Nächster Lagebericht: ${esc(b.next.label)}, ${esc(dayShort(b.next.at))} ${esc(hm(b.next.at))} Uhr</p>` : ""}
      <div class="lgEndBtns"><button class="lgGo" id="lgAgain"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>Nochmal</button><button class="lgGo ghost" id="lgDone">Zur Startseite</button></div></div>`;
    $("#lgAgain", el).onclick = () => { started = false; si = 0; li = 0; if (useAudio) seekAudio(scenes[0].t.start); showScene(0, true); play(); };
    $("#lgDone", el).onclick = () => close(true);
    setCam(worldView(), 2200);
  }
  function updateCtl() {
    if (!el) return;
    $("#lgPlay", el).innerHTML = playing ? `<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>`;
    $("#lgPlay", el).setAttribute("aria-label", playing ? "Pause" : "Abspielen");
    $("#lgMute", el).innerHTML = muted ? `<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M16 9l5 6M21 9l-5 6"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`;
    $("#lgMute", el).setAttribute("aria-label", muted ? "Ton an" : "Ton aus");
    $("#lgCount", el).textContent = scenes[si]?.kind === "seg" ? `${String(scenes[si].k + 1).padStart(2, "0")} / ${String(b.segments.length).padStart(2, "0")}` : scenes[si]?.kind === "intro" ? "LAGE" : "ENDE";
  }
  function progress() {
    if (useAudio && playing) return;
    const bars = el.querySelectorAll("#lgProg b");
    bars.forEach((x, k) => { const sc = scenes[k]; x.style.width = k < si ? "100%" : k > si ? "0%" : Math.round(((li + 0.5) / Math.max(1, sc.lines.length)) * 100) + "%"; });
  }

  // ---- Szenen
  function showScene(n, sound) {
    const sc = scenes[n];
    if (!sc) return;
    if (sound) blip(sc.kind === "seg" ? 880 : 660);
    el.querySelectorAll(".mk").forEach((m) => m.classList.toggle("on", sc.kind === "seg" && +m.dataset.k === sc.k));
    el.querySelectorAll(".mk").forEach((m) => m.classList.toggle("dim", sc.kind === "seg" && +m.dataset.k !== sc.k));
    const panel = $("#lgPanel", el);
    const feed = $("#lgFeed", el);
    feed.hidden = true;
    $("#lgCross", el).style.display = "none";
    $("#lgCoord", el).textContent = "";
    $("#lgTag", el).innerHTML = "";
    if (sc.kind === "intro") {
      panel.innerHTML = `<div class="pKick">${esc(b.label.toUpperCase())}</div>
        <h1 class="pTitle">${esc(b.title || "Lage")}</h1>
        <div class="pMeta"><span>ZEITRAUM ${esc(hm(b.from))}–${esc(hm(b.to))} UHR</span><span class="pLvl" style="--c:${OVERALL[b.overall] || "#ffb547"}">GESAMTLAGE: ${esc(String(b.overall).toUpperCase())}</span></div>
        <ol class="pAgenda">${b.segments.map((s, k) => `<li style="--d:${k * 120 + 300}ms"><b>${String(k + 1).padStart(2, "0")}</b><span>${esc(s.headline)}</span><i style="background:${LEVEL[s.level]?.[1] || "#ffb547"}"></i></li>`).join("")}</ol>`;
      $("#lgTag", el).innerHTML = `<b>WELTLAGE</b> · ${b.segments.length} EREIGNISSE`;
      setCam(worldView(), started ? 1800 : 0);
    } else if (sc.kind === "outro") {
      panel.innerHTML = `<div class="pKick">ABSCHLUSS</div><h1 class="pTitle">Ende des Lageberichts</h1>
        <p class="pText">${esc(b.outro)}</p>
        ${b.next ? `<div class="pMeta"><span>NÄCHSTER LAGEBERICHT ${esc(hm(b.next.at))} UHR</span></div>` : ""}
        <p class="pSmall">${b.ai ? `Drehbuch und Sprechertext mit KI (${esc(b.model || "Claude")}) ausschließlich aus den Meldungen des Tickers erstellt. Fehler sind möglich – im Zweifel gilt die Originalquelle.` : "Zusammengestellt aus den Meldungen des Tickers."} ${b.audio?.voice ? ` Stimme: ${esc(b.audio.voice)}.` : ""} Karte: Natural Earth. Fotos: Wikimedia Commons, Symbolbilder.</p>`;
      $("#lgTag", el).innerHTML = `<b>ENDE</b>`;
      setCam(worldView(), 2000);
    } else {
      const s = sc.s;
      const [lvl, col] = LEVEL[s.level] || LEVEL.mittel;
      const link = articleLink(s);
      panel.innerHTML = `<div class="pKick"><span class="pNum">${String(sc.k + 1).padStart(2, "0")}/${String(b.segments.length).padStart(2, "0")}</span><span>${esc((s.region || "").toUpperCase())}</span><span class="pLvl" style="--c:${col}">${lvl}</span></div>
        <h1 class="pHead" id="pHead"></h1>
        ${s.place ? `<div class="pPlace">${esc(s.place)}${s.lat != null ? ` · <span>${esc(coordTxt(s.lat, s.lon))}</span>` : ""}</div>` : ""}
        <ul class="pFacts">${(s.facts || []).map((f, k) => `<li style="--d:${900 + k * 450}ms">${esc(f)}</li>`).join("")}</ul>
        <div class="pSrc">${s.sourceCount > 1 ? `${s.sourceCount} unabhängige Quellen` : "Eine Quelle"}${(s.sources || []).length ? ": " + s.sources.slice(0, 3).map((x) => esc(x.name)).join(", ") : ""}${link ? ` · <a ${link} class="pLink">Artikel lesen ›</a>` : ""}</div>`;
      typeText($("#pHead", el), s.headline);
      const pl = panel.querySelector(".pLink");
      if (pl) pl.onclick = () => pause();
      $("#lgTag", el).innerHTML = `<b>${esc((s.region || "").toUpperCase())}</b>${s.place ? " · " + esc(s.place.toUpperCase()) : ""}`;
      if (s.lat != null) {
        const [x, y] = proj(s.lat, s.lon);
        $("#lgCross", el).style.display = "";
        $("#lgCross", el).dataset.x = x; $("#lgCross", el).dataset.y = y;
        $("#lgCoord", el).textContent = coordTxt(s.lat, s.lon);
        const wv = [0, 560, 300, 150, 80][s.zoom || 2] || 300;
        setCam({ x, y, w: wv }, 2200);
      } else setCam(worldView(), 1800);
      const img = s.image && safeUrl(s.image.src);
      if (img) {
        $("#lgImg", el).src = img;
        $("#lgCredit", el).innerHTML = `${s.image.author && s.image.author !== "unbekannt" ? esc(s.image.author) + " · " : ""}${esc(s.image.license || "")} · Wikimedia Commons`;
        feed.hidden = false;
        feed.classList.remove("in"); void feed.offsetWidth; feed.classList.add("in");
      }
    }
    panel.classList.remove("in"); void panel.offsetWidth; panel.classList.add("in");
    updateCtl();
    progress();
  }
  // Link zum ausführlichen Artikel im Ticker (falls noch vorhanden), sonst zur Originalquelle
  function articleLink(s) {
    const data = window.Lage.getData?.();
    const i = (data?.tabs?.[s.tab] || []).findIndex((x) => x.id === s.storyId);
    if (i >= 0) return `href="#${esc(s.tab)}/${i}"`;
    const u = safeUrl(s.sources?.[0]?.url);
    return u ? `href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : "";
  }
  let typeTimer = 0;
  function typeText(node, text) {
    clearInterval(typeTimer);
    if (reduced) { node.textContent = text; return; }
    let n = 0;
    node.innerHTML = `<span></span><i class="caret"></i>`;
    const sp = node.firstChild;
    typeTimer = setInterval(() => { n += 2; sp.textContent = text.slice(0, n); if (n >= text.length) { clearInterval(typeTimer); node.querySelector(".caret")?.remove(); } }, 28);
  }

  // ---- Kamera
  const worldView = () => ({ x: 500, y: 215, w: Math.min(1000, Math.max(560, 1000 * (box.w / box.h) / 2.4)) });
  function setCam(t, dur) {
    Object.assign(from, cam); Object.assign(to, t);
    camT0 = performance.now(); camDur = reduced ? 1 : Math.max(1, dur);
    if (dur <= 0) { Object.assign(cam, t); applyCam(); }
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function frame(now) {
    const dt = Math.min(100, now - lastFrame); lastFrame = now;
    const t = Math.min(1, (now - camT0) / camDur);
    if (t < 1) {
      const e = ease(t);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const bump = Math.min(500, dist * 0.9) * Math.sin(Math.PI * t) * (dist > 60 ? 1 : 0); // bei weiten Wegen kurz herauszoomen
      cam.x = from.x + (to.x - from.x) * e;
      cam.y = from.y + (to.y - from.y) * e;
      cam.w = Math.min(1100, from.w + (to.w - from.w) * e + bump);
    } else if (playing && !reduced) cam.w *= 1 - 0.000012 * dt; // langsames Heranfahren
    applyCam();
    if (now - (frame.c || 0) > 1000) { frame.c = now; tickClock(); }
    raf = requestAnimationFrame(frame);
  }
  function applyCam() {
    if (!el) return;
    const w = cam.w, h = (w * box.h) / box.w;
    $("#lgMap", el).setAttribute("viewBox", `${(cam.x - w / 2).toFixed(2)} ${(cam.y - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    const k = w / box.w; // Karteneinheiten je Bildschirmpunkt → Markierungen bleiben gleich groß
    el.querySelectorAll(".mk").forEach((m) => m.setAttribute("transform", `translate(${m.dataset.x} ${m.dataset.y}) scale(${k.toFixed(4)})`));
    const c = $("#lgCross", el);
    if (c.style.display !== "none") {
      const x = +c.dataset.x, y = +c.dataset.y, g = 16 * k;
      $("#lgCrossPath", el).setAttribute("d", `M${x - 4000} ${y}H${x - g}M${x + g} ${y}H${x + 4000}M${x} ${y - 4000}V${y - g}M${x} ${y + g}V${y + 4000}`);
      $("#lgHalo", el).setAttribute("cx", x); $("#lgHalo", el).setAttribute("cy", y); $("#lgHalo", el).setAttribute("r", 70 * k);
    }
  }
  function tickClock() {
    if (!el) return;
    const d = new Date();
    $("#lgClock", el).innerHTML = `<b>${d.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" })}</b> ${d.toLocaleDateString("de-DE", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" })} MEZ`;
  }

  window.Lage = { load, cardHtml, refreshCard, open, close, isOpen, voices: () => (loadVoices(), voices), getData: null, backTab: null, current: () => state?.current || null };
})();
