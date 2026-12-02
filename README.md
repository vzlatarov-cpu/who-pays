# Who Pays

A small browser extension for YouTube. When you open a video it tells you, in plain words:

- whether the video is **sponsored**, and whether the creator **says so** (YouTube's "Includes paid promotion" label, #ad, "sponsored by", "they're a partner for this video");
- which description links **pay the creator** (affiliate and referral links, promo codes, tracked links, shortened links that hide where they go, the creator's own shop or course);
- **where in the video** the sponsor reads, promo codes, "link in the description" pitches, sales funnels (free training, book a call) and income claims are said, with the time. Click the time to jump there;
- which **names the video keeps coming back to**, and whether their link earns the creator money;
- **Worth your time?** A verdict (mostly content, part sales, mostly a sales video), how many minutes are selling, and a bar showing where the selling parts are;
- **red flags** with why they matter: income claims (the boldest one quoted), urgency tricks, easy-money promises, hand-picked success stories, sales funnels;
- short **advice** on how much to trust what you're watching.

The transcript is read by itself a few seconds after the video opens.

It reads only what the YouTube page already shows you (the description, its links, the paid-promotion label and, when you press **Check what's said**, YouTube's own transcript panel). It makes no network requests and sends nothing anywhere. No account, no tracking.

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

## Install (Firefox, for testing)
`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `extension/manifest.json` (removed when Firefox closes).

## For developers
- `extension/detect.js`: the detection engine (pure functions, also runs in Node).
- `extension/content.js`: reads the page and draws the panel.
- `npm test`: unit tests, including short quotes from a real side-hustle video (test/fixtures).
- `npm run e2e`: loads the extension in Chromium (Playwright) on a fake YouTube page and checks the panel.

Ideas welcome: more affiliate networks, more languages (Bulgarian phrases are in), an optional AI summary that runs only with your own key.

## Licence
MIT
