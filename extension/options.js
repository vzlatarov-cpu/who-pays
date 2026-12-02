const ext = globalThis.browser || globalThis.chrome;
const DEFAULTS = { autoTranscript: true, comments: true, autoSkip: false, ai: true, history: true, sponsorblock: false, dearrow: false, dislikes: false };
const say = (t) => { const s = document.getElementById("saved"); s.textContent = t; setTimeout(() => { if (s.textContent === t) s.textContent = ""; }, 2500); };

ext.storage.local.get("settings").then(({ settings }) => {
  const cur = { ...DEFAULTS, ...(settings || {}) };
  for (const [k, v] of Object.entries(cur)) { const box = document.getElementById(k); if (box) box.checked = !!v; }
});

document.querySelectorAll("input[type=checkbox]").forEach((box) => box.addEventListener("change", async () => {
  // Lookups need the person's permission for that one site, asked at the moment they switch it on.
  if (box.checked && box.dataset.origin) {
    let ok = false;
    try { ok = await ext.permissions.request({ origins: [box.dataset.origin] }); } catch { ok = false; }
    if (!ok) { box.checked = false; say("Not switched on: permission was not given."); return; }
  }
  const { settings } = await ext.storage.local.get("settings");
  await ext.storage.local.set({ settings: { ...DEFAULTS, ...(settings || {}), [box.id]: box.checked } });
  say("Saved. Reload the YouTube tab.");
}));

document.getElementById("forget").addEventListener("click", async () => {
  await ext.storage.local.remove("history");
  say("Forgotten.");
});
