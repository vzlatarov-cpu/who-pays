// Who Pays: the detection engine. Pure functions, no network, no page access.
// Input: what YouTube shows on the watch page. Output: findings + a verdict + plain advice.
// Works as a content script (global WhoPays) and as a Node module (tests).
(function (root) {
  "use strict";

  // ---------- links ----------

  // Hosts that are affiliate networks, link shorteners or link hubs.
  const AFFILIATE_HOSTS = [
    ["amzn.to", "Amazon affiliate"], ["amzn.eu", "Amazon affiliate"], ["amzn.asia", "Amazon affiliate"],
    ["geni.us", "Affiliate link (Geniuslink)"], ["howl.link", "Affiliate link (Howl)"], ["shop-links.co", "Affiliate link"],
    ["rstyle.me", "Affiliate link (LTK)"], ["liketk.it", "Affiliate link (LTK)"], ["shopmy.us", "Affiliate link (ShopMy)"],
    ["go.skimresources.com", "Affiliate link (Skimlinks)"], ["click.linksynergy.com", "Affiliate link (Rakuten)"],
    ["awin1.com", "Affiliate link (Awin)"], ["shareasale.com", "Affiliate link (ShareASale)"], ["hop.clickbank.net", "Affiliate link (ClickBank)"],
    ["sjv.io", "Affiliate link (Impact)"], ["pxf.io", "Affiliate link (Impact)"], ["ojrq.net", "Affiliate link (Impact)"],
    ["anrdoezrs.net", "Affiliate link (CJ)"], ["jdoqocy.com", "Affiliate link (CJ)"], ["tkqlhce.com", "Affiliate link (CJ)"],
    ["dpbolvw.net", "Affiliate link (CJ)"], ["kqzyfj.com", "Affiliate link (CJ)"], ["partnerstack.com", "Affiliate link (PartnerStack)"],
    ["tidd.ly", "Affiliate link (Tradedoubler)"], ["clk.tradedoubler.com", "Affiliate link (Tradedoubler)"],
  ];
  const SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "ow.ly", "rebrand.ly", "cutt.ly", "is.gd", "buff.ly", "shorturl.at", "rb.gy", "tiny.cc", "lnkd.in", "dub.sh", "dub.co"];
  const LINK_HUBS = ["linktr.ee", "beacons.ai", "stan.store", "bio.link", "lnk.bio", "hoo.be", "campsite.bio"];
  // Where creators sell their own things.
  const OWN_SHOP_HOSTS = ["patreon.com", "skool.com", "whop.com", "gumroad.com", "kajabi.com", "teachable.com", "podia.com",
    "thinkific.com", "stan.store", "buymeacoffee.com", "ko-fi.com", "substack.com", "beehiiv.com", "convertkit.com", "kit.com", "circle.so", "mykajabi.com"];
  const NEUTRAL_HOSTS = ["youtube.com", "youtu.be", "instagram.com", "tiktok.com", "x.com", "twitter.com", "facebook.com",
    "threads.net", "linkedin.com", "discord.gg", "discord.com", "twitch.tv", "wikipedia.org", "github.com", "reddit.com", "google.com", "spotify.com", "apple.com"];
  // Query parameters that carry a referral or affiliate id.
  const REF_PARAMS = ["ref", "ref_id", "refid", "referral", "referrer", "aff", "aff_id", "affid", "affiliate", "affiliate_id", "via",
    "fpr", "fp_ref", "partner", "partner_id", "pid", "irclickid", "irgwc", "clickid", "click_id", "sub_id", "subid", "tag", "coupon", "code",
    "promo", "promocode", "discount", "invite", "invite_code", "rfsn", "a_aid", "tap_a", "tap_s", "lmref", "gr_pk", "sca_ref", "rc"];
  const REF_VALUE_HINT = /(^|[\s_\-=])(aff|affiliate|infl|influencer|influencers|sponsor|sponsored|paid|ref|referral|partner|partners|creator|creators)([\s_\-]|$)/i;

  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } }
  function hostMatches(host, list) { return list.some((h) => host === h || host.endsWith("." + h)); }

  // YouTube wraps description links as youtube.com/redirect?q=<real url>.
  function unwrap(u) {
    try {
      const url = new URL(u, "https://www.youtube.com");
      if (/youtube\.com$/.test(url.hostname) && url.pathname === "/redirect") return url.searchParams.get("q") || u;
      return url.href;
    } catch { return u; }
  }

  // The brand a link points to ("higgsfield.ai" → "higgsfield").
  function brandOf(host) {
    const parts = host.split(".").filter(Boolean);
    if (parts.length < 2) return "";
    const sld = ["co", "com", "org", "net", "ac", "gov"].includes(parts[parts.length - 2]) && parts.length > 2 ? parts[parts.length - 3] : parts[parts.length - 2];
    return sld.length >= 4 ? sld : "";
  }

  function classifyLink(raw) {
    const href = unwrap(raw);
    const host = hostOf(href);
    const out = { href, host, kind: "plain", why: "", brand: brandOf(host) };
    if (!host) return out;
    let url; try { url = new URL(href); } catch { return out; }
    const params = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    const aff = AFFILIATE_HOSTS.find(([h]) => host === h || host.endsWith("." + h));
    if (aff) return { ...out, kind: "affiliate", why: aff[1], brand: aff[1].startsWith("Amazon") ? "amazon" : out.brand };
    if (/(^|\.)amazon\.[a-z.]+$/.test(host) && url.searchParams.get("tag")) return { ...out, kind: "affiliate", why: `Amazon affiliate (tag=${url.searchParams.get("tag")})`, brand: "amazon" };
    if (hostMatches(host, OWN_SHOP_HOSTS)) return { ...out, kind: "own", why: `Creator's own page or product (${host})` };
    if (hostMatches(host, SHORTENERS)) return { ...out, kind: "hidden", why: `Shortened link: the real destination is hidden (${host})`, brand: "" };
    if (hostMatches(host, LINK_HUBS)) return { ...out, kind: "hub", why: `Link page (${host}): open it to see where the links go`, brand: "" };
    if (hostMatches(host, NEUTRAL_HOSTS)) return { ...out, kind: "social", brand: "" };
    const ref = params.find((p) => REF_PARAMS.includes(p));
    if (ref) return { ...out, kind: "affiliate", why: `Referral link (${ref}=${url.searchParams.get(ref) || url.searchParams.get(ref.toUpperCase()) || "…"})` };
    // A path like /ref/name, /r/name, /go/name, /invite/name.
    if (/^\/(ref|r|go|invite|partner|aff|affiliate|referral)\/[^/]+/i.test(url.pathname)) return { ...out, kind: "affiliate", why: `Referral path (${url.pathname.split("/").slice(0, 3).join("/")})` };
    const utm = params.filter((p) => p.startsWith("utm_"));
    if (utm.length) {
      const vals = utm.map((p) => url.searchParams.get(p) || "").join(" ");
      if (REF_VALUE_HINT.test(vals)) return { ...out, kind: "affiliate", why: `Tracked link marked as a partner (${utm.map((p) => p + "=" + url.searchParams.get(p)).join(", ")})` };
      return { ...out, kind: "tracked", why: "Tracked link (utm): the brand sees you came from this creator. Often, not always, part of a deal." };
    }
    return out;
  }

  // ---------- text ----------

  const DISCLOSURE = [
    /#ad\b/i, /#sponsored\b/i, /#spon\b/i, /#partner(ship)?\b/i, /#affiliate\b/i, /#реклама/i,
    /\bsponsored by\b/i, /\bthis video is sponsored\b/i, /\b(today'?s|this video'?s|our) sponsor\b/i, /\bthanks? (you )?to [\w .'-]{1,40} for sponsoring\b/i,
    /\bin (paid )?partnership with\b/i, /\bpaid partnership\b/i, /\bbrought to you by\b/i, /\bpartnered with\b/i,
    /\b(is|are|they'?re|it'?s) (actually )?(a |the |our )?(official )?(partner|sponsor)s? (for|of|on) (this|today'?s) video\b/i,
    /\baffiliate links?\b/i, /\b(i|we) (may |might )?(earn|receive|get) (a )?(small )?(commission|kickback|cut)\b/i, /\bcommission\b/i,
    /спонсор/i, /платено партньорство/i, /в партньорство с /i, /реклама/i, /комисион/i,
  ];
  const PITCH = [
    [/\b(sponsored by|today'?s sponsor|this video'?s sponsor|thanks? (you )?to [\w .'-]{1,40} for sponsoring|brought to you by|partnered with|in partnership with)\b|\b(is|are|they'?re|it'?s) (actually )?(a |the |our )?(official )?(partner|sponsor)s? (for|of|on) (this|today'?s) video\b/i, "Sponsor read"],
    [/\b(use|with|enter) (my |the )?(code|coupon)\b|\bpromo ?code\b|\bdiscount code\b|промо ?код|код за отстъпка/i, "Promo code"],
    [/\b\d{1,2} ?(%|percent) off\b|\bfirst \d+ (people|users|subscribers)\b|\bfree trial\b|\bexclusive (deal|offer|discount)\b/i, "Special offer"],
    [/\b(link|links) (is |are )?(in|down in|below in) (the |my )?(description|bio|pinned comment)\b|\bcheck (out )?the link\b|\bclick the link\b|\bmy (affiliate |referral )?link\b|линк(а|ът)? (е )?в описанието/i, "Link pitch"],
    [/\b(my|our) (course|community|program|programme|mentorship|coaching|masterclass|bootcamp|cohort|newsletter|template|templates|prompt pack|ebook|e-book|skool|discord|membership)\b|\bjoin (my|our) (community|skool|program|discord)\b/i, "Own product"],
    [/\bfree ((\d+|one|two|three|five|seven)[- ]day )?(live )?(training|webinar|masterclass|workshop|challenge)\b|\bbook a (free )?(call|consultation)\b|\bstrategy call\b|\bwork(ing)? with me\b|\bapply (now|below|here)\b/i, "Sales funnel"],
    [/\$\s?\d[\d,.]*\s?(k|thousand)?\s?(per|a|\/)\s?(month|week|day|mo)\b|\b(tens|hundreds) of thousands of dollars\b|\b(six|seven) figures?\b|\b\d+k (per|a) month\b|\$\s?\d[\d,.]*\s?k? (in|within) (\d+|one|two|three|a few) (days|weeks|months)\b/i, "Income claim"],
    [/\bbefore (we|it|they|spots|seats) (run|sell|fill|close|go)s?( out| up| away)?\b|\blimited (spots|seats|time|places)\b|\bonly \d+ (spots|seats|places)\b|\bsecure your (spot|seat)\b|\breserve your (spot|seat)\b|\blast chance\b|\bdon'?t miss (out|this)\b|\b(ends|closing) (tonight|today|soon)\b|\bbefore (it'?s|its) too late\b|\b(start|starting) before 20\d\d\b|\bwindow is closing\b/i, "Urgency"],
    [/\bpassive income\b|\bwhile you sleep\b|\bno (experience|skills?|money) (needed|required)\b|\banyone can do (this|it)\b|\bovernight\b|\bquit your (9[- ]?(to[- ])?5|job)\b|\bescape the 9[- ]?(to[- ])?5\b|\bfinancial freedom\b|\beasy money\b|\bget rich\b|\bbeginner[- ]friendly\b|\bfrom (zero|0) to \$|\bin (just |only )?\d+ (minutes|hours) a day\b|\bon autopilot\b/i, "Easy-money promise"],
    [/\b(my|our|one of my|one of our) (clients?|students?|members?|mentees?)\b.{0,60}\b(made|making|closed|went from|got|earned|earning|landed|signed)\b|\b(clients?|students?) (who|that) (went|made|got|earned)\b/i, "Success story"],
  ];
  // Why each red flag matters, in plain words.
  const FLAG_WHY = {
    "Income claim": "Big numbers are the best cases, or the creator's own income, which often comes from selling courses. Nobody shows what a typical viewer earns.",
    "Urgency": "Pressure to act now (spots running out, start before a date). A free online training doesn't run out. Urgency is there so you don't think it over.",
    "Easy-money promise": "Real businesses take skill, time and luck. 'Beginner friendly', 'passive' and 'escape the 9-5' are sales words.",
    "Success story": "Hand-picked winners. You never hear from the people who paid and made nothing.",
    "Sales funnel": "A 'free training' or call is a sales meeting. Expect a paid offer at the end, often in the thousands.",
  };
  const PROMO_CODE = /(?<![\p{L}])(?:code|coupon|promo ?code|код)\s*[:\-"'«]?\s*([\p{L}\p{N}][\p{L}\p{N}_\-]{2,24})(?![\p{L}\p{N}])/giu;

  const STOP = new Set(("the a an and or but if then so to of in on at for with from by as is are was were be been being it its this that these those i you he she we they me my your our their his her " +
    "do does did not no yes just like really very can could would should will get got make made use using used one two three all any some more most much many what which who how why when where " +
    "here there out up down about into over after before also than too only even still now new good great best video videos channel today guys thing things stuff know think want need going gonna " +
    "let lets right okay look see go way time first because people actually literally kind sort work works money free side hustle hustles business online ai tool tools app apps website link links description " +
    "subscribe comment like share content creator https http www com").split(" "));

  function words(text) { return (text.toLowerCase().match(/[\p{L}][\p{L}\p{N}'’-]{2,}/gu) || []).map((w) => w.replace(/['’]s$/, "")); }

  // Brands that matter: those behind money links + words the description and transcript both lean on.
  function brandMentions(transcriptText, description, linkFindings) {
    const tw = words(transcriptText);
    const counts = new Map();
    for (const w of tw) counts.set(w, (counts.get(w) || 0) + 1);
    const out = new Map();
    for (const l of linkFindings) {
      if (!l.brand || l.kind === "social" || l.kind === "plain" && !l.brand) continue;
      const n = counts.get(l.brand) || 0;
      if (n > 0) {
        const prev = out.get(l.brand);
        const kinds = new Set(prev ? prev.linkKinds : []); kinds.add(l.kind); if (kinds.size > 1) kinds.delete("plain");
        out.set(l.brand, { brand: l.brand, count: n, linkKinds: [...kinds], fromLink: true });
      }
    }
    const descWords = new Set(words(description));
    for (const [w, n] of counts) {
      if (out.has(w) || STOP.has(w) || n < 6 || !descWords.has(w) || w.length < 4) continue;
      out.set(w, { brand: w, count: n, linkKinds: [], fromLink: false });
    }
    return [...out.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(sec).padStart(2, "0");
  }

  // Transcript moments: each segment matched against the pitch patterns; nearby hits of one kind are merged.
  function transcriptMoments(segments, brands) {
    const moments = [];
    const brandRe = brands.length ? new RegExp("\\b(" + brands.map((b) => b.brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "i") : null;
    for (let i = 0; i < segments.length; i++) {
      // Look at the segment with its neighbours so a phrase split across two captions is still found.
      const text = [segments[i - 1]?.text, segments[i].text, segments[i + 1]?.text].filter(Boolean).join(" ");
      const own = segments[i].text;
      for (const [re, label] of PITCH) {
        if (!re.test(own) && !(re.test(text) && !re.test([segments[i - 1]?.text, segments[i + 1]?.text].join(" ")))) continue;
        const last = moments[moments.length - 1];
        if (last && last.label === label && segments[i].t - last.t < 45) { last.end = segments[i].t; continue; }
        moments.push({ t: segments[i].t, end: segments[i].t, time: fmtTime(segments[i].t), label, quote: own.trim().slice(0, 160) });
      }
      if (brandRe && brandRe.test(own) && /\b(i use|i'?ve been using|i recommend|my favou?rite|the best|go to|sign up|try it|try out|check out)\b/i.test(text)) {
        const last = moments[moments.length - 1];
        if (!(last && last.label === "Brand push" && segments[i].t - last.t < 60)) moments.push({ t: segments[i].t, end: segments[i].t, time: fmtTime(segments[i].t), label: "Brand push", quote: own.trim().slice(0, 160) });
      }
    }
    return moments.slice(0, 80);
  }

  // ---------- the whole check ----------

  function analyze(input) {
    const description = input.description || "";
    const segments = (input.transcript || []).filter((s) => s && typeof s.text === "string");
    const transcriptText = segments.map((s) => s.text).join(" ");
    const seen = new Set();
    const links = [];
    for (const raw of input.links || []) {
      const l = classifyLink(raw);
      if (!l.host || seen.has(l.href)) continue;
      seen.add(l.href);
      links.push(l);
    }
    const money = links.filter((l) => ["affiliate", "hidden", "tracked", "own", "hub"].includes(l.kind));
    const codes = [...new Set([...(description + "\n").matchAll(PROMO_CODE)].map((m) => m[1]).filter((c) => /^[A-Z0-9_\-]+$/.test(c) && /[A-Z]/.test(c) && !/^(HTTPS?|WWW|THE|AND|FOR|YOU|ALL)$/.test(c)))];
    const disclosedInDescription = DISCLOSURE.filter((re) => re.test(description)).length > 0;
    const disclosedInVideo = DISCLOSURE.some((re) => re.test(transcriptText));
    const paidFlag = !!input.paidFlag;
    const brands = brandMentions(transcriptText, description, links);
    const moments = transcriptMoments(segments, brands);
    const descPitches = PITCH.filter(([re]) => re.test(description)).map(([, label]) => label);

    const affiliate = money.filter((l) => l.kind === "affiliate");
    const own = money.filter((l) => l.kind === "own").length || descPitches.includes("Own product") || moments.some((m) => m.label === "Own product");
    const disclosed = paidFlag || disclosedInDescription || disclosedInVideo;
    const sponsorRead = moments.some((m) => m.label === "Sponsor read") || descPitches.includes("Sponsor read");
    const pushed = brands.filter((b) => b.count >= 8 && b.linkKinds.some((k) => ["affiliate", "tracked", "hidden"].includes(k)));

    // Verdict: the strongest signal wins. Levels: clear, declared, money, undisclosed.
    let level = "clear", headline, advice = [];
    if (!disclosed && (affiliate.length || codes.length || pushed.length)) {
      level = "undisclosed";
      headline = "Money links, but no disclosure";
      advice.push("The creator probably earns when you click or buy, and never says so. Treat the recommendations as ads, not honest reviews.");
    } else if (paidFlag || sponsorRead) {
      level = "declared";
      headline = "Sponsored, and it says so";
      advice.push("A brand paid for at least part of this video. The creator disclosed it, which is good. Opinions about the sponsor are still paid opinions.");
    } else if (money.length || codes.length || own) {
      level = "money";
      headline = own && !affiliate.length && !codes.length ? "The creator sells their own product" : "The creator earns from links";
      advice.push(own ? "Part of this video leads to something the creator sells. That is fine, but their advice is not neutral." : "Some links pay the creator. Usually harmless, but keep it in mind.");
    } else {
      headline = "No paid signs found";
      advice.push("Nothing visible says the creator is paid. That does not prove they aren't: deals paid off-platform leave no trace.");
    }
    const funnel = moments.some((m) => m.label === "Sales funnel") || descPitches.includes("Sales funnel");
    const incomeClaims = moments.filter((m) => m.label === "Income claim").length;
    if (funnel) advice.push("The video leads to the creator's own sales pitch (a free training, webinar or call). Those usually end in an offer for paid coaching.");
    if (incomeClaims >= 2) advice.push(`It mentions big earnings ${incomeClaims} times. Income stories about the creator or their clients are a sales technique, not typical results.`);
    const sponsorOnce = moments.filter((m) => m.label === "Sponsor read").length === 1 && !paidFlag;
    if (sponsorOnce && !disclosedInDescription && segments.length) advice.push("The paid partnership is said only once, in passing. Check its time below: the parts around it are an ad.");
    for (const b of pushed) advice.push(`«${b.brand}» comes up ${b.count} times and its link pays the creator. Look for independent reviews before you sign up.`);
    if (money.some((l) => l.kind === "hidden")) advice.push("Shortened links hide where they go. Long-press to preview before you open them.");
    if (!segments.length) advice.push("Transcript not read yet. Press «Check what's said» to find the moments in the video.");
    if (disclosedInDescription && !paidFlag && !disclosedInVideo && segments.length) advice.push("The disclosure is only in the description, not said in the video. Most viewers never see it.");

    // ---- red flags: each kind with its count, the strongest example and why it matters ----
    const flags = [];
    for (const label of ["Income claim", "Urgency", "Easy-money promise", "Success story", "Sales funnel"]) {
      const ms = moments.filter((m) => m.label === label);
      const inDesc = descPitches.includes(label);
      if (!ms.length && !inDesc) continue;
      const example = label === "Income claim" ? biggestClaim(ms) : label === "Sales funnel" ? (ms.find((m) => /training|webinar|masterclass|workshop|call/i.test(m.quote)) || ms[0]) : ms[0];
      flags.push({ label, count: ms.length + (inDesc && !ms.length ? 1 : 0), example: example ? { time: example.time, t: example.t, quote: example.quote } : null, why: FLAG_WHY[label] });
    }
    const amounts = moments.filter((m) => m.label === "Income claim").map((m) => moneyAmount(m.quote)).filter(Boolean);

    // ---- how much of the video is selling (an estimate from the transcript) ----
    const duration = segments.length ? Math.max(segments[segments.length - 1].t + 5, input.duration || 0) : input.duration || 0;
    const WINDOW = { "Sponsor read": [20, 75], "Sales funnel": [10, 30], "Own product": [10, 25], "Link pitch": [10, 20], "Promo code": [10, 20],
      "Special offer": [10, 20], "Brand push": [10, 30], "Urgency": [5, 15], "Income claim": [5, 15], "Easy-money promise": [5, 10], "Success story": [5, 20] };
    // Crowd data (SponsorBlock, only when switched on): exact sponsor and self-promotion times marked by viewers.
    const crowd = input.crowd || {};
    const crowdSegs = (crowd.segments || []).filter((s) => ["sponsor", "selfpromo", "exclusive_access"].includes(s.category) && s.end > s.start);
    const spans = merge([
      ...moments.map((m) => { const [a, b] = WINDOW[m.label] || [5, 15]; return [Math.max(0, m.t - a), Math.min(duration || Infinity, m.end + b)]; }),
      ...crowdSegs.map((s) => [s.start, s.end]),
    ]);
    const sellingSeconds = spans.reduce((s, [a, b]) => s + (b - a), 0);
    const sellingShare = duration ? Math.min(1, sellingSeconds / duration) : 0;
    // Skippable = parts that are certainly an ad: viewer-marked segments and the creator's own sponsor read.
    const skippable = merge([
      ...crowdSegs.filter((s) => s.category !== "exclusive_access").map((s) => [s.start, s.end]),
      ...moments.filter((m) => m.label === "Sponsor read").map((m) => [Math.max(0, m.t - 5), m.end + 60]),
    ]).map(([a, b]) => ({ start: a, end: b, sure: crowdSegs.some((s) => s.start <= a + 1 && s.end >= b - 1) }));
    if (crowd.fullVideo) advice.unshift(crowd.fullVideo === "exclusive_access"
      ? "Viewers marked this whole video as made with special access from a brand (free product or trip). Expect a friendly view."
      : "Viewers marked this WHOLE video as an ad for something.");
    if (crowdSegs.length) advice.push(`Viewers (SponsorBlock) marked ${crowdSegs.length} ad part${crowdSegs.length > 1 ? "s" : ""} in this video. They are in the bar above.`);

    // ---- chapters, the start of the video, the title's promise ----
    const chapters = parseChapters(description, duration).map((c) => {
      const len = c.end - c.start;
      const sold = spans.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, c.end) - Math.max(a, c.start)), 0);
      return { ...c, time: fmtTime(c.start), selling: len > 0 ? Math.min(1, sold / len) : 0 };
    });
    const firstContent = segments.length ? contentStart(spans, segments) : 0;
    if (firstContent >= 90) advice.push(`The first ${fmtTime(firstContent)} is mostly pitch (claims, stories, offers). The content starts around ${fmtTime(firstContent)}.`);
    const promise = titlePromise(input.title || "");
    let delivered = null;
    if (promise && segments.length) {
      const counted = Math.max(countListItems(transcriptText), chapters.filter((c) => !/intro|outro|conclusion|final|bonus|sponsor/i.test(c.title)).length);
      delivered = { promised: promise, found: counted };
      if (counted && counted < promise * 0.6) advice.push(`The title promises ${promise}, but only about ${counted} are clearly covered.`);
    }

    // ---- income claims without the typical result ----
    const typical = /\b(typical|average|most (people|students|clients|of them) (don'?t|do not|make|earn)|results (may )?vary|(\d+|few) (percent|%) of (my )?(students|clients|members|people))\b/i.test(transcriptText + " " + description);
    if (amounts.length || n0(flags, "Income claim")) {
      if (!typical) advice.push("None of the income claims says what a typical person earns. US rules for selling business opportunities require earnings claims to say when they were made and how many buyers got that result. 'Results not typical' does not fix that.");
    }

    // ---- comments (only what YouTube has loaded on the page) ----
    const comments = input.comments ? analyzeComments(input.comments, input.channel || "") : null;
    if (comments) {
      if (comments.off) advice.push("Comments are turned off. On a video that sells something, that hides what buyers say.");
      if (comments.scam.length) advice.push(`Scam replies found (${comments.scam.length}): never contact anyone from the comments about money, trading or 'mentors'.`);
      if (comments.pinnedPitch) advice.push("The creator's pinned comment is another pitch or link.");
      if (comments.callouts.length >= 2) advice.push(`${comments.callouts.length} of ${comments.total} loaded comments call it an ad, clickbait or a waste of time.`);
      if (comments.bots >= 3) advice.push(`${comments.bots} comments look like copy-paste praise (same short text from different accounts).`);
    }

    // ---- worth your time? ----
    const n = (l) => flags.find((f) => f.label === l)?.count || 0;
    let score = 0;
    if (segments.length) {
      score = Math.round(sellingShare * 100) + 6 * Math.min(n("Income claim"), 6) + 6 * Math.min(n("Easy-money promise"), 4) + 5 * Math.min(n("Urgency"), 4)
        + 4 * Math.min(n("Success story"), 4) + (funnel ? 12 : 0) + (level === "undisclosed" ? 15 : 0) + (pushed.length ? 8 : 0)
        + (crowd.fullVideo === "sponsor" || crowd.fullVideo === "selfpromo" ? 30 : 0) + (firstContent >= 90 ? 8 : 0)
        + (comments ? Math.min(15, 3 * comments.callouts.length) + (comments.off && (money.length || funnel) ? 8 : 0) : 0);
    }
    let worth = null;
    if (segments.length) {
      const mins = (s) => Math.max(1, Math.round(s / 60));
      const sell = `About ${mins(sellingSeconds)} of ${mins(duration)} minutes is selling (sponsor reads, pitches, links, claims)`;
      if (score >= 60) worth = { level: "sales", title: "Mostly a sales video", text: `${sell}, and the rest is built to lead to it. Skip it, or jump to the parts you need.` };
      else if (score >= 30) worth = { level: "mixed", title: "Part content, part sales", text: `${sell}. Watch with the red flags below in mind, and skip the marked parts.` };
      else worth = { level: "content", title: "Mostly content", text: `${sell}. Little pressure or hype found.` };
    }

    return {
      level, headline, advice, paidFlag, disclosedInDescription, disclosedInVideo,
      links: money, codes, brands, moments, transcriptRead: segments.length > 0,
      flags, amounts, spans, duration, sellingSeconds, sellingShare, score, worth,
      skippable, chapters, firstContent, delivered, comments, crowd,
    };
  }

  function n0(flags, label) { return flags.find((f) => f.label === label)?.count || 0; }

  // Chapters from description lines like "0:00 Intro", "12:45 Side hustle #3". Needs 3+ lines starting at 0:00.
  function parseChapters(description, duration) {
    const rows = [];
    for (const line of description.split(/\n/)) {
      const m = line.trim().match(/^[(\[]?((?:\d{1,2}:)?\d{1,2}:\d{2})[)\]]?\s*[-–—:|]?\s*(.{2,80})$/);
      if (!m) continue;
      const t = m[1].split(":").map(Number).reduce((a, x) => a * 60 + x, 0);
      rows.push({ start: t, title: m[2].trim() });
    }
    if (rows.length < 3 || rows[0].start !== 0) return [];
    rows.sort((a, b) => a.start - b.start);
    return rows.map((r, i) => ({ ...r, end: i + 1 < rows.length ? rows[i + 1].start : Math.max(duration || 0, r.start + 60) }));
  }

  // Where the content starts: the first moment followed by 45+ seconds of transcript without any pitch.
  function contentStart(spans, segments) {
    const end = segments[segments.length - 1].t;
    let t = 0;
    for (const [a, b] of spans) {
      if (a - t >= 45) return t;
      if (b > t) t = b;
      if (t > end) break;
    }
    return end - t >= 45 ? t : 0;
  }

  const NUMBER_WORDS = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
  // "9 Fastest Side Hustles", "Top 7 tools", "Five ways…" → 9, 7, 5.
  function titlePromise(title) {
    const m = title.match(/(?:^|top\s+|\b)(\d{1,2}|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:\w+\s+){0,4}?(ways|tips|tools|ideas|side hustles|hustles|businesses|apps|steps|things|mistakes|secrets|strategies|habits|lessons|methods|jobs|skills|websites|sites|books|reasons)\b/i);
    if (!m) return 0;
    const n = /\d/.test(m[1]) ? parseInt(m[1], 10) : NUMBER_WORDS[m[1].toLowerCase()];
    return n >= 3 && n <= 30 ? n : 0;
  }
  // The highest "number N" / "#N" / "Nth" mentioned, as a rough count of list items covered.
  function countListItems(text) {
    let max = 0;
    const ords = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
    for (const m of text.matchAll(/\b(?:number|no\.|#)\s?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) {
      const v = /\d/.test(m[1]) ? parseInt(m[1], 10) : ({ one: 1, two: 2, ...NUMBER_WORDS })[m[1].toLowerCase()] || 0;
      if (v <= 30) max = Math.max(max, v);
    }
    for (const m of text.matchAll(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth) (side hustle|hustle|tool|tip|way|idea|business|step|one)\b/gi)) max = Math.max(max, ords[m[1].toLowerCase()]);
    // "the first side hustle … the next side hustle … the last one": count the hand-overs between items.
    let moves = 0, lastAt = -1000;
    for (const m of text.matchAll(/\b(first|next|last|final|another)\s+(ai\s+|big\s+|easy\s+)?(side hustles?|hustles?|tools?|tips?|ways?|ideas?|business(es)?|apps?|steps?|mistakes?|strateg(y|ies)|methods?|jobs?|skills?|websites?|books?|opportunit(y|ies))\b/gi)) {
      if (m.index - lastAt > 200) moves++;
      lastAt = m.index;
    }
    return Math.max(max, moves);
  }

  // ---------- comments ----------

  // Look-alike letters scammers use to slip past filters (small capitals, maths letters, fullwidth, circled).
  const LOOKALIKE = /[ᴀ-ᴫ\u{1D400}-\u{1D7FF}Ａ-ｚⒶ-ⓩʙɢʜɪʟɴʀʏ]/u;
  const CONTACT = /\b(telegram|whats\s?app|signal app|wechat|tele\s?gram)\b|(?:^|\s)@[a-z0-9_]{4,}\d|\+\d[\d\s-]{8,}|\bt\.me\//i;
  const MONEY_TALK = /\b(invest(ed|ing|ment)?|crypto|bitcoin|btc|forex|trad(er|ing)|portfolio|profits?|returns?|mentor|financial advis[eo]r|broker|coach)\b/i;
  const NAME_DROP = /\b([Mm]rs?|[Mm]s|[Mm]iss|[Dd]r|[Ss]ir|[Mm]adam)\.?\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})/;
  const CALLOUT = /\b(just an? ad|another ad|this is an ad|whole video is an ad|ad for|paid promo(tion)?|sponsored|infomercial|sales pitch|selling (a |his |her |their )?(course|program)|clickbait|click bait|waste of (my )?time|get to the point|all talk|nothing new|course seller|guru|grifter|pyramid|mlm|scam)\b|реклама|измама/i;
  const PRAISE = /^(.{0,8})(thank you( so much)?|thanks|great video|amazing( video| content)?|so helpful|very helpful|this (changed|will change) my life|life ?changing|best video|god bless|love (this|it|you)|wow|exactly what i needed|game ?changer)[!.🙏🔥❤️👏💯\s]*$/iu;

  // comments: [{ author, text, pinned, byCreator, isReply }]
  function analyzeComments(list, channel) {
    if (list && list.off) return { off: true, total: 0, scam: [], callouts: [], bots: 0, pinnedPitch: false };
    const items = (Array.isArray(list) ? list : []).filter((c) => c && c.text);
    const norm = (s) => (s || "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
    const ch = norm(channel);
    const scam = [];
    const names = new Map();
    for (const c of items) {
      const nm = (c.text.match(NAME_DROP) || [])[2];
      if (nm && MONEY_TALK.test(c.text)) { const k = nm.toLowerCase(); names.set(k, (names.get(k) || new Set()).add(c.author)); }
    }
    for (const c of items) {
      if (c.byCreator) continue;
      const why = [];
      if (LOOKALIKE.test(c.text) || LOOKALIKE.test(c.author || "")) why.push("look-alike letters");
      if (CONTACT.test(c.text) || CONTACT.test(c.author || "")) why.push("sends you to Telegram/WhatsApp or a phone number");
      if (/\bsearch (for )?(her|his|their|the) (full )?name\b|\blook (her|him) up\b/i.test(c.text)) why.push("'search her name'");
      const nm = (c.text.match(NAME_DROP) || [])[2];
      if (nm && (names.get(nm.toLowerCase())?.size || 0) >= 2) why.push(`the same 'advisor' (${nm}) praised by several accounts`);
      if (ch.length >= 4 && norm(c.author).includes(ch)) why.push("account copies the creator's name");
      if (why.length && (MONEY_TALK.test(c.text) || why.some((w) => /Telegram|copies/.test(w)))) scam.push({ author: c.author, text: c.text.slice(0, 140), why });
    }
    const callouts = items.filter((c) => !c.byCreator && CALLOUT.test(c.text)).map((c) => ({ author: c.author, text: c.text.slice(0, 140) }));
    const counts = new Map();
    for (const c of items) if (!c.byCreator && c.text.length <= 80 && PRAISE.test(c.text.trim())) { const k = norm(c.text); counts.set(k, (counts.get(k) || new Set()).add(c.author)); }
    const bots = [...counts.values()].filter((s) => s.size >= 2).reduce((a, s) => a + s.size, 0);
    const pinned = items.find((c) => c.pinned && c.byCreator);
    const pinnedPitch = !!pinned && (/https?:\/\/|\blink\b|\bcode\b|\bfree (training|webinar|guide)|\bjoin\b|\bsign up\b|\bdm me\b/i.test(pinned.text));
    return { off: false, total: items.length, scam: scam.slice(0, 10), callouts: callouts.slice(0, 10), bots, pinnedPitch, pinned: pinned ? pinned.text.slice(0, 160) : "" };
  }

  function merge(spans) {
    const s = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const [a, b] of s) { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); }
    return out;
  }

  // "$50,000 per month" → 50000; "8K per month" → 8000. Used to pick the boldest claim as the example.
  function moneyAmount(q) {
    const m = q.match(/\$\s?(\d[\d,.]*)\s?(k|thousand)?/i) || q.match(/\b(\d+)(k)\b/i);
    if (!m) return /tens of thousands|hundreds of thousands|six figure|seven figure/i.test(q) ? 10000 : 0;
    const v = parseFloat(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    return isFinite(v) ? v : 0;
  }
  function biggestClaim(ms) { return ms.slice().sort((a, b) => moneyAmount(b.quote) - moneyAmount(a.quote))[0]; }

  const api = { analyze, analyzeComments, parseChapters, titlePromise, countListItems, contentStart, classifyLink, unwrap, brandOf, fmtTime, transcriptMoments };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.WhoPays = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
