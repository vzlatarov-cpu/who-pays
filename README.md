# Who Pays

A small browser extension for YouTube. When you open a video it tells you, in plain words:

- whether the video is **sponsored**, and whether the creator **says so** (YouTube's "Includes paid promotion" label, #ad, "sponsored by", "they're a partner for this video");
- which description links **pay the creator** (affiliate and referral links, promo codes, tracked links, shortened links that hide where they go, the creator's own shop or course);
- **where in the video** the sponsor reads, promo codes, "link in the description" pitches, sales funnels (free training, book a call) and income claims are said, with the time. Click the time to jump there;
- which **names the video keeps coming back to**, and whether their link earns the creator money;
- **Worth your time?** A verdict (mostly content, part sales, mostly a sales video), how many minutes are selling, and a bar showing where the selling parts are;
- **red flags** with why they matter: income claims (the boldest one quoted), urgency tricks, easy-money promises, hand-picked success stories, sales funnels;
- short **advice** on how much to trust what you're watching.

The transcript is read quietly in the background a few seconds after the video opens (nothing opens on screen). If that fails, press **Check what's said**: YouTube's transcript panel opens for a moment and closes again.

**Also checked (0.3):**
- **Comments** (the ones YouTube has loaded): scam replies (look-alike letters, Telegram/WhatsApp, "search her name", one "advisor" praised by several accounts, accounts copying the creator's name), viewers calling it an ad or clickbait, copy-paste praise, a pinned comment that is another pitch, comments switched off.
- **Chapters:** which ones are mostly selling.
- **The start:** how long the pitch runs before the content begins.
- **The title's promise:** "9 side hustles", but how many are covered?
- **Income claims without the typical result**, with what US rules for business opportunities require.
- **Channel memory:** "This channel: 7 of 9 videos you checked were mostly sales" (kept in your browser only).
- **On-device AI summary** (Chrome's built-in Gemini Nano): what you actually learn, with the pitches cut out. Runs on your computer; needs Chrome 138+ and a strong PC.
- **Auto-skip** of sponsor reads, with an Undo button (off by default).

**Optional lookups, off until you switch them on in Options:**
- **SponsorBlock:** ad parts and "whole video is an ad" labels marked by viewers. Asked with a 4-letter hash code shared by ~100 videos, so the service can't tell which one you watch.
- **DeArrow:** the viewers' honest title in place of clickbait (same privacy).
- **Return YouTube Dislike:** an estimate of dislikes (sends the video ID).

## What it cannot do
- Prove a creator is *not* paid. Deals paid outside YouTube leave no trace.
- Work inside the YouTube app on a phone (phones don't allow extensions in other apps). On a computer it works in Chrome, Edge, Brave and Firefox.
- Read videos without a transcript. Auto-captions sometimes misspell brand names.

## Install (Chrome, Edge, Brave)
1. Download this folder and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Switch on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `extension` folder.
5. Open any YouTube video. The Who Pays panel appears under the title.

## Install (Firefox, for testing; the optional lookups need Chrome for now)
`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `extension/manifest.json` (removed when Firefox closes).

## For developers
- `extension/detect.js`: the detection engine (pure functions, also runs in Node).
- `extension/content.js`: reads the page and draws the panel.
- `npm test`: unit tests, including short quotes from a real side-hustle video (test/fixtures).
- `npm run e2e`: loads the extension in Chromium (Playwright) on a fake YouTube page and checks the panel.

Ideas welcome: more affiliate networks, more languages (Bulgarian phrases are in), an optional AI summary that runs only with your own key.

## Licence
MIT
