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
  // Holt das HTML einer Seite über den Reader-Dienst (umgeht CORS) und
  // extrahiert mit Mozilla Readability nur den eigentlichen Artikel.
  async function fetchHtml(target, signal) {
    const res = await fetch(READER + target, {
      signal,
      headers: { Accept: "application/json", "X-Return-Format": "html", "X-Timeout": "20" },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    const d = json.data || {};
    const html = d.html || d.content || "";
    if (html.length < 500) throw new Error("leer");
    return html;
  }

  const PAYWALL_RE = /(abonn|abo abschließen|subscribe|subscription|weiterlesen mit|jetzt testen|jetzt lesen|plus-artikel|\+-artikel|exklusiv für|registrieren sie sich|sign in to read|login to continue|already a subscriber|bereits abonnent|zugang sichern|monat gratis|nur \d+[,.]\d+ ?€)/i;

  function extractArticle(html, baseUrl) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    // Relative Bild-/Link-Adressen auf die Originalseite beziehen
    const base = doc.createElement("base");
    base.href = baseUrl;
    doc.head.prepend(base);
    // Lazy-Load-Bilder reparieren
    doc.querySelectorAll("img").forEach((img) => {
      const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original");
      if (lazy && (!img.getAttribute("src") || img.getAttribute("src").startsWith("data:"))) img.setAttribute("src", lazy);
    });
    // Offensichtlichen Ballast vorab entfernen
    doc.querySelectorAll("nav, footer, aside, form, iframe, script, style, noscript, [role=navigation], [aria-hidden=true], [class*=newsletter], [class*=paywall], [class*=Paywall], [id*=paywall], [class*=related], [class*=teaser-list], [class*=social], [class*=share], [class*=comment], [class*=advert], [class*=ad-], [id*=ad-], .ad, .ads").forEach((n) => n.remove());

    const art = new Readability(doc, { charThreshold: 400, keepClasses: false }).parse();
    if (!art || !art.content) throw new Error("kein Artikel gefunden");

    // Nachbearbeitung: Linklisten und Paywall-Hinweise entfernen
    const box = document.createElement("div");
    box.innerHTML = DOMPurify.sanitize(art.content, { FORBID_TAGS: ["style", "form", "iframe", "button", "input", "svg"] });
    box.querySelectorAll("ul, ol, p, div, section").forEach((el) => {
      const text = el.textContent.trim();
      const linkText = [...el.querySelectorAll("a")].reduce((s, a) => s + a.textContent.trim().length, 0);
      if (text.length && linkText / text.length > 0.6 && el.tagName !== "P") el.remove();
      else if (text.length < 300 && PAYWALL_RE.test(text)) el.remove();
    });
    box.querySelectorAll("p, div").forEach((el) => { if (!el.textContent.trim() && !el.querySelector("img, picture, video")) el.remove(); });

    const text = box.textContent.replace(/\s+/g, " ").trim();
    if (text.length < 500) throw new Error("zu wenig Text");
    return { title: art.title || "", byline: art.byline || "", html: box.innerHTML, text, length: text.length };
  }

  let loadToken = 0;
  async function openReader(url) {
    const token = ++loadToken;
    current = { url, title: "", text: "", results: {} };
    setTab("reader"); showReader();
    $("#article").innerHTML = "";
    setStatus('<span class="spinner"></span>Artikel wird geladen…');

    const attempts = [
      { key: "direct", label: "Originalseite", target: url },
      { key: "wayback", label: "Wayback-Archiv", target: "https://web.archive.org/web/2id_/" + url },
      { key: "archive", label: "archive.today", target: sources.archive(url) },
    ];
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 45000);

    let shown = null;
    await Promise.allSettled(attempts.map(async (a) => {
      const html = await fetchHtml(a.target, ctrl.signal);
      const r = extractArticle(html, url);
      r.label = a.label;
      if (token !== loadToken) return;
      current.results[a.key] = r;
      // Erste brauchbare Version sofort zeigen, später nur gegen eine deutlich längere tauschen
      if (!shown || r.length > shown.length * 1.15) {
        shown = r;
        renderArticle(r);
      }
      renderVersions(shown);
    }));
    if (token !== loadToken) return;
    if (!shown) {
      setStatus("Der Artikel konnte nicht geladen werden. Probiere oben <b>archive.today</b> oder <b>Wayback</b>.", true);
    }
  }

  function renderArticle(r) {
    const host = new URL(current.url).hostname.replace(/^www\./, "");
    current.title = (r.title || host).replace(/\s[|–—]\s[^|–—]{2,40}$/, "");
    current.text = r.text;
    $("#article").innerHTML =
      `<p class="meta">${escapeHtml(host)}${r.byline ? " · " + escapeHtml(r.byline) : ""} · ${readingTime(r.text)} Min. Lesezeit</p>` +
      `<h1>${escapeHtml(current.title)}</h1>` + r.html;
    $("#article").querySelectorAll("a").forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
    $("#article").querySelectorAll("img").forEach((img) => { img.loading = "lazy"; img.onerror = () => img.remove(); });
    setStatus("");
    document.title = current.title + " – Freilesen";
    addHistory(current.url, current.title);
  }

  // Zeigt, welche Quellen geladen wurden, und erlaubt das Umschalten
  function renderVersions(active) {
    const list = Object.values(current.results).sort((a, b) => b.length - a.length);
    let el = $("#versions");
    if (!el) { el = document.createElement("div"); el.id = "versions"; el.className = "versions"; $("#article").before(el); }
    if (list.length < 2) { el.innerHTML = ""; return; }
    el.innerHTML = "Versionen: ";
    list.forEach((r) => {
      const b = document.createElement("button");
      b.className = "chip" + (r === active ? " on" : "");
      b.textContent = `${r.label} (${readingTime(r.text)} Min.)`;
      b.onclick = () => { renderArticle(r); renderVersions(r); };
      el.appendChild(b);
    });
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
