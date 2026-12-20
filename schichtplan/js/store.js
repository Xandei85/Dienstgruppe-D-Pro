/* =========================================================================
   Dienstgruppe D Pro – Datenspeicher
   Zwei Betriebsarten:
     • "demo"     – alles im Browser (localStorage), sofort nutzbar zum Ausprobieren
     • "supabase" – gemeinsame Daten für alle über ein EIGENES, NEUES Supabase-Projekt
   ========================================================================= */
// Falls der Browser keinen lokalen Speicher erlaubt (z. B. in einer Vorschau), Ersatz im Arbeitsspeicher
(function () {
  try { localStorage.setItem("dgdpro:test", "1"); localStorage.removeItem("dgdpro:test"); }
  catch (_) {
    const mem = {};
    const shim = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
    try { Object.defineProperty(window, "localStorage", { value: shim, configurable: true }); } catch (e) {}
  }
})();

(function () {
  "use strict";
  const S = (window.Store = {});
  const LS_KEY = "dgdpro:data:v2";

  S.DEFAULT_SETTINGS = {
    groupName: "Dienstgruppe D",
    patternStart: "2026-01-02", // erster Spätdienst eines Blocks (wie im Original)
    patternShift: 0,
    shifts: {
      F: { label: "Frühdienst", start: "06:45", end: "12:45" },
      S: { label: "Spätdienst", start: "12:45", end: "18:45" },
      N: { label: "Nachtdienst", start: "18:45", end: "06:45" },
    },
    // § 11 BayZulV, Anlage 4 – gültig ab 01.10.2026 (Quelle: Landesamt für Finanzen)
    rates: { night: 5.69, sunNight: 5.69, sun: 4.36, sat: 1.09, validFrom: "2026-10-01" }, // Samstag: erhöhter Satz für Polizei (Art. 34 BayBesG), lt. Bezügemitteilung
    // Art. 61 BayBesG, Anlage 9 – Mehrarbeitsvergütung je Stunde ab 01.10.2026
    overtimeRates: { "A5-A8": 19.0, "A9-A12": 26.09, "A13-A16": 35.95 },
    minStaff: { F: 2, S: 2, N: 2 },
    sollMode: "werktage", // "werktage" = Wochenstunden/5 je Werktag, "aus" = kein Soll
    vacationDays: 30,
    augsburg: false,
    ferien: [
      { from: "2026-01-01", to: "2026-01-05", name: "Weihnachtsferien" },
      { from: "2026-02-16", to: "2026-02-20", name: "Frühjahrsferien" },
      { from: "2026-03-30", to: "2026-04-10", name: "Osterferien" },
      { from: "2026-05-26", to: "2026-06-05", name: "Pfingstferien" },
      { from: "2026-08-03", to: "2026-09-14", name: "Sommerferien" },
      { from: "2026-11-02", to: "2026-11-06", name: "Herbstferien" },
      { from: "2026-12-24", to: "2027-01-08", name: "Weihnachtsferien" },
      { from: "2027-02-08", to: "2027-02-12", name: "Frühjahrsferien" },
      { from: "2027-03-22", to: "2027-04-02", name: "Osterferien" },
      { from: "2027-05-18", to: "2027-05-28", name: "Pfingstferien" },
      { from: "2027-08-02", to: "2027-09-13", name: "Sommerferien" },
    ],
    codes: [
      { code: "U", label: "Urlaub", color: "#2e9d5b", off: "all", credit: true },
      { code: "AZA", label: "Arbeitszeitausgleich (ganzer Dienst)", color: "#e07b1a", off: "all", credit: false },
      { code: "AZA6", label: "AZA 6 Std. (Spät- bzw. Frühdienst frei)", color: "#f0a450", off: ["S", "F"], credit: false },
      { code: "AZA12", label: "AZA 12 Std. (Nachtdienst frei)", color: "#c9671a", off: ["N"], credit: false },
      { code: "K", label: "Krank / Dienstunfähig", color: "#8e44ad", off: "all", credit: true },
      { code: "LG", label: "Lehrgang / Fortbildung", color: "#2f6fb3", off: "all", credit: true },
      { code: "TA", label: "Tausch abgegeben", color: "#7f8c8d", off: "all", credit: false },
      { code: "TÜ", label: "Tausch übernommen / Zusatzdienst", color: "#16a085", off: null, credit: false, extra: true },
      { code: "GV", label: "GV (frei definierbar)", color: "#b3478f", off: null, credit: false },
      { code: "PE", label: "PE (frei definierbar)", color: "#5b6abf", off: null, credit: false },
    ],
  };

  S.EVENT_KINDS = {
    einsatz: "Einsatz / Lage",
    veranstaltung: "Veranstaltung",
    besprechung: "Besprechung",
    schulung: "Schulung",
    sonstiges: "Sonstiges",
  };

  const uid = () =>
    (crypto.randomUUID && crypto.randomUUID()) ||
    "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  S.uid = uid;

  // ---------- Gemeinsamer Zustand ----------
  const state = (S.state = {
    mode: "demo",
    members: [],
    entries: {}, // key member_id|YYYY-MM-DD → {member_id,date,code,note,shifts}
    notes: {}, // date → text
    events: [], // {id,date,time,title,kind}
    helpers: [], // {id,date,name,shifts,note}
    watch: {}, // date → member_id
    settings: JSON.parse(JSON.stringify(S.DEFAULT_SETTINGS)),
    log: [],
    codesMap: {},
  });
  function rebuildCodes() {
    state.codesMap = {};
    for (const c of state.settings.codes || []) state.codesMap[c.code] = c;
  }
  function mergeSettings(saved) {
    const base = JSON.parse(JSON.stringify(S.DEFAULT_SETTINGS));
    const s = Object.assign(base, saved || {});
    s.shifts = Object.assign({}, base.shifts, (saved && saved.shifts) || {});
    s.rates = Object.assign({}, S.DEFAULT_SETTINGS.rates, (saved && saved.rates) || {});
    s.minStaff = Object.assign({}, S.DEFAULT_SETTINGS.minStaff, (saved && saved.minStaff) || {});
    return s;
  }

  let listeners = [];
  S.onChange = (fn) => listeners.push(fn);
  const emit = () => listeners.forEach((fn) => fn());
  let errorHandler = (e) => console.error(e);
  S.onError = (fn) => (errorHandler = fn);

  // ======================= DEMO / lokal =======================
  function demoData() {
    const names = [["Wiesent", "WI"], ["Puhl", "PU"], ["Botzenhard", "BO"], ["Sommer", "SO"]];
    const members = names.map(([name, short], i) => ({
      id: uid(), name, short, role: "beamter", in_pattern: true, grade: "A9-A12",
      weekly_hours: 40, carry_hours: 0, active: true, sort: i,
    }));
    const entries = {}, notes = {}, watch = {}, events = [], helpers = [];
    const today = new Date();
    const st = mergeSettings({});
    const codes = ["U", "U", "AZA", "AZA6", "AZA12", "U", "LG", "K"];
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let off = -75; off <= 45; off++) {
      const d = Calc.addDays(today, off);
      const iso = Calc.iso(d);
      const base = Calc.baseShifts(d, st);
      if (!base.length) continue;
      members.forEach((m) => {
        if (rnd() < 0.09) entries[m.id + "|" + iso] = { member_id: m.id, date: iso, code: codes[Math.floor(rnd() * codes.length)], note: "" };
      });
      if (base.includes("N") && off < 0 && rnd() < 0.85) {
        const present = members.filter((m) => !entries[m.id + "|" + iso]);
        if (present.length) watch[iso] = present[Math.floor(rnd() * present.length)].id;
      }
    }
    // ein paar Beispiele rund um heute
    const nextDuty = (() => { for (let i = 0; i < 4; i++) { const d = Calc.addDays(today, i); if (Calc.baseShifts(d, st).length) return d; } return today; })();
    const nd = Calc.iso(nextDuty);
    const nd2 = Calc.iso(Calc.addDays(nextDuty, Calc.baseShifts(nextDuty, st).includes("S") ? 1 : 4));
    notes[nd] = "Kontrollstelle B 15 ab 14 Uhr (2 Kräfte). Neuer Funkrufname ab heute beachten.";
    notes[nd2] = "Puhl sucht Tauschpartner für den Nachtdienst – bitte melden!";
    events.push({ id: uid(), date: nd, time: "15:00", title: "Fußballspiel Stadion – Verkehrslenkung", kind: "veranstaltung" });
    events.push({ id: uid(), date: nd2, time: "07:15", title: "Dienstbesprechung DGL", kind: "besprechung" });
    helpers.push({ id: uid(), date: nd2, name: "POM Huber (DG A)", shifts: "N", note: "Aushilfe Nacht" });
    entries[members[1].id + "|" + nd2] = { member_id: members[1].id, date: nd2, code: "AZA12", note: "sucht Tauschpartner" };
    return { members, entries, notes, watch, events, helpers, settings: st, log: [{ ts: new Date().toISOString(), who: "System", what: "Demo-Daten erzeugt" }] };
  }

  const Local = {
    load() {
      let data = null;
      try { data = JSON.parse(localStorage.getItem(LS_KEY) || "null"); } catch (_) {}
      if (!data) { data = demoData(); Local.persist(data); }
      return data;
    },
    persist(data) {
      try { localStorage.setItem(LS_KEY, JSON.stringify(data || snapshot())); } catch (_) {}
    },
  };
  function snapshot() {
    const { members, entries, notes, watch, events, helpers, settings, log } = state;
    return { members, entries, notes, watch, events, helpers, settings, log };
  }
  S.snapshot = snapshot;

  // ======================= SUPABASE =======================
  let sb = null;
  const Remote = {
    async load() {
      const q = (t) => sb.from(t).select("*");
      const [mem, ent, nts, evs, hlp, wch, st, lg] = await Promise.all([
        q("members").order("sort"), q("entries"), q("day_notes"), q("events"), q("helpers"), q("watch"),
        q("settings"), sb.from("change_log").select("*").order("ts", { ascending: false }).limit(200),
      ]);
      for (const r of [mem, ent, nts, evs, hlp, wch, st]) if (r.error) throw r.error;
      const entries = {};
      (ent.data || []).forEach((e) => (entries[e.member_id + "|" + e.date] = e));
      const notes = {};
      (nts.data || []).forEach((n) => (notes[n.date] = n.text));
      const watch = {};
      (wch.data || []).forEach((w) => (watch[w.date] = w.member_id));
      const settings = (st.data && st.data[0] && st.data[0].data) || {};
      return {
        members: mem.data || [], entries, notes, watch, events: evs.data || [], helpers: hlp.data || [],
        settings, log: ((lg && lg.data) || []).map((l) => ({ ts: l.ts, who: l.who, what: l.what })),
      };
    },
    async run(p) {
      const r = await p;
      if (r && r.error) throw r.error;
      return r;
    },
  };

  // ---------- Initialisierung ----------
  S.init = async function () {
    const cfg = window.APP_CONFIG || {};
    let data;
    if (cfg.SUPABASE_URL && cfg.SUPABASE_KEY && window.supabase) {
      state.mode = "supabase";
      sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
      S.sb = sb;
      const { data: sess } = await sb.auth.getSession();
      if (!sess || !sess.session) return { needLogin: true };
      data = await Remote.load();
      subscribeRealtime();
    } else {
      state.mode = "demo";
      data = Local.load();
    }
    apply(data);
    return { needLogin: false };
  };
  function apply(data) {
    state.members = data.members || [];
    state.entries = data.entries || {};
    state.notes = data.notes || {};
    state.watch = data.watch || {};
    state.events = data.events || [];
    state.helpers = data.helpers || [];
    state.log = data.log || [];
    state.settings = mergeSettings(data.settings);
    rebuildCodes();
  }
  S.login = async (email, password) => {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  };
  S.logout = async () => {
    if (sb) await sb.auth.signOut();
    location.reload();
  };
  S.reload = async function () {
    if (state.mode !== "supabase") return;
    apply(await Remote.load());
    emit();
  };
  let rtTimer = null;
  function subscribeRealtime() {
    const ch = sb.channel("dgdpro-all");
    ["members", "entries", "day_notes", "events", "helpers", "watch", "settings"].forEach((t) =>
      ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => {
        clearTimeout(rtTimer);
        rtTimer = setTimeout(() => S.reload().catch(errorHandler), 400);
      })
    );
    ch.subscribe();
  }

  // ---------- Schreibvorgänge ----------
  function who() {
    const id = localStorage.getItem("dgdpro:me");
    const m = state.members.find((x) => x.id === id);
    return m ? m.name : "unbekannt";
  }
  S.who = who;
  async function commit(logText, remoteFn) {
    state.log.unshift({ ts: new Date().toISOString(), who: who(), what: logText });
    state.log = state.log.slice(0, 500);
    emit();
    if (state.mode === "demo") return Local.persist();
    try {
      await remoteFn();
      await sb.from("change_log").insert({ who: who(), what: logText });
    } catch (e) {
      errorHandler(e);
      S.reload().catch(() => {});
    }
  }
  const memberName = (id) => (state.members.find((m) => m.id === id) || {}).name || "?";

  S.setEntry = (member_id, date, code, note, shifts) => {
    const key = member_id + "|" + date;
    const row = { member_id, date, code, note: note || "", shifts: shifts || null, updated_by: who() };
    state.entries[key] = row;
    return commit(`${memberName(member_id)} ${date}: ${code}${note ? " (" + note + ")" : ""}`, () =>
      Remote.run(sb.from("entries").upsert(row)));
  };
  S.clearEntry = (member_id, date) => {
    delete state.entries[member_id + "|" + date];
    return commit(`${memberName(member_id)} ${date}: Eintrag gelöscht`, () =>
      Remote.run(sb.from("entries").delete().eq("member_id", member_id).eq("date", date)));
  };
  S.setNote = (date, text) => {
    if (text) state.notes[date] = text; else delete state.notes[date];
    return commit(`Tagesbemerkung ${date} geändert`, () =>
      text
        ? Remote.run(sb.from("day_notes").upsert({ date, text, updated_by: who() }))
        : Remote.run(sb.from("day_notes").delete().eq("date", date)));
  };
  S.setWatch = (date, member_id) => {
    if (member_id) state.watch[date] = member_id; else delete state.watch[date];
    return commit(`Wache Nacht ${date}: ${member_id ? memberName(member_id) : "entfernt"}`, () =>
      member_id
        ? Remote.run(sb.from("watch").upsert({ date, member_id, set_by: who() }))
        : Remote.run(sb.from("watch").delete().eq("date", date)));
  };
  S.addEvent = (ev) => {
    const row = Object.assign({ id: uid(), created_by: who() }, ev);
    state.events.push(row);
    return commit(`Termin ${ev.date}: ${ev.title}`, () => Remote.run(sb.from("events").insert(row)));
  };
  S.deleteEvent = (id) => {
    const ev = state.events.find((e) => e.id === id);
    state.events = state.events.filter((e) => e.id !== id);
    return commit(`Termin gelöscht: ${ev ? ev.title : id}`, () => Remote.run(sb.from("events").delete().eq("id", id)));
  };
  S.addHelper = (h) => {
    const row = Object.assign({ id: uid(), created_by: who() }, h);
    state.helpers.push(row);
    return commit(`Aushilfe ${h.date}: ${h.name}`, () => Remote.run(sb.from("helpers").insert(row)));
  };
  S.deleteHelper = (id) => {
    state.helpers = state.helpers.filter((e) => e.id !== id);
    return commit(`Aushilfe entfernt`, () => Remote.run(sb.from("helpers").delete().eq("id", id)));
  };
  S.saveMember = (m) => {
    if (!m.id) { m.id = uid(); m.sort = state.members.length; }
    const i = state.members.findIndex((x) => x.id === m.id);
    if (i >= 0) state.members[i] = m; else state.members.push(m);
    return commit(`Mitarbeiter gespeichert: ${m.name}`, () => Remote.run(sb.from("members").upsert(m)));
  };
  S.reorderMembers = (ids) => {
    ids.forEach((id, i) => { const m = state.members.find((x) => x.id === id); if (m) m.sort = i; });
    state.members.sort((a, b) => a.sort - b.sort);
    return commit("Reihenfolge geändert", () =>
      Remote.run(sb.from("members").upsert(state.members.map((m) => Object.assign({}, m)))));
  };
  S.saveSettings = (settings) => {
    state.settings = mergeSettings(settings);
    rebuildCodes();
    return commit("Einstellungen geändert", () => Remote.run(sb.from("settings").upsert({ id: 1, data: state.settings })));
  };

  // ---------- Sicherung ----------
  S.exportJSON = () => JSON.stringify(Object.assign({ exported: new Date().toISOString(), app: "dgd-pro" }, snapshot()), null, 2);
  S.importJSON = async (text) => {
    const data = JSON.parse(text);
    if (!data.members) throw new Error("Keine gültige Sicherung");
    apply(data);
    if (state.mode === "demo") { Local.persist(); emit(); return; }
    // Supabase: alles hochladen (überschreibt gleiche Datensätze)
    await Remote.run(sb.from("members").upsert(state.members));
    const ents = Object.values(state.entries);
    for (let i = 0; i < ents.length; i += 500) await Remote.run(sb.from("entries").upsert(ents.slice(i, i + 500)));
    const nts = Object.entries(state.notes).map(([date, text]) => ({ date, text }));
    if (nts.length) await Remote.run(sb.from("day_notes").upsert(nts));
    const w = Object.entries(state.watch).map(([date, member_id]) => ({ date, member_id }));
    if (w.length) await Remote.run(sb.from("watch").upsert(w));
    if (state.events.length) await Remote.run(sb.from("events").upsert(state.events));
    if (state.helpers.length) await Remote.run(sb.from("helpers").upsert(state.helpers));
    await Remote.run(sb.from("settings").upsert({ id: 1, data: state.settings }));
    emit();
  };
  // ---------- Übernahme aus der alten App (liest NUR, schreibt nichts ins Original) ----------
  S.importOriginal = async function ({ url, key, project }, progress) {
    const base = String(url).replace(/\/$/, "") + "/rest/v1/";
    const get = async (path) => {
      const out = [];
      for (let off = 0; off < 200000; off += 1000) {
        const r = await fetch(base + path + (path.includes("?") ? "&" : "?") + `limit=1000&offset=${off}`, {
          method: "GET",
          headers: { apikey: key, Authorization: "Bearer " + key },
        });
        if (!r.ok) throw new Error(`${path.split("?")[0]}: ${r.status} ${await r.text()}`);
        const rows = await r.json();
        out.push(...rows);
        if (progress) progress(`${path.split("?")[0]}: ${out.length} Zeilen gelesen …`);
        if (rows.length < 1000) break;
      }
      return out;
    };
    const proj = encodeURIComponent(project || "Schichtplan Polizei");
    const cells = await get(`cells?select=year,month,day,name,value&project=eq.${proj}`);
    let remarks = [];
    try { remarks = await get(`remarks_month?select=year,month,remarks&project=eq.${proj}`); } catch (_) {}
    let staff = [];
    try { staff = await get(`mitarbeiter?select=name,aktiv`); } catch (_) {}

    if (state.mode === "demo") {
      state.members = []; state.entries = {}; state.notes = {}; state.watch = {}; state.events = []; state.helpers = [];
    }
    const byName = {};
    state.members.forEach((m) => (byName[m.name] = m));
    const names = new Set(staff.map((s) => (s.name || "").trim()).filter(Boolean));
    cells.forEach((c) => c.name && names.add(String(c.name).trim()));
    const activeSet = new Set(staff.filter((s) => s.aktiv !== false).map((s) => (s.name || "").trim()));
    const newMembers = [];
    for (const n of names) {
      if (byName[n]) continue;
      const m = { id: uid(), name: n, short: n.slice(0, 2).toUpperCase(), role: "beamter", in_pattern: n !== "Bullen Kate",
        grade: "A9-A12", weekly_hours: 40, carry_hours: 0, active: staff.length ? activeSet.has(n) : true, sort: state.members.length + newMembers.length };
      byName[n] = m; newMembers.push(m); state.members.push(m);
    }
    const map = { BEER: "🍺", PARTY: "🥳", STAR: "★" };
    const settings = JSON.parse(JSON.stringify(state.settings));
    const known = new Set(settings.codes.map((c) => c.code));
    const newEntries = [];
    for (const c of cells) {
      let v = String(c.value || "").trim();
      if (!v || v === "X" || !c.name) continue;
      v = map[v] || v;
      if (!known.has(v)) {
        settings.codes.push({ code: v, label: `${v} (aus alter App – Bedeutung in Verwaltung festlegen)`, color: "#607d8b", off: null, credit: false });
        known.add(v);
      }
      const date = `${c.year}-${String(c.month).padStart(2, "0")}-${String(c.day).padStart(2, "0")}`;
      const m = byName[String(c.name).trim()];
      const row = { member_id: m.id, date, code: v, note: "", shifts: null, updated_by: "Import" };
      state.entries[m.id + "|" + date] = row;
      newEntries.push(row);
    }
    const newNotes = [];
    for (const r of remarks) {
      if (!r.remarks || !String(r.remarks).trim()) continue;
      const date = `${r.year}-${String(r.month).padStart(2, "0")}-01`;
      const text = "Monatsbemerkung (alte App): " + String(r.remarks).trim();
      state.notes[date] = state.notes[date] ? state.notes[date] + "\n" + text : text;
      newNotes.push({ date, text: state.notes[date] });
    }
    state.settings = mergeSettings(settings);
    rebuildCodes();
    const summary = `Import aus alter App: ${newMembers.length} Mitarbeiter, ${newEntries.length} Eintragungen, ${newNotes.length} Monatsbemerkungen`;
    await commit(summary, async () => {
      if (newMembers.length) await Remote.run(sb.from("members").upsert(newMembers));
      for (let i = 0; i < newEntries.length; i += 500) await Remote.run(sb.from("entries").upsert(newEntries.slice(i, i + 500)));
      if (newNotes.length) await Remote.run(sb.from("day_notes").upsert(newNotes));
      await Remote.run(sb.from("settings").upsert({ id: 1, data: state.settings }));
    });
    return summary;
  };

  S.resetDemo = () => {
    localStorage.removeItem(LS_KEY);
    location.reload();
  };
})();
