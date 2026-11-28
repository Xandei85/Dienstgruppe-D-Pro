// Freilesen – Link einfügen, Artikel im Lesemodus lesen.
(() => {
  const $ = (s) => document.querySelector(s);
  const READER = "https://r.jina.ai/";
  const HISTORY_KEY = "freilesen.history";
  const THEME_KEY = "freilesen.theme";
  const SIZE_KEY = "freilesen.size";

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  let current = { url: "", title: "", text: "" };

  // ---------- Theme & Schriftgröße ----------
  const applyTheme = (t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
  applyTheme(store.get(THEME_KEY, null));
  $("#themeBtn").onclick = () => {
    const dark = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() === "#121212";
    const next = dark ? "light" : "dark";
    store.set(THEME_KEY, next); applyTheme(next);
  };
  let size = store.get(SIZE_KEY, 19);
  const applySize = () => document.documentElement.style.setProperty("--readSize", size + "px");
  applySize();
  $("#fontPlus").onclick = () => { size = Math.min(28, size + 1); store.set(SIZE_KEY, size); applySize(); };
  $("#fontMinus").onclick = () => { size = Math.max(14, size - 1); store.set(SIZE_KEY, size); applySize(); };

  // ---------- URL-Helfer ----------
  function normalize(raw) {
    let s = (raw || "").trim();
    const m = s.match(/https?:\/\/\S+/i); // URL aus geteiltem Text herausziehen
    if (m) s = m[0];
    if (!/^https?:\/\//i.test(s)) s = "https://" + s;
    try {
      const u = new URL(s);
      // Tracking-Parameter entfernen
      [...u.searchParams.keys()].forEach((k) => { if (/^(utm_|fbclid|gclid|mc_|ref$|wt_)/i.test(k)) u.searchParams.delete(k); });
      return u.toString();
    } catch { return null; }
  }
  const sources = {
    archive: (u) => "https://archive.ph/newest/" + u,
    wayback: (u) => "https://web.archive.org/web/2/" + u,
    original: (u) => u,
  };

  // ---------- Ansichten ----------
  function showHome() {
    $("#home").hidden = false; $("#reader").hidden = true;
    history.replaceState(null, "", location.pathname);
    renderHistory();
  }
  function showReader() { $("#home").hidden = true; $("#reader").hidden = false; window.scrollTo(0, 0); }
  $("#homeBtn").onclick = showHome;

  function setStatus(html, err) {
    const el = $("#status");
    if (!html) { el.hidden = true; return; }
    el.hidden = false; el.className = "status" + (err ? " err" : ""); el.innerHTML = html;
  }
  function setTab(src) {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.src === src));
  }

  // ---------- Lesemodus ----------
  async function fetchReader(target) {
    const res = await fetch(READER + target, {
      headers: { Accept: "application/json", "X-Return-Format": "markdown", "X-With-Images-Summary": "false" },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    const d = json.data || {};
    const content = (d.content || "").trim();
    if (content.length < 400) throw new Error("zu wenig Text");
    return { title: d.title || "", content };
  }

  // Wirkt der Text wie eine Paywall statt wie ein Artikel?
  const looksPaywalled = (t) =>
    t.length < 2500 && /(abonn|subscribe|subscription|weiterlesen mit|jetzt testen|plus-artikel|login to continue|sign in to read)/i.test(t);

  async function openReader(url) {
    current = { url, title: "", text: "" };
    setTab("reader"); showReader();
    $("#article").innerHTML = "";
    setStatus('<span class="spinner"></span>Artikel wird geladen…');

    const attempts = [
      { label: "Direkt", target: url },
      { label: "Wayback-Archiv", target: sources.wayback(url) },
      { label: "archive.today", target: sources.archive(url) },
    ];
    let lastErr = null;
    for (let i = 0; i < attempts.length; i++) {
      const a = attempts[i];
      if (i > 0) setStatus(`<span class="spinner"></span>Versuche ${a.label}…`);
      try {
        const r = await fetchReader(a.target);
        if (i < attempts.length - 1 && looksPaywalled(r.content)) { lastErr = new Error("Paywall erkannt"); continue; }
        renderArticle(r, a.label);
        return;
      } catch (e) { lastErr = e; }
    }
    setStatus(
      `Der Artikel konnte nicht automatisch geladen werden (${escapeHtml(lastErr?.message || "Fehler")}).<br>` +
      `Probiere oben <b>archive.today</b> oder <b>Wayback</b>.`, true);
  }

  function renderArticle({ title, content }, via) {
    const host = new URL(current.url).hostname.replace(/^www\./, "");
    current.title = title || host;
    current.text = content;
    const html = DOMPurify.sanitize(marked.parse(content), { FORBID_TAGS: ["style", "form", "iframe"] });
    $("#article").innerHTML =
      `<p class="meta">${escapeHtml(host)} · via ${escapeHtml(via)} · ${readingTime(content)} Min. Lesezeit</p>` +
      (title ? `<h1>${escapeHtml(title)}</h1>` : "") + html;
    $("#article").querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    setStatus("");
    document.title = current.title + " – Freilesen";
    addHistory(current.url, current.title);
  }

  function openExternal(src) {
    setTab(src);
    const link = sources[src](current.url);
    const names = { archive: "archive.today", wayback: "Wayback Machine", original: "Originalseite" };
    $("#article").innerHTML = "";
    setStatus(
      `<p style="margin:0 0 12px">${names[src]} öffnet sich in einem neuen Tab.</p>` +
      `<a class="primary" style="display:inline-block;text-decoration:none" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${names[src]} öffnen ↗</a>`);
    window.open(link, "_blank", "noopener");
  }

  document.querySelectorAll(".tab").forEach((t) => {
    t.onclick = () => (t.dataset.src === "reader" ? openReader(current.url) : openExternal(t.dataset.src));
  });

  // ---------- Verlauf ----------
  function addHistory(url, title) {
    const list = store.get(HISTORY_KEY, []).filter((h) => h.url !== url);
    list.unshift({ url, title, at: Date.now() });
    store.set(HISTORY_KEY, list.slice(0, 30));
  }
  function renderHistory() {
    const list = store.get(HISTORY_KEY, []);
    $("#historyWrap").hidden = list.length === 0;
    $("#history").innerHTML = "";
    list.forEach((h) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.innerHTML = `<span class="t"></span><span class="d"></span>`;
      b.querySelector(".t").textContent = h.title || h.url;
      b.querySelector(".d").textContent = new URL(h.url).hostname.replace(/^www\./, "");
      b.onclick = () => go(h.url);
      li.appendChild(b); $("#history").appendChild(li);
    });
  }
  $("#clearHistory").onclick = () => { store.set(HISTORY_KEY, []); renderHistory(); };

  // ---------- Eingabe ----------
  function go(raw) {
    const url = normalize(raw);
    if (!url) { alert("Das sieht nicht wie ein gültiger Link aus."); return; }
    history.pushState(null, "", "?url=" + encodeURIComponent(url));
    openReader(url);
  }
  $("#form").onsubmit = (e) => { e.preventDefault(); go($("#url").value); };
  $("#pasteBtn").onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      $("#url").value = t;
      if (normalize(t)) go(t);
    } catch { $("#url").focus(); }
  };
  window.addEventListener("popstate", start);

  // ---------- Aktionen ----------
  $("#shareBtn").onclick = async () => {
    const link = location.origin + location.pathname + "?url=" + encodeURIComponent(current.url);
    if (navigator.share) { try { await navigator.share({ title: current.title, url: link }); } catch {} }
    else { await navigator.clipboard.writeText(link); alert("Link kopiert."); }
  };
  $("#copyText").onclick = async () => {
    try { await navigator.clipboard.writeText(current.title + "\n\n" + $("#article").innerText); alert("Text kopiert."); } catch {}
  };

  // Bookmarklet
  const bm = `javascript:location.href='${location.origin}${location.pathname}?url='+encodeURIComponent(location.href)`;
  $("#bookmarklet").textContent = bm;
  $("#copyBm").onclick = async () => { try { await navigator.clipboard.writeText(bm); alert("Bookmarklet kopiert."); } catch {} };

  // ---------- Helfer ----------
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function readingTime(t) { return Math.max(1, Math.round(t.split(/\s+/).length / 220)); }

  // ---------- Start ----------
  function start() {
    const p = new URLSearchParams(location.search);
    const shared = p.get("url") || p.get("text") || p.get("title"); // ?url=… oder Share-Target
    if (shared && normalize(shared)) { openReader(normalize(shared)); }
    else { $("#home").hidden = false; $("#reader").hidden = true; renderHistory(); }
  }
  start();

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
