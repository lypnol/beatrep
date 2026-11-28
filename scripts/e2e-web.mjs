// End-to-end test: drives a web export of the app in headless Chrome via the
// DevTools protocol, with the real audio clock and touch events. Covers the
// three modes, settings, summary and calibration, and saves screenshots.
//
// Setup (web deps are not part of the app, so install them without saving):
//   npm install --no-save react-dom@19.3.0 react-native-web@^0.21.4
//   npx expo export -p web --output-dir dist
//   node scripts/e2e-web.mjs [dist] [screenshotDir]
//
// Taps are scheduled from the engine's own note times (window.__beatrep, a
// web-only hook in GameScreen), so they land on the audio clock.

import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

const DIST = resolve(process.argv[2] ?? "dist");
const SHOTS = process.argv[3] ? resolve(process.argv[3]) : null;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 8765;
const DEBUG_PORT = 9334;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) failures.push(msg);
};

// ---- static server ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".wav": "audio/wav", ".ico": "image/x-icon", ".json": "application/json", ".png": "image/png" };
const server = createServer((req, res) => {
  let p = join(DIST, decodeURIComponent(req.url.split("?")[0]));
  if (!existsSync(p) || statSync(p).isDirectory()) p = join(DIST, "index.html");
  res.writeHead(200, { "content-type": TYPES[extname(p)] ?? "application/octet-stream" });
  createReadStream(p).pipe(res);
}).listen(PORT);

// ---- chrome ----
const profile = mkdtempSync(join(tmpdir(), "beatrep-e2e-"));
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${DEBUG_PORT}`,
  "--autoplay-policy=no-user-gesture-required",
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "about:blank",
]);
let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://localhost:${DEBUG_PORT}/json/list`)).json();
    wsUrl = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
  } catch {}
}
if (!wsUrl) throw new Error("could not connect to Chrome");

const sock = new WebSocket(wsUrl);
let msgId = 0;
const waiters = new Map();
const pageErrors = [];
sock.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === "Runtime.exceptionThrown") pageErrors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") pageErrors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
  if (d.id && waiters.has(d.id)) {
    waiters.get(d.id)(d);
    waiters.delete(d.id);
  }
};
await new Promise((r) => (sock.onopen = r));
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++msgId;
    waiters.set(i, r);
    sock.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result?.result?.value;
};
let shotN = 0;
const screenshot = async (name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, `${String(++shotN).padStart(2, "0")}-${name}.png`), Buffer.from(r.result.data, "base64"));
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await send("Page.navigate", { url: `http://localhost:${PORT}/` });
await sleep(2500);

// ---- in-page helpers ----
await evaluate(`(() => {
  const el = (id) => document.querySelector('[data-testid="' + id + '"]');
  window.__el = el;
  window.__text = (id) => el(id)?.innerText ?? null;
  window.__touchAt = (x, y) => {
    window.__nt = (window.__nt || 0) + 1;
    const target = document.elementFromPoint(x, y);
    const t = new Touch({ identifier: window.__nt, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
  };
  window.__padTap = (id = 'pad') => { const r = el(id).getBoundingClientRect(); window.__touchAt(r.left + r.width / 2, r.top + r.height - 60); };
  // The next phrase (play bars of one attempt) that starts now or later.
  window.__nextPlay = () => {
    const e = window.__beatrep?.engine; if (!e) return null;
    const now = window.__beatrep.now(), bm = e.cfg.beatMs;
    for (let b = Math.floor(now / bm); b < Math.floor(now / bm) + 64; b++) {
      const s = e.slotAtBeat(b);
      if (s && s.kind === 'play' && e.slotStartMs(s) >= now - 5) {
        const bars = s.attempt.playSlots.length - s.barIndex;
        return { start: e.slotStartMs(s), end: e.slotStartMs(s) + bars * e.cfg.beatsPerBar * bm };
      }
    }
    return null;
  };
  window.__notes = (from, to) => window.__beatrep.engine.notesBetween(from, to);
  // Tap at absolute metronome times (ms), re-synced to the audio clock for
  // each tap: headless Chrome's fake audio device runs ~0.5% off wall time,
  // so a single wall-clock schedule drifts by tens of ms over a phrase.
  window.__tapAt = async (times) => {
    const now = () => window.__beatrep.now();
    for (const t of [...times].sort((a, b) => a - b)) {
      while (t - now() > 30) await new Promise((r) => setTimeout(r, Math.min(200, t - now() - 25)));
      // Last few ms: poll (the audio clock only advances between tasks).
      while (now() < t) await new Promise((r) => setTimeout(r, 0));
      window.__padTap();
    }
    await new Promise((r) => setTimeout(r, 60));
  };
  window.__waitFor = (fn, ms = 15000) => new Promise((res) => { const t0 = performance.now(); const p = () => { const v = fn(); if (v) res(v); else if (performance.now() - t0 > ms) res(null); else requestAnimationFrame(p); }; p(); });
  window.__labels = (ms) => new Promise((res) => { const seen = []; const t0 = performance.now(); const p = () => { const l = window.__text('beat'); if (l && seen[seen.length - 1]?.l !== l) seen.push({ l, t: Math.round(performance.now() - t0) }); if (performance.now() - t0 < ms) requestAnimationFrame(p); else res(seen); }; p(); });
})()`);

const press = async (id) => {
  const p = await evaluate(`(() => { const e = window.__el(${JSON.stringify(id)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) throw new Error(`no element ${id}`);
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(150);
};
const text = (id) => evaluate(`window.__text(${JSON.stringify(id)})`);
const bodyText = () => evaluate("document.body.innerText");

// Plays the next phrase on time; optionally drop the last note, add a stray
// tap, or make one note 110ms late.
const playPhrase = async ({ dropLast = false, stray = false, late = false } = {}) => {
  const bar = await evaluate("window.__waitFor(() => window.__nextPlay())");
  let notes = await evaluate(`window.__notes(${bar.start - 1}, ${bar.end - 1})`);
  const all = [...notes];
  if (late) {
    // Delay the note with the most room after it (stays inside its window,
    // beyond the 60ms "tight" band, so it shows as a late/amber hit).
    // Same as noteWindowsMs: ≤180ms and ≤ half the gap to either neighbour.
    const room = notes.map((t, i) =>
      Math.min(180, i > 0 ? (t - notes[i - 1]) / 2 : 180, i + 1 < notes.length ? (notes[i + 1] - t) / 2 : 180),
    );
    const i = room.indexOf(Math.max(...room.slice(0, dropLast ? -1 : undefined)));
    notes[i] += Math.min(110, room[i] * 0.8);
  }
  if (dropLast) notes = notes.slice(0, -1);
  if (stray) {
    let best = -1;
    let at = bar.start;
    for (let t = bar.start; t < bar.end - 100; t += 10) {
      const d = Math.min(...all.map((n) => Math.abs(n - t))); // away from every note, dropped one included
      if (d > best) [best, at] = [d, t];
    }
    notes.push(at);
  }
  if (process.env.E2E_DEBUG) console.log("      plan", JSON.stringify({ bar, notes: notes.map(Math.round) }));
  await evaluate(`window.__tapAt(${JSON.stringify(notes)})`);
  return bar;
};
// Waits for the result line of the phrase just played (shown during the next count-in).
const waitResult = (bar) =>
  evaluate(`window.__waitFor(() => window.__beatrep.now() > ${bar.end + 400} && window.__text('result'), 8000)`);

try {
  await screenshot("menu");

  // ---- settings: level 4, 90 BPM ----
  await press("open-settings");
  await press("level-4");
  await press("bpm-plus");
  await press("bpm-plus");
  await screenshot("settings");
  await press("settings-done");
  check(/90 BPM · 4\/4 · Level 4/.test(await bodyText()), "settings are applied and summarised on the menu");

  // ---- practice ----
  await press("mode-practice");
  await press("start");
  // (the last count-in "1" and the first played beat "1" merge into one label)
  const seq = await evaluate("window.__labels(3500)");
  check(seq.map((x) => x.l).join(",").startsWith("4,3,2,1,2"), `practice counts in 4,3,2,1 then shows beats: ${seq.map((x) => x.l).join(",")}`);
  await screenshot("practice-playing");

  let bar = await playPhrase();
  let r = await waitResult(bar);
  check(r && parseInt(r) >= 85 && /new phrase/.test(r), `on-time phrase scores high and advances: ${r}`);

  bar = await playPhrase({ dropLast: true, stray: true, late: true });
  r = await waitResult(bar);
  await sleep(150);
  await screenshot("practice-feedback");
  if (process.env.E2E_DEBUG)
    console.log("      attempts", await evaluate("JSON.stringify(window.__beatrep.engine.completedAttempts.map((a) => [a.id, a.playSlots, a.result.matched, a.result.expected, a.result.extraTaps, !!a.advanced]))"));
  check(r && !/new phrase/.test(r) && /1 extra/.test(r), `sloppy phrase repeats, with feedback: ${r}`);
  if (process.env.E2E_ONLY === "practice") throw new Error("stop (E2E_ONLY=practice)");

  await press("next");
  const seqNext = await evaluate("window.__labels(2600)");
  check(seqNext.map((x) => x.l).join(",").startsWith("4,3,2,1"), `Next counts in a fresh phrase: ${seqNext.map((x) => x.l).join(",")}`);

  await press("stop");
  await sleep(300);
  check((await text("summary-score")) !== null, "stopping practice shows a summary");
  await screenshot("practice-summary");
  await press("summary-menu");

  // ---- sight-read: short (5 phrases), 2-bar phrases, cursor guides ----
  await press("open-settings");
  await press("length-short");
  await press("bars-2");
  await press("guides-cursor");
  await press("settings-done");
  await press("mode-sightread");
  await press("start");
  await sleep(500);
  await screenshot("sightread-countin");
  for (let i = 0; i < 5; i++) {
    bar = await playPhrase();
    if (i === 1) {
      await waitResult(bar);
      await screenshot("sightread-result");
    }
  }
  const sum = await evaluate("window.__waitFor(() => window.__text('summary-score'), 9000)");
  await screenshot("sightread-summary");
  check(sum && parseInt(sum) >= 85, `5 sight-read phrases end in a summary with a high score: ${sum}`);
  check(/10\s*Bars played/.test(await bodyText()), "sight-read summary counts 5 × 2 bars");
  await press("summary-menu");

  // ---- flow: 3/4, short (8 bars), guides off; leave one bar untapped ----
  await press("open-settings");
  await press("meter-3");
  await press("guides-off");
  await press("settings-done");
  await press("mode-flow");
  await press("start");
  await sleep(500);
  await screenshot("flow-countin");
  for (let i = 0; i < 8; i++) {
    console.log(`      flow bar ${i + 1}`);
    if (i === 3) {
      // Skip bar 4: wait until it has started, then play from bar 5.
      const b = await evaluate("window.__waitFor(() => window.__nextPlay())");
      await evaluate(`window.__waitFor(() => window.__beatrep.now() > ${b.start + 50})`);
      continue;
    }
    await playPhrase();
    if (i === 5) await screenshot("flow-playing");
  }
  const flowSum = await evaluate("window.__waitFor(() => window.__text('summary-score'), 9000)");
  await screenshot("flow-summary");
  check(flowSum && parseInt(flowSum) >= 60 && parseInt(flowSum) < 100, `flow summary reflects one untapped bar: ${flowSum}`);
  check(/8\s*Bars played/.test(await bodyText()), "flow summary counts 8 bars");
  await press("summary-menu");

  // ---- calibration: tap 40ms after every click ----
  await press("open-settings");
  await press("calibrate");
  await press("calibrate-begin");
  await evaluate(`new Promise((res) => {
    let last = null, beats = 0;
    const p = () => {
      const l = window.__text('calibrate-pad');
      if (l && l !== last) { last = l; beats++; if (beats > 4) setTimeout(() => window.__padTap('calibrate-pad'), 40); }
      if (beats < 21 && !/Your taps|Not enough/.test(document.body.innerText)) requestAnimationFrame(p); else res();
    };
    p();
  })`);
  const calText = await evaluate("window.__waitFor(() => /Your taps land|Not enough/.test(document.body.innerText) && document.body.innerText, 8000)");
  await screenshot("calibrate-result");
  const m = /land (\d+)ms after/.exec(calText ?? "");
  check(m && +m[1] >= 30 && +m[1] <= 90, `calibration measures the late taps (40ms + frame lag): ${m?.[0] ?? calText}`);
  if (m) {
    await press("calibrate-save");
    check(/\+\d+ ms/.test(await bodyText()), "calibrated offset is saved to settings");
    await screenshot("settings-after-calibration");
  }

  check(pageErrors.length === 0, `no page errors ${pageErrors.slice(0, 3).join(" | ")}`);
} finally {
  sock.close();
  chrome.kill();
  server.close();
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : "\nall checks passed");
process.exit(failures.length ? 1 : 0);
