/* =========================================================================
   Dienstgruppe D Pro – Rechenkern
   Schichtrhythmus, Feiertage/Ferien Bayern, Stunden, DuZ-Zulagen
   ========================================================================= */
(function () {
  "use strict";
  const C = (window.Calc = {});

  // ---------- Datum-Helfer ----------
  const pad = (n) => String(n).padStart(2, "0");
  C.pad = pad;
  C.iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  C.parse = (s) => {
    const [y, m, d] = String(s).split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  C.addDays = (d, n) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  };
  C.daysBetween = (a, b) =>
    Math.round(
      (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
        Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000
    );
  C.daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate(); // m = 0..11
  C.WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  C.WD_LONG = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  C.MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  C.fmtDate = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
  C.fmtDateLong = (d) => `${C.WD_LONG[d.getDay()]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  C.toMin = (hhmm) => {
    const [h, m] = String(hhmm).split(":").map(Number);
    return h * 60 + (m || 0);
  };

  // ---------- Feiertage Bayern ----------
  function easter(y) {
    const f = Math.floor, G = y % 19, Cc = f(y / 100);
    const H = (Cc - f(Cc / 4) - f((8 * Cc + 13) / 25) + 19 * G + 15) % 30;
    const I = H - f(H / 28) * (1 - f(29 / (H + 1)) * f((21 - G) / 11));
    const J = (y + f(y / 4) + I + 2 - Cc + f(Cc / 4)) % 7;
    const L = I - J;
    const m = 3 + f((L + 40) / 44);
    const d = L + 28 - 31 * f(m / 4);
    return new Date(y, m - 1, d);
  }
  const holidayCache = {};
  C.holidays = function (y, opts) {
    const key = y + (opts && opts.augsburg ? "a" : "");
    if (holidayCache[key]) return holidayCache[key];
    const e = easter(y);
    const off = (n) => C.iso(C.addDays(e, n));
    const h = {};
    h[`${y}-01-01`] = "Neujahr";
    h[`${y}-01-06`] = "Hl. Drei Könige";
    h[off(-2)] = "Karfreitag";
    h[off(0)] = "Ostersonntag";
    h[off(1)] = "Ostermontag";
    h[`${y}-05-01`] = "Tag der Arbeit";
    h[off(39)] = "Christi Himmelfahrt";
    h[off(49)] = "Pfingstsonntag";
    h[off(50)] = "Pfingstmontag";
    h[off(60)] = "Fronleichnam";
    h[`${y}-08-15`] = "Mariä Himmelfahrt";
    h[`${y}-10-03`] = "Tag der Dt. Einheit";
    h[`${y}-11-01`] = "Allerheiligen";
    h[`${y}-12-25`] = "1. Weihnachtstag";
    h[`${y}-12-26`] = "2. Weihnachtstag";
    if (opts && opts.augsburg) h[`${y}-08-08`] = "Friedensfest (Augsburg)";
    // Samstage vor Ostern/Pfingsten (für DuZ ab 12 Uhr wie Sonntag)
    h._halfFrom12 = { [off(-1)]: "Karsamstag", [off(48)]: "Pfingstsamstag", [`${y}-12-24`]: "Heiligabend", [`${y}-12-31`]: "Silvester" };
    holidayCache[key] = h;
    return h;
  };
  C.holidayName = (d, opts) => {
    const h = C.holidays(d.getFullYear(), opts)[C.iso(d)];
    return typeof h === "string" ? h : null;
  };
  C.halfHolidayName = (d, opts) => C.holidays(d.getFullYear(), opts)._halfFrom12[C.iso(d)] || null;

  C.ferienName = function (d, ferien) {
    const s = C.iso(d);
    for (const f of ferien || []) if (s >= f.from && s <= f.to) return f.name || "Ferien";
    return null;
  };

  // ---------- Schichtrhythmus ----------
  // 4-Tage-Zyklus: Tag 0 = Spätdienst (S), Tag 1 = Frühdienst + Nachtdienst (F, N), Tag 2+3 frei
  C.baseShifts = function (d, settings) {
    const start = C.parse(settings.patternStart);
    const mod = (((C.daysBetween(start, d) + (settings.patternShift || 0)) % 4) + 4) % 4;
    if (mod === 0) return ["S"];
    if (mod === 1) return ["F", "N"];
    return [];
  };
  C.shiftHours = function (code, settings) {
    const s = settings.shifts[code];
    if (!s) return 0;
    let a = C.toMin(s.start), b = C.toMin(s.end);
    if (b <= a) b += 1440;
    return (b - a) / 60;
  };

  /** Effektive Schichten einer Person an einem Tag */
  C.memberDay = function (member, dateObj, entry, settings, codesMap) {
    const base = member.in_pattern === false ? [] : C.baseShifts(dateObj, settings);
    let eff = base.slice();
    const code = entry && codesMap[entry.code];
    if (code) {
      if (code.off === "all") eff = [];
      else if (Array.isArray(code.off)) eff = eff.filter((s) => !code.off.includes(s));
      if (code.extra && entry.shifts) {
        for (const s of String(entry.shifts).split("")) if (settings.shifts[s] && !eff.includes(s)) eff.push(s);
      }
    }
    const order = ["F", "S", "N"];
    eff.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const missed = base.filter((s) => !eff.includes(s));
    const worked = eff.reduce((t, s) => t + C.shiftHours(s, settings), 0);
    const missedH = missed.reduce((t, s) => t + C.shiftHours(s, settings), 0);
    const credit = code && code.credit ? missedH : 0;
    return { base, eff, missed, worked, missedH, credit, code: code || null };
  };

  // ---------- Zulage für Dienst zu ungünstigen Zeiten (§ 11 BayZulV) ----------
  // Rechnet in 15-Minuten-Schritten. Kategorie je Schritt:
  //  nacht  : 20:00–06:00 (an Sonn-/Feiertagen gilt derselbe höhere Satz)
  //  sonn   : Sonn- und Feiertage, 24./31.12. ab 12 Uhr, Karsamstag/Pfingstsamstag ab 12 Uhr
  //  samstag: übrige Samstage 13:00–20:00
  /** gültige Sätze für einen Tag (Stichtage aus settings.rateTable) */
  C.ratesFor = function (d, settings) {
    const iso = C.iso(d);
    const t = settings.rateTable || [];
    let r = t[0];
    for (const x of t) if (x.from <= iso) r = x;
    if (r) return r;
    const o = settings.rates || {};
    return { sun: o.sun || 0, night: o.night || 0, satPol: o.sat || 0, sat: o.sat || 0 };
  };
  C.duzForShift = function (dateObj, code, settings) {
    const s = settings.shifts[code];
    const out = { nacht: 0, sonn: 0, samstag: 0, eur: 0, nachtEur: 0, sonnEur: 0, samstagEur: 0 };
    if (!s) return out;
    let a = C.toMin(s.start), b = C.toMin(s.end);
    if (b <= a) b += 1440;
    for (let t = a; t < b; t += 15) {
      const dayOff = Math.floor(t / 1440);
      const minOfDay = t % 1440;
      const d = C.addDays(dateObj, dayOff);
      const h = minOfDay / 60;
      const isNight = h >= 20 || h < 6;
      const isSunHol =
        d.getDay() === 0 ||
        !!C.holidayName(d, settings) ||
        (h >= 12 && !!C.halfHolidayName(d, settings));
      const isSat = d.getDay() === 6 && h >= 13 && h < 20;
      const r = C.ratesFor(d, settings);
      if (isNight) {
        out.nacht += 0.25; out.nachtEur += 0.25 * r.night; out.eur += 0.25 * r.night;
      } else if (isSunHol) {
        out.sonn += 0.25; out.sonnEur += 0.25 * r.sun; out.eur += 0.25 * r.sun;
      } else if (isSat) {
        const sr = settings.policeAllowance === false ? r.sat : r.satPol;
        out.samstag += 0.25; out.samstagEur += 0.25 * sr; out.eur += 0.25 * sr;
      }
    }
    return out;
  };

  /** Soll-Stunden eines Monats (Werktage Mo–Fr ohne Feiertage × Wochenstunden/5) */
  C.sollMonth = function (member, y, m, settings) {
    if (settings.sollMode === "aus") return 0;
    let days = 0;
    for (let d = 1; d <= C.daysInMonth(y, m); d++) {
      const dt = new Date(y, m, d);
      const wd = dt.getDay();
      if (wd >= 1 && wd <= 5 && !C.holidayName(dt, settings)) days++;
    }
    return days * (Number(member.weekly_hours) || 40) / 5;
  };

  /** Soll-Stunden eines einzelnen Tages */
  C.sollDay = function (member, d, settings) {
    if (settings.sollMode === "aus") return 0;
    const wd = d.getDay();
    if (wd === 0 || wd === 6 || C.holidayName(d, settings)) return 0;
    return (Number(member.weekly_hours) || 40) / 5;
  };

  /**
   * Stundenkonto an einem Tag (Ende des Tages).
   * Ausgangspunkt: Stand laut Dienstrechner (carry_hours) am carry_date;
   * ohne Datum gilt der Wert als Stand zum 31.12. des Vorjahres.
   */
  C.balanceAt = function (member, isoDate, state) {
    const { settings, codesMap, entries } = state;
    const anchor = member.carry_date || `${new Date().getFullYear() - 1}-12-31`;
    let bal = Number(member.carry_hours) || 0;
    const target = C.parse(isoDate);
    let d = C.addDays(C.parse(anchor), 1);
    const sign = d <= target ? 1 : -1;
    if (sign < 0) { // Zieltag liegt vor dem Stand: rückwärts rechnen
      d = C.parse(anchor);
      while (d > target) {
        const iso = C.iso(d);
        const md = C.memberDay(member, d, entries[member.id + "|" + iso], settings, codesMap);
        bal -= md.worked + md.credit - C.sollDay(member, d, settings);
        d = C.addDays(d, -1);
      }
      return bal;
    }
    for (let i = 0; d <= target && i < 3000; i++, d = C.addDays(d, 1)) {
      const iso = C.iso(d);
      const md = C.memberDay(member, d, entries[member.id + "|" + iso], settings, codesMap);
      bal += md.worked + md.credit - C.sollDay(member, d, settings);
    }
    return bal;
  };

  /** Monatsauswertung für eine Person */
  C.monthStats = function (member, y, m, state) {
    const { settings, codesMap } = state;
    const res = {
      soll: C.sollMonth(member, y, m, settings),
      worked: 0, credit: 0, possibleH: 0,
      duzPossible: { nacht: 0, sonn: 0, samstag: 0, eur: 0, nachtEur: 0, sonnEur: 0, samstagEur: 0 },
      duzActual: { nacht: 0, sonn: 0, samstag: 0, eur: 0, nachtEur: 0, sonnEur: 0, samstagEur: 0 },
      codes: {}, codeHours: {}, days: [], watch: 0, nightsOnDuty: 0,
    };
    for (let d = 1; d <= C.daysInMonth(y, m); d++) {
      const dt = new Date(y, m, d);
      const iso = C.iso(dt);
      const entry = state.entries[member.id + "|" + iso];
      const md = C.memberDay(member, dt, entry, settings, codesMap);
      res.worked += md.worked;
      res.credit += md.credit;
      res.possibleH += md.base.reduce((t, s) => t + C.shiftHours(s, settings), 0);
      for (const s of md.base) add(res.duzPossible, C.duzForShift(dt, s, settings));
      const dayDuz = { nacht: 0, sonn: 0, samstag: 0, eur: 0, nachtEur: 0, sonnEur: 0, samstagEur: 0 };
      for (const s of md.eff) add(dayDuz, C.duzForShift(dt, s, settings));
      add(res.duzActual, dayDuz);
      if (entry && entry.code) {
        res.codes[entry.code] = (res.codes[entry.code] || 0) + 1;
        res.codeHours[entry.code] = (res.codeHours[entry.code] || 0) + md.missedH;
      }
      if (md.eff.includes("N")) res.nightsOnDuty++;
      if (state.watch[iso] === member.id) res.watch++;
      if (md.base.length || md.eff.length || entry) res.days.push({ dt, iso, entry, md, duz: dayDuz });
    }
    res.saldo = res.worked + res.credit - res.soll;
    return res;
  };
  function add(a, b) {
    for (const k of ["nacht", "sonn", "samstag", "eur", "nachtEur", "sonnEur", "samstagEur"]) a[k] += b[k] || 0;
  }

  C.fmtH = (h) => {
    const v = Math.round(h * 100) / 100;
    return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(2).replace(/0$/, "")).replace(".", ",") + " h";
  };
  C.fmtEur = (v) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
  C.signH = (h) => (h > 0.004 ? "+" : "") + C.fmtH(h);
})();
