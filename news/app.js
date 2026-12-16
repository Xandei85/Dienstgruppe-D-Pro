// Watzmann-Post – persönliche Nachrichten ohne Werbung.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const LAT = 47.6303, LON = 13.0013; // Berchtesgaden
  const READER = "https://r.jina.ai/";
  const PROXIES = [
    (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u),
  ];
  const DEFAULT_RADAR = "Berchtesgaden, Schönau, Königssee, Ramsau, Bischofswiesen, Marktschellenberg, Watzmann, Bad Reichenhall, Freilassing, Piding, Bayerisch Gmain, Obersalzberg, Jenner";
  const TABS = ["lokal", "polizei", "berge", "welt", "technik", "gemerkt", "briefing"];

  const store = {
    get(k, d) { try { const v = localStorage.getItem("wp." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("wp." + k, JSON.stringify(v)); } catch {} },
  };

  const state = {
    tab: location.hash.slice(1) || store.get("tab", "lokal"),
    cfg: null, items: [], webcams: [], generated: null, vapidPublicKey: null,
    read: new Set(store.get("read", [])),
    saved: store.get("saved", []),
    disabled: new Set(store.get("disabled", [])),
    radar: store.get("radar", DEFAULT_RADAR),
    showImages: store.get("showImages", true),
    hidePaid: store.get("hidePaid", false),
    cams: store.get("cams", ""),
    lastVisit: store.get("lastVisit", 0),
    imgCache: store.get("imgCache", {}),
    limit: 24, query: "", liveTried: false,
  };
  if (!TABS.includes(state.tab)) state.tab = "lokal";
  store.set("lastVisit", Date.now());

  let size = store.get("size", 19);
  const applySize = () => document.documentElement.style.setProperty("--readSize", size + "px");
  applySize();

  // ---------- Helfer ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const icon = (name) => ({
    bookmark: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg>',
    cam: '<svg viewBox="0 0 24 24"><path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/></svg>',
    info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/></svg>',
  }[name]);
  function ago(iso) {
    if (!iso) return "";
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return "gerade eben";
    if (m < 60) return `vor ${m} Min.`;
    if (m < 60 * 24) return `vor ${Math.round(m / 60)} Std.`;
    return new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  }
  const radarRe = () => {
    const w = state.radar.split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return w.length ? new RegExp("(" + w.join("|") + ")", "i") : null;
  };
  const policeRe = () => new RegExp(state.cfg?.policeKeywords || "polizei", "i");
  const isPolice = (i) => i.cat === "polizei" || (i.cat === "lokal" && policeRe().test(i.title + " " + i.summary));
  // Farbiger Platzhalter mit Quellen-Kürzel, wenn ein Artikel kein Foto hat
  function placeholder(i, bare) {
    let h = 0; for (const c of i.source || "x") h = (h * 31 + c.charCodeAt(0)) % 360;
    const bg = `background:linear-gradient(135deg,hsl(${h} 45% 45%),hsl(${(h + 50) % 360} 55% 28%))`;
    return bare ? `<div class="ph" style="${bg}"></div>`
      : `<div class="ph" style="${bg}"><svg viewBox="0 0 32 32"><path d="M2 26 L11 11 L15 16 L21 5 L30 26 Z"/></svg><span>${esc((i.source || "").replace(/\.(de|com|at|org)$/i, ""))}</span></div>`;
  }
  const imageOf = (i) => safeUrl(i.image) || safeUrl(state.imgCache[i.link]) || "";
  const pic = (i) => {
    if (!state.showImages) return "";
    const src = imageOf(i);
    return src ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.outerHTML=this.dataset.ph" data-ph="${esc(placeholder(i))}">` : placeholder(i);
  };

  // ---------- Daten laden ----------
  async function loadConfig() { state.cfg = await (await fetch("feeds.json", { cache: "no-cache" })).json(); }
  function applyData(d) {
    state.items = (d.items || []).filter((i) => i.cat !== "sport");
    state.generated = d.generated; state.webcams = d.webcams || []; state.vapidPublicKey = d.vapidPublicKey || null;
  }
  async function loadSnapshot() {
    try {
      const d = await (await fetch("data/news.json", { cache: "no-cache" })).json();
      if (d.items?.length) { applyData(d); store.set("cache", d); return true; }
    } catch {}
    const c = store.get("cache", null); // offline: letzte Ausgabe
    if (c?.items?.length) applyData(c);
    return false;
  }

  // Live-Abruf direkt aus dem Browser, wenn die Ausgabe veraltet ist
  async function fetchText(url) {
    for (const p of PROXIES) {
      try {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 12000);
        const r = await fetch(p(url), { signal: ctrl.signal }); clearTimeout(t);
        if (r.ok) { const txt = await r.text(); if (txt.includes("<")) return txt; }
      } catch {}
    }
    throw new Error("nicht erreichbar");
  }
  function parseFeed(xml, feed) {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const paidRe = new RegExp(state.cfg.paidPattern, "i");
    return [...doc.querySelectorAll("item, entry")].slice(0, 40).map((n) => {
      const get = (sel) => n.getElementsByTagName(sel)[0]?.textContent?.trim() || "";
      const linkEl = [...n.getElementsByTagName("link")].find((l) => !l.getAttribute("rel") || l.getAttribute("rel") === "alternate");
      const link = linkEl ? (linkEl.getAttribute("href") || linkEl.textContent.trim()) : "";
      let title = get("title");
      const src = get("source");
      if (src) title = title.replace(new RegExp("\\s[-–]\\s" + src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"), "");
      const tmp = new DOMParser().parseFromString(get("description") || get("summary") || get("content"), "text/html");
      const media = n.getElementsByTagName("media:content")[0] || n.getElementsByTagName("media:thumbnail")[0] || n.getElementsByTagName("enclosure")[0];
      const ts = Date.parse(get("pubDate") || get("dc:date") || get("published") || get("updated"));
      return {
        feed: feed.id, cat: feed.cat, source: src || feed.name, title, link,
        date: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
        summary: feed.url.includes("news.google.com") ? "" : (tmp.body.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300),
        image: media?.getAttribute("url") || tmp.querySelector("img")?.getAttribute("src") || "", paid: paidRe.test(title),
      };
    }).filter((i) => i.title && /^https?:/.test(i.link));
  }
  async function liveRefresh() {
    const btn = $("#refreshBtn"); btn.classList.add("spin"); btn.disabled = true;
    // Google-Feeds überspringen: deren Links löst nur der Abruf auf GitHub auf
    const feeds = state.cfg.feeds.filter((f) => !state.disabled.has(f.id) && !f.url.includes("news.google.com"));
    const results = await Promise.allSettled(feeds.map(async (f) => parseFeed(await fetchText(f.url), f)));
    const fresh = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    await loadSnapshot();
    if (fresh.length) {
      const known = new Map(state.items.map((i) => [i.link, i]));
      fresh.forEach((i) => { const k = known.get(i.link); if (k) Object.assign(i, { image: i.image || k.image, summary: i.summary || k.summary, paid: i.paid || k.paid }); });
      state.items = dedupe([...fresh, ...state.items]);
    }
    btn.classList.remove("spin"); btn.disabled = false; state.liveTried = true;
    render();
  }
  function dedupe(list) {
    const seen = new Set();
    return list.filter((i) => {
      const a = i.link.split("?")[0], b = i.title.toLowerCase().replace(/[^a-zäöüß0-9]/g, "");
      if (seen.has(a) || seen.has(b)) return false;
      seen.add(a); seen.add(b); return true;
    }).sort((x, y) => (y.date || "").localeCompare(x.date || ""));
  }

  // Fehlende Vorschaubilder der Regionalmeldungen nachladen (og:image, wird gespeichert)
  let imgQueue = [], imgBusy = false;
  function queueImages(list) {
    if (!state.showImages) return;
    list.filter((i) => !imageOf(i) && !(i.link in state.imgCache) && !i.link.includes("news.google.com")).slice(0, 10)
      .forEach((i) => { if (!imgQueue.includes(i)) imgQueue.push(i); });
    runImages();
  }
  async function runImages() {
    if (imgBusy) return; imgBusy = true;
    while (imgQueue.length) {
      const it = imgQueue.shift();
      try {
        const r = await fetch(READER + it.link, { headers: { Accept: "application/json", "X-Return-Format": "html", "X-Timeout": "15" } });
        const html = (await r.json()).data?.html || "";
        const m = html.match(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i);
        state.imgCache[it.link] = m ? m[1].replace(/&amp;/g, "&") : "";
      } catch { state.imgCache[it.link] = ""; }
      const keys = Object.keys(state.imgCache);
      if (keys.length > 400) keys.slice(0, keys.length - 400).forEach((k) => delete state.imgCache[k]);
      store.set("imgCache", state.imgCache);
      if (state.imgCache[it.link]) document.querySelectorAll(`[data-open="${CSS.escape(it.link)}"] .ph`).forEach((el) => {
        el.outerHTML = `<img src="${esc(state.imgCache[it.link])}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">`;
      });
      await new Promise((r) => setTimeout(r, 1200));
    }
    imgBusy = false;
  }

  // ---------- Auswahl je Reiter ----------
  function itemsFor(tab) {
    const rr = radarRe();
    let list = state.items.filter((i) => !state.disabled.has(i.feed));
    if (tab === "gemerkt") list = state.saved.slice();
    else if (tab === "polizei") list = list.filter(isPolice);
    else list = list.filter((i) => i.cat === tab);
    if (state.hidePaid) list = list.filter((i) => !i.paid);
    list.forEach((i) => { i._radar = rr ? rr.test(i.title + " " + i.summary) : false; });
    return list;
  }
  function searchItems() {
    const q = state.query.toLowerCase();
    return state.items.concat(state.saved).filter((i, k, a) => a.findIndex((x) => x.link === i.link) === k)
      .filter((i) => (i.title + " " + i.summary + " " + i.source).toLowerCase().includes(q));
  }

  // ---------- Bausteine ----------
  const isNew = (i) => i.date && state.lastVisit > 0 && Date.parse(i.date) > state.lastVisit && !state.read.has(i.link);
  const isSaved = (i) => state.saved.some((s) => s.link === i.link);
  const badges = (i) =>
    (isNew(i) ? '<span class="badge new">Neu</span>' : "") +
    (i._radar ? '<span class="badge radar">Radar</span>' : "") +
    (i.paid ? '<span class="badge paid">Abo</span>' : "");
  const meta = (i) => `<div class="meta">${badges(i)}<span>${esc(i.source)}</span>${i.date ? `<span class="dot">${esc(ago(i.date))}</span>` : ""}</div>`;
  const readCls = (i) => (state.read.has(i.link) ? " read" : "");
  const saveBtn = (i) => `<button class="save${isSaved(i) ? " on" : ""}" data-save="${esc(i.link)}" aria-label="Merken">${icon("bookmark")}</button>`;
  const card = (i, big) => `<a class="card${big ? " big" : ""}${readCls(i)}" href="${esc(i.link)}" data-open="${esc(i.link)}">
      ${state.showImages ? `<div class="pic">${pic(i)}</div>` : ""}
      <div class="body"><h3>${esc(i.title)}</h3>${i.summary ? `<p>${esc(i.summary)}</p>` : ""}${meta(i)}</div>${saveBtn(i)}</a>`;
  const item = (i, thumb = true) => `<a class="item${readCls(i)}" href="${esc(i.link)}" data-open="${esc(i.link)}">
      ${thumb && state.showImages ? `<div class="thumb">${pic(i)}</div>` : ""}<div><span class="t">${esc(i.title)}</span>${meta(i)}</div></a>`;
  const hero = (i) => `<a class="hero${readCls(i)}" href="${esc(i.link)}" data-open="${esc(i.link)}">
      ${imageOf(i) && state.showImages ? `<img src="${esc(imageOf(i))}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : placeholder(i, true)}
      <div class="ov"></div><div class="txt"><span class="kicker" style="color:#fff;opacity:.85">Aus der Region</span><h2>${esc(i.title)}</h2>${meta(i)}</div></a>`;
  const moreBtn = (n) => (n > state.limit ? `<button class="more" id="moreBtn">Mehr laden</button>` : "");
  const head = (t, sub = "") => `<div class="head"><h2>${t}</h2><span>${esc(sub)}</span></div>`;

  // ---------- Darstellung ----------
  function render() {
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
    const el = $("#content");
    if (state.query) {
      const list = searchItems();
      el.innerHTML = head(`Suche: „${esc(state.query)}“`, `${list.length} Treffer`) +
        (list.length ? `<div class="grid">${list.slice(0, state.limit).map((i) => card(i)).join("")}</div>${moreBtn(list.length)}` : `<p class="empty">Nichts gefunden.</p>`);
      return;
    }
    if (state.tab === "berge") return renderMountains(el);
    if (state.tab === "briefing") return renderBriefing(el);
    if (!state.items.length && state.tab !== "gemerkt") {
      el.innerHTML = state.liveTried
        ? `<div class="status err">Gerade konnten keine Nachrichten geladen werden.<br><br><button class="primary" id="retryBtn">Nochmal versuchen</button></div>`
        : `<div class="status"><span class="spinner"></span>Nachrichten werden geladen…</div>`;
      return;
    }
    if (state.tab === "lokal") return renderLocal(el);
    const list = itemsFor(state.tab);
    const titles = { polizei: ["Polizei & Einsätze", "Berchtesgadener Land"], welt: ["Welt & Deutschland", "Das Neueste"], technik: ["Technik", "IT, Netz & Wissenschaft"], gemerkt: ["Gemerkt", "Auch offline lesbar"] };
    const [t, sub] = titles[state.tab];
    let html = state.tab === "welt" ? briefingTeaser() : "";
    html += head(t, sub);
    html += list.length ? `<div class="grid">${list.slice(0, state.limit).map((i) => card(i)).join("")}</div>${moreBtn(list.length)}`
      : `<p class="empty">${state.tab === "gemerkt" ? "Noch nichts gemerkt – tippe beim Artikel auf das Lesezeichen." : "Keine Artikel."}</p>`;
    el.innerHTML = html;
    if (state.tab === "polizei") queueImages(list.slice(0, state.limit));
  }

  function renderLocal(el) {
    const all = itemsFor("lokal");
    const news = all.filter((i) => !isPolice(i)).sort((a, b) => (b._radar - a._radar) || (b.date || "").localeCompare(a.date || ""));
    // Aufmacher: neueste Radar-Meldung mit Foto, sonst die neueste
    const top = news.find((i) => i._radar && imageOf(i)) || news.find((i) => imageOf(i)) || news[0];
    const rest = news.filter((i) => i !== top);
    const police = itemsFor("polizei").slice(0, 6);
    const cams = allCams().slice(0, 4);
    el.innerHTML = `
      <div class="layout">
        <div>
          ${top ? hero(top) : `<p class="empty">Keine Meldungen aus der Region.</p>`}
          ${head("Berchtesgadener Land", `${news.length} Meldungen`)}
          <div class="grid">${rest.slice(0, state.limit).map((i) => card(i)).join("")}</div>
          ${moreBtn(rest.length)}
        </div>
        <aside>
          <section class="panel wx" id="weatherBox"><span class="sub">Wetter wird geladen…</span></section>
          <section class="panel"><h4>${icon("shield")} Polizeiticker</h4>
            ${police.map((i) => item(i, false)).join("") || `<p class="hint">Keine aktuellen Meldungen.</p>`}
            <a class="linkBtn" href="#polizei" data-tab-link="polizei">Alle Polizeimeldungen →</a></section>
          ${cams.length ? `<section class="panel"><h4>${icon("cam")} Webcams</h4><div class="cams" style="grid-template-columns:1fr 1fr;gap:8px">${cams.map(camTile).join("")}</div>
            <a class="linkBtn" href="#berge" data-tab-link="berge">Alle Webcams & Bergwetter →</a></section>` : ""}
        </aside>
      </div>`;
    renderWeather();
    queueImages([top, ...rest.slice(0, state.limit)].filter(Boolean));
  }

  // ---------- Briefing ----------
  function briefingTeaser() {
    const top = state.items.filter((i) => i.feed === "tagesschau" && !state.disabled.has(i.feed)).slice(0, 5);
    if (!top.length) return "";
    return `<section class="panel"><div class="kicker">Das Wichtigste in Kürze</div>${top.map((i) => item(i, false)).join("")}</section>`;
  }
  function renderBriefing(el) {
    const since = Date.now() - 24 * 3600e3, rr = radarRe();
    const recent = state.items.filter((i) => !state.disabled.has(i.feed) && (!i.date || Date.parse(i.date) > since));
    recent.forEach((i) => { i._radar = rr ? rr.test(i.title + " " + i.summary) : false; });
    const block = (t, list) => (list.length ? `<section class="panel"><h4>${t}</h4>${list.map((i) => item(i)).join("")}</section>` : "");
    const h = new Date().getHours();
    let wx = "";
    if (weather) {
      const d = weather.daily, w = WMO[d.weather_code[0]] || ["", ""];
      wx = `<p style="font-size:18px;margin:0 0 18px">${w[0]} Heute ${esc(w[1])}, ${Math.round(d.temperature_2m_min[0])}° bis ${Math.round(d.temperature_2m_max[0])}°${d.snowfall_sum[0] > 0 ? `, ${d.snowfall_sum[0]} cm Neuschnee` : ""}.</p>`;
    }
    el.innerHTML = `<div class="brief">
      <div class="kicker">${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}</div>
      <h1>${h < 11 ? "Guten Morgen" : h < 18 ? "Guten Tag" : "Guten Abend"}! Das Wichtigste der letzten 24 Stunden.</h1>${wx}
      ${block("📍 Aus der Region", recent.filter((i) => i.cat === "lokal" && !isPolice(i)).sort((a, b) => b._radar - a._radar).slice(0, 4))}
      ${block("🚓 Polizei", recent.filter(isPolice).slice(0, 4))}
      ${block("🌍 Welt", recent.filter((i) => i.feed === "tagesschau").slice(0, 5))}
      ${block("💻 Technik", recent.filter((i) => i.cat === "technik").slice(0, 3))}
      <p class="hint" style="text-align:center">Lesezeit etwa 3 Minuten</p></div>`;
  }

  // ---------- Wetter & Warnungen ----------
  const WMO = { 0: ["☀️", "klar"], 1: ["🌤", "heiter"], 2: ["⛅", "wolkig"], 3: ["☁️", "bedeckt"], 45: ["🌫", "Nebel"], 48: ["🌫", "Reifnebel"], 51: ["🌦", "Niesel"], 53: ["🌦", "Niesel"], 55: ["🌦", "Niesel"], 61: ["🌧", "Regen"], 63: ["🌧", "Regen"], 65: ["🌧", "starker Regen"], 66: ["🌧", "Eisregen"], 67: ["🌧", "Eisregen"], 71: ["🌨", "Schnee"], 73: ["🌨", "Schnee"], 75: ["❄️", "starker Schnee"], 77: ["🌨", "Graupel"], 80: ["🌦", "Schauer"], 81: ["🌦", "Schauer"], 82: ["⛈", "Starkregen"], 85: ["🌨", "Schneeschauer"], 86: ["🌨", "Schneeschauer"], 95: ["⛈", "Gewitter"], 96: ["⛈", "Gewitter"], 99: ["⛈", "Gewitter"] };
  let weather = null;
  async function loadWeather() {
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,sunrise,sunset&timezone=Europe%2FBerlin&forecast_days=3`;
      weather = await (await fetch(u)).json();
      const c = weather.current, w = WMO[c.weather_code] || ["", ""];
      $("#weatherMini").textContent = `${w[0]} ${Math.round(c.temperature_2m)}° Berchtesgaden`;
      renderWeather();
      if (state.tab === "briefing") render();
    } catch {}
  }
  function renderWeather() {
    const box = $("#weatherBox");
    if (!box || !weather) return;
    const c = weather.current, w = WMO[c.weather_code] || ["", ""], d = weather.daily;
    const day = (k) => (k === 0 ? "Heute" : new Date(d.time[k]).toLocaleDateString("de-DE", { weekday: "short" }));
    box.innerHTML = `<div class="sub">Berchtesgaden · jetzt</div>
      <div class="now"><span class="ic">${w[0]}</span><span class="t">${Math.round(c.temperature_2m)}°</span>
      <span class="sub">${esc(w[1])}<br>gefühlt ${Math.round(c.apparent_temperature)}° · Wind ${Math.round(c.wind_speed_10m)} km/h</span></div>
      <div class="days">${d.time.map((_, k) => `<div><b>${day(k)}</b><br>${(WMO[d.weather_code[k]] || [""])[0]} ${Math.round(d.temperature_2m_max[k])}° / ${Math.round(d.temperature_2m_min[k])}°${d.snowfall_sum[k] > 0 ? `<br>❄ ${d.snowfall_sum[k]} cm` : ""}</div>`).join("")}</div>`;
  }
  async function loadAlerts() {
    try {
      const d = await (await fetch(`https://api.brightsky.dev/alerts?lat=${LAT}&lon=${LON}`)).json();
      const list = (d.alerts || []).filter((a) => !a.expires || Date.parse(a.expires) > Date.now());
      $("#alerts").innerHTML = list.map((a) => `<div class="alert${/severe|extreme/.test(a.severity) ? " severe" : ""}"><span>⚠️</span><div><b>${esc(a.headline_de || a.event_de || "Wetterwarnung")}</b><br>${esc((a.description_de || "").slice(0, 240))}</div></div>`).join("");
    } catch {}
  }

  // ---------- Berge: Webcams & Bergwetter ----------
  function allCams() {
    const own = state.cams.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.length === 2 && safeUrl(p[1])).map(([name, img]) => ({ name, img }));
    return [...own, ...state.webcams];
  }
  const camSrc = (c) => c.img + (c.img.includes("?") ? "&" : "?") + "t=" + Math.floor(Date.now() / 600000);
  const camTile = (c) => `<figure class="cam" data-cam="${esc(c.img)}" data-name="${esc(c.name)}"><img src="${esc(camSrc(c))}" alt="${esc(c.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('broken')"><div class="cap">${esc(c.name)}</div></figure>`;
  let mountain = null;
  async function loadMountains() {
    const peaks = state.cfg.peaks || [];
    const q = (k) => peaks.map((p) => p[k]).join(",");
    try {
      const d = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${q("lat")}&longitude=${q("lon")}&elevation=${q("elev")}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snow_depth&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,snowfall_sum&hourly=freezing_level_height&forecast_days=1&timezone=Europe%2FBerlin`)).json();
      mountain = Array.isArray(d) ? d : [d];
    } catch { mountain = []; }
    if (state.tab === "berge") render();
  }
  function renderMountains(el) {
    const cams = allCams(), peaks = state.cfg?.peaks || [];
    if (!mountain && state.cfg) loadMountains();
    const first = mountain?.[0];
    const fz = first?.hourly?.freezing_level_height?.[new Date().getHours()];
    const t = (iso) => (iso ? iso.slice(11, 16) : "–");
    el.innerHTML = `
      ${head("Webcams", cams.length ? "Tippen für Vollbild · alle 10 Min. neu" : "")}
      ${cams.length ? `<div class="cams">${cams.map(camTile).join("")}</div>` : `<p class="empty">Webcams werden beim nächsten Abruf gesucht. Eigene kannst du in den Einstellungen eintragen.</p>`}
      ${head("Bergwetter", first ? `Sonne ${t(first.daily.sunrise[0])}–${t(first.daily.sunset[0])}${fz != null ? ` · Nullgradgrenze ${Math.round(fz / 50) * 50} m` : ""}` : "")}
      ${!mountain ? `<div class="status"><span class="spinner"></span>Bergwetter wird geladen…</div>` : mountain.length ? `<div class="peaks">${mountain.map((m, k) => {
        const c = m.current, w = WMO[c.weather_code] || ["", ""], p = peaks[k] || {};
        return `<div class="peak"><div class="n">${esc(p.name)} <small>${p.elev} m</small></div>
          <div class="v">${w[0]} ${Math.round(c.temperature_2m)}°</div>
          <p class="hint">${esc(w[1])} · gefühlt ${Math.round(c.apparent_temperature)}°</p>
          <p class="hint">Wind ${Math.round(c.wind_speed_10m)} km/h · Böen ${Math.round(c.wind_gusts_10m)}</p>
          <p class="hint">${c.snow_depth ? `Schnee ${Math.round(c.snow_depth * 100)} cm` : "kein Schnee"}${m.daily.snowfall_sum[0] > 0 ? ` · +${m.daily.snowfall_sum[0]} cm neu` : ""}</p></div>`;
      }).join("")}</div>` : `<p class="empty">Bergwetter derzeit nicht verfügbar.</p>`}
      <p class="hint">Modellwerte, keine Gewähr. Vor Touren immer den Lawinenlagebericht prüfen.</p>
      ${head("Sicherheit am Berg")}
      <section class="panel links">
        <a href="https://www.lawinenwarndienst-bayern.de/" target="_blank" rel="noopener">Lawinenlagebericht Bayern</a>
        <a href="https://www.nationalpark-berchtesgaden.bayern.de/" target="_blank" rel="noopener">Nationalpark – Wegesperrungen</a>
        <a href="https://www.alpenverein.de/" target="_blank" rel="noopener">Alpenverein – Hütten & Touren</a>
        <a href="tel:112">Notruf Bergwacht: 112</a>
      </section>`;
  }
  function openLightbox(img, name) {
    $("#lightboxImg").src = img.replace(/\/current\/\d+\.jpg/, "/current/1600.jpg");
    $("#lightboxImg").onerror = () => { $("#lightboxImg").onerror = null; $("#lightboxImg").src = img; };
    $("#lightboxCap").textContent = name;
    $("#lightbox").hidden = false;
  }
  $("#lightbox").onclick = () => { $("#lightbox").hidden = true; };

  // ---------- Lesemodus: jeder Artikel direkt in der App ----------
  const PAYWALL_RE = /(abonn|abo abschließen|weiterlesen mit|jetzt testen|plus-artikel|exklusiv für|registrieren sie sich|bereits abonnent|zugang sichern|monat gratis|cookie|datenschutzeinstellungen|newsletter)/i;
  let readerItem = null, readerToken = 0;
  async function openReader(it, push = true) {
    const token = ++readerToken;
    readerItem = it; stopSpeak();
    markRead(it);
    $("#reader").hidden = false; document.body.style.overflow = "hidden";
    $("#reader").scrollTop = 0; $("#progressBar").style.width = "0";
    $("#readerSave").classList.toggle("on", isSaved(it));
    $("#readerArticle").innerHTML = headerHtml(it, "");
    $("#readerMore").innerHTML = "";
    if (push) history.pushState({ reader: true }, "");
    // Gemerkte Artikel sind gespeichert und auch offline lesbar
    const cached = state.saved.find((s) => s.link === it.link && s.html);
    if (cached) { showArticle(it, { html: cached.html, byline: cached.byline || "", words: cached.words || 300, lead: cached.lead }); return; }
    setReaderStatus('<span class="spinner"></span>Artikel wird geladen…');
    try {
      const res = await fetch(READER + it.link, { headers: { Accept: "application/json", "X-Return-Format": "html", "X-Timeout": "20" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      const html = json.data?.html || "";
      if (token !== readerToken) return;
      const art = extract(html, json.data?.url || it.link);
      art.paidMarked = /"isAccessibleForFree"\s*:\s*"?false/i.test(html);
      if (art.paidMarked && !it.paid) it.paid = true;
      showArticle(it, art);
    } catch {
      if (token !== readerToken) return;
      setReaderStatus(`Dieser Artikel ließ sich nicht im Lesemodus laden.<br><br><a class="primary" href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">Beim Verlag lesen</a>`, true);
    }
  }
  const headerHtml = (it, extra) => `<p class="rmeta">${badges(it)}<span>${esc(it.source)}</span>${it.date ? `<span>· ${esc(ago(it.date))}</span>` : ""}${extra}</p><h1>${esc(it.title)}</h1>`;
  function showArticle(it, art) {
    setReaderStatus("");
    const lead = art.lead || imageOf(it);
    $("#readerArticle").innerHTML = headerHtml(it, `<span>· ${Math.max(1, Math.round(art.words / 200))} Min. Lesezeit</span>${art.byline ? `<span>· ${esc(art.byline)}</span>` : ""}`) +
      (lead && !art.hasLeadImage ? `<img class="lead" src="${esc(lead)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : "") +
      art.html +
      (it.paid || art.paidMarked ? `<div class="note"><b>Abo-Artikel.</b> Hier steht der Teil, den ${esc(it.source)} frei veröffentlicht. Den vollständigen Text gibt es mit einem Abo beim Verlag.</div>` : "") +
      `<p class="srcLine">Quelle: ${esc(it.source)} · <a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">Originalartikel</a></p>`;
    $("#readerArticle").querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    $("#readerArticle").querySelectorAll("img").forEach((i) => { i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.onerror = () => i.remove(); });
    readerItem._art = art;
    // Weiterlesen: passende Meldungen aus dem gleichen Bereich
    const pool = (isPolice(it) ? itemsFor("polizei") : itemsFor(it.cat === "polizei" ? "polizei" : it.cat || "lokal")).filter((x) => x.link !== it.link && !state.read.has(x.link)).slice(0, 4);
    $("#readerMore").innerHTML = pool.length ? `<h4>Weiterlesen</h4>${pool.map((i) => item(i)).join("")}` : "";
  }
  function extract(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const base = doc.createElement("base"); base.href = baseUrl; doc.head.prepend(base);
    const og = doc.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
    doc.querySelectorAll("img").forEach((img) => {
      const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
      if (lazy && (!img.getAttribute("src") || img.getAttribute("src").startsWith("data:"))) img.setAttribute("src", lazy);
    });
    // Werbung, Navigation, Cookie-Hinweise und Ballast entfernen
    doc.querySelectorAll("nav, footer, aside, form, iframe, script, style, noscript, [role=navigation], [role=dialog], [class*=newsletter], [class*=related], [class*=teaser-list], [class*=social], [class*=share], [class*=comment], [class*=advert], [class*=ad-], [id*=ad-], [class*=sponsor], [class*=cookie], [id*=cookie], [class*=consent], .ad, .ads").forEach((n) => n.remove());
    const art = new Readability(doc, { charThreshold: 300 }).parse();
    if (!art?.content) throw new Error("kein Artikel");
    const box = document.createElement("div");
    box.innerHTML = DOMPurify.sanitize(art.content, { FORBID_TAGS: ["style", "form", "iframe", "button", "input", "svg"] });
    box.querySelectorAll("h1").forEach((h) => h.remove()); // Überschrift steht schon oben
    box.querySelectorAll("p, div, section, ul").forEach((el) => {
      const t = el.textContent.trim();
      if (t.length < 300 && PAYWALL_RE.test(t)) el.remove();
    });
    const text = box.textContent.replace(/\s+/g, " ").trim();
    if (text.length < 150) throw new Error("zu wenig Text");
    const lead = safeUrl(og ? new URL(og, baseUrl).href : "");
    return { html: box.innerHTML, byline: art.byline || "", words: text.split(" ").length, lead, hasLeadImage: !!box.querySelector("img") };
  }
  function setReaderStatus(html, err) {
    const el = $("#readerStatus");
    el.hidden = !html; el.className = "status" + (err ? " err" : ""); el.innerHTML = html || "";
  }
  function closeReader(fromPop) {
    if ($("#reader").hidden) return;
    readerToken++; stopSpeak();
    $("#reader").hidden = true; document.body.style.overflow = "";
    if (!fromPop) history.back();
    render();
  }
  $("#readerClose").onclick = () => closeReader(false);
  window.addEventListener("popstate", () => closeReader(true));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { if (!$("#lightbox").hidden) $("#lightbox").hidden = true; else closeReader(false); }
  });
  $("#reader").addEventListener("scroll", () => {
    const r = $("#reader"); const max = r.scrollHeight - r.clientHeight;
    $("#progressBar").style.width = (max > 0 ? Math.min(100, (r.scrollTop / max) * 100) : 0) + "%";
  });
  $("#fontPlus").onclick = () => { size = Math.min(30, size + 1); store.set("size", size); applySize(); };
  $("#fontMinus").onclick = () => { size = Math.max(14, size - 1); store.set("size", size); applySize(); };
  $("#readerSave").onclick = () => { if (readerItem) { toggleSave(readerItem, readerItem._art); $("#readerSave").classList.toggle("on", isSaved(readerItem)); } };
  $("#readerShare").onclick = async () => {
    if (!readerItem) return;
    if (navigator.share) { try { await navigator.share({ title: readerItem.title, url: readerItem.link }); } catch {} }
    else { try { await navigator.clipboard.writeText(readerItem.link); alert("Link kopiert."); } catch {} }
  };

  // Vorlesen mit der Systemstimme
  function stopSpeak() { if ("speechSynthesis" in window) speechSynthesis.cancel(); $("#speakBtn").classList.remove("on"); }
  $("#speakBtn").onclick = () => {
    if (!("speechSynthesis" in window)) { alert("Vorlesen wird von diesem Browser nicht unterstützt."); return; }
    if (speechSynthesis.speaking) { stopSpeak(); return; }
    const text = $("#readerArticle").innerText.replace(/Quelle:.*$/s, "");
    const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith("de"));
    // In Abschnitte teilen – lange Texte bricht Safari sonst ab
    const parts = text.match(/[^.!?\n]+[.!?\n]*/g) || [text];
    const chunks = []; let cur = "";
    parts.forEach((p) => { if ((cur + p).length > 220) { chunks.push(cur); cur = ""; } cur += p; });
    if (cur.trim()) chunks.push(cur);
    chunks.forEach((c, k) => {
      const u = new SpeechSynthesisUtterance(c); u.lang = "de-DE"; if (voice) u.voice = voice; u.rate = 1.02;
      if (k === chunks.length - 1) u.onend = () => $("#speakBtn").classList.remove("on");
      speechSynthesis.speak(u);
    });
    $("#speakBtn").classList.add("on");
  };

  // ---------- Gelesen / Gemerkt ----------
  function markRead(i) { state.read.add(i.link); store.set("read", [...state.read].slice(-2000)); }
  function toggleSave(i, art) {
    if (isSaved(i)) state.saved = state.saved.filter((s) => s.link !== i.link);
    else {
      const { _radar, _art, ...rest } = i;
      state.saved.unshift(art ? { ...rest, html: art.html, byline: art.byline, words: art.words, lead: art.lead } : rest);
    }
    try { store.set("saved", state.saved.slice(0, 150)); } catch {}
  }
  const findItem = (link) => state.items.find((i) => i.link === link) || state.saved.find((i) => i.link === link);

  // ---------- Klicks ----------
  document.addEventListener("click", (e) => {
    const save = e.target.closest("[data-save]");
    if (save) { e.preventDefault(); e.stopPropagation(); const it = findItem(save.dataset.save); if (it) { toggleSave(it); render(); } return; }
    const tabLink = e.target.closest("[data-tab-link]");
    if (tabLink) { e.preventDefault(); setTab(tabLink.dataset.tabLink); return; }
    const cam = e.target.closest("[data-cam]");
    if (cam && !cam.classList.contains("broken")) { openLightbox(cam.dataset.cam, cam.dataset.name); return; }
    const open = e.target.closest("[data-open]");
    if (open) {
      if (e.metaKey || e.ctrlKey) return; // Cmd/Strg-Klick: Original im neuen Tab
      e.preventDefault();
      const it = findItem(open.dataset.open);
      if (it) openReader(it, $("#reader").hidden);
      return;
    }
    if (e.target.id === "moreBtn") { state.limit += 24; render(); }
    if (e.target.id === "retryBtn") { state.liveTried = false; render(); loadSnapshot().then((ok) => (ok ? render() : liveRefresh())); }
  });

  function setTab(t) {
    if (!TABS.includes(t)) return;
    state.tab = t; state.limit = 24; state.query = ""; $("#search").value = ""; $("#searchBar").hidden = true;
    store.set("tab", t);
    history.replaceState(null, "", "#" + t);
    render(); window.scrollTo({ top: 0 });
  }
  document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $("#logo").onclick = () => setTab("lokal");
  $("#briefingBtn").onclick = () => setTab("briefing");
  $("#searchBtn").onclick = () => { const bar = $("#searchBar"); bar.hidden = !bar.hidden; if (!bar.hidden) $("#search").focus(); else { state.query = ""; $("#search").value = ""; render(); } };
  window.addEventListener("hashchange", () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== state.tab) setTab(t); });
  let qTimer;
  $("#search").oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.query = e.target.value.trim(); state.limit = 24; render(); }, 200); };
  $("#refreshBtn").onclick = liveRefresh;

  // ---------- Einstellungen ----------
  $("#settingsBtn").onclick = () => {
    $("#radarInput").value = state.radar;
    $("#showImages").checked = state.showImages;
    $("#hidePaid").checked = state.hidePaid;
    $("#camInput").value = state.cams;
    const names = { lokal: "Region", polizei: "Polizei", welt: "Welt", technik: "Technik" };
    const seen = new Set();
    $("#sourceList").innerHTML = state.cfg.feeds.filter((f) => { const k = f.name + f.cat; if (seen.has(k)) return false; seen.add(k); return true; })
      .map((f) => `<label class="switch"><input type="checkbox" data-feedname="${esc(f.name)}" data-cat="${esc(f.cat)}" ${state.disabled.has(f.id) ? "" : "checked"}><span>${esc(f.name)} <small>${names[f.cat] || ""}</small></span></label>`).join("");
    renderPushBox();
    $("#settings").showModal();
  };
  $("#settings").addEventListener("close", () => {
    state.radar = $("#radarInput").value; store.set("radar", state.radar);
    state.showImages = $("#showImages").checked; store.set("showImages", state.showImages);
    state.hidePaid = $("#hidePaid").checked; store.set("hidePaid", state.hidePaid);
    state.cams = $("#camInput").value.trim(); store.set("cams", state.cams);
    const off = [...document.querySelectorAll("[data-feedname]")].filter((c) => !c.checked);
    state.disabled = new Set(state.cfg.feeds.filter((f) => off.some((c) => c.dataset.feedname === f.name && c.dataset.cat === f.cat)).map((f) => f.id));
    store.set("disabled", [...state.disabled]);
    render();
  });
  $("#clearRead").onclick = () => { state.read.clear(); store.set("read", []); render(); };

  // ---------- Push-Nachrichten ----------
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  async function renderPushBox() {
    const box = $("#pushBox");
    if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
      box.innerHTML = `<p class="hint">Dieser Browser kann keine Push-Nachrichten. Auf dem iPhone geht es, wenn die App über „Zum Home-Bildschirm“ installiert ist und von dort geöffnet wird.</p>`;
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const key = state.vapidPublicKey || store.get("vapidPublic", null);
    if (sub) {
      box.innerHTML = `<p class="hint">✅ Push ist auf diesem Gerät aktiv.</p>
        <button type="button" class="pill" id="pushTest">Test-Nachricht</button>
        <button type="button" class="pill" id="pushShow">Geräte-Code anzeigen</button>
        <button type="button" class="pill" id="pushOff">Ausschalten</button><div id="pushOut"></div>`;
      $("#pushTest").onclick = () => reg.showNotification("Watzmann-Post", { body: "So sehen deine Nachrichten aus. 🏔", icon: "icon-192.png", tag: "test" });
      $("#pushShow").onclick = () => showSetup({ sub: JSON.stringify(sub) });
      $("#pushOff").onclick = async () => { await sub.unsubscribe(); renderPushBox(); };
      return;
    }
    box.innerHTML = `<button type="button" class="pill primary" id="pushOn">Push einrichten</button><div id="pushOut"></div>`;
    $("#pushOn").onclick = async () => {
      if ((await Notification.requestPermission()) !== "granted") { $("#pushOut").innerHTML = `<p class="hint">Benachrichtigungen wurden nicht erlaubt.</p>`; return; }
      let pub = key, priv = null;
      if (!pub) {
        const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
        pub = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
        priv = (await crypto.subtle.exportKey("jwk", kp.privateKey)).d;
        store.set("vapidPublic", pub);
      }
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(pub) });
      await renderPushBox();
      showSetup({ pub: priv ? pub : null, priv, sub: JSON.stringify(s) });
    };
  }
  function showSetup({ pub, priv, sub }) {
    const field = (name, val) => `<div class="secret"><b>${name}</b><textarea readonly rows="2">${esc(val)}</textarea><button type="button" class="pill copyBtn">Kopieren</button></div>`;
    $("#pushOut").innerHTML = `<p class="hint">Auf GitHub eintragen: Repository → <b>Settings → Secrets and variables → Actions → New repository secret</b>.${priv ? " <b>Den privaten Schlüssel nur dort speichern.</b>" : ""}</p>
      ${pub ? field("VAPID_PUBLIC_KEY", pub) : ""}${priv ? field("VAPID_PRIVATE_KEY", priv) : ""}${field("PUSH_SUBSCRIPTIONS", sub)}
      <p class="hint">Mehrere Geräte: bei PUSH_SUBSCRIPTIONS je einen Code pro Zeile.</p>`;
    $("#pushOut").querySelectorAll(".copyBtn").forEach((b) => (b.onclick = async () => {
      const ta = b.previousElementSibling; ta.select();
      try { await navigator.clipboard.writeText(ta.value); b.textContent = "Kopiert ✓"; } catch { document.execCommand("copy"); }
    }));
  }

  // ---------- Start ----------
  (async () => {
    render();
    await loadConfig();
    const ok = await loadSnapshot();
    render();
    loadWeather(); loadAlerts();
    const age = state.generated ? Date.now() - Date.parse(state.generated) : Infinity;
    if (!ok || age > 60 * 60000) liveRefresh();
    setInterval(() => {
      if (document.visibilityState !== "visible" || !$("#reader").hidden) return;
      mountain = null; loadSnapshot().then(render);
    }, 10 * 60000);
  })();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
