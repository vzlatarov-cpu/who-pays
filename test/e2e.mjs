// Loads the real extension in Chromium on a fake YouTube watch page, presses the button, screenshots the panel.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, "..", "extension");
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "wp-")), {
  channel: "chromium", headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`], viewport: { width: 1000, height: 1100 },
});
await ctx.route("https://www.youtube.com/**", (r) => r.fulfill({ contentType: "text/html", body: readFileSync(join(here, "fake-youtube.html"), "utf8") }));
const page = await ctx.newPage();
await page.goto("https://www.youtube.com/watch?v=EA0_aI1CkWI");
const panel = page.locator("#who-pays-panel");
await panel.waitFor({ timeout: 8000 });
// The transcript is read by itself after a few seconds.
await page.locator("#who-pays-panel .wp-time").first().waitFor({ timeout: 8000 });
const text = await panel.innerText();
for (const s of ["Worth your time?", "Red flags", "Urgency", "Sponsor read", "11:00", "Sales funnel", "higgsfield", "hidden destination"]) if (!text.includes(s)) throw new Error("missing: " + s + "\n" + text);
await page.locator("#who-pays-panel .wp-time", { hasText: "11:00" }).click();
const t = await page.evaluate(() => document.querySelector("video").currentTime);
if (t !== 660) throw new Error("seek failed: " + t);
await panel.screenshot({ path: process.argv[2] || join(here, "panel.png") });
console.log("e2e ok\n" + text);
await ctx.close();
