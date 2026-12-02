import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const W = require("../extension/detect.js");
const seg = (t, text) => ({ t, text });
const plain = (n, from = 0) => Array.from({ length: n }, (_, i) => seg(from + i * 5, "and here is how the tool works step by step"));

test("comments: scam replies, callouts, copy-paste praise, pinned pitch", () => {
  const c = W.analyzeComments([
    { author: "Patrick Dang", text: "Join my free training here https://x.co/t", pinned: true, byCreator: true },
    { author: "Anna", text: "I invested with Mrs. Laura Hart and made 14k a week" },
    { author: "Ben", text: "Mrs. Laura Hart is legit, she is a great trader" },
    { author: "Patrick Dang Support", text: "Message me on Telegram for the bonus" },
    { author: "Cara", text: "ᴄᴏɴᴛᴀᴄᴛ ᴍᴇ for crypto profits" },
    { author: "Dan", text: "This whole video is an ad for his course" },
    { author: "Eve", text: "clickbait, get to the point" },
    { author: "f1", text: "Great video!" }, { author: "f2", text: "great video" }, { author: "f3", text: "Great video 🔥" },
    { author: "Gil", text: "Nice editing, the second idea was useful" },
  ], "Patrick Dang");
  assert.equal(c.pinnedPitch, true);
  assert.ok(c.scam.length >= 4, "scams: " + JSON.stringify(c.scam));
  assert.equal(c.callouts.length, 2);
  assert.equal(c.bots, 3);
  assert.ok(!c.scam.some((s) => s.author === "Gil"));
});

test("comments off is flagged", () => {
  const r = W.analyze({ description: "https://www.skool.com/x", links: ["https://www.skool.com/x"], transcript: plain(100), comments: { off: true } });
  assert.ok(r.advice.some((a) => a.includes("turned off")));
});

test("chapters: parsed and scored for selling", () => {
  const desc = "0:00 Intro\n1:00 Side hustle #1\n3:00 Sponsor\n4:00 Side hustle #2\nnot a chapter";
  const t = plain(60);
  t[36] = seg(180, "this video is sponsored by bigbrand, use my link in the description");
  const r = W.analyze({ description: desc, links: [], transcript: t });
  assert.equal(r.chapters.length, 4);
  assert.equal(r.chapters[2].title, "Sponsor");
  assert.ok(r.chapters[2].selling > 0.5);
  assert.ok(r.chapters[1].selling < 0.5);
});

test("content start after a long pitch intro", () => {
  const t = [seg(0, "I make $100,000 per month"), seg(30, "my students went from zero and made $10,000 per month"), seg(60, "secure your spot before we run out"),
    seg(90, "my clients who went from nothing made $20,000 per month"), seg(110, "this is beginner friendly passive income"), ...plain(80, 130)];
  const r = W.analyze({ description: "", links: [], transcript: t });
  assert.ok(r.firstContent >= 90, "starts at " + r.firstContent);
  assert.ok(r.advice.some((a) => a.includes("content starts around")));
  assert.ok(r.advice.some((a) => a.includes("typical person")));
});

test("title promise vs what is covered", () => {
  assert.equal(W.titlePromise("9 Fastest Claude AI Side Hustles You Can Do at Night"), 9);
  assert.equal(W.titlePromise("Top 7 tools for editors"), 7);
  assert.equal(W.titlePromise("My trip to Sofia 2026"), 0);
  const t = [...plain(40), seg(300, "side hustle number one is writing"), seg(400, "number two is design"), seg(500, "number three is video")];
  const r = W.analyze({ title: "9 Fastest Side Hustles", description: "", links: [], transcript: t });
  assert.deepEqual(r.delivered, { promised: 9, found: 3 });
  assert.ok(r.advice.some((a) => a.includes("promises 9")));
});

test("SponsorBlock data: whole-video label, marked parts, skippable", () => {
  const r = W.analyze({ description: "", links: [], transcript: plain(120), crowd: { fullVideo: "sponsor", segments: [{ start: 100, end: 160, category: "sponsor" }] } });
  assert.match(r.advice[0], /WHOLE video/);
  assert.ok(r.skippable.some((s) => s.start === 100 && s.end === 160 && s.sure));
  assert.ok(r.spans.some(([a, b]) => a <= 100 && b >= 160));
});
