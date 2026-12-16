// Watzmann-Post – persönliche Nachrichten ohne Werbung.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const LAT = 47.6303, LON = 13.0013; // Berchtesgaden
  const READER = "https://r.jina.ai/";
  const PROXIES = [
    (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
    (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u),
    (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u),
  ];
  const DEFAULT_RADAR = "Berchtesgaden, Schönau, Königssee, Ramsau, Bischofswiesen, Marktschellenberg, Watzmann, Bad Reichenhall, Freilassing, Piding, Bayerisch Gmain, Obersalzberg, Jenner";

  const store = {
    get(k, d) { try { const v = localStorage.getItem("wp." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("wp." + k, JSON.stringify(v)); } catch {} },
  };

  const state = {
    tab: location.hash.slice(1) || store.get("tab", "lokal"),
    cfg: null, items: [], generated: null,
    read: new Set(store.get("read", [])),
    saved: store.get("saved", []),
    disabled: new Set(store.get("disabled", [])),
    radar: store.get("radar", DEFAULT_RADAR),
    showImages: store.get("showImages", true),
    openInReader: store.get("openInReader", true),
    hidePaid: store.get("hidePaid", false),
    lastVisit: store.get("lastVisit", 0),
    cams: store.get("cams", ""),
    vapidPublicKey: null,
    limit: 30, query: "",
  };
  const TABS = ["lokal", "polizei", "berge", "sport", "welt", "technik", "gemerkt", "briefing"];
  if (!TABS.includes(state.tab)) state.tab = "lokal";
  store.set("lastVisit", Date.now());

  // ---------- Grundeinstellungen ----------
  const applyTheme = (t) => (t ? (document.documentElement.dataset.theme = t) : delete document.documentElement.dataset.theme);
  applyTheme(store.get("theme", null));
  $("#themeBtn").onclick = () => {
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const cur = document.documentElement.dataset.theme || (dark ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    store.set("theme", next); applyTheme(next);
  };
  let size = store.get("size", 20);
  const applySize = () => document.documentElement.style.setProperty("--readSize", size + "px");
  applySize();
  $("#fontPlus").onclick = () => { size = Math.min(30, size + 1); store.set("size", size); applySize(); };
  $("#fontMinus").onclick = () => { size = Math.max(14, size - 1); store.set("size", size); applySize(); };

  $("#today").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  // ---------- Helfer ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  function ago(iso) {
    if (!iso) return "";
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return "gerade eben";
    if (m < 60) return `vor ${m} Min.`;
    if (m < 60 * 24) return `vor ${Math.round(m / 60)} Std.`;
    return new Date(iso).toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  }
  const radarRe = () => {
    const words = state.radar.split(",").map((w) => w.trim()).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return words.length ? new RegExp("(" + words.join("|") + ")", "i") : null;
  };
  const policeRe = () => new RegExp(state.cfg?.policeKeywords || "polizei", "i");

  // ---------- Daten laden ----------
  async function loadConfig() {
    state.cfg = await (await fetch("feeds.json", { cache: "no-cache" })).json();
  }
  async function loadSnapshot() {
    try {
      const d = await (await fetch("data/news.json", { cache: "no-cache" })).json();
      state.vapidPublicKey = d.vapidPublicKey || null;
      if (d.items?.length) { state.items = d.items; state.generated = d.generated; store.set("cache", d); return true; }
    } catch {}
    const c = store.get("cache", null); // Offline: letzte Ausgabe
    if (c?.items?.length) { state.items = c.items; state.generated = c.generated; }
    return false;
  }

  // Live-Abruf direkt aus dem Browser (über CORS-Proxy), falls die Ausgabe älter ist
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
      const rawDesc = get("description") || get("summary") || get("content");
      const tmp = new DOMParser().parseFromString(rawDesc, "text/html");
      const media = n.getElementsByTagName("media:content")[0] || n.getElementsByTagName("media:thumbnail")[0] || n.getElementsByTagName("enclosure")[0];
      const image = media?.getAttribute("url") || tmp.querySelector("img")?.getAttribute("src") || "";
      const ts = Date.parse(get("pubDate") || get("dc:date") || get("published") || get("updated"));
      return {
        feed: feed.id, cat: feed.cat, source: src || feed.name, title, link,
        date: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
        summary: feed.url.includes("news.google.com") ? "" : (tmp.body.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400),
        image, paid: paidRe.test(title),
      };
    }).filter((i) => i.title && /^https?:/.test(i.link));
  }
  async function liveRefresh() {
    const btn = $("#refreshBtn"); btn.classList.add("spin"); btn.disabled = true;
    $("#updated").textContent = "Aktualisiere…";
    const feeds = state.cfg.feeds.filter((f) => !state.disabled.has(f.id));
    const results = await Promise.allSettled(feeds.map(async (f) => parseFeed(await fetchText(f.url), f)));
    const fresh = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
    if (fresh.length) {
      const known = new Map(state.items.map((i) => [i.link, i]));
      fresh.forEach((i) => { const k = known.get(i.link); if (k) i.paid = i.paid || k.paid; });
      state.items = dedupe([...fresh, ...state.items]);
      state.generated = new Date().toISOString();
      store.set("cache", { generated: state.generated, items: state.items.slice(0, 600) });
    }
    btn.classList.remove("spin"); btn.disabled = false;
    state.liveTried = true;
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

  // ---------- Auswahl je Reiter ----------
  function itemsFor(tab) {
    const rr = radarRe(), pr = policeRe();
    let list = state.items.filter((i) => !state.disabled.has(i.feed));
    if (tab === "gemerkt") list = state.saved.slice();
    else if (tab === "polizei") list = list.filter((i) => i.cat === "polizei" || (i.cat === "lokal" && pr.test(i.title + " " + i.summary)));
    else if (tab === "lokal") list = list.filter((i) => i.cat === "lokal");
    else list = list.filter((i) => i.cat === tab);
    if (state.hidePaid) list = list.filter((i) => !i.paid);
    if (state.query) {
      const q = state.query.toLowerCase();
      list = (tab === "gemerkt" ? list : state.items).filter((i) => (i.title + " " + i.summary + " " + i.source).toLowerCase().includes(q));
    }
    list.forEach((i) => { i._radar = rr ? rr.test(i.title + " " + i.summary) : false; });
    if (tab === "lokal" && !state.query) list.sort((a, b) => (b._radar - a._radar) || (b.date || "").localeCompare(a.date || ""));
    return list;
  }

  // ---------- Darstellung ----------
  const isNew = (i) => i.date && Date.parse(i.date) > state.lastVisit && state.lastVisit > 0;
  const isSaved = (i) => state.saved.some((s) => s.link === i.link);
  function badges(i) {
    return (i.paid ? '<span class="badge paid" title="Bezahlartikel beim Verlag">Abo</span>' : "") +
      (i._radar ? '<span class="badge radar">Radar</span>' : "") +
      (isNew(i) && !state.read.has(i.link) ? '<span class="badge new">Neu</span>' : "");
  }
  const meta = (i) => `<div class="meta">${badges(i)}<span>${esc(i.source)}</span><span>${esc(ago(i.date))}</span></div>`;
  const img = (i) => (state.showImages && safeUrl(i.image) ? `<img src="${esc(i.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "");
  const readCls = (i) => (state.read.has(i.link) ? " read" : "");
  const saveBtn = (i) => `<button class="save${isSaved(i) ? " on" : ""}" data-save="${esc(i.link)}" title="Merken">${isSaved(i) ? "★" : "☆"}</button>`;

  const card = (i) => `<div class="card${readCls(i)}"><a href="${esc(i.link)}" data-open="${esc(i.link)}">${img(i)}${meta(i)}<h3>${esc(i.title)}</h3>${i.summary ? `<p>${esc(i.summary)}</p>` : ""}</a>${saveBtn(i)}</div>`;
  const row = (i) => `<a class="row${readCls(i)}" href="${esc(i.link)}" data-open="${esc(i.link)}"><span class="rt">${esc(i.title)}</span>${meta(i)}</a>`;
  const hero = (i) => `<a class="hero${readCls(i)}" href="${esc(i.link)}" data-open="${esc(i.link)}">${img(i)}<div class="kicker">Aus der Region</div><h2>${esc(i.title)}</h2>${i.summary ? `<p>${esc(i.summary)}</p>` : ""}${meta(i)}</a>`;

  function render() {
    document.querySelectorAll(".sections button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
    $("#updated").textContent = state.generated ? "Stand: " + new Date(state.generated).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
    $("#hidePaid").checked = state.hidePaid;
    const el = $("#content");
    const list = itemsFor(state.tab);

    if (!state.items.length && state.tab !== "gemerkt") {
      el.innerHTML = state.liveTried
        ? `<div class="status err">Gerade konnten keine Nachrichten geladen werden.<br><br>Die automatische Abholung läuft alle 20 Minuten – bitte gleich nochmal versuchen.<br><br><button class="primary" id="retryBtn">Nochmal versuchen</button></div>`
        : `<div class="status"><span class="spinner"></span>Nachrichten werden geladen…</div>`;
      return;
    }
    if (state.query) {
      el.innerHTML = `<h2 class="sectionTitle">Suche: „${esc(state.query)}“ <small>${list.length} Treffer</small></h2>` +
        (list.length ? `<div class="grid">${list.slice(0, state.limit).map(card).join("")}</div>` : `<p class="empty">Nichts gefunden.</p>`) + moreBtn(list);
      return;
    }
    if (state.tab === "lokal") return renderLocal(el, list);
    if (state.tab === "berge") return renderMountains(el);
    if (state.tab === "briefing") return renderBriefing(el);
    const titles = { polizei: ["Polizei & Einsätze", "Berchtesgadener Land"], sport: ["Sport aus der Region", "Berchtesgadener Land & Wintersport"], welt: ["Welt & Deutschland", ""], technik: ["Technik", "IT, Netz & Wissenschaft"], gemerkt: ["Gemerkt", "zum späteren Lesen"] };
    const [t, sub] = titles[state.tab];
    let html = `<h2 class="sectionTitle">${t} <small>${esc(sub)}</small></h2>`;
    if (state.tab === "welt") html = briefing() + html;
    if (state.tab === "polizei") html += `<p class="hint">Polizeimeldungen von bgl24 und anderen regionalen Medien. Offizielle Pressemitteilungen: <a class="radarLink" href="https://www.polizei.bayern.de/aktuelles/pressemitteilungen/index.html" target="_blank" rel="noopener"><u>Polizeipräsidium Oberbayern Süd</u> ↗</a></p>`;
    html += list.length ? `<div class="grid">${list.slice(0, state.limit).map(card).join("")}</div>` : `<p class="empty">${state.tab === "gemerkt" ? "Noch nichts gemerkt – tippe bei einem Artikel auf ☆." : "Keine Artikel."}</p>`;
    el.innerHTML = html + moreBtn(list);
  }
  const moreBtn = (list) => (list.length > state.limit ? `<button class="more" id="moreBtn">Weitere ${Math.min(30, list.length - state.limit)} Artikel</button>` : "");

  function renderLocal(el, list) {
    const pr = policeRe();
    const police = itemsFor("polizei").slice(0, 8);
    const [top, ...rest] = list;
    el.innerHTML = `
      <div class="front">
        <div>${top ? hero(top) : '<p class="empty">Keine lokalen Meldungen.</p>'}
          <h2 class="sectionTitle">Berchtesgadener Land <small>${list.length} Meldungen</small></h2>
          <div class="grid">${rest.filter((i) => !pr.test(i.title)).slice(0, state.limit).map(card).join("")}</div>
          ${moreBtn(rest)}
        </div>
        <aside class="side">
          <section class="weather" id="weatherBox"><div class="hint">Wetter wird geladen…</div></section>
          <section class="police"><h4>Polizeiticker</h4>${police.map(row).join("") || '<p class="hint">Keine aktuellen Meldungen.</p>'}
            <a class="row" data-tab-link="polizei" href="#polizei"><span class="hint">Alle Polizeimeldungen →</span></a></section>
          <section class="links"><h4>Service</h4>
            <a href="https://www.lawinenwarndienst-bayern.de/" target="_blank" rel="noopener">Lawinenlagebericht Bayern</a>
            <a href="https://www.bayerninfo.de/" target="_blank" rel="noopener">Verkehrslage (BayernInfo)</a>
            <a href="https://www.polizei.bayern.de/aktuelles/pressemitteilungen/index.html" target="_blank" rel="noopener">Polizei – Pressemitteilungen</a>
            <a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html" target="_blank" rel="noopener">DWD-Unwetterwarnungen</a>
            <a href="https://www.nationalpark-berchtesgaden.bayern.de/" target="_blank" rel="noopener">Nationalpark Berchtesgaden</a>
            <a href="https://www.berchtesgaden.de/veranstaltungen" target="_blank" rel="noopener">Veranstaltungen</a>
          </section>
        </aside>
      </div>`;
    renderWeather();
  }

  function briefing() {
    const top = state.items.filter((i) => i.feed === "tagesschau" && !state.disabled.has(i.feed)).slice(0, 5);
    if (!top.length) return "";
    return `<section class="briefing"><div class="kicker">Das Wichtigste in Kürze</div><ol>${top.map((i) => `<li><a href="${esc(i.link)}" data-open="${esc(i.link)}">${esc(i.title)}</a></li>`).join("")}</ol></section>`;
  }

  // ---------- Morgen-Briefing ----------
  function renderBriefing(el) {
    const pr = policeRe(), rr = radarRe();
    const since = Date.now() - 24 * 3600e3;
    const recent = state.items.filter((i) => !state.disabled.has(i.feed) && (!i.date || Date.parse(i.date) > since));
    recent.forEach((i) => { i._radar = rr ? rr.test(i.title + " " + i.summary) : false; });
    const isPol = (i) => i.cat === "polizei" || (i.cat === "lokal" && pr.test(i.title + " " + i.summary));
    const block = (title, list) => list.length ? `<section class="bBlock"><h4>${title}</h4>${list.map(row).join("")}</section>` : "";
    const hour = new Date().getHours();
    const greet = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
    let wx = "";
    if (weather) {
      const d = weather.daily, w = WMO[d.weather_code[0]] || ["", ""];
      wx = `<p class="bWeather">${w[0]} Heute in Berchtesgaden ${esc(w[1])}, ${Math.round(d.temperature_2m_min[0])}° bis ${Math.round(d.temperature_2m_max[0])}°${d.snowfall_sum[0] > 0 ? `, ${d.snowfall_sum[0]} cm Neuschnee` : ""}.</p>`;
    }
    const lokal = recent.filter((i) => i.cat === "lokal" && !isPol(i)).sort((a, b) => b._radar - a._radar).slice(0, 4);
    el.innerHTML = `<div class="briefPage">
      <div class="kicker">${new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" })}</div>
      <h2 class="bTitle">${greet}! Das Wichtigste der letzten 24 Stunden.</h2>${wx}
      ${block("📍 Aus der Region", lokal)}
      ${block("🚓 Polizei", recent.filter(isPol).slice(0, 4))}
      ${block("🌍 Welt", recent.filter((i) => i.feed === "tagesschau").slice(0, 5))}
      ${block("⚽ Sport", recent.filter((i) => i.cat === "sport").slice(0, 3))}
      ${block("💻 Technik", recent.filter((i) => i.cat === "technik").slice(0, 3))}
      <p class="hint">Lesezeit ca. 3 Minuten · <a href="#lokal" data-tab-link="lokal"><u>Zur ganzen Ausgabe</u></a></p></div>`;
  }

  // ---------- Berge: Bergwetter & Webcams ----------
  let mountain = null;
  async function loadMountains() {
    const peaks = state.cfg.peaks || [];
    const q = (k) => peaks.map((p) => p[k]).join(",");
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${q("lat")}&longitude=${q("lon")}&elevation=${q("elev")}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snow_depth&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,snowfall_sum&hourly=freezing_level_height&forecast_days=1&timezone=Europe%2FBerlin`;
    try {
      let d = await (await fetch(u)).json();
      if (!Array.isArray(d)) d = [d];
      mountain = d;
    } catch { mountain = []; }
    if (state.tab === "berge") render();
  }
  function renderMountains(el) {
    const peaks = state.cfg.peaks || [];
    if (!mountain) { el.innerHTML = `<div class="status"><span class="spinner"></span>Bergwetter wird geladen…</div>`; loadMountains(); return; }
    const first = mountain[0];
    const hourNow = new Date().getHours();
    const fz = first?.hourly?.freezing_level_height?.[hourNow];
    const t = (iso) => (iso ? iso.slice(11, 16) : "–");
    const cams = state.cams.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.length === 2 && safeUrl(p[1]));
    const bust = Math.floor(Date.now() / 600000);
    el.innerHTML = `
      <h2 class="sectionTitle">Bergwetter <small>${first ? `Sonne ${t(first.daily.sunrise[0])} – ${t(first.daily.sunset[0])}${fz != null ? ` · Nullgradgrenze ${Math.round(fz / 50) * 50} m` : ""}` : ""}</small></h2>
      ${mountain.length ? `<div class="peaks">${mountain.map((m, k) => {
        const c = m.current, w = WMO[c.weather_code] || ["", ""], p = peaks[k] || {};
        return `<div class="peak"><div class="pName">${esc(p.name)} <small>${p.elev} m</small></div>
          <div class="pNow"><span class="pIcon">${w[0]}</span><span class="pT">${Math.round(c.temperature_2m)}°</span></div>
          <div class="hint">${esc(w[1])} · gefühlt ${Math.round(c.apparent_temperature)}°</div>
          <div class="hint">Wind ${Math.round(c.wind_speed_10m)} km/h, Böen ${Math.round(c.wind_gusts_10m)}</div>
          <div class="hint">${Math.round(m.daily.temperature_2m_min[0])}° / ${Math.round(m.daily.temperature_2m_max[0])}°${c.snow_depth ? ` · Schnee ${Math.round(c.snow_depth * 100)} cm` : ""}${m.daily.snowfall_sum[0] > 0 ? ` · +${m.daily.snowfall_sum[0]} cm` : ""}</div></div>`;
      }).join("")}</div>` : `<p class="empty">Bergwetter derzeit nicht verfügbar.</p>`}
      <p class="hint">Modellwerte (Open-Meteo), keine Gewähr – vor Touren immer den Lawinenlagebericht prüfen.</p>

      <h2 class="sectionTitle">Webcams <small>${cams.length ? "alle 10 Min. neu" : ""}</small></h2>
      ${cams.length ? `<div class="cams">${cams.map(([n, u]) => `<figure class="cam"><a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u + (u.includes("?") ? "&" : "?") + "t=" + bust)}" alt="${esc(n)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').classList.add('broken')"></a><figcaption>${esc(n)}</figcaption></figure>`).join("")}</div>`
        : `<p class="hint">Eigene Webcam-Bilder kannst du unter ⚙ Einstellungen → „Eigene Webcams“ eintragen (Rechtsklick auf ein Webcam-Bild → Bildadresse kopieren).</p>`}
      <div class="links camLinks">${(state.cfg.webcamLinks || []).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`).join("")}</div>

      <h2 class="sectionTitle">Sicherheit am Berg</h2>
      <div class="links">
        <a href="https://www.lawinenwarndienst-bayern.de/" target="_blank" rel="noopener">Lawinenlagebericht Bayern</a>
        <a href="https://www.alpenverein.de/" target="_blank" rel="noopener">Alpenverein – Hüttensuche & Tourenplanung</a>
        <a href="https://www.nationalpark-berchtesgaden.bayern.de/" target="_blank" rel="noopener">Nationalpark – Wegesperrungen & Hinweise</a>
        <a href="https://www.bergwacht-bayern.org/" target="_blank" rel="noopener">Bergwacht Bayern</a>
      </div>
      <p class="hint">Notruf am Berg: <b>112</b></p>`;
  }

  // ---------- Push-Nachrichten ----------
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  function pushSupported() { return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window; }
  async function renderPushBox() {
    const box = $("#pushBox");
    if (!pushSupported()) {
      box.innerHTML = `<p class="hint">Dieser Browser kann keine Push-Nachrichten. Auf dem iPhone geht das, sobald die App über „Zum Home-Bildschirm“ installiert ist und von dort geöffnet wird.</p>`;
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const key = state.vapidPublicKey || store.get("vapidPublic", null);
    if (sub) {
      box.innerHTML = `<p class="hint">✅ Push ist auf diesem Gerät aktiv.</p>
        <button type="button" class="ghost" id="pushTest">Test-Nachricht</button>
        <button type="button" class="ghost" id="pushShow">Geräte-Code anzeigen</button>
        <button type="button" class="ghost" id="pushOff">Ausschalten</button><div id="pushOut"></div>`;
      $("#pushTest").onclick = () => reg.showNotification("Watzmann-Post", { body: "So sehen deine Nachrichten aus. 🏔", icon: "icon-192.png", tag: "test" });
      $("#pushShow").onclick = () => showSetup({ sub: JSON.stringify(sub) });
      $("#pushOff").onclick = async () => { await sub.unsubscribe(); renderPushBox(); };
      return;
    }
    box.innerHTML = `<button type="button" class="primary" id="pushOn">Push einrichten</button><div id="pushOut"></div>`;
    $("#pushOn").onclick = async () => {
      if ((await Notification.requestPermission()) !== "granted") { $("#pushOut").innerHTML = `<p class="hint">Benachrichtigungen wurden nicht erlaubt.</p>`; return; }
      let pub = key, priv = null;
      if (!pub) {
        // Einmalig ein eigenes Schlüsselpaar erzeugen – direkt im Browser, verlässt dein Gerät nur über dich
        const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
        pub = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
        priv = (await crypto.subtle.exportKey("jwk", kp.privateKey)).d;
        store.set("vapidPublic", pub);
      }
      const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(pub) });
      showSetup({ pub: priv ? pub : null, priv, sub: JSON.stringify(s) });
      renderPushBox().then(() => showSetup({ pub: priv ? pub : null, priv, sub: JSON.stringify(s) }));
    };
  }
  function showSetup({ pub, priv, sub }) {
    const field = (name, val) => `<div class="secret"><b>${name}</b><textarea readonly rows="2">${esc(val)}</textarea><button type="button" class="ghost copyBtn">Kopieren</button></div>`;
    $("#pushOut").innerHTML = `<div class="pushSetup">
      <p class="hint">Trage diese Werte einmalig auf GitHub ein: Repository → <b>Settings → Secrets and variables → Actions → New repository secret</b>.${priv ? " <b>Den privaten Schlüssel nur dort speichern und niemandem zeigen.</b>" : ""}</p>
      ${pub ? field("VAPID_PUBLIC_KEY", pub) : ""}${priv ? field("VAPID_PRIVATE_KEY", priv) : ""}
      ${field("PUSH_SUBSCRIPTIONS", sub)}
      <p class="hint">Mehrere Geräte (z. B. iPhone + Mac): bei PUSH_SUBSCRIPTIONS je einen Code pro Zeile eintragen. Danach unter Actions „Nachrichten aktualisieren“ einmal starten.</p></div>`;
    $("#pushOut").querySelectorAll(".copyBtn").forEach((b) => (b.onclick = async () => {
      const ta = b.previousElementSibling; ta.select();
      try { await navigator.clipboard.writeText(ta.value); b.textContent = "Kopiert ✓"; } catch { document.execCommand("copy"); }
    }));
  }

  // ---------- Wetter & Warnungen ----------
  const WMO = { 0: ["☀️", "klar"], 1: ["🌤", "heiter"], 2: ["⛅", "wolkig"], 3: ["☁️", "bedeckt"], 45: ["🌫", "Nebel"], 48: ["🌫", "Reifnebel"], 51: ["🌦", "Niesel"], 53: ["🌦", "Niesel"], 55: ["🌦", "Niesel"], 61: ["🌧", "Regen"], 63: ["🌧", "Regen"], 65: ["🌧", "starker Regen"], 66: ["🌧", "Eisregen"], 67: ["🌧", "Eisregen"], 71: ["🌨", "Schnee"], 73: ["🌨", "Schnee"], 75: ["❄️", "starker Schnee"], 77: ["🌨", "Graupel"], 80: ["🌦", "Schauer"], 81: ["🌦", "Schauer"], 82: ["⛈", "Starkregen"], 85: ["🌨", "Schneeschauer"], 86: ["🌨", "Schneeschauer"], 95: ["⛈", "Gewitter"], 96: ["⛈", "Gewitter"], 99: ["⛈", "Gewitter"] };
  let weather = null;
  async function loadWeather() {
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum&timezone=Europe%2FBerlin&forecast_days=3`;
      weather = await (await fetch(u)).json();
      const c = weather.current, w = WMO[c.weather_code] || ["", ""];
      $("#weatherMini").textContent = `Berchtesgaden ${w[0]} ${Math.round(c.temperature_2m)}°`;
      renderWeather();
    } catch {}
  }
  function renderWeather() {
    const box = $("#weatherBox");
    if (!box || !weather) return;
    const c = weather.current, w = WMO[c.weather_code] || ["", ""], d = weather.daily;
    const day = (k) => (k === 0 ? "Heute" : new Date(d.time[k]).toLocaleDateString("de-DE", { weekday: "short" }));
    box.innerHTML = `<div class="kicker">Wetter Berchtesgaden</div>
      <div class="wNow"><span style="font-size:38px">${w[0]}</span><span class="t">${Math.round(c.temperature_2m)}°</span><span>${w[1]}<br><span class="hint">Wind ${Math.round(c.wind_speed_10m)} km/h</span></span></div>
      <div class="wDays">${d.time.map((_, k) => `<div><b>${day(k)}</b><br>${(WMO[d.weather_code[k]] || [""])[0]} ${Math.round(d.temperature_2m_max[k])}° / ${Math.round(d.temperature_2m_min[k])}°${d.snowfall_sum[k] > 0 ? `<br>❄ ${d.snowfall_sum[k]} cm` : ""}</div>`).join("")}</div>`;
  }
  async function loadAlerts() {
    try {
      const d = await (await fetch(`https://api.brightsky.dev/alerts?lat=${LAT}&lon=${LON}`)).json();
      const list = (d.alerts || []).filter((a) => !a.expires || Date.parse(a.expires) > Date.now());
      $("#alerts").innerHTML = list.map((a) => `<div class="alert${/severe|extreme/.test(a.severity) ? " severe" : ""}"><b>⚠ ${esc(a.headline_de || a.event_de || "Wetterwarnung")}</b>${esc(a.description_de || "").slice(0, 280)}</div>`).join("");
    } catch {}
  }

  // ---------- Lesemodus (nur Originalseite, frei zugängliche Inhalte) ----------
  const PAYWALL_RE = /(abonn|abo abschließen|weiterlesen mit|jetzt testen|plus-artikel|exklusiv für|registrieren sie sich|bereits abonnent|zugang sichern|monat gratis)/i;
  let readerItem = null, readerToken = 0;
  async function openReader(item) {
    const token = ++readerToken;
    readerItem = item;
    markRead(item);
    $("#reader").hidden = false; document.body.style.overflow = "hidden";
    $("#readerOrig").href = item.link;
    $("#readerSave").textContent = isSaved(item) ? "★ Gemerkt" : "☆ Merken";
    $("#readerArticle").innerHTML = "";
    $("#reader").scrollTop = 0;
    setReaderStatus('<span class="spinner"></span>Artikel wird geladen…');
    history.pushState({ reader: true }, "");
    try {
      const res = await fetch(READER + item.link, { headers: { Accept: "application/json", "X-Return-Format": "html", "X-Timeout": "20" } });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const html = (await res.json()).data?.html || "";
      if (token !== readerToken) return;
      const paidMarked = /"isAccessibleForFree"\s*:\s*"?false/i.test(html);
      const art = extract(html, item.link);
      setReaderStatus("");
      $("#readerArticle").innerHTML =
        `<p class="rmeta">${esc(item.source)}${art.byline ? " · " + esc(art.byline) : ""} · ${esc(ago(item.date))} · ${Math.max(1, Math.round(art.words / 220))} Min. Lesezeit</p>` +
        `<h1>${esc(item.title)}</h1>` + art.html +
        (item.paid || paidMarked ? paywallNote(item) : "");
      $("#readerArticle").querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
      $("#readerArticle").querySelectorAll("img").forEach((i) => { i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.onerror = () => i.remove(); });
    } catch (e) {
      if (token !== readerToken) return;
      setReaderStatus(`Der Lesemodus konnte diesen Artikel nicht laden.<br><br><a class="primary" href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">Beim Verlag öffnen ↗</a>`, true);
    }
  }
  const paywallNote = (i) => `<div class="paywallNote"><b>Bezahlartikel.</b> Der Verlag zeigt hier nur den frei verfügbaren Anfang. Den vollständigen Text gibt es mit einem Abo bei ${esc(i.source)}. <a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">Zum Original ↗</a></div>`;
  function extract(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const base = doc.createElement("base"); base.href = baseUrl; doc.head.prepend(base);
    doc.querySelectorAll("img").forEach((img) => {
      const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
      if (lazy && (!img.getAttribute("src") || img.getAttribute("src").startsWith("data:"))) img.setAttribute("src", lazy);
    });
    // Werbung, Navigation und Ballast entfernen
    doc.querySelectorAll("nav, footer, aside, form, iframe, script, style, noscript, [role=navigation], [class*=newsletter], [class*=related], [class*=teaser-list], [class*=social], [class*=share], [class*=comment], [class*=advert], [class*=ad-], [id*=ad-], [class*=sponsor], .ad, .ads").forEach((n) => n.remove());
    const art = new Readability(doc, { charThreshold: 300 }).parse();
    if (!art?.content) throw new Error("kein Artikel");
    const box = document.createElement("div");
    box.innerHTML = DOMPurify.sanitize(art.content, { FORBID_TAGS: ["style", "form", "iframe", "button", "input", "svg"] });
    box.querySelectorAll("p, div, section, ul").forEach((el) => {
      const t = el.textContent.trim();
      if (t.length < 300 && PAYWALL_RE.test(t)) el.remove();
    });
    const text = box.textContent.replace(/\s+/g, " ").trim();
    if (text.length < 200) throw new Error("zu wenig Text");
    return { html: box.innerHTML, byline: art.byline || "", words: text.split(" ").length };
  }
  function setReaderStatus(html, err) {
    const el = $("#readerStatus");
    el.hidden = !html; el.className = "status" + (err ? " err" : ""); el.innerHTML = html || "";
  }
  function closeReader(fromPop) {
    if ($("#reader").hidden) return;
    readerToken++;
    $("#reader").hidden = true; document.body.style.overflow = "";
    if (!fromPop) history.back();
    render();
  }
  $("#readerClose").onclick = () => closeReader(false);
  window.addEventListener("popstate", () => closeReader(true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeReader(false); });
  $("#readerSave").onclick = () => { if (readerItem) { toggleSave(readerItem); $("#readerSave").textContent = isSaved(readerItem) ? "★ Gemerkt" : "☆ Merken"; } };
  $("#readerShare").onclick = async () => {
    if (!readerItem) return;
    if (navigator.share) { try { await navigator.share({ title: readerItem.title, url: readerItem.link }); } catch {} }
    else { try { await navigator.clipboard.writeText(readerItem.link); alert("Link kopiert."); } catch {} }
  };

  // ---------- Gelesen / Gemerkt ----------
  function markRead(i) {
    state.read.add(i.link);
    store.set("read", [...state.read].slice(-2000));
  }
  function toggleSave(i) {
    if (isSaved(i)) state.saved = state.saved.filter((s) => s.link !== i.link);
    else state.saved.unshift({ ...i, _radar: undefined });
    store.set("saved", state.saved.slice(0, 300));
  }
  const findItem = (link) => state.items.find((i) => i.link === link) || state.saved.find((i) => i.link === link);

  // ---------- Klicks ----------
  document.addEventListener("click", (e) => {
    const save = e.target.closest("[data-save]");
    if (save) { e.preventDefault(); const it = findItem(save.dataset.save); if (it) { toggleSave(it); render(); } return; }
    const tabLink = e.target.closest("[data-tab-link]");
    if (tabLink) { e.preventDefault(); setTab(tabLink.dataset.tabLink); return; }
    const open = e.target.closest("[data-open]");
    if (open) {
      const it = findItem(open.dataset.open);
      if (!it) return;
      // Google-News-Links leiten weiter und lassen sich nicht im Lesemodus öffnen
      const readable = state.openInReader && !it.link.includes("news.google.com") && !e.metaKey && !e.ctrlKey;
      if (readable) { e.preventDefault(); openReader(it); }
      else { open.target = "_blank"; open.rel = "noopener noreferrer"; markRead(it); setTimeout(render, 300); }
      return;
    }
    if (e.target.id === "moreBtn") { state.limit += 30; render(); }
    if (e.target.id === "retryBtn") { state.liveTried = false; render(); loadSnapshot().then((ok) => (ok ? render() : liveRefresh())); }
  });

  function setTab(t) {
    state.tab = t; state.limit = 30; store.set("tab", t);
    history.replaceState(null, "", "#" + t);
    render(); window.scrollTo({ top: 0 });
  }
  document.querySelectorAll(".sections button").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  $("#logo").onclick = () => setTab("lokal");
  $("#briefingBtn").onclick = () => setTab("briefing");
  window.addEventListener("hashchange", () => { const t = location.hash.slice(1); if (TABS.includes(t) && t !== state.tab) setTab(t); });
  let qTimer;
  $("#search").oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.query = e.target.value.trim(); state.limit = 30; render(); }, 200); };
  $("#hidePaid").onchange = (e) => { state.hidePaid = e.target.checked; store.set("hidePaid", state.hidePaid); render(); };
  $("#refreshBtn").onclick = liveRefresh;

  // ---------- Einstellungen ----------
  $("#settingsBtn").onclick = () => {
    $("#radarInput").value = state.radar;
    $("#showImages").checked = state.showImages;
    $("#openInReader").checked = state.openInReader;
    $("#camInput").value = state.cams;
    renderPushBox();
    const names = { lokal: "Lokal", polizei: "Polizei", sport: "Sport", welt: "Welt", technik: "Technik" };
    $("#sourceList").innerHTML = state.cfg.feeds.map((f) => `<label class="toggle"><input type="checkbox" data-feed="${esc(f.id)}" ${state.disabled.has(f.id) ? "" : "checked"}> ${esc(f.name)} <small>${names[f.cat]}</small></label>`).join("");
    $("#settings").showModal();
  };
  $("#settings").addEventListener("close", () => {
    state.radar = $("#radarInput").value; store.set("radar", state.radar);
    state.showImages = $("#showImages").checked; store.set("showImages", state.showImages);
    state.openInReader = $("#openInReader").checked; store.set("openInReader", state.openInReader);
    state.cams = $("#camInput").value.trim(); store.set("cams", state.cams);
    state.disabled = new Set([...document.querySelectorAll("[data-feed]")].filter((c) => !c.checked).map((c) => c.dataset.feed));
    store.set("disabled", [...state.disabled]);
    render();
  });
  $("#clearRead").onclick = () => { state.read.clear(); store.set("read", []); };

  // ---------- Start ----------
  (async () => {
    render();
    await loadConfig();
    const ok = await loadSnapshot();
    render();
    loadWeather(); loadAlerts();
    // Ausgabe fehlt oder ist älter als 45 Min. → direkt live nachladen
    const age = state.generated ? Date.now() - Date.parse(state.generated) : Infinity;
    if (!ok || age > 45 * 60000) liveRefresh();
    setInterval(() => {
      if (document.visibilityState !== "visible") return;
      mountain = null; loadSnapshot().then(render);
    }, 10 * 60000);
  })();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
