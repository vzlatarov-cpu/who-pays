import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { analyze, classifyLink, unwrap } = require("../extension/detect.js");

const seg = (t, text) => ({ t, text });

test("YouTube redirect links are unwrapped", () => {
  assert.equal(unwrap("https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fhiggsfield.ai%2F%3Ffpr%3Djohn"), "https://higgsfield.ai/?fpr=john");
});

test("link kinds", () => {
  assert.equal(classifyLink("https://amzn.to/3xyz").kind, "affiliate");
  assert.equal(classifyLink("https://www.amazon.de/dp/B00?tag=chan-21").kind, "affiliate");
  assert.equal(classifyLink("https://higgsfield.ai/?fpr=john").kind, "affiliate");
  assert.equal(classifyLink("https://example.com/ref/john").kind, "affiliate");
  assert.equal(classifyLink("https://bit.ly/abc").kind, "hidden");
  assert.equal(classifyLink("https://www.skool.com/johns-ai").kind, "own");
  assert.equal(classifyLink("https://brand.com/?utm_source=youtube&utm_medium=video").kind, "tracked");
  assert.equal(classifyLink("https://brand.com/?utm_source=youtube&utm_medium=influencer").kind, "affiliate");
  assert.equal(classifyLink("https://instagram.com/john").kind, "social");
  assert.equal(classifyLink("https://en.wikipedia.org/wiki/Cat").kind, "social");
});

test("the side-hustle video: money links, a pushed brand, no disclosure → undisclosed, with moments", () => {
  const transcript = [
    seg(0, "here are five ai side hustles that make money in 2026"),
    seg(30, "the first tool is higgsfield and honestly higgsfield is the best"),
    ...Array.from({ length: 10 }, (_, i) => seg(60 + i * 20, "with higgsfield you just type a prompt and higgsfield makes the video")),
    seg(300, "i've been using higgsfield for months, sign up with my link in the description"),
    seg(330, "and use code HUSTLE for 20% off your first month"),
    seg(600, "join my skool community for the full course"),
  ];
  const r = analyze({
    description: "5 AI side hustles.\nTry Higgsfield: https://higgsfield.ai/?fpr=john\nCode HUSTLE for 20% off\nMy community: https://www.skool.com/johns-ai",
    links: ["https://www.youtube.com/redirect?q=https%3A%2F%2Fhiggsfield.ai%2F%3Ffpr%3Djohn", "https://www.skool.com/johns-ai"],
    transcript, paidFlag: false,
  });
  assert.equal(r.level, "undisclosed");
  assert.ok(r.codes.includes("HUSTLE"));
  const h = r.brands.find((b) => b.brand === "higgsfield");
  assert.ok(h && h.count >= 20, "higgsfield counted");
  assert.ok(r.advice.some((a) => a.includes("higgsfield")));
  const labels = r.moments.map((m) => m.label);
  for (const l of ["Link pitch", "Promo code", "Own product", "Brand push"]) assert.ok(labels.includes(l), l);
  assert.equal(r.moments.find((m) => m.label === "Promo code").time, "5:30");
});

test("declared sponsor with YouTube's label", () => {
  const r = analyze({
    description: "This video is sponsored by NordVPN. Get 70% off: https://nordvpn.com/john",
    links: ["https://nordvpn.com/john"], transcript: [seg(65, "this video is sponsored by nordvpn")], paidFlag: true,
  });
  assert.equal(r.level, "declared");
  assert.equal(r.moments[0].time, "1:05");
});

test("a plain video stays clear and says absence is not proof", () => {
  const r = analyze({ description: "My trip to Plovdiv. Music: https://youtube.com/@band", links: ["https://youtube.com/@band"], transcript: [seg(0, "we walked through the old town")] });
  assert.equal(r.level, "clear");
  assert.match(r.advice[0], /does not prove/);
});

test("disclosure only in the description is pointed out", () => {
  const r = analyze({ description: "#ad Thanks to Brand. https://brand.com/?ref=john", links: ["https://brand.com/?ref=john"], transcript: [seg(0, "today we cook pasta")] });
  assert.ok(r.advice.some((a) => a.includes("only in the description")));
});

test("Bulgarian phrases", () => {
  const r = analyze({ description: "Промо код: KOSA10", links: [], transcript: [seg(12, "линкът е в описанието, използвай промо код коса")] });
  assert.ok(r.codes.includes("KOSA10"));
  assert.ok(r.moments.some((m) => m.label === "Promo code"));
});

test("real video excerpts (a Claude side-hustles video, short quotes): partner said once, funnel, income claims", async () => {
  const fs = await import("node:fs");
  const segs = JSON.parse(fs.readFileSync(new URL("./fixtures/side-hustles-transcript.json", import.meta.url)));
  const r = analyze({ description: "", links: [], transcript: segs });
  assert.equal(r.level, "declared");
  const labels = new Set(r.moments.map((m) => m.label));
  for (const l of ["Sponsor read", "Sales funnel", "Income claim", "Link pitch"]) assert.ok(labels.has(l), l);
  assert.ok(r.advice.some((a) => a.includes("said only once")));
  assert.ok(r.advice.some((a) => a.includes("big earnings")));
});
