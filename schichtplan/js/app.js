/* =========================================================================
   Dienstgruppe D Pro – Oberfläche
   ========================================================================= */
(function () {
  "use strict";
  const C = window.Calc, S = window.Store, st = S.state;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const view = $("#view");
  const dlg = $("#dlg");
  const todayISO = () => C.iso(new Date());
  // öffentlicher Lese-Schlüssel der alten App (steht dort ohnehin im Code) – nur für die Übernahme
  const OLD_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2bWN0eXFzeWRzd2VreXJ1bXpuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTkxNTk5MTEsImV4cCI6MjA3NDczNTkxMX0.GF3JYPn1bYXeXlEjkKwif6iJh7hueDWW1o9nMOmR_98";

  // ---------- UI-Zustand ----------
  const ui = {
    tab: "heute",
    day: todayISO(),
    ym: (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })(),
    editAll: false,
    year: new Date().getFullYear(),
    statPeriod: "jahr",
    kontoMember: null,
  };
  const me = () => st.members.find((m) => m.id === localStorage.getItem("dgdpro:me")) || null;
  const activeMembers = () => st.members.filter((m) => m.active !== false).sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const memberById = (id) => st.members.find((m) => m.id === id);
  const shiftLabel = (s) => (st.settings.shifts[s] || {}).label || s;
  const shiftTime = (s) => { const x = st.settings.shifts[s]; return x ? `${x.start}–${x.end}` : ""; };

  // ---------- Toast ----------
  let tt;
  function toast(msg, isErr) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show" + (isErr ? " err" : "");
    clearTimeout(tt);
    tt = setTimeout(() => (t.className = "toast"), 2600);
  }
  S.onError((e) => toast("Fehler beim Speichern: " + (e.message || e), true));

  // ---------- Dialog ----------
  function openDialog(html, onMount) {
    $("#dlgBody").innerHTML = `<button class="dlg-close" aria-label="Schließen">✕</button>` + html;
    $(".dlg-close", dlg).onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
    if (onMount) onMount($("#dlgBody"));
  }
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

  // Eigene Rückfrage (funktioniert auch dort, wo Browser-Popups gesperrt sind)
  function ask(msg) {
    return new Promise((resolve) => {
      const a = $("#ask");
      $("#askText").textContent = msg;
      const done = (v) => { a.close(); resolve(v); };
      $("#askYes").onclick = () => done(true);
      $("#askNo").onclick = () => done(false);
      a.oncancel = () => resolve(false);
      a.showModal();
    });
  }

  // ---------- Kopfzeile ----------
  function renderHeader() {
    $("#groupName").textContent = st.settings.groupName || "Dienstgruppe D";
    $("#unitName").textContent = st.settings.unitName || "Polizeiinspektion Berchtesgaden";
    $("#modeBadge").textContent = st.mode === "demo" ? "DEMO" : "LIVE";
    $("#modeBadge").className = "badge " + (st.mode === "demo" ? "badge-demo" : "badge-live");
    const sel = $("#meSelect");
    const cur = localStorage.getItem("dgdpro:me") || "";
    sel.innerHTML = `<option value="">– bitte wählen –</option>` +
      activeMembers().map((m) => `<option value="${m.id}" ${m.id === cur ? "selected" : ""}>${esc(m.name)}</option>`).join("");
  }
  $("#meSelect").addEventListener("change", (e) => {
    localStorage.setItem("dgdpro:me", e.target.value);
    ui.kontoMember = e.target.value || null;
    render();
  });

  // ---------- Hilfsfunktionen für Tage ----------
  function dayInfo(iso) {
    const d = C.parse(iso);
    const base = C.baseShifts(d, st.settings);
    const hol = C.holidayName(d, st.settings);
    const half = C.halfHolidayName(d, st.settings);
    const fer = C.ferienName(d, st.settings.ferien);
    const people = activeMembers().map((m) => {
      const entry = st.entries[m.id + "|" + iso];
      return { m, entry, md: C.memberDay(m, d, entry, st.settings, st.codesMap) };
    });
    const shifts = {};
    const allShifts = new Set(base);
    people.forEach((p) => p.md.eff.forEach((s) => allShifts.add(s)));
    st.helpers.filter((h) => h.date === iso).forEach((h) => String(h.shifts || "").split("").forEach((s) => st.settings.shifts[s] && allShifts.add(s)));
    ["F", "S", "N"].filter((s) => allShifts.has(s)).forEach((s) => {
      shifts[s] = {
        present: people.filter((p) => p.md.eff.includes(s)),
        absent: people.filter((p) => p.md.base.includes(s) && !p.md.eff.includes(s)),
        helpers: st.helpers.filter((h) => h.date === iso && String(h.shifts || "").includes(s)),
      };
      shifts[s].count = shifts[s].present.length + shifts[s].helpers.length;
      shifts[s].min = (st.settings.minStaff || {})[s] || 0;
    });
    return { d, iso, base, hol, half, fer, people, shifts };
  }
  function nextDutyFor(member, fromISO) {
    let d = C.parse(fromISO);
    for (let i = 0; i < 60; i++) {
      const iso = C.iso(d);
      const md = C.memberDay(member, d, st.entries[member.id + "|" + iso], st.settings, st.codesMap);
      if (md.eff.length) return { d, iso, md };
      d = C.addDays(d, 1);
    }
    return null;
  }
  function codeChip(code, small) {
    const c = st.codesMap[code];
    const col = c ? c.color : "#888";
    return `<span class="code-chip${small ? " sm" : ""}" style="--c:${col}" title="${esc(c ? c.label : code)}">${esc(code)}</span>`;
  }
  function watchSuggestion(iso) {
    const info = dayInfo(iso);
    if (!info.shifts.N) return null;
    const cands = info.shifts.N.present.map((p) => p.m);
    if (!cands.length) return null;
    const y = C.parse(iso).getFullYear();
    const counts = watchCounts(y);
    cands.sort((a, b) => {
      const qa = counts[a.id] ? counts[a.id].quote : 0, qb = counts[b.id] ? counts[b.id].quote : 0;
      if (qa !== qb) return qa - qb;
      return (counts[a.id] ? counts[a.id].last : "") < (counts[b.id] ? counts[b.id].last : "") ? -1 : 1;
    });
    return cands[0];
  }
  function watchCounts(year) {
    const res = {};
    activeMembers().forEach((m) => (res[m.id] = { m, count: 0, nights: 0, last: "", quote: 0 }));
    const last = new Date(year, 11, 31) < new Date() ? new Date(year, 11, 31) : new Date();
    for (let d = new Date(year, 0, 1); d <= last; d = C.addDays(d, 1)) {
      const iso = C.iso(d);
      activeMembers().forEach((m) => {
        const md = C.memberDay(m, d, st.entries[m.id + "|" + iso], st.settings, st.codesMap);
        if (md.eff.includes("N")) res[m.id].nights++;
      });
      const w = st.watch[iso];
      if (w && res[w]) { res[w].count++; res[w].last = iso; }
    }
    Object.values(res).forEach((r) => (r.quote = r.nights ? r.count / r.nights : 0));
    return res;
  }

  // =====================================================================
  //  TAG-ANSICHT (für "Heute" und als Dialog aus der Monatsansicht)
  // =====================================================================
  function dayPanel(iso, opts = {}) {
    const info = dayInfo(iso);
    const mine = me();
    let h = `<div class="day-head">
      <div><h2>${C.fmtDateLong(info.d)}</h2>
      <div class="chips">
        ${iso === todayISO() ? `<span class="chip chip-today">Heute</span>` : ""}
        ${info.hol ? `<span class="chip chip-hol">🎉 ${esc(info.hol)}</span>` : ""}
        ${info.half ? `<span class="chip chip-hol">${esc(info.half)} (ab 12 Uhr Feiertagszulage)</span>` : ""}
        ${info.fer ? `<span class="chip chip-fer">🏖️ ${esc(info.fer)}</span>` : ""}
        ${info.base.length ? `<span class="chip chip-duty">Dienst DG: ${info.base.map(shiftLabel).join(" + ")}</span>` : `<span class="chip">dienstfrei</span>`}
      </div></div></div>`;

    // Schichtkarten
    const shiftKeys = Object.keys(info.shifts);
    if (shiftKeys.length) {
      h += `<div class="shift-grid">`;
      shiftKeys.forEach((s) => {
        const x = info.shifts[s];
        const low = x.min && x.count < x.min;
        h += `<section class="card shift-card shift-${s}">
          <header><span class="shift-tag">${s}</span><div><b>${esc(shiftLabel(s))}</b><small>${shiftTime(s)}</small></div>
          <span class="strength ${low ? "low" : "ok"}" title="Ist-Stärke / Mindeststärke">${x.count}${x.min ? " / " + x.min : ""}</span></header>
          <ul class="people">
            ${x.present.map((p) => `<li class="${mine && p.m.id === mine.id ? "is-me" : ""}">👮 ${esc(p.m.name)}${p.entry && p.entry.code ? " " + codeChip(p.entry.code, true) : ""}</li>`).join("")}
            ${x.helpers.map((hh) => `<li class="helper">🤝 ${esc(hh.name)} <small>Aushilfe${hh.note ? " · " + esc(hh.note) : ""}</small></li>`).join("")}
          </ul>
          ${x.absent.length ? `<div class="absent">Fehlt: ${x.absent.map((p) => `${esc(p.m.name)} ${codeChip(p.entry ? p.entry.code : "?", true)}${p.entry && p.entry.note ? ` <small>(${esc(p.entry.note)})</small>` : ""}`).join(", ")}</div>` : ""}
          ${low ? `<div class="warn">⚠️ Unter Mindeststärke</div>` : ""}
        </section>`;
      });
      h += `</div>`;
    } else if (mine) {
      const nd = nextDutyFor(mine, iso);
      if (nd) h += `<div class="card muted-card">Dienstfrei. Dein nächster Dienst: <b>${C.fmtDateLong(nd.d)}</b> – ${nd.md.eff.map(shiftLabel).join(" + ")}</div>`;
    }

    // Wachinger
    if (info.shifts.N) {
      const w = st.watch[iso];
      const wm = w && memberById(w);
      const sug = watchSuggestion(iso);
      h += `<section class="card watch-card">
        <header><b>🛡️ Wachinger Nacht</b><small>${shiftTime("N")}</small></header>
        <div class="watch-now">${wm ? `<span class="big">${esc(wm.name)}</span>${info.shifts.N.present.some((p) => p.m.id === wm.id) ? "" : `<span class="warn">⚠️ ${esc(wm.name)} ist laut Plan in dieser Nacht nicht im Dienst</span>`}` : `<span class="muted">noch niemand eingetragen</span>`}
        ${!wm && sug ? `<small class="muted">Vorschlag laut Gerechtigkeitsliste: <b>${esc(sug.name)}</b></small>` : ""}</div>
        <div class="row wrap">
          ${mine ? `<button class="btn primary" data-act="watch-me">✋ Ich mache Wache</button>` : ""}
          <select data-act="watch-sel"><option value="">– Person wählen –</option>${info.shifts.N.present.map((p) => `<option value="${p.m.id}" ${p.m.id === w ? "selected" : ""}>${esc(p.m.name)}</option>`).join("")}</select>
          ${w ? `<button class="btn ghost" data-act="watch-clear">entfernen</button>` : ""}
        </div>
      </section>`;
    }

    // Tagesbemerkung
    h += `<section class="card note-card">
      <header><b>📝 Tagesbemerkung</b><small>für alle sichtbar – was steht an, Tauschpartner gesucht …</small></header>
      <textarea data-act="note" rows="3" placeholder="z. B. Kontrollstelle 14 Uhr, Tauschpartner gesucht für Nacht …">${esc(st.notes[iso] || "")}</textarea>
      <div class="row"><button class="btn primary" data-act="note-save">Speichern</button></div>
    </section>`;

    // Termine / Veranstaltungen
    const evs = st.events.filter((e) => e.date === iso).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    h += `<section class="card">
      <header><b>📅 Termine & Veranstaltungen</b></header>
      ${evs.length ? `<ul class="list">${evs.map((e) => `<li><span class="time">${esc(e.time || "")}</span> <span class="kind kind-${esc(e.kind)}">${esc(S.EVENT_KINDS[e.kind] || e.kind)}</span> ${esc(e.title)} <button class="x" data-del-event="${e.id}" title="löschen">✕</button></li>`).join("")}</ul>` : `<p class="muted">Keine Termine.</p>`}
      <form class="row wrap" data-act="event-add">
        <input name="time" type="time" aria-label="Uhrzeit" />
        <select name="kind">${Object.entries(S.EVENT_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
        <input name="title" placeholder="Was ist geplant?" required class="grow" />
        <button class="btn">＋ Termin</button>
      </form>
    </section>`;

    // Aushilfen
    const hl = st.helpers.filter((x) => x.date === iso);
    h += `<section class="card">
      <header><b>🤝 Aushilfen</b><small>Kräfte aus anderen Dienstgruppen</small></header>
      ${hl.length ? `<ul class="list">${hl.map((x) => `<li><b>${esc(x.name)}</b> · ${String(x.shifts || "").split("").map(shiftLabel).join(" + ")} ${x.note ? "· " + esc(x.note) : ""} <button class="x" data-del-helper="${x.id}">✕</button></li>`).join("")}</ul>` : `<p class="muted">Keine Aushilfe eingetragen.</p>`}
      <form class="row wrap" data-act="helper-add">
        <input name="name" placeholder="Name / Dienstgruppe" required class="grow" />
        <select name="shifts">${["F", "S", "N", "FN", "SN"].map((s) => `<option value="${s}" ${info.base.join("") === s ? "selected" : ""}>${s.split("").map(shiftLabel).join(" + ")}</option>`).join("")}</select>
        <input name="note" placeholder="Bemerkung" />
        <button class="btn">＋ Aushilfe</button>
      </form>
    </section>`;

    // Eigene Eintragung schnell
    if (mine && opts.quickEntry !== false) {
      const e = st.entries[mine.id + "|" + iso];
      h += `<section class="card"><header><b>Meine Eintragung an diesem Tag</b></header>
        <div class="row wrap">${e ? codeChip(e.code) + (e.note ? ` <small>${esc(e.note)}</small>` : "") : `<span class="muted">regulär im Dienst${info.base.length ? "" : " (dienstfrei)"}</span>`}
        <button class="btn" data-act="my-entry">Eintragen / ändern</button></div></section>`;
    }
    return h;
  }

  function bindDayPanel(root, iso, rerender) {
    const mine = me();
    const on = (sel, ev, fn) => { const el = $(sel, root); if (el) el.addEventListener(ev, fn); };
    on('[data-act="watch-me"]', "click", async () => {
      const info = dayInfo(iso);
      if (!info.shifts.N.present.some((p) => p.m.id === mine.id)) {
        if (!await ask("Du bist laut Plan in dieser Nacht nicht im Dienst. Trotzdem eintragen?")) return;
      }
      await S.setWatch(iso, mine.id); toast("Wache eingetragen"); rerender();
    });
    on('[data-act="watch-sel"]', "change", async (e) => { await S.setWatch(iso, e.target.value || null); toast("Wache gespeichert"); rerender(); });
    on('[data-act="watch-clear"]', "click", async () => { await S.setWatch(iso, null); rerender(); });
    on('[data-act="note-save"]', "click", async () => { await S.setNote(iso, $('[data-act="note"]', root).value.trim()); toast("Bemerkung gespeichert"); rerender(); });
    on('[data-act="event-add"]', "submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      await S.addEvent({ date: iso, time: f.get("time") || "", kind: f.get("kind"), title: f.get("title").trim() });
      toast("Termin gespeichert"); rerender();
    });
    on('[data-act="helper-add"]', "submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      await S.addHelper({ date: iso, name: f.get("name").trim(), shifts: f.get("shifts"), note: f.get("note").trim() });
      toast("Aushilfe gespeichert"); rerender();
    });
    $$("[data-del-event]", root).forEach((b) => b.addEventListener("click", async () => { if (await ask("Termin löschen?")) { await S.deleteEvent(b.dataset.delEvent); rerender(); } }));
    $$("[data-del-helper]", root).forEach((b) => b.addEventListener("click", async () => { if (await ask("Aushilfe entfernen?")) { await S.deleteHelper(b.dataset.delHelper); rerender(); } }));
    on('[data-act="my-entry"]', "click", () => openEntryDialog(mine, iso, rerender));
  }

  // =====================================================================
  //  EINTRAGEN-DIALOG (Code wählen)
  // =====================================================================
  function openEntryDialog(member, iso, after) {
    const d = C.parse(iso);
    const e = st.entries[member.id + "|" + iso];
    const base = member.in_pattern === false ? [] : C.baseShifts(d, st.settings);
    openDialog(`
      <h3>${esc(member.name)} – ${C.fmtDateLong(d)}</h3>
      <p class="muted">Plan: ${base.length ? base.map((s) => shiftLabel(s) + " " + shiftTime(s)).join(", ") : "dienstfrei"}</p>
      <div class="code-grid">
        ${st.settings.codes.map((c) => `<button class="code-btn ${e && e.code === c.code ? "active" : ""}" data-code="${esc(c.code)}" style="--c:${c.color}"><b>${esc(c.code)}</b><small>${esc(c.label)}</small></button>`).join("")}
      </div>
      <div class="extra-shifts hidden">
        <label>Welche Schicht übernimmst du?</label>
        <div class="row wrap">${["F", "S", "N", "FN", "SN"].map((s) => `<label class="pill"><input type="radio" name="xs" value="${s}" ${e && e.shifts === s ? "checked" : ""}/> ${s.split("").map(shiftLabel).join(" + ")}</label>`).join("")}</div>
      </div>
      <label>Bemerkung (z. B. Tauschpartner)</label>
      <input id="entryNote" value="${esc(e ? e.note : "")}" placeholder="optional" />
      <div class="row end">
        ${e ? `<button class="btn danger" id="entryDel">Eintrag löschen</button>` : ""}
        <button class="btn primary" id="entrySave" disabled>Speichern</button>
      </div>`, (root) => {
      let chosen = e ? e.code : null;
      const upd = () => {
        $$(".code-btn", root).forEach((b) => b.classList.toggle("active", b.dataset.code === chosen));
        const c = st.codesMap[chosen];
        $(".extra-shifts", root).classList.toggle("hidden", !(c && c.extra));
        $("#entrySave", root).disabled = !chosen;
      };
      $$(".code-btn", root).forEach((b) => b.addEventListener("click", () => { chosen = b.dataset.code; upd(); }));
      upd();
      $("#entrySave", root).addEventListener("click", async () => {
        const c = st.codesMap[chosen];
        let shifts = null;
        if (c && c.extra) {
          const r = $('input[name="xs"]:checked', root);
          if (!r) return toast("Bitte Schicht wählen", true);
          shifts = r.value;
        }
        await S.setEntry(member.id, iso, chosen, $("#entryNote", root).value.trim(), shifts);
        dlg.close(); toast("Gespeichert"); after && after();
      });
      const del = $("#entryDel", root);
      if (del) del.addEventListener("click", async () => { await S.clearEntry(member.id, iso); dlg.close(); toast("Eintrag gelöscht"); after && after(); });
    });
  }

  // =====================================================================
  //  HEUTE
  // =====================================================================
  function renderHeute() {
    const mine = me();
    const d = C.parse(ui.day);
    let h = "";
    if (mine) {
      const nd = nextDutyFor(mine, todayISO());
      const stats = C.monthStats(mine, new Date().getFullYear(), new Date().getMonth(), st);
      const bal = C.balanceAt(mine, todayISO(), st);
      h += `<div class="hero">
        <div><small>Servus ${esc(mine.name)} – dein nächster Dienst</small>
          <div class="hero-big">${nd ? `${nd.iso === todayISO() ? "Heute" : C.fmtDateLong(nd.d)}` : "–"}</div>
          <div>${nd ? nd.md.eff.map((s) => `${shiftLabel(s)} ${shiftTime(s)}`).join(" · ") : ""}</div></div>
        <div class="hero-kpis">
          <div><small>Stundenkonto</small><b>${C.signH(bal)}</b></div>
          <div><small>Zulagen ${C.MONTHS[new Date().getMonth()]}</small><b>${C.fmtEur(stats.duzActual.eur)}</b></div>
          <a class="hero-btn" href="#konto">✍️ Frei eintragen</a>
        </div></div>`;
    } else {
      h += `<div class="card info">👋 Bitte oben bei <b>„Ich bin“</b> deinen Namen wählen – dann siehst du deinen nächsten Dienst und dein Konto.</div>`;
    }
    // Wochenleiste
    h += `<div class="weekstrip">`;
    h += `<button class="nav" data-day-step="-1">◀</button>`;
    for (let i = -1; i <= 6; i++) {
      const x = C.addDays(C.parse(todayISO()), i);
      const iso = C.iso(x);
      const b = C.baseShifts(x, st.settings);
      const myMd = mine ? C.memberDay(mine, x, st.entries[mine.id + "|" + iso], st.settings, st.codesMap) : null;
      h += `<button class="wday ${iso === ui.day ? "sel" : ""} ${b.length ? "duty" : ""} ${C.holidayName(x, st.settings) || x.getDay() === 0 ? "sun" : ""} ${C.ferienName(x, st.settings.ferien) ? "fer" : ""}" data-day="${iso}" title="${esc(C.ferienName(x, st.settings.ferien) || "")}">
        <small>${C.WD[x.getDay()]}</small><b>${x.getDate()}</b><span>${b.join("") || "·"}</span>
        ${myMd && myMd.code ? codeChip(myMd.code.code, true) : ""}${st.notes[iso] ? `<i class="dot" title="Bemerkung"></i>` : ""}</button>`;
    }
    h += `<button class="nav" data-day-step="1">▶</button></div>`;
    h += `<div class="row between"><button class="btn ghost" data-day="${todayISO()}">Heute</button><input type="date" id="dayPick" value="${ui.day}"/></div>`;
    h += dayPanel(ui.day);
    // Kommende Termine und Bemerkungen
    const upcoming = [];
    for (let i = 0; i < 14; i++) {
      const iso = C.iso(C.addDays(C.parse(todayISO()), i));
      if (iso === ui.day) continue;
      st.events.filter((e) => e.date === iso).forEach((e) => upcoming.push({ iso, t: `📅 ${e.time ? e.time + " " : ""}${e.title}` }));
      if (st.notes[iso]) upcoming.push({ iso, t: `📝 ${st.notes[iso]}` });
    }
    if (upcoming.length) {
      h += `<section class="card"><header><b>Demnächst (14 Tage)</b></header><ul class="list">${upcoming.slice(0, 12).map((u) => `<li><a href="#" data-day="${u.iso}">${C.fmtDate(C.parse(u.iso))} ${C.WD[C.parse(u.iso).getDay()]}</a> ${esc(u.t)}</li>`).join("")}</ul></section>`;
    }
    view.innerHTML = h;
    $$("[data-day]", view).forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); ui.day = b.dataset.day; render(); }));
    $$("[data-day-step]", view).forEach((b) => b.addEventListener("click", () => { ui.day = C.iso(C.addDays(C.parse(ui.day), +b.dataset.dayStep)); render(); }));
    $("#dayPick").addEventListener("change", (e) => { if (e.target.value) { ui.day = e.target.value; render(); } });
    bindDayPanel(view, ui.day, render);
  }

  // =====================================================================
  //  MONAT
  // =====================================================================
  function renderMonat() {
    const { y, m } = ui.ym;
    const n = C.daysInMonth(y, m);
    const mine = me();
    const mem = activeMembers();
    if (!ui.monthMode) ui.monthMode = window.innerWidth <= 760 ? "liste" : "tabelle";
    const listMode = ui.monthMode === "liste";
    let h = monthNav(y, m) + `
      <div class="row wrap between">
        <details class="legend-box"><summary>Legende der Kürzel</summary><div class="legend">${st.settings.codes.map((c) => `${codeChip(c.code, true)}<small>${esc(c.label.split(" (")[0])}</small>`).join(" ")} <span class="legend-fer">12</span><small>grünes Datum = Schulferien Bayern</small></div></details>
        <div class="seg" role="group" aria-label="Ansicht"><button data-mmode="liste" class="${listMode ? "on" : ""}">☰ Liste</button><button data-mmode="tabelle" class="${listMode ? "" : "on"}">▦ Tabelle</button></div>
        <label class="pill"><input type="checkbox" id="editAll" ${ui.editAll ? "checked" : ""}/> alle bearbeiten</label>
      </div>
      <p class="hint">${listMode ? "Tippe auf ein Feld in <b>deiner</b> Spalte, um U, AZA usw. einzutragen. Tippe auf das <b>Datum</b> für den ganzen Tag." : "Tippe auf ein Feld in <b>deiner</b> Zeile, um U, AZA usw. einzutragen. Tippe auf ein <b>Datum</b>, um den ganzen Tag zu sehen (Besetzung, Bemerkung, Wache, Termine)."}</p>
      <div class="grid-wrap"><table class="grid"><thead><tr><th class="name">Name</th>`;
    const days = [];
    for (let d = 1; d <= n; d++) {
      const dt = new Date(y, m, d);
      const iso = C.iso(dt);
      const base = C.baseShifts(dt, st.settings);
      const hol = C.holidayName(dt, st.settings);
      const fer = C.ferienName(dt, st.settings.ferien);
      days.push({ dt, iso, base, hol, fer });
      const cls = [dt.getDay() === 6 ? "sat" : "", dt.getDay() === 0 || hol ? "sun" : "", fer ? "fer" : "", base.length ? "duty" : "", iso === todayISO() ? "today" : ""].join(" ");
      h += `<th class="${cls}" data-open-day="${iso}" title="${esc(hol || fer || "")}"><div>${d}</div><small>${C.WD[dt.getDay()]}</small><span class="sh">${base.join("") || ""}</span></th>`;
    }
    h += `<th class="sum">Std.</th></tr></thead><tbody>`;
    mem.forEach((mb) => {
      const stats = C.monthStats(mb, y, m, st);
      h += `<tr class="${mine && mine.id === mb.id ? "me-row" : ""}"><th class="name">${esc(mb.name)}${mb.role && mb.role !== "beamter" ? ` <small>${esc(mb.role)}</small>` : ""}</th>`;
      days.forEach((x) => {
        const e = st.entries[mb.id + "|" + x.iso];
        const md = C.memberDay(mb, x.dt, e, st.settings, st.codesMap);
        const cls = [md.base.length ? "duty" : "", x.dt.getDay() === 0 || x.hol ? "sun" : "", x.dt.getDay() === 6 ? "sat" : "", x.iso === todayISO() ? "today" : "", st.watch[x.iso] === mb.id ? "watch" : ""].join(" ");
        const c = e && st.codesMap[e.code];
        h += `<td class="${cls}" data-cell="${mb.id}|${x.iso}" ${e && e.note ? `title="${esc(e.note)}"` : ""}>${c ? `<span class="cc" style="--c:${c.color}">${esc(e.code)}${e.shifts ? `<sup>${esc(e.shifts)}</sup>` : ""}</span>` : md.eff.length ? `<span class="on">${md.eff.join("")}</span>` : ""}${st.watch[x.iso] === mb.id ? `<i class="w" title="Wachinger">🛡</i>` : ""}${e && e.note ? `<i class="n"></i>` : ""}</td>`;
      });
      h += `<td class="sum" title="geleistet / Soll">${C.fmtH(stats.worked).replace(" h", "")}</td></tr>`;
    });
    // Zusatzzeilen
    const extraRow = (label, fn) => `<tr class="extra"><th class="name">${label}</th>${days.map((x) => `<td data-open-day="${x.iso}" class="${x.base.length ? "duty" : ""}">${fn(x)}</td>`).join("")}<td></td></tr>`;
    h += extraRow("🛡️ Wache", (x) => { const w = st.watch[x.iso]; const wm = w && memberById(w); return wm ? `<b>${esc(wm.short || wm.name.slice(0, 2))}</b>` : x.base.includes("N") ? `<span class="muted">?</span>` : ""; });
    h += extraRow("👥 Stärke", (x) => {
      const info = dayInfo(x.iso);
      return Object.keys(info.shifts).map((s) => { const z = info.shifts[s]; return `<span class="str ${z.min && z.count < z.min ? "low" : ""}" title="${shiftLabel(s)}">${z.count}</span>`; }).join("");
    });
    h += extraRow("📝 Bem.", (x) => (st.notes[x.iso] ? `<span title="${esc(st.notes[x.iso])}">📝</span>` : ""));
    h += extraRow("📅 Termin", (x) => (st.events.some((e) => e.date === x.iso) ? "📅" : "") + (st.helpers.some((e) => e.date === x.iso) ? "🤝" : ""));
    h += `</tbody></table></div>`;
    if (listMode) h = h.slice(0, h.indexOf('<div class="grid-wrap">')) + monthList(days, mem, mine);

    // Tagesbemerkungen des Monats als Liste
    const notes = days.filter((x) => st.notes[x.iso] || st.events.some((e) => e.date === x.iso) || st.helpers.some((e) => e.date === x.iso));
    h += `<section class="card"><header><b>📝 Bemerkungen, Termine & Aushilfen im ${C.MONTHS[m]}</b></header>
      ${notes.length ? `<ul class="list">${notes.map((x) => `<li><a href="#" data-open-day="${x.iso}">${C.fmtDate(x.dt)} ${C.WD[x.dt.getDay()]}</a>
        ${st.notes[x.iso] ? `📝 ${esc(st.notes[x.iso])} ` : ""}
        ${st.events.filter((e) => e.date === x.iso).map((e) => `📅 ${esc(e.time)} ${esc(e.title)}`).join(" ")}
        ${st.helpers.filter((e) => e.date === x.iso).map((e) => `🤝 ${esc(e.name)} (${esc(e.shifts)})`).join(" ")}</li>`).join("")}</ul>` : `<p class="muted">Noch nichts eingetragen.</p>`}
      </section>`;
    h += `<div class="row"><button class="btn" id="csvMonth">⬇️ Monat als Excel/CSV</button><button class="btn" id="printMonth">🖨️ Drucken</button></div>`;
    view.innerHTML = h;
    bindMonthNav(renderMonat);
    const tcol = $("thead th.today", view);
    if (tcol) { const gw = $(".grid-wrap", view); gw.scrollLeft = Math.max(0, tcol.offsetLeft - 160); }
    $("#editAll").addEventListener("change", (e) => { ui.editAll = e.target.checked; });
    $$("[data-mmode]", view).forEach((b) => b.addEventListener("click", () => { ui.monthMode = b.dataset.mmode; renderMonat(); }));
    if (listMode && ui.ym.y === new Date().getFullYear() && ui.ym.m === new Date().getMonth()) {
      const tr = $(".mlist tr.today", view);
      if (tr && !ui.mlistScrolled) { ui.mlistScrolled = true; setTimeout(() => tr.scrollIntoView({ block: "center" }), 50); }
    }
    $$("[data-open-day]", view).forEach((el) => el.addEventListener("click", (e) => {
      e.preventDefault();
      const iso = el.dataset.openDay;
      const re = () => { openDialog(dayPanel(iso), (root) => bindDayPanel(root, iso, () => { re(); renderMonat(); })); };
      re();
    }));
    $$("[data-cell]", view).forEach((td) => td.addEventListener("click", () => {
      const [mid, iso] = td.dataset.cell.split("|");
      const mb = memberById(mid);
      const mine = me();
      if (!mine) return toast("Bitte oben „Ich bin“ wählen", true);
      if (mid !== mine.id && !ui.editAll) return toast("Nur deine eigene Zeile – oder „alle Zeilen bearbeiten“ anhaken", true);
      openEntryDialog(mb, iso, renderMonat);
    }));
    $("#csvMonth").addEventListener("click", () => exportMonthCSV(y, m));
    $("#printMonth").addEventListener("click", () => window.print());
  }

  // Handy-Ansicht: ein Tag pro Zeile, eine Spalte pro Person
  function monthList(days, mem, mine) {
    const y = ui.ym.y, m = ui.ym.m;
    let h = `<div class="mlist-wrap"><table class="mlist"><thead><tr><th class="d">Tag</th>${mem.map((mb) => `<th class="${mine && mine.id === mb.id ? "mine" : ""}">${esc(mb.short || mb.name.slice(0, 2))}</th>`).join("")}<th class="i">Info</th></tr></thead><tbody>`;
    days.forEach((x) => {
      const wd = x.dt.getDay();
      const info = dayInfo(x.iso);
      const low = Object.keys(info.shifts).some((k) => { const z = info.shifts[k]; return z.min && z.count < z.min; });
      const w = st.watch[x.iso], wm = w && memberById(w);
      const rc = [x.base.length ? "duty" : "", wd === 0 || x.hol ? "sun" : "", wd === 6 ? "sat" : "", x.iso === todayISO() ? "today" : "", wd === 1 ? "wk" : ""].join(" ");
      h += `<tr class="${rc}"><th class="d ${x.fer ? "fer" : ""}" data-open-day="${x.iso}" title="${esc(x.hol || x.fer || "")}"><b>${x.dt.getDate()}</b><small>${C.WD[wd]}</small>${x.base.length ? `<span class="sh">${x.base.join("")}</span>` : ""}</th>`;
      mem.forEach((mb) => {
        const e = st.entries[mb.id + "|" + x.iso];
        const md = C.memberDay(mb, x.dt, e, st.settings, st.codesMap);
        const c = e && st.codesMap[e.code];
        h += `<td class="${mine && mine.id === mb.id ? "mine" : ""}" data-cell="${mb.id}|${x.iso}">${c ? `<span class="cc" style="--c:${c.color}">${esc(e.code)}</span>` : md.eff.length ? `<span class="on">${md.eff.join("")}</span>` : ""}${e && e.note ? `<i class="n"></i>` : ""}</td>`;
      });
      const bits = [];
      if (x.hol) bits.push(`<span class="hol">🎉</span>`);
      if (wm) bits.push(`🛡<b>${esc(wm.short || wm.name.slice(0, 2))}</b>`); else if (x.base.includes("N")) bits.push(`<span class="muted">🛡?</span>`);
      if (low) bits.push(`<span class="low">⚠️</span>`);
      if (st.notes[x.iso]) bits.push("📝");
      if (st.events.some((e) => e.date === x.iso)) bits.push("📅");
      if (st.helpers.some((e) => e.date === x.iso)) bits.push("🤝");
      h += `<td class="i" data-open-day="${x.iso}">${bits.join(" ")}</td></tr>`;
    });
    h += `</tbody><tfoot><tr><th class="d">Std.</th>${mem.map((mb) => `<td class="${mine && mine.id === mb.id ? "mine" : ""}">${C.fmtH(C.monthStats(mb, y, m, st).worked).replace(" h", "")}</td>`).join("")}<td class="i"></td></tr></tfoot></table></div>`;
    return h;
  }

  function monthNav(y, m) {
    return `<div class="monthnav"><button class="nav" data-mstep="-1">◀</button>
      <h2>${C.MONTHS[m]} ${y}</h2><button class="nav" data-mstep="1">▶</button>
      <button class="btn ghost" data-mtoday>Heute</button></div>`;
  }
  function bindMonthNav(fn) {
    $$("[data-mstep]", view).forEach((b) => b.addEventListener("click", () => {
      let { y, m } = ui.ym; m += +b.dataset.mstep;
      if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; }
      ui.ym = { y, m }; fn();
    }));
    const t = $("[data-mtoday]", view);
    if (t) t.addEventListener("click", () => { const d = new Date(); ui.ym = { y: d.getFullYear(), m: d.getMonth() }; fn(); });
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function exportMonthCSV(y, m) {
    const n = C.daysInMonth(y, m);
    const rows = [["Name"].concat(Array.from({ length: n }, (_, i) => `${i + 1}.`)).concat(["geleistet h", "Soll h", "Saldo h", "DuZ €"])];
    activeMembers().forEach((mb) => {
      const s = C.monthStats(mb, y, m, st);
      const r = [mb.name];
      for (let d = 1; d <= n; d++) {
        const iso = C.iso(new Date(y, m, d));
        const e = st.entries[mb.id + "|" + iso];
        const md = C.memberDay(mb, new Date(y, m, d), e, st.settings, st.codesMap);
        r.push(e ? e.code : md.eff.join(""));
      }
      r.push(s.worked, s.soll, s.saldo.toFixed(2), s.duzActual.eur.toFixed(2));
      rows.push(r);
    });
    rows.push([]);
    rows.push(["Tag", "Bemerkung"]);
    for (let d = 1; d <= n; d++) { const iso = C.iso(new Date(y, m, d)); if (st.notes[iso]) rows.push([iso, st.notes[iso]]); }
    const csv = "\ufeff" + rows.map((r) => r.map((v) => `"${String(v == null ? "" : v).replace(/"/g, '""').replace(/\./g, (x) => x)}"`).join(";")).join("\r\n");
    download(`Dienstplan_${y}-${C.pad(m + 1)}.csv`, csv, "text/csv;charset=utf-8");
  }

  // =====================================================================
  //  MEIN KONTO
  // =====================================================================
  function renderKonto() {
    const mem = activeMembers();
    const mine = me();
    const sel = memberById(ui.kontoMember) || mine || mem[0];
    if (!sel) { view.innerHTML = `<p>Keine Mitarbeiter angelegt.</p>`; return; }
    const { y, m } = ui.ym;
    const s = C.monthStats(sel, y, m, st);
    const isMe = mine && mine.id === sel.id;
    // Jahreswerte
    let yearDuz = 0;
    const yearRows = [], yearCodes = {}, yearCodeH = {}, accH = { AZA: 0, AA: 0 };
    let yearWatch = 0;
    for (let mm = 0; mm < 12; mm++) {
      const x = C.monthStats(sel, y, mm, st);
      const past = new Date(y, mm, 1) <= new Date();
      if (past) yearDuz += x.duzActual.eur;
      yearWatch += x.watch;
      Object.entries(x.codes).forEach(([k, v]) => (yearCodes[k] = (yearCodes[k] || 0) + v));
      Object.entries(x.codeHours).forEach(([k, v]) => {
        yearCodeH[k] = (yearCodeH[k] || 0) + v;
        const acc = (st.codesMap[k] || {}).account;
        if (acc) accH[acc] = (accH[acc] || 0) + v;
      });
      yearRows.push({ mm, x, past });
    }
    const today = todayISO();
    const balToday = C.balanceAt(sel, today, st);
    const monthEnd = C.iso(new Date(y, m, C.daysInMonth(y, m)));
    const balMonthEnd = C.balanceAt(sel, monthEnd, st);
    const otRate = st.settings.overtimeRates[sel.grade] || 0;
    const curR = C.ratesFor(new Date(y, m, 15), st.settings);
    const lost = s.duzPossible.eur - s.duzActual.eur;
    const anchorTxt = sel.carry_date ? C.fmtDate(C.parse(sel.carry_date)) + C.parse(sel.carry_date).getFullYear() : "31.12." + (new Date().getFullYear() - 1);

    let h = `<div class="row between wrap">
      <label class="inline">Bereich von <select id="kontoSel">${mem.map((x) => `<option value="${x.id}" ${x.id === sel.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <button class="btn ghost" id="icsBtn">📲 Dienste in den Handy-Kalender</button></div>`;
    h += monthNav(y, m);

    // ---------- Frei eintragen (Knopf + Kalender) ----------
    const quick = st.settings.codes.filter((c) => c.off || c.extra);
    if (!ui.pick || !st.codesMap[ui.pick] && ui.pick !== "DEL") ui.pick = "U";
    h += `<section class="card self-card"><header><b>✍️ Frei eintragen</b><small>${isMe ? "1. Kürzel antippen · 2. Tage im Kalender antippen · nochmal tippen = wieder löschen" : `Nur ${esc(sel.name)} selbst – oben bei „Ich bin“ den eigenen Namen wählen.`}</small></header>
      <div class="pick-row">${quick.map((c) => `<button class="pick ${ui.pick === c.code ? "on" : ""}" data-pick="${esc(c.code)}" style="--c:${c.color}" title="${esc(c.label)}"><b>${esc(c.code)}</b><small>${esc(c.label.split(" (")[0].split(" – ")[0])}</small></button>`).join("")}
        <button class="pick del ${ui.pick === "DEL" ? "on" : ""}" data-pick="DEL" style="--c:#c62828"><b>✖</b><small>Löschen</small></button></div>
      <div class="cal ${isMe ? "" : "locked"}">${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((w) => `<div class="cal-h">${w}</div>`).join("")}`;
    const first = new Date(y, m, 1);
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) h += `<div></div>`;
    for (let d = 1; d <= C.daysInMonth(y, m); d++) {
      const dt = new Date(y, m, d), iso = C.iso(dt);
      const e = st.entries[sel.id + "|" + iso];
      const md = C.memberDay(sel, dt, e, st.settings, st.codesMap);
      const c = e && st.codesMap[e.code];
      const hol = C.holidayName(dt, st.settings);
      const fer = C.ferienName(dt, st.settings.ferien);
      h += `<button class="cal-d ${md.base.length ? "duty" : ""} ${iso === today ? "today" : ""} ${dt.getDay() === 0 || hol ? "sun" : ""} ${fer ? "fer" : ""}" data-cal="${iso}" ${isMe ? "" : "disabled"} title="${esc(hol || fer || "")}">
        <span class="n">${d}</span><span class="b">${md.base.join("") || ""}</span>
        ${c ? `<span class="cc" style="--c:${c.color}">${esc(e.code)}</span>` : ""}</button>`;
    }
    h += `</div></section>`;

    // ---------- Kennzahlen ----------
    h += `<div class="kpis">
      <div class="kpi ${balToday < 0 ? "neg" : "pos"}"><small>Stundenkonto heute</small><b>${C.signH(balToday)}</b><i>ab Stand ${anchorTxt} gerechnet</i></div>
      <div class="kpi ${balMonthEnd < 0 ? "neg" : "pos"}"><small>Ende ${C.MONTHS[m]}</small><b>${C.signH(balMonthEnd)}</b><i>mit allen Eintragungen</i></div>
      <div class="kpi"><small>Geleistet ${C.MONTHS[m]}</small><b>${C.fmtH(s.worked)}</b><i>von ${C.fmtH(s.possibleH)} laut Plan · Soll ${C.fmtH(s.soll)}</i></div>
      <div class="kpi ${s.saldo < 0 ? "neg" : "pos"}"><small>Saldo ${C.MONTHS[m]}</small><b>${C.signH(s.saldo)}</b><i>inkl. Gutschrift U/K/LG ${C.fmtH(s.credit)}</i></div>
      <div class="kpi money"><small>Zulagen ${C.MONTHS[m]}</small><b>${C.fmtEur(s.duzActual.eur)}</b><i>möglich ${C.fmtEur(s.duzPossible.eur)}</i></div>
    </div>`;

    // ---------- Stundenkonto laut Dienstrechner ----------
    h += `<section class="card"><header><b>⏱️ Mein Stundenkonto laut Dienstrechner</b><small>Stand eintragen – die App rechnet ab diesem Tag mit allen Diensten und Eintragungen weiter</small></header>
      <form id="carryForm" class="row wrap">
        <label class="inline">Stand (Stunden, z. B. 37,5 oder -4)<input name="h" type="text" inputmode="decimal" value="${String(Number(sel.carry_hours) || 0).replace(".", ",")}" ${isMe ? "" : "disabled"}/></label>
        <label class="inline">am<input name="d" type="date" value="${esc(sel.carry_date || "")}" ${isMe ? "" : "disabled"}/></label>
        ${isMe ? `<button class="btn primary">Übernehmen</button>` : ""}
      </form>
      <div class="kpis small">
        <div class="kpi"><small>AZA ${y} abgebaut</small><b>${C.fmtH(accH.AZA || 0)}</b></div>
        <div class="kpi"><small>AA ${y} abgebaut</small><b>${C.fmtH(accH.AA || 0)}</b></div>
        <div class="kpi"><small>Urlaubstage ${y}</small><b>${yearCodes.U || 0} / ${st.settings.vacationDays}</b></div>
        <div class="kpi"><small>🛡️ Wachen ${y}</small><b>${yearWatch}</b></div>
      </div>
      <p class="hint">Rechnung je Tag: geleistete Stunden + Gutschrift (U, K, LG) − Soll (${sel.weekly_hours || 40} h/Woche ÷ 5 je Werktag). AZA und AA ziehen den ausgefallenen Dienst vom Konto ab. Am besten jeden Monat den Stand vom Dienstrechner neu eintragen.</p>
    </section>`;

    // ---------- DuZ ----------
    h += `<section class="card"><header><b>💶 Meine Zulagen (Dienst zu ungünstigen Zeiten)</b><small>§ 11 BayZulV · Sätze gültig ab ${esc(curR.from.split("-").reverse().join("."))}</small></header>
      <div class="duz-compare">
        <div><small>möglich (alle Dienste laut Plan)</small><b>${C.fmtEur(s.duzPossible.eur)}</b></div>
        <div class="arrow">→</div>
        <div><small>tatsächlich (mit deinen Eintragungen)</small><b class="big">${C.fmtEur(s.duzActual.eur)}</b></div>
        <div><small>weniger durch U/AZA/AA usw.</small><b class="${lost > 0.005 ? "neg" : ""}">${lost > 0.005 ? "−" + C.fmtEur(lost) : C.fmtEur(0)}</b></div>
      </div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Art</th><th>Satz / Std.</th><th>Std. möglich</th><th>Std. tatsächlich</th><th>Betrag</th></tr></thead><tbody>
        <tr><td>🌙 Nacht 20–6 Uhr</td><td>${C.fmtEur(curR.night)}</td><td>${C.fmtH(s.duzPossible.nacht)}</td><td>${C.fmtH(s.duzActual.nacht)}</td><td>${C.fmtEur(s.duzActual.nachtEur)}</td></tr>
        <tr><td>☀️ Sonn-/Feiertag 6–20 Uhr*</td><td>${C.fmtEur(curR.sun)}</td><td>${C.fmtH(s.duzPossible.sonn)}</td><td>${C.fmtH(s.duzActual.sonn)}</td><td>${C.fmtEur(s.duzActual.sonnEur)}</td></tr>
        <tr><td>🟦 Samstag 13–20 Uhr</td><td>${C.fmtEur(st.settings.policeAllowance === false ? curR.sat : curR.satPol)}</td><td>${C.fmtH(s.duzPossible.samstag)}</td><td>${C.fmtH(s.duzActual.samstag)}</td><td>${C.fmtEur(s.duzActual.samstagEur)}</td></tr>
      </tbody></table></div>
      <p class="hint">* auch Karsamstag, Pfingstsamstag und 24./31.12. ab 12 Uhr. Beim Nachtdienst zählen nur 20–6 Uhr (10 Std.). Nacht und Sonntag steuerfrei, Samstag steuerpflichtig. Schätzung – maßgeblich ist die Abrechnung des LfF.</p>
    </section>`;
    if (otRate && balToday > 0) {
      h += `<section class="card"><header><b>💰 Wert der Mehrarbeit</b><small>Art. 61 BayBesG · ${esc(sel.grade)}: ${C.fmtEur(otRate)} je Stunde</small></header>
        <p>Dein Stundenkonto heute: <b>${C.signH(balToday)}</b> – rechnerisch ca. <b>${C.fmtEur(Math.floor(balToday) * otRate)}</b> brutto, falls es ausbezahlt würde.</p>
        <p class="hint">Mehrarbeit wird vorrangig durch Freizeit ausgeglichen; vergütet wird nur, wenn das innerhalb eines Jahres dienstlich nicht möglich war.</p></section>`;
    }
    // Dienste im Monat
    h += `<section class="card"><header><b>Meine Dienste im ${C.MONTHS[m]}</b></header><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tag</th><th>Plan</th><th>Eintrag</th><th>Stunden</th><th>Zulage</th></tr></thead><tbody>
      ${s.days.map((x) => `<tr><td>${C.WD[x.dt.getDay()]} ${C.fmtDate(x.dt)}${C.holidayName(x.dt, st.settings) ? " 🎉" : ""}</td><td>${x.md.base.join("+") || "–"}</td>
        <td>${x.entry ? codeChip(x.entry.code, true) + (x.entry.note ? ` <small>${esc(x.entry.note)}</small>` : "") : ""}${st.watch[x.iso] === sel.id ? " 🛡️" : ""}</td>
        <td>${C.fmtH(x.md.worked)}</td><td>${C.fmtEur(x.duz.eur)}</td></tr>`).join("")}
      </tbody></table></div></section>`;
    // Jahresübersicht
    const maxDuz = Math.max(1, ...yearRows.map((r) => r.x.duzPossible.eur));
    h += `<section class="card"><header><b>Jahresübersicht ${y}</b></header><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Monat</th><th>geleistet</th><th>Saldo</th><th>Zulagen</th><th></th></tr></thead><tbody>
      ${yearRows.map((r) => `<tr class="${r.mm === m ? "sel" : ""}"><td>${C.MONTHS[r.mm].slice(0, 3)}</td><td>${C.fmtH(r.x.worked)}</td><td class="${r.x.saldo < 0 ? "neg" : "pos"}">${C.signH(r.x.saldo)}</td><td>${C.fmtEur(r.x.duzActual.eur)}</td>
        <td class="barcell"><div class="bar bg" style="width:${(r.x.duzPossible.eur / maxDuz) * 100}%"></div><div class="bar" style="width:${(r.x.duzActual.eur / maxDuz) * 100}%"></div></td></tr>`).join("")}
      </tbody><tfoot><tr><th>Zulagen bisher</th><th></th><th></th><th>${C.fmtEur(yearDuz)}</th><th></th></tr></tfoot></table></div></section>`;
    view.innerHTML = h;
    bindMonthNav(renderKonto);
    $("#kontoSel").addEventListener("change", (e) => { ui.kontoMember = e.target.value; renderKonto(); });
    $("#icsBtn").addEventListener("click", () => exportICS(sel));
    $$("[data-pick]", view).forEach((b) => b.addEventListener("click", () => {
      ui.pick = b.dataset.pick;
      $$("[data-pick]", view).forEach((x) => x.classList.toggle("on", x === b));
    }));
    $$("[data-cal]", view).forEach((b) => b.addEventListener("click", async () => {
      if (!isMe) return;
      const iso = b.dataset.cal;
      const e = st.entries[sel.id + "|" + iso];
      const code = st.codesMap[ui.pick];
      if (ui.pick === "DEL" || (e && e.code === ui.pick)) {
        if (e) { await S.clearEntry(sel.id, iso); toast(`${C.fmtDate(C.parse(iso))} gelöscht`); }
        return;
      }
      const base = C.baseShifts(C.parse(iso), st.settings);
      if (code && code.off && !base.length) return toast("An diesem Tag hast du keinen Dienst", true);
      if (code && code.extra) return openEntryDialog(sel, iso, renderKonto);
      await S.setEntry(sel.id, iso, ui.pick, e ? e.note : "", null);
      toast(`${ui.pick} am ${C.fmtDate(C.parse(iso))} eingetragen`);
    }));
    const cf = $("#carryForm");
    if (cf) cf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(cf);
      const hv = parseFloat(String(f.get("h")).replace(",", "."));
      if (isNaN(hv)) return toast("Bitte eine Zahl eingeben", true);
      const dv = f.get("d") || todayISO();
      await S.saveMember(Object.assign({}, sel, { carry_hours: hv, carry_date: dv }));
      toast("Stundenkonto übernommen");
      render();
    });
  }

  function exportICS(member) {
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DGD Pro//DE", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Dienst " + member.name];
    const start = C.addDays(new Date(), -7);
    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    for (let i = 0; i < 180; i++) {
      const d = C.addDays(start, i);
      const iso = C.iso(d);
      const md = C.memberDay(member, d, st.entries[member.id + "|" + iso], st.settings, st.codesMap);
      md.eff.forEach((s) => {
        const sh = st.settings.shifts[s];
        const a = C.toMin(sh.start), b = C.toMin(sh.end);
        const endD = b <= a ? C.addDays(d, 1) : d;
        const f = (dd, mins) => `${C.iso(dd).replace(/-/g, "")}T${C.pad(Math.floor(mins / 60))}${C.pad(mins % 60)}00`;
        lines.push("BEGIN:VEVENT", `UID:${member.id}-${iso}-${s}@dgdpro`, `DTSTAMP:${stamp}`, `DTSTART;TZID=Europe/Berlin:${f(d, a)}`, `DTEND;TZID=Europe/Berlin:${f(endD, b)}`, `SUMMARY:${sh.label}${st.watch[iso] === member.id && s === "N" ? " (Wache)" : ""}`, "END:VEVENT");
      });
    }
    lines.push("END:VCALENDAR");
    download(`Dienste_${member.name}.ics`, lines.join("\r\n"), "text/calendar");
    toast("Kalenderdatei erstellt – öffnen, um sie ins Handy zu übernehmen");
  }

  // =====================================================================
  //  WACHE – Gerechtigkeitsliste
  // =====================================================================
  function renderWache() {
    const y = ui.year;
    const counts = Object.values(watchCounts(y)).filter((r) => r.nights > 0 || r.count > 0);
    counts.sort((a, b) => a.quote - b.quote || a.count - b.count);
    const max = Math.max(1, ...counts.map((r) => r.count));
    // nächste Nacht
    let nextN = null;
    for (let i = 0; i < 5; i++) { const d = C.addDays(new Date(), i); if (C.baseShifts(d, st.settings).includes("N")) { nextN = C.iso(d); break; } }
    const sug = nextN && watchSuggestion(nextN);
    const curW = nextN && st.watch[nextN] && memberById(st.watch[nextN]);
    let h = `<div class="row between wrap"><h2>🛡️ Wachinger – Gerechtigkeitsliste</h2>
      <div class="row"><button class="nav" data-y="-1">◀</button><b>${y}</b><button class="nav" data-y="1">▶</button></div></div>
      <p class="hint">Wer nachts unten auf der Wache sitzt, wird hier gezählt. Eintragen geht mit einem Klick unter <b>Heute</b> („Ich mache Wache“) oder im Monatsplan über das Datum. Die <b>Quote</b> = Wachen ÷ eigene Nachtdienste – so ist es fair, auch wenn jemand viel Urlaub hatte.</p>`;
    if (nextN) {
      h += `<section class="card watch-card"><header><b>Nächste Nacht: ${C.fmtDateLong(C.parse(nextN))}</b></header>
        ${curW ? `<div class="big">Eingetragen: ${esc(curW.name)}</div>` : sug ? `<div>Laut Liste wäre dran: <span class="big">${esc(sug.name)}</span></div>` : `<div class="muted">Niemand im Nachtdienst.</div>`}
        <div class="row"><button class="btn" data-goto-day="${nextN}">Zur Nacht ›</button></div></section>`;
    }
    h += `<section class="card"><table class="tbl rank"><thead><tr><th>#</th><th>Name</th><th>Wachen</th><th>Nachtdienste</th><th>Quote</th><th></th></tr></thead><tbody>
      ${counts.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.m.name)}</td><td><b>${r.count}</b></td><td>${r.nights}</td><td>${Math.round(r.quote * 100)} %</td>
        <td class="barcell"><div class="bar" style="width:${(r.count / max) * 100}%"></div></td></tr>`).join("") || `<tr><td colspan="6" class="muted">Noch keine Daten.</td></tr>`}
      </tbody></table><p class="hint">Oben steht, wer am wenigsten dran war – der/die ist als Nächstes fair an der Reihe.</p></section>`;
    // Verlauf
    const hist = Object.entries(st.watch).filter(([d]) => d.startsWith(String(y))).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 30);
    h += `<section class="card"><header><b>Verlauf</b></header><ul class="list">${hist.map(([d, id]) => `<li>${C.WD[C.parse(d).getDay()]} ${C.fmtDate(C.parse(d))} – <b>${esc((memberById(id) || {}).name || "?")}</b></li>`).join("") || `<li class="muted">–</li>`}</ul></section>`;
    view.innerHTML = h;
    $$("[data-y]", view).forEach((b) => b.addEventListener("click", () => { ui.year += +b.dataset.y; renderWache(); }));
    $$("[data-goto-day]", view).forEach((b) => b.addEventListener("click", () => { ui.day = b.dataset.gotoDay; location.hash = "#heute"; }));
  }

  // =====================================================================
  //  STATISTIK
  // =====================================================================
  function renderStatistik() {
    const y = ui.year;
    const per = ui.statPeriod;
    const { m } = ui.ym;
    const months = per === "jahr" ? [...Array(12).keys()] : [m];
    const mem = activeMembers();
    const rows = mem.map((mb) => {
      const r = { mb, worked: 0, saldo: 0, duz: 0, codes: {}, watch: 0 };
      months.forEach((mm) => {
        const x = C.monthStats(mb, y, mm, st);
        r.worked += x.worked; r.saldo += x.saldo; r.duz += x.duzActual.eur; r.watch += x.watch;
        Object.entries(x.codes).forEach(([k, v]) => (r.codes[k] = (r.codes[k] || 0) + v));
      });
      return r;
    });
    const codesUsed = st.settings.codes.filter((c) => rows.some((r) => r.codes[c.code]));
    const maxW = Math.max(1, ...rows.map((r) => r.worked));
    // Unterbesetzung
    const lows = [];
    months.forEach((mm) => {
      for (let d = 1; d <= C.daysInMonth(y, mm); d++) {
        const iso = C.iso(new Date(y, mm, d));
        const info = dayInfo(iso);
        Object.entries(info.shifts).forEach(([s, z]) => { if (z.min && z.count < z.min) lows.push({ iso, s, z }); });
      }
    });
    const tot = rows.reduce((a, r) => ({ worked: a.worked + r.worked, duz: a.duz + r.duz, watch: a.watch + r.watch }), { worked: 0, duz: 0, watch: 0 });
    let h = `<div class="row between wrap"><h2>📊 Statistik ${per === "jahr" ? y : C.MONTHS[m] + " " + y}</h2>
      <div class="row"><select id="statPer"><option value="jahr" ${per === "jahr" ? "selected" : ""}>ganzes Jahr</option><option value="monat" ${per === "monat" ? "selected" : ""}>Monat</option></select>
      ${per === "monat" ? `<select id="statM">${C.MONTHS.map((n, i) => `<option value="${i}" ${i === m ? "selected" : ""}>${n}</option>`).join("")}</select>` : ""}
      <button class="nav" data-y="-1">◀</button><b>${y}</b><button class="nav" data-y="1">▶</button></div></div>
      <div class="kpis">
        <div class="kpi"><small>Dienststunden Team</small><b>${C.fmtH(tot.worked)}</b></div>
        <div class="kpi"><small>Wachen</small><b>${tot.watch}</b></div>
        <div class="kpi ${lows.length ? "neg" : "pos"}"><small>Schichten unter Mindeststärke</small><b>${lows.length}</b></div>
      </div>
      <section class="card"><header><b>Pro Person</b></header><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>geleistet</th><th></th><th>Saldo</th><th>🛡️</th>${codesUsed.map((c) => `<th>${codeChip(c.code, true)}</th>`).join("")}</tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.mb.name)}</td><td>${C.fmtH(r.worked)}</td><td class="barcell"><div class="bar" style="width:${(r.worked / maxW) * 100}%"></div></td>
        <td class="${r.saldo < 0 ? "neg" : "pos"}">${C.signH(r.saldo)}</td><td>${r.watch}</td>${codesUsed.map((c) => `<td>${r.codes[c.code] || ""}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div><p class="hint">Saldo ${per === "jahr" ? "über alle 12 Monate (auch zukünftige Monate laut Plan)" : "des Monats"} (nur geplante Dienste und Einträge – den echten Kontostand sieht jeder unter „Mein Bereich“).</p></section>
      <section class="card"><header><b>⚠️ Unterbesetzte Schichten</b><small>Mindeststärke unter Verwaltung einstellbar</small></header>
        ${lows.length ? `<ul class="list">${lows.slice(0, 60).map((l) => `<li><a href="#" data-goto-day="${l.iso}">${C.WD[C.parse(l.iso).getDay()]} ${C.fmtDate(C.parse(l.iso))}</a> ${esc(shiftLabel(l.s))}: <b class="neg">${l.z.count}</b> von ${l.z.min} – fehlen: ${l.z.absent.map((p) => esc(p.m.name) + " (" + esc(p.entry ? p.entry.code : "") + ")").join(", ")}</li>`).join("")}</ul>` : `<p class="muted">Alles ausreichend besetzt. 👍</p>`}
      </section>`;
    view.innerHTML = h;
    $("#statPer").addEventListener("change", (e) => { ui.statPeriod = e.target.value; renderStatistik(); });
    const sm = $("#statM"); if (sm) sm.addEventListener("change", (e) => { ui.ym = { y: ui.year, m: +e.target.value }; renderStatistik(); });
    $$("[data-y]", view).forEach((b) => b.addEventListener("click", () => { ui.year += +b.dataset.y; renderStatistik(); }));
    $$("[data-goto-day]", view).forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); ui.day = b.dataset.gotoDay; location.hash = "#heute"; }));
  }

  // =====================================================================
  //  VERWALTUNG
  // =====================================================================
  function renderVerwaltung() {
    const s = st.settings;
    const all = st.members.slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    let h = `<h2>⚙️ Verwaltung</h2>
      <p class="hint">Alle Kolleginnen und Kollegen sind gleichberechtigt. Jede Änderung wird im Änderungsprotokoll mit Namen festgehalten.</p>
      <section class="card"><header><b>👥 Mitarbeiter</b><button class="btn primary" id="addMember">＋ Neu</button></header>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th></th><th>Name</th><th>Kürzel</th><th>Rolle</th><th>im Schichtrhythmus</th><th>Bes.-Gruppe</th><th>Std./Woche</th><th>Stundenkonto (Stand)</th><th>aktiv</th><th></th></tr></thead><tbody>
      ${all.map((mb, i) => `<tr class="${mb.active === false ? "inactive" : ""}"><td class="nowrap"><button class="nav sm" data-up="${i}" ${i === 0 ? "disabled" : ""}>▲</button><button class="nav sm" data-down="${i}" ${i === all.length - 1 ? "disabled" : ""}>▼</button></td>
        <td>${esc(mb.name)}</td><td>${esc(mb.short || "")}</td><td>${esc(mb.role || "")}</td><td>${mb.in_pattern === false ? "nein" : "ja"}</td><td>${esc(mb.grade || "–")}</td><td>${mb.weekly_hours || 40}</td><td>${mb.carry_hours || 0} h${mb.carry_date ? ` <small>${C.fmtDate(C.parse(mb.carry_date))}</small>` : ""}</td><td>${mb.active === false ? "nein" : "ja"}</td>
        <td><button class="btn sm" data-edit="${mb.id}">Bearbeiten</button></td></tr>`).join("")}
      </tbody></table></div></section>

      <section class="card"><header><b>🕐 Schichten & Rhythmus</b></header>
      <form id="setForm" class="form-grid">
        <label>Dienststelle<input name="unitName" value="${esc(s.unitName || "Polizeiinspektion Berchtesgaden")}"/></label>
        <label>Name der Dienstgruppe<input name="groupName" value="${esc(s.groupName)}"/></label>
        <label>Erster Spätdienst eines Blocks (Startdatum Rhythmus)<input type="date" name="patternStart" value="${esc(s.patternStart)}"/></label>
        ${["F", "S", "N"].map((k) => `<label>${esc(s.shifts[k].label)} von–bis<span class="row"><input type="time" name="sh_${k}_start" value="${s.shifts[k].start}"/><input type="time" name="sh_${k}_end" value="${s.shifts[k].end}"/></span></label>`).join("")}
        ${["F", "S", "N"].map((k) => `<label>Mindeststärke ${esc(s.shifts[k].label)}<input type="number" min="0" name="min_${k}" value="${s.minStaff[k] || 0}"/></label>`).join("")}
        <label>Soll-Stunden berechnen<select name="sollMode"><option value="werktage" ${s.sollMode === "werktage" ? "selected" : ""}>Wochenstunden ÷ 5 × Werktage</option><option value="aus" ${s.sollMode === "aus" ? "selected" : ""}>kein Soll (nur Ist-Stunden)</option></select></label>
        <label>Urlaubsanspruch (Tage)<input type="number" name="vacationDays" value="${s.vacationDays}"/></label>
        <label class="pill"><input type="checkbox" name="augsburg" ${s.augsburg ? "checked" : ""}/> Augsburger Friedensfest (8.8.) als Feiertag</label>
        <h4>Zulagen-Sätze DuZ (€ je Stunde, § 11 BayZulV)</h4>
        <div class="full tbl-wrap"><table class="tbl"><thead><tr><th>gültig ab</th><th>Sonn-/Feiertag 6–20 Uhr*</th><th>Nacht 20–6 Uhr</th><th>Samstag 13–20 mit Polizeizulage</th><th>Samstag 13–20 ohne</th></tr></thead><tbody>
        ${[0, 1, 2, 3].map((i) => { const r = s.rateTable[i] || { from: "", sun: "", night: "", satPol: "", sat: "" }; return `<tr><td><input type="date" name="rt_from_${i}" value="${esc(r.from)}"/></td>${["sun", "night", "satPol", "sat"].map((k) => `<td><input type="number" step="0.01" name="rt_${k}_${i}" value="${r[k]}"/></td>`).join("")}</tr>`; }).join("")}
        </tbody></table><p class="hint">* gilt auch für Karsamstag, Pfingstsamstag und 24./31.12. jeweils 12–20 Uhr. Leere Zeile = nicht verwendet.</p></div>
        <label class="pill full"><input type="checkbox" name="policeAllowance" ${s.policeAllowance !== false ? "checked" : ""}/> Samstagssatz mit Polizeizulage (Art. 34 Abs. 2 BayBesG) verwenden</label>
        <h4>Mehrarbeitsvergütung (€ je Stunde)</h4>
        ${Object.keys(s.overtimeRates).map((k) => `<label>${k}<input type="number" step="0.01" name="ot_${k}" value="${s.overtimeRates[k]}"/></label>`).join("")}
        <h4>Schulferien (eine Zeile: von bis Name)</h4>
        <textarea name="ferien" rows="6" class="full">${s.ferien.map((f) => `${f.from} ${f.to} ${f.name}`).join("\n")}</textarea>
        <div class="full row end"><button class="btn primary">Einstellungen speichern</button></div>
      </form></section>

      <section class="card"><header><b>🏷️ Kürzel</b><button class="btn" id="addCode">＋ Kürzel</button></header>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kürzel</th><th>Bedeutung</th><th>Wirkung</th><th>Farbe</th><th></th></tr></thead><tbody>
        ${s.codes.map((c, i) => `<tr><td>${codeChip(c.code)}</td><td>${esc(c.label)}</td><td>${c.extra ? "zusätzlicher Dienst" : c.off === "all" ? "ganzer Dienst frei" + (c.credit ? " (mit Gutschrift)" : " (geht vom Konto)") : Array.isArray(c.off) ? c.off.join("/") + " frei" : "nur Hinweis"}</td><td><span class="swatch" style="background:${c.color}"></span></td><td><button class="btn sm" data-code-edit="${i}">Bearbeiten</button></td></tr>`).join("")}
        </tbody></table></div></section>

      <section class="card"><header><b>💾 Daten</b></header>
        <div class="row wrap">
          <button class="btn" id="expJson">⬇️ Komplette Sicherung (JSON)</button>
          <label class="btn">⬆️ Sicherung einspielen<input type="file" id="impJson" accept=".json,application/json" hidden/></label>
          ${st.mode === "demo" ? `<button class="btn danger" id="resetDemo">Demo-Daten zurücksetzen</button>` : ""}
        </div>
        <p class="hint">Betriebsart: <b>${st.mode === "demo" ? "DEMO – Daten nur auf diesem Gerät" : "LIVE – gemeinsame Datenbank, Änderungen erscheinen sofort bei allen"}</b></p>
      </section>

      <section class="card"><header><b>📥 Daten aus der alten App übernehmen</b><small>liest das Original nur – dort wird nichts verändert</small></header>
        <form id="impOrig" class="form-grid">
          <label>Supabase-Adresse der alten App<input name="url" value="https://bvmctyqsydswekyrumzn.supabase.co"/></label>
          <label>Schlüssel der alten App (anon key)<input name="key" value="${esc(OLD_KEY)}"/></label>
          <label>Projektname in der alten App<input name="project" value="Schichtplan Polizei"/></label>
          <div class="full row end"><span id="impOrigStatus" class="muted"></span><button class="btn primary">Übernehmen</button></div>
        </form>
        <p class="hint">Übernommen werden Mitarbeiter, alle Eintragungen (U, AZA …) und die Monatsbemerkungen. ${st.mode === "demo" ? "Im Demo-Modus werden dafür die Beispieldaten auf diesem Gerät ersetzt." : "Bereits vorhandene Einträge am selben Tag werden überschrieben."} Kürzel, die es hier noch nicht gibt, werden als „nur Hinweis“ angelegt – ihre Bedeutung kannst du oben bei den Kürzeln festlegen.</p>
      </section>

      <section class="card"><header><b>📜 Änderungsprotokoll</b><small>letzte 100</small></header>
        <ul class="list log">${st.log.slice(0, 100).map((l) => `<li><small>${new Date(l.ts).toLocaleString("de-DE")}</small> <b>${esc(l.who)}</b>: ${esc(l.what)}</li>`).join("")}</ul></section>`;
    view.innerHTML = h;

    $("#addMember").addEventListener("click", () => editMember(null));
    $$("[data-edit]", view).forEach((b) => b.addEventListener("click", () => editMember(memberById(b.dataset.edit))));
    const move = async (i, j) => { const ids = all.map((x) => x.id); const [x] = ids.splice(i, 1); ids.splice(j, 0, x); await S.reorderMembers(ids); render(); };
    $$("[data-up]", view).forEach((b) => b.addEventListener("click", () => move(+b.dataset.up, +b.dataset.up - 1)));
    $$("[data-down]", view).forEach((b) => b.addEventListener("click", () => move(+b.dataset.down, +b.dataset.down + 1)));
    $("#setForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const ns = JSON.parse(JSON.stringify(s));
      ns.groupName = f.get("groupName").trim() || "Dienstgruppe D";
      ns.unitName = f.get("unitName").trim() || "Polizeiinspektion Berchtesgaden";
      ns.patternStart = f.get("patternStart") || s.patternStart;
      ["F", "S", "N"].forEach((k) => { ns.shifts[k].start = f.get(`sh_${k}_start`); ns.shifts[k].end = f.get(`sh_${k}_end`); ns.minStaff[k] = +f.get(`min_${k}`) || 0; });
      ns.sollMode = f.get("sollMode");
      ns.vacationDays = +f.get("vacationDays") || 30;
      ns.augsburg = !!f.get("augsburg");
      ns.rateTable = [0, 1, 2, 3].map((i) => ({ from: f.get(`rt_from_${i}`), sun: +f.get(`rt_sun_${i}`), night: +f.get(`rt_night_${i}`), satPol: +f.get(`rt_satPol_${i}`), sat: +f.get(`rt_sat_${i}`) })).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.from));
      ns.policeAllowance = !!f.get("policeAllowance");
      Object.keys(ns.overtimeRates).forEach((k) => (ns.overtimeRates[k] = +f.get("ot_" + k)));
      ns.ferien = String(f.get("ferien")).split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
        const [from, to, ...rest] = l.split(/\s+/);
        return { from, to, name: rest.join(" ") || "Ferien" };
      }).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.from) && /^\d{4}-\d{2}-\d{2}$/.test(x.to));
      await S.saveSettings(ns); toast("Einstellungen gespeichert"); render();
    });
    $("#addCode").addEventListener("click", () => editCode(-1));
    $$("[data-code-edit]", view).forEach((b) => b.addEventListener("click", () => editCode(+b.dataset.codeEdit)));
    $("#expJson").addEventListener("click", () => download(`DGD-Pro-Sicherung_${todayISO()}.json`, S.exportJSON(), "application/json"));
    $("#impJson").addEventListener("change", async (e) => {
      const file = e.target.files[0]; if (!file) return;
      if (!await ask("Sicherung einspielen? Vorhandene Einträge mit gleichem Datum werden überschrieben.")) return;
      try { await S.importJSON(await file.text()); toast("Sicherung eingespielt"); render(); } catch (err) { toast("Fehler: " + err.message, true); }
    });
    $("#impOrig").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      if (!await ask("Daten aus der alten App übernehmen? Die alte App wird dabei nur gelesen.")) return;
      const stEl = $("#impOrigStatus");
      try {
        const msg = await S.importOriginal({ url: f.get("url").trim(), key: f.get("key").trim(), project: f.get("project").trim() }, (t) => (stEl.textContent = t));
        toast(msg); render();
      } catch (err) { stEl.textContent = ""; toast("Übernahme fehlgeschlagen: " + err.message, true); }
    });
    const rd = $("#resetDemo"); if (rd) rd.addEventListener("click", async () => { if (await ask("Alle Demo-Daten auf diesem Gerät löschen und neu erzeugen?")) S.resetDemo(); });
    const lo = $("#logout"); if (lo) lo.addEventListener("click", () => S.logout());
  }

  function editMember(mb) {
    const x = mb ? Object.assign({}, mb) : { name: "", short: "", role: "beamter", in_pattern: true, grade: "A9-A12", weekly_hours: 40, carry_hours: 0, active: true };
    openDialog(`<h3>${mb ? "Mitarbeiter bearbeiten" : "Neuer Mitarbeiter"}</h3>
      <form id="memForm" class="form-grid">
        <label>Name<input name="name" required value="${esc(x.name)}"/></label>
        <label>Kürzel (2–3 Buchstaben)<input name="short" maxlength="4" value="${esc(x.short || "")}"/></label>
        <label>Rolle<select name="role">${["beamter", "dgl", "praktikant", "aushilfe", "sonstige"].map((r) => `<option ${x.role === r ? "selected" : ""}>${r}</option>`).join("")}</select></label>
        <label>Besoldungsgruppe (für Mehrarbeit)<select name="grade"><option value="">–</option>${Object.keys(st.settings.overtimeRates).map((g) => `<option ${x.grade === g ? "selected" : ""}>${g}</option>`).join("")}</select></label>
        <label>Wochenstunden<input type="number" step="0.5" name="weekly_hours" value="${x.weekly_hours || 40}"/></label>
        <label>Stundenkonto laut Dienstrechner (h)<input type="number" step="0.25" name="carry_hours" value="${x.carry_hours || 0}"/></label>
        <label>Stand vom<input type="date" name="carry_date" value="${esc(x.carry_date || "")}"/></label>
        <label class="pill"><input type="checkbox" name="in_pattern" ${x.in_pattern !== false ? "checked" : ""}/> automatisch im Schichtrhythmus eingeplant</label>
        <label class="pill"><input type="checkbox" name="active" ${x.active !== false ? "checked" : ""}/> aktiv (sichtbar im Plan)</label>
        <div class="full row end"><button class="btn primary">Speichern</button></div>
      </form>`, (root) => {
      $("#memForm", root).addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        Object.assign(x, {
          name: f.get("name").trim(), short: f.get("short").trim().toUpperCase(), role: f.get("role"), grade: f.get("grade"),
          weekly_hours: +f.get("weekly_hours") || 40, carry_hours: +f.get("carry_hours") || 0, carry_date: f.get("carry_date") || null,
          in_pattern: !!f.get("in_pattern"), active: !!f.get("active"),
        });
        await S.saveMember(x); dlg.close(); toast("Gespeichert"); render();
      });
    });
  }

  function editCode(i) {
    const codes = st.settings.codes;
    const c = i >= 0 ? Object.assign({}, codes[i]) : { code: "", label: "", color: "#607d8b", off: null, credit: false };
    const eff = c.extra ? "extra" : c.off === "all" ? (c.credit ? "all_credit" : "all") : Array.isArray(c.off) ? c.off.join("") : "none";
    openDialog(`<h3>Kürzel ${i >= 0 ? "bearbeiten" : "anlegen"}</h3>
      <form id="codeForm" class="form-grid">
        <label>Kürzel<input name="code" required maxlength="6" value="${esc(c.code)}" ${i >= 0 ? "readonly" : ""}/></label>
        <label>Bedeutung<input name="label" required value="${esc(c.label)}"/></label>
        <label>Farbe<input type="color" name="color" value="${esc(c.color)}"/></label>
        <label>Wirkung<select name="eff">
          <option value="none" ${eff === "none" ? "selected" : ""}>nur Hinweis (Dienst bleibt)</option>
          <option value="all_credit" ${eff === "all_credit" ? "selected" : ""}>ganzer Dienst frei – Stunden werden gutgeschrieben (wie Urlaub)</option>
          <option value="all" ${eff === "all" ? "selected" : ""}>ganzer Dienst frei – geht vom Stundenkonto (wie AZA)</option>
          <option value="SF" ${eff === "SF" ? "selected" : ""}>nur Spät- bzw. Frühdienst frei (6 h)</option>
          <option value="N" ${eff === "N" ? "selected" : ""}>nur Nachtdienst frei (12 h)</option>
          <option value="extra" ${eff === "extra" ? "selected" : ""}>zusätzlicher Dienst (Tausch übernommen)</option>
        </select></label>
        <div class="full row end">${i >= 0 ? `<button type="button" class="btn danger" id="codeDel">Löschen</button>` : ""}<button class="btn primary">Speichern</button></div>
      </form>`, (root) => {
      $("#codeForm", root).addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const v = f.get("eff");
        const nc = { code: f.get("code").trim().toUpperCase(), label: f.get("label").trim(), color: f.get("color"), off: null, credit: false };
        if (v === "all_credit") { nc.off = "all"; nc.credit = true; }
        else if (v === "all") nc.off = "all";
        else if (v === "SF") nc.off = ["S", "F"];
        else if (v === "N") nc.off = ["N"];
        else if (v === "extra") nc.extra = true;
        const ns = JSON.parse(JSON.stringify(st.settings));
        if (i >= 0) ns.codes[i] = nc; else { if (ns.codes.some((x) => x.code === nc.code)) return toast("Kürzel gibt es schon", true); ns.codes.push(nc); }
        await S.saveSettings(ns); dlg.close(); render();
      });
      const del = $("#codeDel", root);
      if (del) del.addEventListener("click", async () => {
        if (!await ask("Kürzel löschen? Bereits eingetragene Einträge bleiben als Text stehen.")) return;
        const ns = JSON.parse(JSON.stringify(st.settings)); ns.codes.splice(i, 1);
        await S.saveSettings(ns); dlg.close(); render();
      });
    });
  }

  // =====================================================================
  //  LOGIN (nur Supabase-Betrieb)
  // =====================================================================
  function renderLogin() {
    document.body.classList.add("login-mode");
    view.innerHTML = `<div class="login card"><img src="icons/logo.png" width="120" alt=""/>
      <h2>Anmelden</h2><p class="muted">Gemeinsamer Zugang der Dienstgruppe</p>
      <form id="loginForm"><label>E-Mail<input name="email" type="email" autocomplete="username" required/></label>
      <label>Passwort<input name="pw" type="password" autocomplete="current-password" required/></label>
      <button class="btn primary full">Anmelden</button></form></div>`;
    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try { await S.login(f.get("email"), f.get("pw")); location.reload(); } catch (err) { toast("Anmeldung fehlgeschlagen: " + err.message, true); }
    });
  }

  // =====================================================================
  //  Router
  // =====================================================================
  const views = { heute: renderHeute, monat: renderMonat, konto: renderKonto, wache: renderWache, statistik: renderStatistik, verwaltung: renderVerwaltung };
  function render() {
    const tab = (location.hash || "#heute").slice(1);
    ui.tab = views[tab] ? tab : "heute";
    $$("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === ui.tab));
    renderHeader();
    try { views[ui.tab](); } catch (e) { console.error(e); view.innerHTML = `<div class="card warn">Fehler: ${esc(e.message)}</div>`; }
  }
  window.addEventListener("hashchange", () => { window.scrollTo(0, 0); render(); });
  S.onChange(() => { if (!dlg.open) render(); });

  (async function start() {
    try {
      const r = await S.init();
      if (r.needLogin) return renderLogin();
      if (!me()) ui.kontoMember = null;
      render();
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="card warn">Verbindung zur Datenbank fehlgeschlagen: ${esc(e.message || e)}</div>`;
    }
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  })();
})();
