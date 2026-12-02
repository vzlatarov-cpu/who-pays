// Who Pays: reads what the YouTube watch page already shows (description, its links, the "paid promotion" label and,
// when you press the button, the transcript panel) and shows the findings in a small panel. Nothing leaves the browser.
(function () {
  "use strict";
  const { analyze } = globalThis.WhoPays;
  const WhoPays = globalThis.WhoPays;
  const PANEL_ID = "who-pays-panel";
  let state = { videoId: "", transcript: [], busy: false };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const videoIdOf = () => new URLSearchParams(location.search).get("v") || (location.pathname.match(/^\/shorts\/([\w-]+)/) || [])[1] || "";

  function descriptionEl() {
    return $("ytd-watch-metadata #description-inline-expander") || $("ytd-watch-metadata #description") || $("#description") ||
      $("ytm-expandable-video-description-body-renderer") || $(".slim-video-metadata-description");
  }

  function readPage() {
    const d = descriptionEl();
    const description = d ? d.innerText || d.textContent || "" : "";
    const links = d ? $$("a[href]", d).map((a) => a.href) : [];
    // Links written as plain text (not clickable) still count.
    for (const m of description.matchAll(/https?:\/\/[^\s)\]>"']+/g)) links.push(m[0]);
    const paidFlag = !!($(".ytp-paid-content-overlay") || $(".ytp-paid-content-overlay-link") || $("ytm-paid-content-overlay-renderer") ||
      $$(".ytp-paid-content-overlay-text, .ytp-paid-content-overlay *").some((e) => /paid promotion|платена реклама/i.test(e.textContent || "")));
    const title = ($("ytd-watch-metadata h1") || $("h1"))?.textContent?.trim() || document.title;
    return { title, description, links, paidFlag, transcript: state.transcript };
  }

  // ---------- transcript: open YouTube's own transcript panel and read it ----------

  function parseTime(s) {
    const p = (s || "").trim().split(":").map(Number);
    if (p.some(isNaN)) return 0;
    return p.reduce((acc, n) => acc * 60 + n, 0);
  }

  function readTranscriptSegments() {
    return $$("ytd-transcript-segment-renderer").map((el) => ({
      t: parseTime($(".segment-timestamp", el)?.textContent),
      text: ($(".segment-text", el)?.textContent || "").replace(/\s+/g, " ").trim(),
    })).filter((s) => s.text);
  }

  async function openTranscript() {
    let segs = readTranscriptSegments();
    if (segs.length) return segs;
    // The "Show transcript" button sits in the expanded description.
    $("tp-yt-paper-button#expand, #description-inline-expander #expand")?.click();
    await sleep(300);
    const btn = $("ytd-video-description-transcript-section-renderer button") ||
      $$("button, ytd-button-renderer, yt-button-shape button").find((b) => /show transcript|покажи транскрипция|транскрипция/i.test(b.textContent || b.getAttribute("aria-label") || ""));
    if (!btn) return [];
    btn.click();
    for (let i = 0; i < 30; i++) {
      await sleep(250);
      segs = readTranscriptSegments();
      if (segs.length) break;
    }
    return segs;
  }

  // ---------- panel ----------

  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  }

  function seek(t) {
    const v = $("video");
    if (v) { v.currentTime = t; v.play?.(); }
  }

  function render(result) {
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = el("section", { id: PANEL_ID, "aria-label": "Who Pays" });
      const anchor = $("ytd-watch-metadata") || $("#above-the-fold") || $("ytm-slim-video-metadata-section-renderer") || $("#primary-inner") || document.body;
      anchor.parentNode ? anchor.parentNode.insertBefore(panel, anchor.nextSibling) : document.body.prepend(panel);
    }
    const open = panel.dataset.open !== "0";
    panel.className = "wp-level-" + result.level;
    panel.replaceChildren(
      el("header", { class: "wp-head" },
        el("button", { class: "wp-toggle", "aria-expanded": String(open), onclick: () => { panel.dataset.open = open ? "0" : "1"; render(result); } },
          el("span", { class: "wp-mark" }), el("strong", {}, result.headline), el("span", { class: "wp-name" }, "Who Pays"))),
      !open ? null : el("div", { class: "wp-body" },
        result.worth ? el("div", { class: "wp-worth wp-worth-" + result.worth.level },
          el("strong", {}, "Worth your time? ", result.worth.title), el("p", {}, result.worth.text),
          timeline(result)) : null,
        el("ul", { class: "wp-advice" }, result.advice.map((a) => el("li", {}, a))),
        result.flags.length ? el("div", { class: "wp-block" },
          el("h3", {}, "Red flags"),
          el("ul", { class: "wp-flags" }, result.flags.map((f) => el("li", {},
            el("b", {}, f.label, f.count > 1 ? ` ×${f.count}` : ""),
            f.example ? el("span", {}, " ", el("button", { class: "wp-time", onclick: () => seek(f.example.t) }, f.example.time), " ", el("q", {}, f.example.quote)) : null,
            el("small", {}, f.why))))) : null,
        result.paidFlag ? el("p", { class: "wp-fact" }, "YouTube label: «Includes paid promotion»") : null,
        result.moments.length ? el("div", { class: "wp-block" },
          el("h3", {}, "Where it's said in the video"),
          el("ol", { class: "wp-moments" }, result.moments.map((m) => el("li", {},
            el("button", { class: "wp-time", title: "Jump to " + m.time, onclick: () => seek(m.t) }, m.time),
            el("span", { class: "wp-tag" }, m.label), el("q", {}, m.quote))))) : null,
        result.transcriptRead && !result.moments.length ? el("p", { class: "wp-fact" }, "Transcript read: no sponsor reads, codes or link pitches found in what's said.") : null,
        result.brands.length ? el("div", { class: "wp-block" },
          el("h3", {}, "Names the video keeps coming back to"),
          el("ul", { class: "wp-brands" }, result.brands.map((b) => el("li", {},
            el("b", {}, b.brand), ` ${b.count}× in the video`, b.linkKinds.length ? ` · link in description: ${b.linkKinds.map(kindLabel).join(", ")}` : "")))) : null,
        result.links.length ? el("div", { class: "wp-block" },
          el("h3", {}, "Links that may pay the creator"),
          el("ul", { class: "wp-links" }, result.links.slice(0, 15).map((l) => el("li", {},
            el("span", { class: "wp-tag wp-k-" + l.kind }, kindLabel(l.kind)), " ", el("span", { class: "wp-host" }, l.host), el("small", {}, l.why))))) : null,
        result.codes.length ? el("p", { class: "wp-fact" }, "Promo codes: ", result.codes.join(", "), " (a code usually means the creator gets a cut).") : null,
        el("div", { class: "wp-actions" },
          result.transcriptRead ? null : el("button", { class: "wp-btn", disabled: state.busy ? "" : null, onclick: checkTranscript }, state.busy ? "Reading the transcript…" : "Check what's said"),
          el("small", {}, "Reads only this page. Nothing leaves your browser.")))
    );
  }

  function kindLabel(k) {
    return { affiliate: "earns money", hidden: "hidden destination", tracked: "tracked", own: "own product", hub: "link page", plain: "plain link" }[k] || k;
  }

  // A bar the length of the video: the selling parts in colour. Click anywhere to jump there.
  function timeline(result) {
    if (!result.duration) return null;
    const bar = el("div", { class: "wp-bar", role: "img", "aria-label": `Selling parts: about ${Math.round(result.sellingShare * 100)}% of the video`,
      title: "Coloured = selling. Click to jump." });
    for (const [a, b] of result.spans) {
      const s = el("span", {});
      s.style.left = (a / result.duration * 100) + "%";
      s.style.width = Math.max(0.6, (b - a) / result.duration * 100) + "%";
      bar.append(s);
    }
    bar.addEventListener("click", (e) => { const r = bar.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * result.duration); });
    return el("div", { class: "wp-bar-wrap" }, bar, el("div", { class: "wp-bar-legend" },
      el("span", {}, "0:00"), el("span", {}, `${Math.round(result.sellingShare * 100)}% selling (estimate)`), el("span", {}, WhoPays.fmtTime(result.duration))));
  }

  async function checkTranscript() {
    if (state.busy) return;
    state.busy = true; run();
    try {
      state.transcript = await openTranscript();
      if (!state.transcript.length) state.noTranscript = true;
    } finally { state.busy = false; run(); }
  }

  function run() {
    const id = videoIdOf();
    if (!id) { document.getElementById(PANEL_ID)?.remove(); return; }
    if (id !== state.videoId) state = { videoId: id, transcript: [], busy: false };
    const result = analyze(readPage());
    if (state.noTranscript && !result.transcriptRead) result.advice = result.advice.filter((a) => !a.startsWith("Transcript not read")).concat("This video has no transcript, so only the description was checked.");
    render(result);
  }

  // YouTube is a single-page app: re-run after each navigation and once the description has loaded.
  let timer;
  const schedule = (ms = 800) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  document.addEventListener("yt-navigate-finish", () => schedule(1200));
  let lastUrl = location.href;
  setInterval(() => { if (location.href !== lastUrl) { lastUrl = location.href; schedule(1200); } }, 1000);
  // The description and the paid label arrive late: re-check a few times after load.
  [800, 2500, 6000].forEach((ms) => setTimeout(() => { if (!state.busy) run(); }, ms));
  // Read the transcript by itself once the page has settled, so the full report is there without a click.
  setInterval(() => {
    const id = videoIdOf();
    if (id && id === state.videoId && !state.busy && !state.transcript.length && !state.noTranscript && !state.autoTried && document.getElementById(PANEL_ID)) {
      state.autoTried = true;
      checkTranscript();
    }
  }, 3000);
})();
