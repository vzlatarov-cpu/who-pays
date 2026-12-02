// Who Pays: reads what the YouTube watch page already shows (description, its links, the "paid promotion" label,
// the transcript panel and the loaded comments) and shows the findings in a small panel under the video.
// Optional lookups (SponsorBlock, DeArrow, dislikes) run only when switched on in Options.
(function () {
  "use strict";
  const WhoPays = globalThis.WhoPays;
  const ext = globalThis.browser || globalThis.chrome;
  const PANEL_ID = "who-pays-panel";
  const DEFAULTS = { autoTranscript: true, comments: true, autoSkip: false, ai: true, history: true, sponsorblock: false, dearrow: false, dislikes: false };
  let settings = { ...DEFAULTS };
  let state = fresh("");
  let last = null; // the last result shown

  function fresh(id) { return { videoId: id, transcript: [], busy: false, crowd: {}, honestTitle: null, votes: null, ai: null, aiBusy: false, skipped: new Set(), lookups: false, commentCount: -1 }; }

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const videoIdOf = () => new URLSearchParams(location.search).get("v") || (location.pathname.match(/^\/shorts\/([\w-]+)/) || [])[1] || "";

  // ---------- settings and per-channel memory (this browser only) ----------
  const store = ext?.storage?.local;
  async function loadSettings() {
    try { const { settings: s } = await store.get("settings"); settings = { ...DEFAULTS, ...(s || {}) }; } catch { settings = { ...DEFAULTS }; }
  }
  ext?.storage?.onChanged?.addListener((ch) => { if (ch.settings) { settings = { ...DEFAULTS, ...(ch.settings.newValue || {}) }; run(); } });

  async function remember(channel, id, level) {
    if (!settings.history || !channel || !store) return;
    try {
      const { history = {} } = await store.get("history");
      const c = history[channel] || {};
      c[id] = level;
      const ids = Object.keys(c);
      if (ids.length > 200) delete c[ids[0]];
      history[channel] = c;
      const chans = Object.keys(history);
      if (chans.length > 300) delete history[chans[0]];
      await store.set({ history });
    } catch { /* storage can be unavailable; the panel works without it */ }
  }
  async function recall(channel) {
    if (!settings.history || !channel || !store) return null;
    try { const { history = {} } = await store.get("history"); return history[channel] || null; } catch { return null; }
  }

  // ---------- reading the page ----------
  function descriptionEl() {
    return $("ytd-watch-metadata #description-inline-expander") || $("ytd-watch-metadata #description") || $("#description") ||
      $("ytm-expandable-video-description-body-renderer") || $(".slim-video-metadata-description");
  }
  function channelName() {
    return ($("ytd-watch-metadata ytd-channel-name a") || $("#owner #channel-name a") || $("ytd-video-owner-renderer #channel-name a") || $(".slim-owner-channel-name"))?.textContent?.trim() || "";
  }

  function readComments() {
    const box = $("ytd-comments, #comments");
    if (!box) return null;
    const msg = $("ytd-message-renderer, #message", box);
    if (msg && /comments are turned off|коментарите са изключени/i.test(msg.textContent || "")) return { off: true };
    const out = [];
    const creator = channelName().toLowerCase();
    for (const c of $$("ytd-comment-view-model, ytd-comment-renderer", box)) {
      const badge = $("ytd-author-comment-badge-renderer", c);
      const author = (($("#author-text", c)?.textContent || "").trim() || (badge?.textContent || "").trim()).replace(/^@/, "");
      const text = ($("#content-text", c)?.innerText || $("#content-text", c)?.textContent || "").trim();
      if (!text) continue;
      const thread = c.closest("ytd-comment-thread-renderer");
      const pinned = !!thread && !c.closest("#replies") && /pinned|закачен/i.test($("#pinned-comment-badge", c)?.textContent || "");
      const byCreator = !!(badge && (badge.hasAttribute("creator") || badge.offsetParent)) || (creator && author.toLowerCase() === creator);
      out.push({ author, text, pinned, byCreator, isReply: !!c.closest("#replies") });
      if (out.length >= 300) break;
    }
    return out;
  }

  function readPage() {
    const d = descriptionEl();
    const description = d ? d.innerText || d.textContent || "" : "";
    const links = d ? $$("a[href]", d).map((a) => a.href) : [];
    for (const m of description.matchAll(/https?:\/\/[^\s)\]>"']+/g)) links.push(m[0]);
    const paidFlag = !!($(".ytp-paid-content-overlay") || $(".ytp-paid-content-overlay-link") || $("ytm-paid-content-overlay-renderer") ||
      $$(".ytp-paid-content-overlay-text, .ytp-paid-content-overlay *").some((e) => /paid promotion|платена реклама/i.test(e.textContent || "")));
    const title = ($("ytd-watch-metadata h1") || $("h1"))?.textContent?.trim() || document.title;
    const v = $("video");
    const comments = settings.comments ? readComments() : null;
    return { title, description, links, paidFlag, transcript: state.transcript, duration: v && isFinite(v.duration) ? v.duration : 0,
      channel: channelName(), comments: comments && (comments.off || comments.length) ? comments : null, crowd: state.crowd };
  }

  // ---------- transcript: open YouTube's own transcript panel and read it ----------
  function parseTime(s) {
    const p = (s || "").trim().split(":").map(Number);
    return p.some(isNaN) ? 0 : p.reduce((acc, n) => acc * 60 + n, 0);
  }
  function readTranscriptSegments() {
    return $$("ytd-transcript-segment-renderer").map((el) => ({
      t: parseTime($(".segment-timestamp", el)?.textContent),
      text: ($(".segment-text", el)?.textContent || "").replace(/\s+/g, " ").trim(),
    })).filter((s) => s.text);
  }
  // Quiet route: ask YouTube for the transcript the same way its own "Show transcript" button does, from this tab,
  // without opening anything on screen. Needs the video's transcript key, which is in the watch page.
  async function quietTranscript(id) {
    try {
      const html = await (await fetch(`/watch?v=${encodeURIComponent(id)}`, { credentials: "same-origin" })).text();
      const params = (html.match(/"getTranscriptEndpoint":\{"params":"([^"]+)"/) || [])[1];
      const version = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1];
      const key = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
      const hl = (html.match(/"HL":"([^"]+)"/) || [])[1] || "en";
      if (!params || !version) return [];
      const r = await fetch(`/youtubei/v1/get_transcript?prettyPrint=false${key ? "&key=" + key : ""}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: version, hl } }, params: decodeURIComponent(params.replace(/\\u0026/g, "&")) }),
      });
      if (!r.ok) return [];
      const data = await r.json();
      const out = [];
      (function walk(o) {
        if (!o || typeof o !== "object") return;
        const s = o.transcriptSegmentRenderer;
        if (s) {
          const text = (s.snippet?.runs || []).map((x) => x.text).join("").replace(/\s+/g, " ").trim();
          if (text) out.push({ t: Math.floor(Number(s.startMs || 0) / 1000), text });
          return;
        }
        for (const v of Array.isArray(o) ? o : Object.values(o)) walk(v);
      })(data);
      return out;
    } catch { return []; }
  }

  // Fallback: YouTube's own panel. Opened only for a moment, then closed again with the description folded back.
  async function panelTranscript() {
    let segs = readTranscriptSegments();
    if (segs.length) return segs;
    const expander = $("ytd-watch-metadata ytd-text-inline-expander, #description-inline-expander");
    const wasOpen = expander?.hasAttribute("is-expanded");
    $("tp-yt-paper-button#expand, #description-inline-expander #expand")?.click();
    await sleep(300);
    const btn = $("ytd-video-description-transcript-section-renderer button") ||
      $$("button, ytd-button-renderer, yt-button-shape button").find((b) => /show transcript|покажи транскрипция|транскрипция/i.test(b.textContent || b.getAttribute("aria-label") || ""));
    if (btn) {
      btn.click();
      for (let i = 0; i < 30; i++) { await sleep(250); segs = readTranscriptSegments(); if (segs.length) break; }
      const panel = $("ytd-engagement-panel-section-list-renderer[target-id*='transcript']");
      ($("#visibility-button button, #visibility-button", panel || document) || null)?.click();
      if (panel) panel.setAttribute("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
    }
    if (!wasOpen) $("tp-yt-paper-button#collapse, #description-inline-expander #collapse")?.click();
    return segs;
  }

  async function openTranscript(manual) {
    const segs = await quietTranscript(state.videoId);
    if (segs.length) return segs;
    // Only open YouTube's panel when the person pressed the button themselves.
    return manual ? panelTranscript() : [];
  }
  async function checkTranscript(manual = false) {
    if (state.busy) return;
    state.busy = true; run();
    try {
      state.transcript = await openTranscript(manual === true);
      if (!state.transcript.length && manual === true) state.noTranscript = true;
    } finally { state.busy = false; run(); }
  }

  // ---------- optional lookups (off unless switched on) ----------
  async function lookups() {
    if (state.lookups || !ext?.runtime?.sendMessage) return;
    state.lookups = true;
    const id = state.videoId;
    const ask = (type) => ext.runtime.sendMessage({ type, videoId: id }).catch(() => null);
    const jobs = [];
    if (settings.sponsorblock) jobs.push(ask("sponsorblock").then((r) => { if (r && !r.error && id === state.videoId) state.crowd = r; }));
    if (settings.dearrow) jobs.push(ask("dearrow").then((r) => { if (r?.title && id === state.videoId) state.honestTitle = r.title; }));
    if (settings.dislikes) jobs.push(ask("dislikes").then((r) => { if (r && r.likes != null && id === state.videoId) state.votes = r; }));
    if (jobs.length) { await Promise.all(jobs); run(); }
  }

  // ---------- on-device AI: what you actually learn, with the pitches cut out ----------
  async function aiSummary(result) {
    if (state.aiBusy) return;
    state.aiBusy = true; state.ai = { status: "Starting the on-device AI…" }; run();
    try {
      const keep = state.transcript.filter((s) => !result.spans.some(([a, b]) => s.t >= a && s.t <= b)).map((s) => s.text).join(" ");
      const words = keep.split(/\s+/);
      if (words.length < 80) { state.ai = { text: "Almost everything said is pitch. There is little to learn here." }; return; }
      const chunks = [];
      for (let i = 0; i < words.length; i += 1800) chunks.push(words.slice(i, i + 1800).join(" "));
      const langs = { expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] };
      const progress = (m) => m.addEventListener("downloadprogress", (e) => { state.ai = { status: `Downloading the AI model (first time only): ${Math.round((e.loaded || 0) * 100)}%` }; run(); });
      let parts = [];
      if (globalThis.LanguageModel && (await LanguageModel.availability(langs)) !== "unavailable") {
        const base = await LanguageModel.create({ ...langs, monitor: progress,
          initialPrompts: [{ role: "system", content: "You read parts of YouTube transcripts with the sales pitches removed. You list only concrete, useful things a viewer learns: steps, tools, facts, numbers with context. Never repeat income claims, offers or calls to action. Short bullet points starting with '- '. If nothing concrete is there, answer: NONE." }] });
        for (let i = 0; i < chunks.length; i++) {
          state.ai = { status: `Reading part ${i + 1} of ${chunks.length}…` }; run();
          const s = await base.clone();
          parts.push(await s.prompt(chunks[i]));
          s.destroy();
        }
        const joined = parts.filter((p) => !/^\s*NONE\s*$/i.test(p)).join("\n");
        if (!joined.trim()) { state.ai = { text: "No concrete steps or facts found outside the pitches. Mostly talk." }; base.destroy(); return; }
        const s = await base.clone();
        const final = await s.prompt("Merge these notes into at most 8 bullet points of what a viewer actually learns, most useful first. Then one line starting 'Verdict:' saying whether the advice is specific and actionable or vague.\n\n" + joined);
        s.destroy(); base.destroy();
        state.ai = { text: final };
      } else if (globalThis.Summarizer && (await Summarizer.availability({ type: "key-points", format: "plain-text", length: "medium" })) !== "unavailable") {
        const sum = await Summarizer.create({ type: "key-points", format: "plain-text", length: "medium", monitor: progress,
          sharedContext: "A YouTube video transcript with the sales pitches removed. Focus on concrete steps, tools and facts." });
        for (let i = 0; i < chunks.length; i++) { state.ai = { status: `Reading part ${i + 1} of ${chunks.length}…` }; run(); parts.push(await sum.summarize(chunks[i])); }
        state.ai = { text: parts.length > 1 ? await sum.summarize(parts.join("\n")) : parts[0] };
        sum.destroy();
      } else {
        state.ai = { text: "This Chrome has no built-in AI. It needs Chrome 138 or newer on a PC with 16 GB RAM (or a graphics card with more than 4 GB) and 22 GB free disk." };
      }
    } catch (e) {
      state.ai = { text: "The on-device AI could not run here: " + (e?.message || e) };
    } finally { state.aiBusy = false; run(); }
  }

  // ---------- auto-skip ----------
  let toastTimer;
  function onTime() {
    if (!settings.autoSkip || !last?.skippable?.length) return;
    const v = $("video");
    if (!v || v.paused) return;
    const t = v.currentTime;
    for (const s of last.skippable) {
      const key = s.start + ":" + s.end;
      if (t >= s.start && t < s.end - 1 && !state.skipped.has(key)) {
        state.skipped.add(key);
        v.currentTime = s.end;
        toast(`Who Pays skipped ${s.sure ? "an ad part marked by viewers" : "the sponsor read"} (${WhoPays.fmtTime(s.start)}–${WhoPays.fmtTime(s.end)}).`, () => { v.currentTime = s.start; });
        break;
      }
    }
  }
  function toast(text, undo) {
    document.getElementById("who-pays-toast")?.remove();
    const t = el("div", { id: "who-pays-toast", role: "status" }, text, " ", el("button", { onclick: () => { undo(); t.remove(); } }, "Undo"));
    document.body.append(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 7000);
  }
  document.addEventListener("timeupdate", onTime, true);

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
  function seek(t) { const v = $("video"); if (v) { v.currentTime = t; v.play?.(); } }
  const timeBtn = (t, label) => el("button", { class: "wp-time", title: "Jump to " + label, onclick: () => seek(t) }, label);
  function kindLabel(k) {
    return { affiliate: "earns money", hidden: "hidden destination", tracked: "tracked", own: "own product", hub: "link page", plain: "plain link" }[k] || k;
  }
  function section(title, ...kids) { return el("div", { class: "wp-block" }, el("h3", {}, title), ...kids); }

  function timeline(result) {
    if (!result.duration) return null;
    const bar = el("div", { class: "wp-bar", role: "img", "aria-label": `Selling parts: about ${Math.round(result.sellingShare * 100)}% of the video`, title: "Coloured = selling. Click to jump." });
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

  function render(result, memory) {
    let panel = document.getElementById(PANEL_ID);
    if (!panel) {
      panel = el("section", { id: PANEL_ID, "aria-label": "Who Pays" });
      const anchor = $("ytd-watch-metadata") || $("#above-the-fold") || $("ytm-slim-video-metadata-section-renderer") || $("#primary-inner") || document.body;
      anchor.parentNode ? anchor.parentNode.insertBefore(panel, anchor.nextSibling) : document.body.prepend(panel);
    }
    const open = panel.dataset.open !== "0";
    const c = result.comments;
    const memVals = memory ? Object.entries(memory).filter(([id]) => id !== state.videoId).map(([, v]) => v) : [];
    const lookupsOn = ["sponsorblock", "dearrow", "dislikes"].filter((k) => settings[k]);
    panel.className = "wp-level-" + result.level;
    panel.replaceChildren(
      el("header", { class: "wp-head" },
        el("button", { class: "wp-toggle", "aria-expanded": String(open), onclick: () => { panel.dataset.open = open ? "0" : "1"; run(); } },
          el("span", { class: "wp-mark" }), el("strong", {}, result.worth ? result.worth.title + " · " + result.headline : result.headline), el("span", { class: "wp-name" }, "Who Pays"))),
      !open ? null : el("div", { class: "wp-body" },
        result.worth ? el("div", { class: "wp-worth wp-worth-" + result.worth.level },
          el("strong", {}, "Worth your time? ", result.worth.title), el("p", {}, result.worth.text), timeline(result)) : null,
        memVals.length >= 2 ? el("p", { class: "wp-fact" }, `This channel: ${memVals.filter((v) => v === "sales").length} of ${memVals.length} other videos you checked were mostly sales.`) : null,
        state.honestTitle ? el("p", { class: "wp-fact" }, "Honest title (DeArrow viewers): ", el("b", {}, state.honestTitle)) : null,
        state.votes ? el("p", { class: "wp-fact" }, `Dislikes (estimate): ${Math.round(100 * state.votes.dislikes / Math.max(1, state.votes.likes + state.votes.dislikes))}% of votes.`) : null,
        el("ul", { class: "wp-advice" }, result.advice.map((a) => el("li", {}, a))),

        result.transcriptRead && settings.ai ? section("What you'll actually learn (on-device AI)",
          state.ai?.text ? el("div", { class: "wp-ai" }, state.ai.text) : state.ai?.status ? el("p", { class: "wp-fact" }, state.ai.status) :
            el("button", { class: "wp-btn", onclick: () => aiSummary(result) }, "Summarize without the pitches"),
          el("small", { class: "wp-note" }, "Runs on your computer. Nothing is sent. AI can be wrong: check what matters.")) : null,

        result.flags.length ? section("Red flags",
          el("ul", { class: "wp-flags" }, result.flags.map((f) => el("li", {},
            el("b", {}, f.label, f.count > 1 ? ` ×${f.count}` : ""),
            f.example ? el("span", {}, " ", timeBtn(f.example.t, f.example.time), " ", el("q", {}, f.example.quote)) : null,
            el("small", {}, f.why))))) : null,

        result.chapters.length ? section("Chapters",
          el("ol", { class: "wp-moments" }, result.chapters.map((ch) => el("li", {},
            timeBtn(ch.start, ch.time), el("span", {}, ch.title),
            ch.selling >= 0.5 ? el("span", { class: "wp-tag wp-k-affiliate" }, "mostly selling") : ch.selling >= 0.2 ? el("span", { class: "wp-tag wp-k-hidden" }, "some selling") : null)))) : null,

        result.paidFlag ? el("p", { class: "wp-fact" }, "YouTube label: «Includes paid promotion»") : null,
        result.moments.length ? section("Where it's said in the video",
          el("ol", { class: "wp-moments" }, result.moments.map((m) => el("li", {}, timeBtn(m.t, m.time), el("span", { class: "wp-tag" }, m.label), el("q", {}, m.quote))))) : null,
        result.transcriptRead && !result.moments.length ? el("p", { class: "wp-fact" }, "Transcript read: no sponsor reads, codes or link pitches found in what's said.") : null,

        c && !c.off ? section(`Comments (${c.total} loaded)`,
          el("ul", { class: "wp-flags" },
            c.scam.length ? el("li", {}, el("b", {}, `Scam replies ×${c.scam.length}`), el("small", {}, "Never contact anyone from the comments about money. Examples:"),
              el("ul", {}, c.scam.slice(0, 3).map((s) => el("li", {}, el("q", {}, s.text), el("small", {}, `${s.author}: ${s.why.join(", ")}`))))) : null,
            c.callouts.length ? el("li", {}, el("b", {}, `Viewers calling it an ad or clickbait ×${c.callouts.length}`),
              el("ul", {}, c.callouts.slice(0, 3).map((s) => el("li", {}, el("q", {}, s.text))))) : null,
            c.bots >= 3 ? el("li", {}, el("b", {}, `Copy-paste praise ×${c.bots}`), el("small", {}, "The same short praise from different accounts. Often bought or bots.")) : null,
            c.pinnedPitch ? el("li", {}, el("b", {}, "Pinned comment is a pitch"), el("small", {}, c.pinned)) : null,
            !c.scam.length && !c.callouts.length && c.bots < 3 && !c.pinnedPitch ? el("li", {}, "Nothing unusual in the loaded comments.") : null),
          el("small", { class: "wp-note" }, "Scroll down to load more comments; the check updates by itself.")) : null,

        result.brands.length ? section("Names the video keeps coming back to",
          el("ul", { class: "wp-brands" }, result.brands.map((b) => el("li", {},
            el("b", {}, b.brand), ` ${b.count}× in the video`, b.linkKinds.length ? ` · link in description: ${b.linkKinds.map(kindLabel).join(", ")}` : "")))) : null,
        result.links.length ? section("Links that may pay the creator",
          el("ul", { class: "wp-links" }, result.links.slice(0, 15).map((l) => el("li", {},
            el("span", { class: "wp-tag wp-k-" + l.kind }, kindLabel(l.kind)), " ", el("span", { class: "wp-host" }, l.host), el("small", {}, l.why))))) : null,
        result.codes.length ? el("p", { class: "wp-fact" }, "Promo codes: ", result.codes.join(", "), " (a code usually means the creator gets a cut).") : null,

        el("div", { class: "wp-actions" },
          result.transcriptRead ? null : el("button", { class: "wp-btn", disabled: state.busy ? "" : null, onclick: () => checkTranscript(true) }, state.busy ? "Reading the transcript…" : "Check what's said"),
          ext?.runtime?.sendMessage ? el("button", { class: "wp-link", onclick: () => ext.runtime.sendMessage({ type: "options" }).catch(() => {}) }, "Options") : null,
          el("small", {}, lookupsOn.length ? `Lookups on: ${lookupsOn.join(", ")}. Everything else stays in your browser.` : "Reads only this page. Nothing leaves your browser.")))
    );
  }

  let running = false;
  async function run() {
    const id = videoIdOf();
    if (!id) { document.getElementById(PANEL_ID)?.remove(); return; }
    if (id !== state.videoId) state = fresh(id);
    if (running) return;
    running = true;
    try {
      const page = readPage();
      const result = WhoPays.analyze(page);
      if (state.noTranscript && !result.transcriptRead) result.advice = result.advice.filter((a) => !a.startsWith("Transcript not read")).concat("This video has no transcript, so only the description was checked.");
      if (!settings.autoTranscript) result.advice = result.advice.map((a) => a.startsWith("Transcript not read") ? "Press «Check what's said» to read the transcript." : a);
      last = result;
      const memory = await recall(page.channel);
      render(result, memory);
      if (result.worth && page.channel) remember(page.channel, id, result.worth.level);
    } finally { running = false; }
  }

  // YouTube is a single-page app: re-run after each navigation, when the description arrives, and when comments load.
  let timer;
  const schedule = (ms = 800) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  document.addEventListener("yt-navigate-finish", () => schedule(1200));
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) { lastUrl = location.href; schedule(1200); return; }
    const id = videoIdOf();
    if (!id || id !== state.videoId) return;
    if (settings.autoTranscript && !state.busy && !state.transcript.length && !state.noTranscript && !state.autoTried && document.getElementById(PANEL_ID)) {
      state.autoTried = true;
      checkTranscript(false);
    }
    lookups();
    if (settings.comments) {
      const n = $$("ytd-comment-view-model, ytd-comment-renderer").length + ($("ytd-comments ytd-message-renderer") ? 1000 : 0);
      if (n !== state.commentCount) { state.commentCount = n; schedule(300); }
    }
  }, 2500);
  loadSettings().then(() => [800, 2500, 6000].forEach((ms) => setTimeout(() => { if (!state.busy) run(); }, ms)));
})();
