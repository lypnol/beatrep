// End-to-end smoke test: drives a web export of the app in headless Chrome
// via the DevTools protocol, with real audio-clock timing and touch events.
//
// Setup (web deps are not part of the app, so install them without saving):
//   npm install --no-save react-dom@19.3.0 react-native-web@^0.21.4
//   npx expo export -p web --output-dir dist
//   node scripts/e2e-web.mjs [dist] [screenshotDir]
//
// Notes: Chrome rejects BravuraText.otf (bad cmap table), so rests render as
// fallback boxes on web. iOS is not affected.

import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

const DIST = resolve(process.argv[2] ?? "dist");
const SHOTS = process.argv[3] ? resolve(process.argv[3]) : null;
const CHROME =
  process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 8765;
const DEBUG_PORT = 9334;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) failures.push(msg);
};

// ---- static server ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".wav": "audio/wav", ".otf": "font/otf", ".ico": "image/x-icon", ".json": "application/json" };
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
sock.onmessage = (m) => {
  const d = JSON.parse(m.data);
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
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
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
  const divs = () => [...document.querySelectorAll('div')];
  window.__byText = (t) => divs().filter(d => d.childNodes.length === 1 && d.textContent === t).pop();
  // The tap circle is the 140x140 box (only reliable while not mid-pulse).
  const circle = () => divs().filter(d => { const r = d.getBoundingClientRect(); return Math.round(r.width) === 140 && Math.round(r.height) === 140; }).pop();
  window.__label = () => { const c = circle(); return c ? c.textContent : null; };
  window.__state = () => {
    const tracks = divs().map(d => d.getBoundingClientRect()).filter(r => Math.round(r.height) === 18 && r.width > 200);
    const t0 = tracks[0];
    const marks = divs().map(d => [d, d.getBoundingClientRect()]).filter(([, r]) => Math.round(r.width) === 2 && Math.round(r.height) === 14)
      .map(([d, r]) => ({ ms: Math.round((r.left - t0.left) / (t0.width - 2) * 2400), exp: Math.abs(r.top - t0.top) < 5, miss: getComputedStyle(d).backgroundColor === 'rgb(255, 102, 102)' }));
    return { exp: marks.filter(m => m.exp), taps: marks.filter(m => !m.exp), text: document.body.innerText.replace(/\\n+/g, ' | ') };
  };
  window.__touch = () => {
    const { x, y } = window.__pt; window.__nt = (window.__nt || 0) + 1;
    const target = document.elementFromPoint(x, y);
    const t = new Touch({ identifier: window.__nt, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
  };
  // Wait for 'Tap' (bar start, seen <= ~1 frame late), then tap at onsets + offset.
  window.__playBar = (onsets, offsetMs) => new Promise((resolve) => {
    if (!window.__pt) { const r = circle().getBoundingClientRect(); window.__pt = { x: r.left + 70, y: r.top + 70 }; }
    const go = () => { const t0 = performance.now(); onsets.forEach(o => setTimeout(window.__touch, Math.max(0, o + offsetMs - (performance.now() - t0)))); setTimeout(resolve, 2700); };
    const poll = () => window.__label() === 'Tap' ? go() : requestAnimationFrame(poll);
    poll();
  });
  window.__waitLabel = (l) => new Promise((res) => { const p = () => window.__label() === l ? res(true) : requestAnimationFrame(p); p(); });
  window.__labelSequence = (ms) => new Promise(res => { const seen = []; const t0 = performance.now(); const p = () => { const l = window.__label(); if (l !== null && seen[seen.length - 1]?.l !== l) seen.push({ l, t: Math.round(performance.now() - t0) }); if (performance.now() - t0 < ms) requestAnimationFrame(p); else res(seen); }; p(); });
})()`);

const press = async (text) => {
  const p = await evaluate(`(() => { const e = window.__byText(${JSON.stringify(text)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!p) throw new Error(`no button "${text}"`);
  await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
  await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(50);
};
const scoreOf = (s) => Number((s.text.match(/(\d+)%\s+·/) ?? [])[1]);
const countdownOk = (seq) => {
  const labels = seq.map((x) => x.l).join(",");
  const gaps = seq.slice(1, 5).map((x, i) => x.t - seq[i].t);
  // First gap includes audio start-up latency; the rest must be ~one beat.
  return labels.startsWith("4,3,2,1,Tap") && gaps.slice(1).every((g) => g > 540 && g < 660);
};

try {
  await screenshot("menu");
  await press("Start");
  const seq = await evaluate("window.__labelSequence(3200)");
  check(countdownOk(seq), `countdown after Start: ${JSON.stringify(seq.slice(0, 5))}`);

  let s = await evaluate("window.__state()");
  let onsets = s.exp.map((e) => e.ms);
  console.log("      pattern onsets (ms):", onsets.join(" "));

  // Round 1: no taps at all.
  await evaluate("window.__waitLabel('4')");
  await sleep(300);
  s = await evaluate("window.__state()");
  check(scoreOf(s) === 0 && s.exp.every((e) => e.miss), `no taps → 0% and all notes marked missed (${s.text})`);

  // Round 2: on time (offset compensates the ~1 frame it takes to observe
  // 'Tap'), tapping on the notation area rather than the circle: the whole
  // area below the top bar is the tap pad.
  await evaluate(`window.__pt = { x: 195, y: 260 }`);
  await evaluate(`window.__playBar(${JSON.stringify(onsets)}, -25)`);
  await sleep(150);
  s = await evaluate("window.__state()");
  await screenshot("result-on-time");
  check(scoreOf(s) >= 85, `on-time taps anywhere on the pad → high score (${s.text})`);
  check(/new pattern/.test(s.text), "a score ≥85% auto-advances to a new pattern");

  // Round 3, on the new pattern: miss the last note, add a stray tap.
  onsets = s.exp.map((e) => e.ms);
  console.log("      new pattern onsets (ms):", onsets.join(" "));
  // The stray tap goes where it is furthest from every note.
  let stray = 0;
  for (let t = 0, best = -1; t < 2300; t += 10) {
    const d = Math.min(...onsets.map((o) => Math.abs(o - t)));
    if (d > best) [best, stray] = [d, t];
  }
  const sloppy = onsets.slice(0, -1).concat([stray]).sort((a, b) => a - b);
  await evaluate(`window.__playBar(${JSON.stringify(sloppy)}, -25)`);
  await sleep(150);
  s = await evaluate("window.__state()");
  await screenshot("result-sloppy");
  check(
    s.exp[s.exp.length - 1].miss &&
      s.taps.some((t) => t.miss) &&
      /1 extra/.test(s.text) &&
      !/new pattern/.test(s.text),
    `missed note and stray tap are flagged (${s.text})`,
  );

  // Next: new round on the next click, session average kept, no burst of beats.
  await press("Next");
  const seqNext = await evaluate("window.__labelSequence(3200)");
  s = await evaluate("window.__state()");
  check(countdownOk(seqNext), `countdown after Next: ${JSON.stringify(seqNext.slice(0, 5))}`);
  check(/Stop \| \d+% \| Next/.test(s.text), `Next keeps the session average (${s.text})`);

  // Stop → Start: resumes the click track without seeking.
  await press("Stop");
  await sleep(1200);
  await press("Start");
  const seqRestart = await evaluate("window.__labelSequence(3200)");
  check(countdownOk(seqRestart), `countdown after Stop→Start: ${JSON.stringify(seqRestart.slice(0, 5))}`);
  await screenshot("restart");
} finally {
  sock.close();
  chrome.kill();
  server.close();
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : "\nall checks passed");
process.exit(failures.length ? 1 : 0);
