// Reiter „Wetter“: Morgen-Wetterbericht (KI-Meteorologe, vom Server einmal am Morgen erstellt, data/wetter.json),
// Flugwetter für Gleitschirm, Stundenverlauf, 7 Tage und Bergwetter (live von Open-Meteo).
"use strict";
(() => {
  const TZ = "Europe/Berlin";
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const load$ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save$ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const r0 = (v) => (v == null || Number.isNaN(+v) ? "–" : Math.round(v));

  const WMO = { 0: ["☀️", "klar"], 1: ["🌤", "heiter"], 2: ["⛅", "wolkig"], 3: ["☁️", "bedeckt"], 45: ["🌫", "Nebel"], 48: ["🌫", "Reifnebel"], 51: ["🌦", "Niesel"], 53: ["🌦", "Niesel"], 55: ["🌦", "Niesel"], 56: ["🌧", "gefrierender Niesel"], 57: ["🌧", "gefrierender Niesel"], 61: ["🌧", "Regen"], 63: ["🌧", "Regen"], 65: ["🌧", "starker Regen"], 66: ["🌧", "Eisregen"], 67: ["🌧", "Eisregen"], 71: ["🌨", "Schnee"], 73: ["🌨", "Schnee"], 75: ["❄️", "starker Schnee"], 77: ["🌨", "Graupel"], 80: ["🌦", "Schauer"], 81: ["🌦", "Schauer"], 82: ["⛈", "Starkregen"], 85: ["🌨", "Schneeschauer"], 86: ["🌨", "Schneeschauer"], 95: ["⛈", "Gewitter"], 96: ["⛈", "Gewitter mit Hagel"], 99: ["⛈", "Gewitter mit Hagel"] };
  const w = (c) => WMO[c] || ["", ""];
  const RATING = { "sehr gut": "#1a9e5c", gut: "#4caf50", "mäßig": "#e0a100", schlecht: "#e06a00", "nicht fliegbar": "#d32f2f" };
  const PEAKS = [
    { name: "Berchtesgaden", lat: 47.6303, lon: 13.0013, elev: 572 }, { name: "Königssee", lat: 47.5937, lon: 12.9866, elev: 603 },
    { name: "Jenner", lat: 47.5772, lon: 13.0225, elev: 1874 }, { name: "Kehlstein", lat: 47.6114, lon: 13.0416, elev: 1834 },
    { name: "Watzmannhaus", lat: 47.5741, lon: 12.9358, elev: 1930 }, { name: "Predigtstuhl", lat: 47.6964, lon: 12.8856, elev: 1613 },
  ];

  let rep = load$("wetter-v1", null); // Bericht vom Server
  let live = null, liveAt = 0, peaks = null; // live von Open-Meteo
  let onChange = () => {};

  async function load() {
    const jobs = [];
    jobs.push(fetch(`data/wetter.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.date) { rep = j; save$("wetter-v1", j); } }).catch(() => {}));
    if (Date.now() - liveAt > 10 * 60e3) {
      liveAt = Date.now();
      jobs.push(fetch("https://api.open-meteo.com/v1/forecast?latitude=47.6303&longitude=13.0013&elevation=572&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,relative_humidity_2m,precipitation&hourly=temperature_2m,precipitation,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunshine_duration,wind_gusts_10m_max,sunrise,sunset&forecast_days=7&timezone=Europe%2FBerlin")
        .then((r) => r.json()).then((d) => { if (d?.current) live = d; }).catch(() => {}));
      const q = (k) => PEAKS.map((p) => p[k]).join(",");
      jobs.push(fetch(`https://api.open-meteo.com/v1/forecast?latitude=${q("lat")}&longitude=${q("lon")}&elevation=${q("elev")}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,snow_depth&daily=snowfall_sum&forecast_days=1&timezone=Europe%2FBerlin`)
        .then((r) => r.json()).then((d) => { peaks = Array.isArray(d) ? d : d?.current ? [d] : []; }).catch(() => { peaks = []; }));
    }
    await Promise.all(jobs);
    onChange();
  }
  const mini = () => (live?.current ? `${w(live.current.weather_code)[0]} ${Math.round(live.current.temperature_2m)}°` : "");

  // ---------------------------------------------------------------- Bausteine
  const dirArrow = (d) => { const a = { N: 180, NO: 225, O: 270, SO: 315, S: 0, SW: 45, W: 90, NW: 135 }[d]; return a == null ? "" : `<i class="wArr" style="transform:rotate(${a}deg)">↑</i>`; }; // Pfeil zeigt, wohin der Wind weht
  const day = (iso, i) => (i === 0 ? "Heute" : i === 1 ? "Morgen" : new Date(iso + "T12:00").toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" }));

  function nowCard() {
    const c = live?.current, d = live?.daily;
    if (!c) return `<section class="wCard wNow"><p class="hint">Aktuelles Wetter wird geladen …</p></section>`;
    const [ic, tx] = w(c.weather_code);
    return `<section class="wCard wNow">
      <div class="wNowMain"><span class="wIcon">${ic}</span><div><div class="wTemp">${Math.round(c.temperature_2m)}°</div><div class="wDesc">${esc(tx)} · gefühlt ${Math.round(c.apparent_temperature)}°</div></div></div>
      <div class="wNowSide">
        <div><b>${d ? `${Math.round(d.temperature_2m_max[0])}° / ${Math.round(d.temperature_2m_min[0])}°` : "–"}</b><span>Höchst / Tiefst</span></div>
        <div><b>${Math.round(c.wind_speed_10m)} km/h</b><span>Wind, Böen ${Math.round(c.wind_gusts_10m)}</span></div>
        <div><b>${d ? `${d.sunrise[0].slice(11, 16)}–${d.sunset[0].slice(11, 16)}` : "–"}</b><span>Sonne</span></div>
        <div><b>${r0(c.relative_humidity_2m)} %</b><span>Luftfeuchte</span></div>
      </div>
      <p class="wPlace">Berchtesgaden, 572 m · jetzt</p>
    </section>`;
  }

  function reportCard() {
    const R = rep?.report;
    if (!R) return `<section class="wCard"><h2 class="wH">Wetterbericht am Morgen</h2><p class="hint">${rep ? "Heute gibt es nur die Modellwerte unten – der ausführliche Bericht folgt mit dem nächsten Lauf." : "Der erste Wetterbericht erscheint am nächsten Morgen um 5:15 Uhr."}</p></section>`;
    const stale = rep.date !== new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
    const time = new Date(rep.generated).toLocaleString("de-DE", { timeZone: TZ, weekday: "long", hour: "2-digit", minute: "2-digit" });
    return `<section class="wCard wReport">
      <div class="wKick"><span>Wetterbericht am Morgen</span><time>${esc(time)} Uhr${stale ? " · von gestern" : ""}</time></div>
      <h2 class="wHead">${esc(R.headline)}</h2>
      <p class="wLead">${esc(R.summary)}</p>
      ${R.warnings?.length ? `<div class="wWarn">${R.warnings.map((x) => `<p>⚠️ ${esc(x)}</p>`).join("")}</div>` : ""}
      <div class="wDay">
        <div><h4>Vormittag</h4><p>${esc(R.today.morning)}</p></div>
        <div><h4>Nachmittag</h4><p>${esc(R.today.afternoon)}</p></div>
        <div><h4>Abend und Nacht</h4><p>${esc(R.today.evening)}</p></div>
      </div>
      <h4 class="wSub">In den Bergen</h4><p>${esc(R.mountains)}</p>
      ${R.outlook?.length ? `<h4 class="wSub">Aussichten</h4>${R.outlook.map((o) => `<p><b>${esc(o.day)}:</b> ${esc(o.text)}</p>`).join("")}` : ""}
      <p class="wFine">Sicherheit der Prognose: <b>${esc(R.confidence)}</b>. ${esc(R.modelNote || "")}</p>
    </section>`;
  }

  function flyCard() {
    const F = rep?.report?.flying;
    const ch = (rep?.chart || []).filter((h) => h.t.startsWith(rep.date) && +h.t.slice(11, 13) >= 8 && +h.t.slice(11, 13) <= 18 && +h.t.slice(11, 13) % 2 === 0);
    const fIdx = (rep?.foehn?.time || []).map((t, i) => [t, i]).filter(([t]) => ch.some((h) => h.t === t));
    const foehnAt = Object.fromEntries(fIdx.map(([t, i]) => [t, rep.foehn.bzIbk[i]]));
    const table = ch.length ? `<div class="wTblWrap"><table class="wTbl">
      <thead><tr><th>Uhr</th>${ch.map((h) => `<th>${h.t.slice(11, 13)}</th>`).join("")}</tr></thead>
      <tbody>
        <tr><th>Wind 1500 m</th>${ch.map((h) => `<td class="${h.w850 >= 25 ? "bad" : h.w850 >= 18 ? "mid" : "ok"}">${dirArrow(h.d850)}${r0(h.w850)}</td>`).join("")}</tr>
        <tr><th>Wind 3000 m</th>${ch.map((h) => `<td class="${h.w700 >= 35 ? "bad" : h.w700 >= 25 ? "mid" : "ok"}">${dirArrow(h.d700)}${r0(h.w700)}</td>`).join("")}</tr>
        <tr><th>Föhn Δp</th>${ch.map((h) => { const v = foehnAt[h.t]; return `<td class="${v == null ? "" : v >= 6 ? "bad" : v >= 4 ? "mid" : "ok"}">${v == null ? "–" : v.toFixed(1)}</td>`; }).join("")}</tr>
        <tr><th>Thermik</th>${ch.map((h) => `<td class="${h.lapse == null ? "" : h.lapse >= 0.7 ? "ok" : h.lapse >= 0.55 ? "mid" : "bad"}">${h.lapse == null ? "–" : h.lapse.toFixed(2)}</td>`).join("")}</tr>
        <tr><th>Basis m</th>${ch.map((h) => `<td>${r0(h.base)}</td>`).join("")}</tr>
        <tr><th>Gewitter</th>${ch.map((h) => `<td class="${(h.cape || 0) >= 800 ? "bad" : (h.cape || 0) >= 300 ? "mid" : "ok"}">${(h.cape || 0) >= 300 ? "⚡" : "–"}</td>`).join("")}</tr>
      </tbody></table></div>
      <p class="wFine">Wind in km/h (Pfeil = Zugrichtung) · Föhn Δp = Luftdruck Bozen minus Innsbruck in hPa, ab 4 Föhngefahr · Thermik = Temperaturabnahme je 100 m zwischen 1500 und 3000 m, ab 0,7 gut · Basis = geschätzte Wolkenbasis. Modell: ICON-D2.</p>` : "";
    if (!F && !table) return "";
    const col = RATING[F?.rating] || "#888";
    return `<section class="wCard wFly">
      <div class="wKick"><span>Flugwetter Gleitschirm</span><time>Jenner · Untersberg · Predigtstuhl · Gaisberg</time></div>
      ${F ? `<div class="wRate" style="--c:${col}"><b>${esc(F.rating)}</b><span class="wDots">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= F.score ? "on" : ""}"></i>`).join("")}</span></div>
      <p class="wLead">${esc(F.summary)}</p>
      <dl class="wFacts">
        <div><dt>Höhenwind</dt><dd>${esc(F.wind)}</dd></div>
        <div><dt>Föhn</dt><dd>${esc(F.foehn)}</dd></div>
        <div><dt>Thermik</dt><dd>${esc(F.thermals)}</dd></div>
        <div><dt>Wolkenbasis</dt><dd>${esc(F.cloudbase)}</dd></div>
        <div><dt>Gewitter</dt><dd>${esc(F.thunder)}</dd></div>
        <div><dt>Beste Zeit</dt><dd>${esc(F.bestTime)}</dd></div>
      </dl>
      ${F.tips?.length ? `<ul class="wTips">${F.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}` : ""}
      ${table}
      <p class="wFine">Eine Entscheidungshilfe, kein Ersatz für die eigene Flugvorbereitung, den Blick an den Startplatz und die offiziellen Flugwetterberichte.</p>
      <div class="links"><a href="https://www.austrocontrol.at/flugwetter" target="_blank" rel="noopener">Austro Control Flugwetter</a><a href="https://www.dhv.de/wetter/" target="_blank" rel="noopener">DHV-Wetter</a><a href="https://meteo-parapente.com/" target="_blank" rel="noopener">Meteo-Parapente</a></div>
    </section>`;
  }

  function hoursCard() {
    const h = live?.hourly;
    if (!h) return "";
    const nowH = new Date().toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 13).replace(" ", "T");
    const start = h.time.findIndex((t) => t.slice(0, 13) >= nowH);
    const idx = start < 0 ? [] : h.time.slice(start, start + 25).map((_, k) => start + k);
    if (!idx.length) return "";
    return `<section class="wCard"><h2 class="wH">Die nächsten 24 Stunden</h2>
      <div class="wHours">${idx.map((i) => `<div class="wHr"><span>${h.time[i].slice(11, 13)}</span><b>${w(h.weather_code[i])[0]}</b><strong>${Math.round(h.temperature_2m[i])}°</strong><small class="${h.precipitation_probability[i] >= 50 ? "rain" : ""}">${h.precipitation_probability[i] ?? 0} %</small></div>`).join("")}</div></section>`;
  }

  function daysCard() {
    const d = live?.daily || rep?.daily;
    if (!d) return "";
    const lo = Math.min(...d.temperature_2m_min), hi = Math.max(...d.temperature_2m_max), span = Math.max(1, hi - lo);
    return `<section class="wCard"><h2 class="wH">7 Tage</h2><div class="wDays">${d.time.map((t, i) => `<div class="wDrow">
        <span class="wDn">${esc(day(t, i))}</span><span class="wDi">${w(d.weather_code[i])[0]}</span>
        <span class="wDp ${d.precipitation_probability_max?.[i] >= 50 ? "rain" : ""}">${d.precipitation_probability_max?.[i] ?? "–"} %</span>
        <span class="wDt"><small>${Math.round(d.temperature_2m_min[i])}°</small><i><b style="left:${((d.temperature_2m_min[i] - lo) / span) * 100}%;right:${100 - ((d.temperature_2m_max[i] - lo) / span) * 100}%"></b></i><strong>${Math.round(d.temperature_2m_max[i])}°</strong></span>
      </div>`).join("")}</div></section>`;
  }

  function peaksCard() {
    if (!peaks?.length) return "";
    return `<section class="wCard"><h2 class="wH">Bergwetter jetzt</h2><div class="peaks">${peaks.map((m, k) => {
      const c = m.current, p = PEAKS[k];
      if (!c || !p) return "";
      return `<div class="peak"><div class="n">${esc(p.name)} <small>${p.elev} m</small></div><div class="v">${w(c.weather_code)[0]} ${Math.round(c.temperature_2m)}°</div>
        <p>Wind ${Math.round(c.wind_speed_10m)}, Böen ${Math.round(c.wind_gusts_10m)} km/h</p><p>${c.snow_depth ? `Schnee ${Math.round(c.snow_depth * 100)} cm` : "kein Schnee"}${m.daily?.snowfall_sum?.[0] > 0 ? ` · +${m.daily.snowfall_sum[0]} cm` : ""}</p></div>`;
    }).join("")}</div></section>`;
  }


  // ---------------------------------------------------------------- Regenradar Oberbayern
  // Grundkarte von Esri (Light/Dark Gray Canvas), darüber das Niederschlagsradar des DWD (WMS, 5-Minuten-Takt, mit 2-Stunden-Vorhersage).
  // Ausschnitt: Zoomstufe 8, Mitte zwischen München und Berchtesgaden, 640 × 360 Kartenpixel.
  const RADAR = { lat: 47.93, lon: 12.25, z: 8, w: 640, h: 360, past: 60, ahead: 60, step: 10 };
  const RM = 6378137, ORIGIN = Math.PI * RM;
  const mx = (lon) => (lon * Math.PI / 180) * RM;
  const my = (lat) => RM * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI / 180) / 2));
  const radarGeo = (() => {
    const res = (2 * ORIGIN) / 256 / 2 ** RADAR.z;
    const cx = mx(RADAR.lon), cy = my(RADAR.lat);
    const x0 = cx - (RADAR.w / 2) * res, x1 = cx + (RADAR.w / 2) * res, y0 = cy - (RADAR.h / 2) * res, y1 = cy + (RADAR.h / 2) * res;
    const px = (x) => (x + ORIGIN) / res, py = (y) => (ORIGIN - y) / res; // Weltpixel
    const left = px(x0), top = py(y1);
    // Kacheln: Grundkarte eine Zoomstufe feiner (scharf auf Retina), Beschriftung in normaler Größe
    const tiles = (dz) => {
      const size = 256 / 2 ** dz, out = [];
      for (let ty = Math.floor(top / size); ty * size < top + RADAR.h; ty++)
        for (let tx = Math.floor(left / size); tx * size < left + RADAR.w; tx++)
          out.push({ z: RADAR.z + dz, tx, ty, l: ((tx * size - left) / RADAR.w) * 100, t: ((ty * size - top) / RADAR.h) * 100, w: (size / RADAR.w) * 100, h: (size / RADAR.h) * 100 });
      return out;
    };
    const pin = (lat, lon) => ({ l: ((px(mx(lon)) - left) / RADAR.w) * 100, t: ((py(my(lat)) - top) / RADAR.h) * 100 });
    return { bbox: [x0, y0, x1, y1].map((v) => v.toFixed(0)).join(","), base: tiles(1), labels: tiles(0), pin };
  })();
  const PINS = [["Berchtesgaden", 47.6303, 13.0013]];
  let radarFrames = [], radarAt = 0, radarIdx = -1, radarPlay = !matchMedia("(prefers-reduced-motion: reduce)").matches, radarTimer = null;

  function radarTimes() {
    const five = 5 * 60e3, now = Date.now();
    if (radarFrames.length && now - radarAt < five) return radarFrames;
    radarAt = now;
    const t0 = Math.floor((now - 7 * 60e3) / five) * five; // letztes sicher fertiges Radarbild
    const out = [];
    for (let m = -RADAR.past; m <= RADAR.ahead; m += RADAR.step) out.push({ t: t0 + m * 60e3, fc: m > 0, now: m === 0 });
    radarFrames = out;
    if (radarIdx < 0 || radarIdx >= out.length) radarIdx = out.findIndex((f) => f.now);
    return out;
  }
  const radarUrl = (t) => `https://maps.dwd.de/geoserver/dwd/wms?service=WMS&version=1.3.0&request=GetMap&layers=dwd:Niederschlagsradar&styles=&crs=EPSG:3857&bbox=${radarGeo.bbox}&width=${RADAR.w * 2}&height=${RADAR.h * 2}&format=image/png&transparent=true&time=${new Date(t).toISOString().slice(0, 19)}.000Z`;
  const tile = (kind, g) => `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${kind}/MapServer/tile/${g.z}/${g.ty}/${g.tx}`;
  const hhmm = (t) => new Date(t).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const radarLabel = (f) => (f ? `${f.fc ? "Vorhersage" : f.now ? "Jetzt" : "Radar"} · ${hhmm(f.t)} Uhr` : "");

  function radarCard() {
    const frames = radarTimes();
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const shade = dark ? "World_Dark_Gray" : "World_Light_Gray";
    const grid = (kind, list, cls) => `<div class="${cls}">${list.map((g) => `<img src="${tile(kind, g)}" alt="" style="left:${g.l}%;top:${g.t}%;width:${g.w}%;height:${g.h}%" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" onerror="this.style.visibility='hidden'">`).join("")}</div>`;
    const cur = frames[radarIdx];
    return `<section class="wCard wRadar" id="wRadar">
      <div class="wKick"><span>Regenradar Oberbayern</span><time id="rTime">${esc(radarLabel(cur))}</time></div>
      <div class="rMap" role="img" aria-label="Regenradar-Karte Oberbayern">
        ${grid(shade + "_Base", radarGeo.base, "rBase")}
        <div class="rRain">${frames.map((f, k) => `<img src="${esc(radarUrl(f.t))}" alt="" class="${k === radarIdx ? "on" : ""}" onerror="this.remove()">`).join("")}</div>
        ${grid(shade + "_Reference", radarGeo.labels, "rLabels")}
        ${PINS.map(([n, la, lo], k) => { const p = radarGeo.pin(la, lo); return `<i class="rPin${k === 0 ? " home" : ""}" style="left:${p.l}%;top:${p.t}%" title="${esc(n)}"></i>`; }).join("")}
        ${cur?.fc ? `<span class="rFc">Vorhersage</span>` : ""}
      </div>
      <div class="rCtl">
        <button type="button" class="rPlay" id="rPlay" aria-label="${radarPlay ? "Anhalten" : "Abspielen"}">${radarPlay ? "❚❚" : "▶"}</button>
        <input type="range" id="rSlide" min="0" max="${frames.length - 1}" value="${radarIdx}" aria-label="Zeitpunkt">
        <span class="rLeg" aria-hidden="true"><i></i>leicht → stark</span>
      </div>
      <p class="wFine">Niederschlagsradar: <a href="https://www.dwd.de/DE/leistungen/radarbild_film/radarbild_film.html" target="_blank" rel="noopener">Deutscher Wetterdienst</a> (letzte Stunde und Vorhersage für die nächste Stunde) · Karte: Esri, HERE, Garmin, © OpenStreetMap</p>
    </section>`;
  }

  function radarShow(k) {
    const box = document.getElementById("wRadar");
    if (!box || !radarFrames.length) return;
    radarIdx = (k + radarFrames.length) % radarFrames.length;
    const imgs = box.querySelectorAll(".rRain img");
    imgs.forEach((im) => im.classList.toggle("on", im.src.includes(new Date(radarFrames[radarIdx].t).toISOString().slice(0, 19))));
    const f = radarFrames[radarIdx];
    box.querySelector("#rTime").textContent = radarLabel(f);
    box.querySelector("#rSlide").value = radarIdx;
    const fc = box.querySelector(".rFc");
    if (f.fc && !fc) box.querySelector(".rMap").insertAdjacentHTML("beforeend", `<span class="rFc">Vorhersage</span>`);
    if (!f.fc && fc) fc.remove();
  }
  function radarTick() {
    clearTimeout(radarTimer);
    if (!radarPlay || !document.getElementById("wRadar")) { radarTimer = null; return; }
    const atNow = radarFrames[radarIdx]?.now, atEnd = radarIdx === radarFrames.length - 1;
    radarTimer = setTimeout(() => { radarShow(radarIdx + 1); radarTick(); }, atEnd ? 1800 : atNow ? 1400 : 650);
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#rPlay")) return;
    radarPlay = !radarPlay;
    e.target.closest("#rPlay").textContent = radarPlay ? "❚❚" : "▶";
    e.target.closest("#rPlay").setAttribute("aria-label", radarPlay ? "Anhalten" : "Abspielen");
    radarTick();
  });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "rSlide") return;
    radarPlay = false; const b = document.getElementById("rPlay"); if (b) { b.textContent = "▶"; b.setAttribute("aria-label", "Abspielen"); }
    radarShow(+e.target.value);
  });
  // nach jedem Neuzeichnen des Reiters die Animation wieder anwerfen
  new MutationObserver(() => { if (document.getElementById("wRadar") && radarPlay && !radarTimer) radarTick(); }).observe(document.documentElement, { childList: true, subtree: true });

  function html() {
    const models = rep?.models?.length ? rep.models.join(", ") : "ICON-D2, ICON-EU, ECMWF IFS, ECMWF AIFS (KI)";
    return `<div class="wGrid">
      <div class="wCol">${radarCard()}${nowCard()}${reportCard()}${hoursCard()}</div>
      <div class="wCol">${flyCard()}${daysCard()}${peaksCard()}</div>
    </div>
    <div class="links" style="margin-top:14px"><a class="sos" href="tel:112">Notruf Bergwacht 112</a><a href="https://www.lawinenwarndienst.bayern.de/" target="_blank" rel="noopener">Lawinenlagebericht</a><a href="https://www.dwd.de/DE/wetter/warnungen_gemeinden/warnWetter_node.html?ort=Berchtesgaden" target="_blank" rel="noopener">DWD-Warnungen</a></div>
    <p class="hint">Wetterbericht: ${rep?.ai ? `geschrieben von KI (${esc(rep.model)}) aus den Wettermodellen ${esc(models)}` : `Wettermodelle ${esc(models)}`}. Daten: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0), DWD, ECMWF. Keine Gewähr.</p>`;
  }

  window.Wetter = { load, html, mini, set onChange(f) { onChange = f; } };
})();
