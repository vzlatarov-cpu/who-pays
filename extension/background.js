// Who Pays: optional crowd lookups (off by default, switched on in Options). Only runs when the content script asks,
// and only if the person granted the site permission. SponsorBlock and DeArrow are asked by a 4-letter hash prefix,
// so their server never learns which video is being watched. Return YouTube Dislike needs the video ID.
const ext = globalThis.browser || globalThis.chrome;
const SB = "https://sponsor.ajay.app";
const RYD = "https://returnyoutubedislikeapi.com";

async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function allowed(origin) {
  try { return await ext.permissions.contains({ origins: [origin + "/*"] }); } catch { return false; }
}
async function getJson(url) {
  const r = await fetch(url, { credentials: "omit", cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

async function sponsorblock(id) {
  if (!(await allowed(SB))) return { error: "no-permission" };
  const prefix = (await sha256(id)).slice(0, 4);
  const cats = ["sponsor", "selfpromo", "exclusive_access", "interaction", "intro", "outro", "preview", "hook"];
  const data = await getJson(`${SB}/api/skipSegments/${prefix}?categories=${encodeURIComponent(JSON.stringify(cats))}&actionTypes=${encodeURIComponent(JSON.stringify(["skip", "mute", "full"]))}`);
  const v = (data || []).find((x) => x.videoID === id);
  const all = (v?.segments || []).map((s) => ({ start: s.segment[0], end: s.segment[1], category: s.category, actionType: s.actionType, votes: s.votes }));
  return { segments: all.filter((s) => s.actionType !== "full"), fullVideo: all.find((s) => s.actionType === "full")?.category || null };
}

async function dearrow(id) {
  if (!(await allowed(SB))) return { error: "no-permission" };
  const prefix = (await sha256(id)).slice(0, 4);
  const data = await getJson(`${SB}/api/branding/${prefix}`);
  const titles = data?.[id]?.titles || [];
  // Use only a community title that is trusted (locked or not voted down), never the original.
  const t = titles.find((x) => !x.original && (x.locked || x.votes >= 0));
  return { title: t ? t.title.replace(/(^|\s)>(\S)/g, "$1$2") : null };
}

async function dislikes(id) {
  if (!(await allowed(RYD))) return { error: "no-permission" };
  const d = await getJson(`${RYD}/votes?videoId=${encodeURIComponent(id)}`);
  return d ? { likes: d.likes, dislikes: d.dislikes } : {};
}

ext.runtime.onMessage.addListener((msg, _sender, send) => {
  if (msg?.type === "options") { ext.runtime.openOptionsPage(); send({ ok: true }); return false; }
  const id = String(msg?.videoId || "");
  if (!/^[\w-]{6,20}$/.test(id)) { send({ error: "bad-id" }); return false; }
  const job = msg.type === "sponsorblock" ? sponsorblock(id) : msg.type === "dearrow" ? dearrow(id) : msg.type === "dislikes" ? dislikes(id) : null;
  if (!job) { send({ error: "unknown" }); return false; }
  job.then(send, (e) => send({ error: String(e?.message || e) }));
  return true;
});
