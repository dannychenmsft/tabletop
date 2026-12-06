// Galactic Defense - bounded native Windows Chrome PWA install + cold offline launch smoke (Node builtins only).
//
//   node scripts/pwa-desktop-smoke.mjs --shutdown-fixture-for-offline [--base TTDefense|tabletop|root]
//        [--origin http://127.0.0.1:4187] [--browser-exe "C:\Program Files\Google\Chrome\Application\chrome.exe"]
//
// Needs scripts/pwa-smoke-server.mjs --desktop-smoke already running (it is NOT started here). Drives headful Chrome it spawns itself
// (own user-data-dir under a NEW .tasks/pwa-desktop-<stamp>-<rand>/, remote-debugging-port=0, windowsHide) over raw CDP via
// a local child-process pipe. Flow: fixture A -> open page -> wait for app + activated worker + full cache -> manifest/installability
// -> PWA.install -> PWA.launch (app window) -> prove standalone + boot + sentinel -> POST fixture /shutdown (explicitly
// authorized by --shutdown-fixture-for-offline; destructive to the fixture) -> Browser.close -> relaunch SAME profile ->
// PWA.launch with no server -> prove standalone + boot + worker + cache + sentinel -> PWA.uninstall -> close.
// Never deletes directories, never touches a default profile, never kills anything except the browsers it spawned.
// Hard limit 90 s total (75 s work + 15 s cleanup). Exit 0 PASS, 1 FAIL, 2 usage, 3 BLOCKED (PWA protocol unsupported).
//
// OPT-IN --identity-migration (TTDefense only; fixture server must run --desktop-smoke --identity-migration; 120 s work + 20 s cleanup):
// SYNTHETIC identity-only transition (legacy manifest id "./" -> current no-id manifest on the same game), not a real old release.
// Installs legacy (browser-reported root id) -> sentinel/score baseline -> real PwaController update to B -> observes both ids ->
// one bounded restart -> installs scoped id -> shutdown -> cold offline launches -> uninstalls legacy only -> then scoped.
// Records observations; never assumes automatic migration. Cleanup always attempts every owned identity attempted.
//
// OPT-IN --historical-migration (mutually exclusive with --identity-migration; --base defaults to and must be tabletop; fixture server
// needs --desktop-smoke --historical-migration; 120 s work + 20 s cleanup): RECONSTRUCTED-SOURCE test, NOT the original deployed binary.
// Same staged flow as --identity-migration, but A = fresh build of old commit e6966cf (own worker 'ga-app-<ver>' cache family, id "./")
// and B = fresh build of current HEAD (scoped cache family, no id). A real legacy score payload + sentinel is seeded in the initial A tab
// BEFORE install; the legacy app must read it (window.__ga.scores.bestFor), and so must B after the update and on every cold launch.
//
// OPT-IN --trace-historical-worker (requires --historical-migration): DIAGNOSTIC observer for the old A worker install stall.
// Only during the initial A tab readiness wait: browser-level Target.setDiscoverTargets (service_worker filter) -> manual
// Target.attachToTarget of the ONE worker whose script URL is exactly origin+base+'ga-sw.js' -> Network/Runtime/Log.enable on that
// worker session, plus ServiceWorker.enable on the legacy tab session. Never pauses/resumes, never reads bodies, never intercepts or
// alters requests/cache modes, never evaluates code in the worker. Detaches + disables when that wait ends (pass or the same 25 s
// timeout) and writes result.historicalWorkerTrace (request states, pending URLs, SW version status, GA_PRECACHE-order correlation
// from a read-only literal read of the fixture A ga-sw.js file). Trace problems are recorded there only; they never pass a check.
// Observer effects: DevTools attachment and Network observation may affect worker lifecycle/timing; those effects are not measured here.
// Requests issued before the worker attach + Network.enable completes may not be seen.
// If install starts succeeding only while tracing, that is an observer-effect lead, not a proven baseline diagnosis.
import path from 'node:path';
import fs from 'node:fs';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { randomBytes, createHash, X509Certificate } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const T0 = Date.now();
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASES = { root: '/', tabletop: '/tabletop/', TTDefense: '/TTDefense/' };
const PWA_TRANSPORT = 'local child-process pipe';
const SENTINEL_KEY = 'ga-pwa-desktop-sentinel';
const SCORE_KEY = 'galactic-defense:best-scores:v1'; // src/scores.ts SCORE_STORAGE_KEY (identity-migration baseline only)
const CTRL = '/__pwa_fixture__/';
// Historical-migration provenance the runner verifies independently of the server (canonical Git blob bytes).
const HIST_OLD_COMMIT = 'e6966cf44eefc41adff1335d8ce5ac9849fa0bdf';
const HIST_OLD_TEMPLATE_SHA256 = 'c200d4ffbe636eb901b69269354cbf0e55053709fac7ef88184c441d92b5b551';
const HIST_OLD_CACHE_PREFIX = 'ga-app-';
const HIST_SCORE = { map: 'orbital-crossing', difficulty: 'medium', players: 2, score: 4321 }; // key orbital-crossing|medium|2, won:false
const log = (...a) => console.error('[pwa-desktop]', ...a);

// ---- args -------------------------------------------------------------------------------------------------------------
function usage(msg) {
  console.error(`${msg}\nusage: node scripts/pwa-desktop-smoke.mjs --shutdown-fixture-for-offline [--base root|tabletop|TTDefense] ` +
    '[--origin http://127.0.0.1:4187] [--browser-exe <chrome.exe>] [--identity-migration (TTDefense only; fixture server needs --desktop-smoke --identity-migration) | ' +
    '--historical-migration (tabletop only; fixture server needs --desktop-smoke --historical-migration) [--historical-h2-cert <cert.pem>] [--trace-historical-worker]]');
  process.exit(2);
}
function parseArgs(argv) {
  const o = { exe: DEFAULT_EXE, origin: 'http://127.0.0.1:4187', baseKey: 'TTDefense', baseGiven: false, shutdown: false, identity: false, historical: false };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i], v = null;
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
    const val = () => { if (v !== null) return v; if (i + 1 >= argv.length) usage(`missing value for ${a}`); return argv[++i]; };
    if (a === '--browser-exe') o.exe = val();
    else if (a === '--origin') o.origin = val();
    else if (a === '--base') { o.baseKey = val(); o.baseGiven = true; }
    else if (a === '--shutdown-fixture-for-offline') o.shutdown = true;
    else if (a === '--identity-migration') { if (v !== null) usage('--identity-migration takes no value'); o.identity = true; }
    else if (a === '--historical-migration') { if (v !== null) usage('--historical-migration takes no value'); o.historical = true; }
    else if (a === '--historical-h2-cert') o.h2cert = val();
    else if (a === '--trace-historical-worker') { if (v !== null) usage('--trace-historical-worker takes no value'); o.traceWorker = true; }
    else usage(`unknown argument: ${a}`);
  }
  if (o.h2cert && !o.historical) usage('--historical-h2-cert requires --historical-migration');
  if (o.traceWorker && !o.historical) usage('--trace-historical-worker requires --historical-migration');
  if (o.identity && o.historical) usage('--identity-migration and --historical-migration are mutually exclusive');
  if (o.historical && !o.baseGiven) o.baseKey = 'tabletop'; // the reconstruction fixture only serves /tabletop/
  if (!o.shutdown) usage('--shutdown-fixture-for-offline is REQUIRED: this run POSTs /shutdown to the fixture server to prove offline launch');
  const key = Object.keys(BASES).find(k => k === o.baseKey || BASES[k] === o.baseKey);
  if (!key) usage(`--base must be one of ${Object.keys(BASES).join(', ')}`);
  o.baseKey = key; o.base = BASES[key];
  if (o.identity && key !== 'TTDefense') usage('--identity-migration supports --base TTDefense only (avoids root-identity ambiguity)');
  if (o.historical && key !== 'tabletop') usage('--historical-migration supports --base tabletop only (the deployed old source used Pages base /tabletop/)');
  let u; try { u = new URL(o.origin); } catch { usage(`invalid --origin: ${o.origin}`); }
  if (o.h2cert) { // opt-in HTTP/2 diagnostic: https loopback origin + a public cert from the owned fixture's .tasks/pwa-smoke-* dir
    if (u.protocol !== 'https:') usage('--historical-h2-cert requires --origin https://127.0.0.1:<port>');
    let real, certPem;
    try {
      real = fs.realpathSync(path.resolve(o.h2cert));
      if (!fs.lstatSync(real).isFile()) throw new Error('not a regular file');
      certPem = fs.readFileSync(real);
    } catch (e) { usage(`invalid --historical-h2-cert: ${e.message}`); }
    const tasks = fs.realpathSync(path.join(REPO, '.tasks')) + path.sep;
    const rel = path.relative(tasks, real).split(path.sep);
    if (path.relative(tasks, real).startsWith('..') || path.isAbsolute(path.relative(tasks, real)) || !/^pwa-smoke-/.test(rel[0] || '') || rel.length < 2) {
      usage('--historical-h2-cert must resolve inside <repo>/.tasks/pwa-smoke-*/');
    }
    const extra = process.env.NODE_EXTRA_CA_CERTS;
    if (!extra || path.resolve(extra).toLowerCase() !== real.toLowerCase()) usage('NODE_EXTRA_CA_CERTS must be set (process-only) to the SAME cert path as --historical-h2-cert');
    let spki; try { spki = createHash('sha256').update(new X509Certificate(certPem).publicKey.export({ format: 'der', type: 'spki' })).digest('base64'); } catch (e) { usage(`cannot read cert: ${e.message}`); }
    o.h2 = { certPath: real, spkiSha256Base64: spki };
  }
  if (o.h2cert ? (u.protocol !== 'https:' || u.hostname !== '127.0.0.1' || !/^\d+$/.test(u.port || '') || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash || u.username || u.password)
    : (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !/^\d+$/.test(u.port || '') || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash || u.username || u.password)) {
    usage(`--origin must be exactly ${o.h2cert ? 'https' : 'http'}://127.0.0.1:<port> (loopback only)`);
  }
  o.origin = u.origin;
  if (path.basename(o.exe).toLowerCase() !== 'chrome.exe') usage('--browser-exe must point at chrome.exe');
  if (!fs.existsSync(o.exe)) usage(`browser exe not found: ${o.exe}`);
  return o;
}
const opts = parseArgs(process.argv.slice(2));
const { origin, base } = opts;
// Classic: 75 s work + 15 s cleanup. --identity-migration: 120 s work + 20 s cleanup (opt-in mode only).
const migration = opts.identity || opts.historical; // both multi-stage identity-transition modes share one flow (runIdentity)
const MAIN_MS = migration ? 120000 : 75000, CLEAN_MS = migration ? 20000 : 15000, HARD_MS = MAIN_MS + CLEAN_MS;

// ---- state / result ---------------------------------------------------------------------------------------------------
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
const RUN_DIR = path.join(REPO, '.tasks', `pwa-desktop-${stamp}-${randomBytes(4).toString('hex')}`);
const PROFILE = path.join(RUN_DIR, 'profile');
const RESULT_FILE = path.join(RUN_DIR, 'result.json');
fs.mkdirSync(path.dirname(RUN_DIR), { recursive: true });
fs.mkdirSync(RUN_DIR); // non-recursive: refuses to reuse an existing directory
fs.mkdirSync(PROFILE);

const result = {
  schema: 1, tool: 'pwa-desktop-smoke', status: 'FAIL', startedAt: new Date(T0).toISOString(), durationMs: null,
  args: { browserExe: opts.exe, origin, base, baseKey: opts.baseKey, mode: opts.historical ? 'historical-migration' : opts.identity ? 'identity-migration' : 'classic',
    ...(opts.h2 ? { historicalH2: { certPath: opts.h2.certPath, spkiSha256Base64: opts.h2.spkiSha256Base64 } } : {}),
    ...(opts.traceWorker ? { traceHistoricalWorker: true } : {}) },
  source: null, browser: { exe: opts.exe, version: null, product: null, userAgent: null, launches: [] },
  profileDir: PROFILE, resultFile: RESULT_FILE, fixture: null, protocol: null, manifest: null, installability: null,
  install: null, window: {}, app: {}, coldOffline: {}, checks: [], errors: [], pageIssues: [], navEvidence: [], cleanup: {},
  limitations: [
    'Real Windows Chrome PWA install writes OS shortcuts (Start menu/desktop) for the isolated profile; uninstall is expected to remove them. If cleanup.uninstall is not ok, remove the shortcut manually.',
    'No real hardware touch, DPI, thermal, or public-CDN update behaviour is covered; fixture A is a synthetic local build served from loopback.',
    'PWA.* CDP methods are experimental; an unsupported method yields BLOCKED, not PASS.',
    'PWA commands use Chrome\'s inherited local debugging pipe. The loopback port only supplies protocol metadata. No normal-profile settings or user install dialog are exercised.',
    'Network.responseReceived fromServiceWorker evidence depends on browser-level auto-attach pausing the launched app before navigation; navEvidence.kind says what was actually observed.',
    'Browser shutdown is staged and recorded per close (closes[]): Browser.close with the pipe open (cleanClose), then, only if still running, release of our pipe handles (Chrome\'s own disconnect shutdown; closePath browser-close+transport-release), then a forced kill. normalShutdown accepts the first two only with exit code 0; a kill never counts.',
  ],
  closes: [],
};
if (opts.h2) result.limitations.push('HTTP/2 diagnostic: https loopback with an ephemeral self-signed cert; Chrome (owned, fresh profile) uses --ignore-certificate-errors-spki-list scoped to SPKI ' + opts.h2.spkiSha256Base64 +
  ' only; Node control fetches trust it via process-only NODE_EXTRA_CA_CERTS. No system/normal-profile trust changed. Transport is a hypothesis test, not proof of the HTTP/1 stall cause; OS shortcuts/install-origin semantics for an https self-signed origin may differ from production.');
if (opts.traceWorker) result.limitations.push('--trace-historical-worker: CDP observer attached to the old A worker during the initial tab readiness wait only. DevTools attachment and Network observation may affect worker lifecycle/timing; those effects are not measured here. Requests before attach+Network.enable may not be observed. A different outcome while tracing is an observer-effect lead, not a causal baseline diagnosis.');
const checks = result.checks;
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) }); if (!ok) log(`CHECK FAILED: ${name}`); return !!ok; };
const trunc = (s, n = 300) => String(s).length > n ? String(s).slice(0, n) + '...' : String(s);
const errText = e => trunc((e && e.stack && e.cdp ? e.message : e && e.message) || e);
const recordError = (phase, e) => result.errors.push({ phase, message: errText(e), ...(e && e.cdp ? { cdp: { code: e.cdp.code, message: trunc(e.cdp.message), data: e.cdp.data === undefined ? undefined : trunc(JSON.stringify(e.cdp.data)) } } : {}) });
class Blocked extends Error {}

let phase = 'init';
const st = { installed: false, uninstalled: false, manifestId: null, fixtureShutdown: false, closing: false,
  ids: new Map() /* identity mode: every identity an install was ATTEMPTED for, recorded BEFORE the call: id -> {id, role, name, gone} */ };
const browsers = [];

// ---- deadline helpers -------------------------------------------------------------------------------------------------
let deadline = T0 + MAIN_MS;
const left = () => deadline - Date.now();
const cap = ms => { const l = left(); if (l <= 0) throw new Error('deadline exceeded'); return Math.min(ms, l); };
const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
async function waitFor(label, fn, ms = 10000, step = 200) {
  const end = Date.now() + cap(ms); let last;
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    if (Date.now() >= end) throw new Error(`timeout: ${label}${last ? ` (${trunc(last.message || last, 200)})` : ''}`);
    await sleep(step);
  }
}

// ---- minimal raw CDP client -------------------------------------------------------------------------------------------
class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Set(); this.closed = false;
    ws.addEventListener('message', ev => this.onMessage(ev.data));
    // On the pipe transport 'close' = the BROWSER ended its write end (EOF to us); recorded as close evidence.
    ws.addEventListener('close', () => this.dead('transport ended by browser'));
    ws.addEventListener('error', () => this.dead('transport error'));
  }
  static fromPipe(child) {
    // Chromium permits local-only PWA operations on its inherited pipe, not a remote WebSocket client.
    // Port 0 remains available solely to read this build's /json/protocol schema.
    const handlers = new Map(), decoder = new TextDecoder();
    let buffered = '';
    const emit = (name, ev) => { for (const fn of handlers.get(name) || []) fn(ev); };
    const transport = {
      addEventListener(name, fn) { if (!handlers.has(name)) handlers.set(name, new Set()); handlers.get(name).add(fn); },
      send(data) { child.stdio[3].write(data + '\0', error => { if (error) emit('error', error); }); },
      // Release = close BOTH parent handles now. stream.end() on a Windows libuv pipe only flushes/shuts down and may leave the
      // handle open, so Chrome's blocking pipe read is not guaranteed to see EOF; destroy() closes the handle (child read -> broken pipe).
      close() { try { child.stdio[3].destroy(); } catch { /* ignore */ } try { child.stdio[4].destroy(); } catch { /* ignore */ } },
    };
    child.stdio[4].on('data', chunk => {
      buffered += decoder.decode(chunk, { stream: true });
      let end;
      while ((end = buffered.indexOf('\0')) >= 0) {
        const message = buffered.slice(0, end); buffered = buffered.slice(end + 1);
        if (message) emit('message', { data: message });
      }
    });
    child.stdio[4].on('end', () => emit('close'));
    child.stdio[4].on('error', error => emit('error', error));
    child.stdio[3].on('error', error => emit('error', error));
    return new Cdp(transport);
  }
  onMessage(raw) {
    let m; try { m = JSON.parse(typeof raw === 'string' ? raw : String(raw)); } catch { return; }
    if (m.id !== undefined) {
      const p = this.pending.get(m.id); if (!p) return;
      this.pending.delete(m.id); clearTimeout(p.t);
      if (m.error) { const e = new Error(`${p.method}: ${m.error.code} ${m.error.message}`); e.cdp = m.error; p.reject(e); } else p.resolve(m.result || {});
    } else if (m.method) {
      for (const h of this.handlers) { try { h(m); } catch (e) { recordError('cdp-handler', e); } }
    }
  }
  dead(why) {
    if (this.closed) return;
    this.closed = true; this.deadAt = Date.now(); this.deadWhy = why;
    for (const [id, p] of this.pending) { clearTimeout(p.t); p.reject(new Error(`${p.method}: ${why}`)); this.pending.delete(id); }
  }
  send(method, params = {}, sessionId, ms = 8000) {
    if (this.closed) return Promise.reject(new Error(`cdp closed before ${method}`));
    return new Promise((resolve, reject) => {
      const id = ++this.id, msg = { id, method, params };
      if (sessionId) msg.sessionId = sessionId;
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`cdp timeout: ${method}`)); }, cap(ms));
      this.pending.set(id, { resolve, reject, t, method });
      try { this.ws.send(JSON.stringify(msg)); } catch (e) { clearTimeout(t); this.pending.delete(id); reject(e); }
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } this.dead('closed by client'); }
}

// ---- browser lifecycle ------------------------------------------------------------------------------------------------
const AP = path.join(PROFILE, 'DevToolsActivePort');
const unlinkAP = () => { try { fs.unlinkSync(AP); } catch (e) { if (e.code !== 'ENOENT') recordError('unlink-devtools-port', e); } };

async function startBrowser(label) {
  // A previous owned browser may still be finishing its shutdown (Chrome flushes the profile/OS app registration after its pipe closes).
  // Wait for it within a bounded budget, escalate once on our own child only, and only then refuse. Never launch onto a live profile.
  for (const prev of browsers) {
    if (refreshExit(prev)) continue;
    const waited = await waitExit(prev, Math.max(0, Math.min(PRIOR_EXIT_WAIT_MS, left() - 3000)));
    if (!waited) { await escalateExit(prev, prev.closeInfo || {}); }
    if (!refreshExit(prev)) throw new Error(`refusing to reuse a profile while owned browser ${prev.label} (pid ${prev.pid}) is still running after bounded wait + escalation`);
  }
  // Diagnostic only (read-only OS query): after a forced kill, record which processes still reference this profile before relaunching on it.
  let priorKillSnapshot;
  if (browsers.some(p => p.closeInfo && p.closeInfo.forcedKill)) priorKillSnapshot = await osProcessSnapshot(null, Math.min(OS_SNAPSHOT_MS, Math.max(1000, left() - 8000)));
  unlinkAP(); // exact file only, so a stale endpoint from the previous launch can never be reused
  const spawnedAt = Date.now();
  // PWA commands use the inherited local pipe. The loopback endpoint is only for schema discovery.
  const args = [`--user-data-dir=${PROFILE}`, '--remote-debugging-port=0', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check'];
  // Opt-in HTTP/2 diagnostic only: trust exactly this fixture cert's public key, for this owned Chrome (never the general ignore-certificate-errors).
  if (opts.h2) args.push(`--ignore-certificate-errors-spki-list=${opts.h2.spkiSha256Base64}`);
  args.push('about:blank');
  const child = spawn(opts.exe, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const b = { label, child, pid: child.pid, exited: false, exitCode: null, cdp: null, spawnedAt, sessionByTarget: new Map(), sessionLabel: new Map(), autoAttach: false,
    tabSessions: new Map(), pageChildren: new Map(), tabAutoAttach: new Map() };
  // The real exit code/signal comes ONLY from the 'exit' event, kept separately: a pid probe may notice the exit first (exitVia),
  // and must not discard the code that proves a normal (code 0) shutdown.
  b.exitEventP = new Promise(res => child.once('exit', (code, signal) => { b.exitEvent = { code, signal, at: Date.now() }; res(b.exitEvent); }));
  b.exitP = new Promise(res => {
    b.resolveExit = res;
    // 'exit' = process ended; 'close' = process ended AND stdio streams closed. Listen to both, and refreshExit() also probes the pid,
    // so a delayed/missed event can never leave a dead process marked alive (or a hung one marked dead: the probe checks the real pid).
    child.once('exit', (code, sig) => markExit(b, code === null ? sig : code, 'exit-event'));
    child.once('close', (code, sig) => markExit(b, code === null ? sig : code, 'close-event'));
    child.once('error', e => { b.spawnError = e.message; markExit(b, null, 'spawn-error'); });
  });
  browsers.push(b);
  const launch = { label, pid: b.pid, spawnedAt: new Date(spawnedAt).toISOString(), transport: PWA_TRANSPORT, automationFlags: ['--remote-debugging-pipe'],
    ...(priorKillSnapshot ? { profileProcessesAfterPriorForcedKill: priorKillSnapshot } : {}) };
  result.browser.launches.push(launch); b.launch = launch;
  const endEp = Date.now() + cap(15000);
  let ep = null;
  while (!ep) {
    if (refreshExit(b)) throw new Error(`browser ${label} exited before exposing a debug endpoint (code ${b.exitCode}${b.spawnError ? ', ' + b.spawnError : ''})`);
    try {
      const s = fs.statSync(AP);
      if (s.mtimeMs >= spawnedAt - 2000) {
        const [port, wsPath] = fs.readFileSync(AP, 'utf8').split(/\r?\n/);
        if (/^\d+$/.test(port) && wsPath && wsPath.startsWith('/devtools/browser/')) ep = { port: Number(port), wsPath, mtimeMs: s.mtimeMs };
      }
    } catch { /* not yet */ }
    if (!ep) { if (Date.now() > endEp) throw new Error(`timeout waiting for fresh DevToolsActivePort (${label})`); await sleep(100); }
  }
  b.http = `http://127.0.0.1:${ep.port}`;
  launch.debugPort = ep.port;
  b.cdp = Cdp.fromPipe(child);
  b.cdp.handlers.add(m => onEvent(b, m));
  const v = await b.cdp.send('Browser.getVersion');
  launch.product = v.product; launch.userAgent = trunc(v.userAgent, 200);
  if (!result.browser.version) { result.browser.version = v.product; result.browser.product = v.product; result.browser.userAgent = v.userAgent; result.browser.protocolVersion = v.protocolVersion; }
  return b;
}

// Exit tracking. b.exited is only ever set by markExit(); refreshExit() is the single reader and re-checks the real process.
// Close stages (non-kill worst case ~2.5 + 8 (+<=1 snapshot overrun) + 8 s, vs the old 2.5 + 15 + 3 s; the kill path adds the same
// kill waits as before plus one <=5 s read-only snapshot; HARD_MS is unchanged): Browser.close reply -> stage 1 exit wait with the transport
// still OPEN (what Puppeteer/Playwright do) -> stage 2 exit wait after we RELEASE the transport (Chrome's own pipe-disconnect
// shutdown) -> forced kill. Each stage is recorded separately; a kill is never clean or normal.
const CLOSE_REPLY_MS = 2500;
const CLOSE_WAIT_MS = 8000;       // stage 1. Observed: clean exits finish in ~1 s; hung ones did not exit within 15 s.
const TRANSPORT_WAIT_MS = 8000;   // stage 2. Observed once (2026-12-05 restart-observe): exit only after the pipe was released.
const KILL_WAIT_MS = 3000, KILL_RESERVE_MS = 3500;
const EXIT_EVENT_WAIT_MS = 1500;  // after the pid is gone, how long to wait for the 'exit' event that carries the exit code
const HANG_SNAPSHOT_AFTER_MS = 3000, OS_SNAPSHOT_MS = 5000; // read-only process snapshot, only if still alive 3 s into stage 1
const PRIOR_EXIT_WAIT_MS = 10000; // restart/cleanup wait for a previous owned browser that is still shutting down
function markExit(b, code, via) {
  if (b.exited) return;
  b.exited = true; b.exitCode = code === undefined ? null : code; b.exitVia = via;
  if (b.resolveExit) b.resolveExit();
}
// pid probe: signal 0 throws ESRCH when the process is gone; EPERM still means alive. Safe from pid reuse because the child handle
// is held by this process until 'exit' is delivered, and we only ever probe pids we spawned.
const pidAlive = pid => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return !!e && e.code === 'EPERM'; } };
function refreshExit(b) {
  if (b.exited) return true;
  if (b.child.exitCode !== null) markExit(b, b.child.exitCode, 'child.exitCode');
  else if (b.child.signalCode !== null) markExit(b, b.child.signalCode, 'child.signalCode');
  else if (!pidAlive(b.pid)) markExit(b, null, 'pid-probe');
  return b.exited;
}
async function waitExit(b, ms) {
  const end = Date.now() + Math.max(0, ms);
  while (!refreshExit(b)) {
    if (Date.now() >= end) return false;
    await Promise.race([b.exitP, sleep(Math.min(150, Math.max(10, end - Date.now())))]);
  }
  return true;
}
const stageMs = (want, share) => Math.max(500, Math.min(want, Math.floor((left() - KILL_RESERVE_MS) / share)));

// Read-only Windows process snapshot (diagnostic evidence only; never used to kill or to decide success). Lists chrome.exe processes
// that descend from rootPid (orphans keep their dead parent's id) or whose command line references THIS run's profile.
function osProcessSnapshot(rootPid, ms) {
  const t0 = Date.now();
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress";
  return new Promise(resolve => {
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: Math.max(1000, ms), maxBuffer: 16 << 20 }, (err, stdout) => {
        if (err) return resolve({ ok: false, ms: Date.now() - t0, error: trunc(err.message, 160) });
        let list; try { list = stdout.trim() ? [].concat(JSON.parse(stdout)) : []; } catch (e) { return resolve({ ok: false, ms: Date.now() - t0, error: `parse: ${trunc(e.message, 80)}` }); }
        const needle = PROFILE.toLowerCase(), own = new Set(rootPid ? [rootPid] : []);
        for (let grew = true; grew;) { grew = false; for (const p of list) if (p && own.has(p.ParentProcessId) && !own.has(p.ProcessId)) { own.add(p.ProcessId); grew = true; } }
        const refs = p => typeof p.CommandLine === 'string' && p.CommandLine.toLowerCase().replace(/"/g, '').includes(needle);
        const hits = list.filter(p => p && (own.has(p.ProcessId) || refs(p)));
        resolve({ ok: true, ms: Date.now() - t0, rootPid: rootPid || null, rootAlive: rootPid ? hits.some(p => p.ProcessId === rootPid) : null, count: hits.length,
          processes: hits.slice(0, 40).map(p => {
            const cl = String(p.CommandLine || ''), ty = /--type=([^\s"]+)/.exec(cl), sub = /--utility-sub-type=([^\s"]+)/.exec(cl);
            return { pid: p.ProcessId, ppid: p.ParentProcessId, type: ty ? ty[1] : (p.ProcessId === rootPid ? 'browser' : 'no --type'), ...(sub ? { utilitySubType: sub[1] } : {}), descendant: own.has(p.ProcessId), referencesProfile: refs(p) };
          }) });
      });
    } catch (e) { resolve({ ok: false, ms: Date.now() - t0, error: trunc(e.message, 160) }); }
  });
}

// Release OUR transport handles (Chrome treats pipe disconnect as a close request). Records that it happened and when.
function releaseTransport(b, out, rel) {
  if (!b.cdp) return;
  const browserEnded = b.cdp.closed && b.cdp.deadWhy === 'transport ended by browser';
  try { b.cdp.close(); } catch { /* ignore */ }
  out.transportRelease = out.transportRelease || { atMs: rel(), method: 'destroyed both parent pipe handles', browserHadAlreadyEndedPipe: browserEnded };
  out.escalation.push('transport-release');
}
// Forced termination of OUR OWN child only: child.kill() -> taskkill /T /F on the exact pid we spawned. Always marks forcedKill.
async function forceKill(b, out) {
  out.forcedKill = true;
  try { b.child.kill(); out.escalation.push('child.kill'); } catch (e) { out.escalation.push(`child.kill failed: ${trunc(e.message, 80)}`); }
  if (await waitExit(b, Math.min(KILL_WAIT_MS, Math.max(500, left())))) return true;
  try { execFileSync('taskkill', ['/PID', String(b.pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' }); out.escalation.push('taskkill /T /F'); }
  catch (e) { out.escalation.push(`taskkill failed: ${trunc(e.message, 80)}`); }
  return waitExit(b, Math.min(KILL_WAIT_MS, Math.max(500, left())));
}
// Used by startBrowser for a previous owned browser that is still running: transport release -> bounded wait -> forced kill.
async function escalateExit(b, out) {
  out.escalation = out.escalation || [];
  if (refreshExit(b)) return true;
  if (b.cdp && !b.cdp.closed) { releaseTransport(b, out, () => null); if (await waitExit(b, Math.min(TRANSPORT_WAIT_MS, Math.max(500, left() - KILL_RESERVE_MS)))) return true; }
  return forceKill(b, out);
}

// Staged, truthfully recorded close. Fields:
//   browserCloseOutcome: acknowledged | transport-ended-by-browser-before-reply | no-reply-timeout | error:... | not-sent:...
//   exitedWithTransportOpen / transportRelease / exitedAfterTransportRelease / forcedKill: which stage the exit followed
//   exitCode/exitSignal: from the 'exit' event only; normalExitCode = code 0, no signal
//   closePath: browser-close | browser-close+transport-release | forced-kill | not-exited | already-exited-before-close
//   cleanClose: exit with the transport still open after Browser.close, code 0 (strict: Browser.close alone)
//   normalShutdown: cleanClose OR exit code 0 after Browser.close + transport release (Chrome's own disconnect shutdown); never a kill
//   diagnostics: events received after the close request, whether/when the browser ended the pipe, process snapshots.
async function closeBrowser(b) {
  const t0 = Date.now(), rel = () => Date.now() - t0;
  const out = { label: b.label, pid: b.pid, closePath: null, cleanClose: false, normalShutdown: false, forcedKill: false,
    browserCloseOutcome: null, browserCloseAcknowledged: false, exitedWithTransportOpen: false, transportRelease: null, exitedAfterTransportRelease: false,
    exited: refreshExit(b), exitCode: null, exitSignal: null, normalExitCode: false, exitVia: null, escalation: [], timingsMs: {} };
  if (out.exited) out.closePath = 'already-exited-before-close'; // e.g. a crash: never counted as clean or normal
  else {
    st.closing = true;
    const events = [];
    const tap = m => { if (m.method && events.length < 40) events.push({ t: rel(), method: m.method, ...(m.sessionId ? { session: true } : {}) }); };
    if (b.cdp) b.cdp.handlers.add(tap);
    let sent = false;
    if (!b.cdp || b.cdp.closed) out.browserCloseOutcome = 'not-sent: transport already closed';
    else {
      try { await b.cdp.send('Browser.close', {}, undefined, CLOSE_REPLY_MS); sent = true; out.browserCloseAcknowledged = true; out.browserCloseOutcome = 'acknowledged'; }
      catch (e) {
        const msg = errText(e);
        sent = !e.cdp && !/cdp closed before|deadline exceeded|transport error/.test(msg); // rejected commands and transport errors cannot establish a shutdown request
        out.browserCloseOutcome = /transport ended by browser/.test(msg) ? 'transport-ended-by-browser-before-reply' : /cdp timeout/.test(msg) ? 'no-reply-timeout' : `${sent ? 'error' : 'not-sent'}: ${trunc(msg, 120)}`;
      }
    }
    out.browserCloseReply = out.browserCloseAcknowledged; // legacy field name
    out.timingsMs.closeReply = rel();

    // Stage 1: transport still open. If still alive after HANG_SNAPSHOT_AFTER_MS, take a read-only OS snapshot (no CDP writes:
    // a write could itself wake a blocked pipe reader and confound which action allowed the exit).
    let snapP = null;
    const snapTimer = setTimeout(() => { if (!refreshExit(b)) { out.timingsMs.hangSnapshotStart = rel(); snapP = osProcessSnapshot(b.pid, OS_SNAPSHOT_MS); } }, HANG_SNAPSHOT_AFTER_MS);
    out.exitedWithTransportOpen = await waitExit(b, stageMs(CLOSE_WAIT_MS, 2));
    clearTimeout(snapTimer);
    if (snapP) { out.hangSnapshot = await snapP; if (!out.exitedWithTransportOpen && refreshExit(b)) out.exitedWithTransportOpen = true; } // transport was still open
    out.timingsMs.stage1End = rel();

    // Stage 2: release the transport, then wait again.
    if (!out.exitedWithTransportOpen) {
      releaseTransport(b, out, rel);
      out.exitedAfterTransportRelease = await waitExit(b, stageMs(TRANSPORT_WAIT_MS, 1));
      out.timingsMs.stage2End = rel();
      if (!out.exitedAfterTransportRelease) {
        await forceKill(b, out);
        out.timingsMs.killEnd = rel();
        out.afterKillSnapshot = await osProcessSnapshot(b.pid, Math.min(OS_SNAPSHOT_MS, Math.max(1000, left()))); // orphans left by the kill?
      }
    }
    if (b.cdp) b.cdp.handlers.delete(tap);
    out.eventsAfterCloseRequest = events;
    out.pipeEndedByBrowserAtMs = b.cdp && b.cdp.deadWhy === 'transport ended by browser' ? b.cdp.deadAt - t0 : null;
    out.closePath = !refreshExit(b) ? 'not-exited' : out.forcedKill ? 'forced-kill' : out.exitedWithTransportOpen ? 'browser-close' : 'browser-close+transport-release';
    out.browserCloseSent = sent;
  }
  if (b.cdp && !b.cdp.closed) b.cdp.close(); // after exit: just frees our handles
  if (refreshExit(b) && !b.exitEvent) await Promise.race([b.exitEventP, sleep(EXIT_EVENT_WAIT_MS)]);
  out.exited = b.exited; out.exitVia = b.exitVia; out.timingsMs.exitObserved = b.exited ? rel() : null;
  if (b.exitEvent) { out.exitCode = b.exitEvent.code; out.exitSignal = b.exitEvent.signal; out.exitEventAtMs = b.exitEvent.at - t0; }
  out.normalExitCode = out.exitCode === 0 && !out.exitSignal;
  const viaClose = !!out.browserCloseSent && out.exited && !out.forcedKill && out.normalExitCode;
  out.cleanClose = viaClose && out.closePath === 'browser-close';
  out.normalShutdown = viaClose && (out.closePath === 'browser-close' || out.closePath === 'browser-close+transport-release');
  if (b.exited) unlinkAP();
  st.closing = false;
  b.closeInfo = out;
  (result.closes || (result.closes = [])).push({ label: out.label, pid: out.pid, closePath: out.closePath, browserCloseOutcome: out.browserCloseOutcome, exitCode: out.exitCode,
    exitSignal: out.exitSignal, forcedKill: out.forcedKill, cleanClose: out.cleanClose, normalShutdown: out.normalShutdown, transportReleaseAtMs: out.transportRelease ? out.transportRelease.atMs : null,
    pipeEndedByBrowserAtMs: out.pipeEndedByBrowserAtMs === undefined ? null : out.pipeEndedByBrowserAtMs, exitObservedMs: out.timingsMs.exitObserved });
  return out;
}

// ---- events / sessions ------------------------------------------------------------------------------------------------
const ignoreNoise = t => /controllerchange/i.test(t);
function issue(b, sid, kind, text) {
  if (st.closing || ignoreNoise(text) || result.pageIssues.length >= 40) return;
  result.pageIssues.push({ browser: b.label, session: b.sessionLabel.get(sid) || (sid ? 'unlabeled' : 'browser'), kind, text: trunc(text, 300) });
}
function onEvent(b, m) {
  const p = m.params || {}, sid = m.sessionId;
  if (sid && b.traceSessions && b.traceSessions.has(sid)) return; // opt-in worker-trace sessions: seen only by the trace handler (never pageIssues/navEvidence)
  switch (m.method) {
    case 'Target.attachedToTarget': {
      // `sid` (m.sessionId) is the PARENT session that auto-attached this target (undefined at browser level).
      const tid = p.targetInfo && p.targetInfo.targetId, type = p.targetInfo && p.targetInfo.type;
      if (b.sessionByTarget.has(tid) && b.sessionByTarget.get(tid) !== p.sessionId) { recordError('duplicate-attach', new Error(`target ${tid} (${type}) attached twice`)); }
      b.sessionByTarget.set(tid, p.sessionId); b.sessionLabel.set(p.sessionId, `auto:${type}`);
      if (type === 'tab') {
        // A tab is NOT a Runtime page: never Runtime.enable it or enable other page domains on it; its page child is what we drive.
        // The ONLY Runtime call a tab session gets is runIfWaitingForDebugger, to resume the pause our own browser-level attach caused.
        b.tabSessions.set(p.sessionId, tid);
        // The browser-level attach PAUSES new tabs (waitForDebuggerOnStart). Hold the tab until its page-child auto-attach is
        // armed (paused), then resume it; otherwise PWA.launch can navigate before the child is ours and Network.enable is late.
        (b.tabWaiting || (b.tabWaiting = new Map())).set(p.sessionId, !!p.waitingForDebugger);
        const armed = ensureTabAutoAttach(b, p.sessionId);
        armed.then(() => (p.waitingForDebugger ? b.cdp.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId, 4000) : undefined))
          .catch(e => recordError('tab-auto-attach', e));
      } else if (type === 'page') {
        // Send Network.enable first, before the parent tab resume. An existing page child may not itself be paused.
        // Chromium enables browser-side capture before forwarding this command to the renderer; do not gate tab resume on its reply.
        const child = { sid: p.sessionId, targetId: tid, parentSid: sid || null, waitingForDebugger: !!p.waitingForDebugger };
        const enabled = ['Network', 'Runtime', 'Log', 'Page'].map(d => b.cdp.send(`${d}.enable`, {}, p.sessionId, 5000));
        // A renderer acknowledgement may require resuming the paused page. Send resume after Network on the pipe,
        // without waiting for any enable reply; readiness still requires every command to complete successfully.
        if (p.waitingForDebugger) enabled.push(b.cdp.send('Runtime.runIfWaitingForDebugger', {}, p.sessionId, 4000));
        child.ready = Promise.all(enabled);
        child.ready.catch(e => recordError('page-child-ready', e));
        b.pageChildren.set(sid || p.sessionId, child);
      }
      break;
    }
    case 'Runtime.exceptionThrown': issue(b, sid, 'exception', (p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || 'exception'); break;
    case 'Runtime.consoleAPICalled':
      if (p.type === 'error' || p.type === 'assert') issue(b, sid, 'console.' + p.type, (p.args || []).map(a => a.value !== undefined ? a.value : a.description || a.type).join(' '));
      break;
    case 'Log.entryAdded': if (p.entry && p.entry.level === 'error') issue(b, sid, 'log.error', `${p.entry.source}: ${p.entry.text} ${p.entry.url || ''}`); break;
    case 'Network.loadingFailed': if (!p.canceled) issue(b, sid, 'network.failed', `${p.type} ${p.errorText}`); break;
    case 'Network.responseReceived':
      if (p.type === 'Document' && result.navEvidence.length < 40) {
        const r = p.response || {};
        result.navEvidence.push({ browser: b.label, sessionId: sid, session: b.sessionLabel.get(sid) || 'unlabeled', url: r.url, status: r.status, fromServiceWorker: !!r.fromServiceWorker, fromDiskCache: !!r.fromDiskCache, serviceWorkerResponseSource: r.serviceWorkerResponseSource, cacheStorageCacheName: r.cacheStorageCacheName, protocol: r.protocol });
      }
      break;
    case 'Inspector.targetCrashed': case 'Target.targetCrashed': issue(b, sid, 'crash', 'target crashed'); break;
    default:
  }
}
async function enableDomains(b, sid) {
  for (const d of ['Runtime', 'Log', 'Network', 'Page']) await b.cdp.send(`${d}.enable`, {}, sid, 5000);
}
async function openSession(b, targetId, label) {
  let sid = b.sessionByTarget.get(targetId);
  if (!sid) {
    sid = (await b.cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    b.sessionByTarget.set(targetId, sid); b.sessionLabel.set(sid, label);
    await enableDomains(b, sid);
  } else b.sessionLabel.set(sid, label);
  return sid;
}
// Once per tab session: ask it to auto-attach its page child, paused until our handler has enabled the domains.
function ensureTabAutoAttach(b, tabSid) {
  if (!b.tabAutoAttach.has(tabSid)) {
    b.tabAutoAttach.set(tabSid, b.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }, { exclude: true }] }, tabSid, 5000));
  }
  return b.tabAutoAttach.get(tabSid);
}
// PWA.launch returns a TAB target id (Puppeteer Browser.ts). Resolve it to the page child session that actually runs the app.
// Returns { sid (page child session: use for probes AND nav evidence), pageTargetId, tabTargetId, tabSid, targetType }.
async function openAppPage(b, targetId, label) {
  const info = (await b.cdp.send('Target.getTargetInfo', { targetId }, undefined, 5000)).targetInfo || {};
  if (info.type === 'page') return { sid: await openSession(b, targetId, label), pageTargetId: targetId, tabTargetId: null, tabSid: null, targetType: 'page' };
  if (info.type !== 'tab') throw new Error(`PWA.launch target ${targetId} has unexpected type ${info.type}`);
  // With browser-level auto-attach (cold launch) the tab event may be in flight: give it a moment before attaching by hand.
  if (b.autoAttach && !b.sessionByTarget.has(targetId)) { try { await waitFor('tab auto-attach event', () => b.sessionByTarget.has(targetId), 5000, 50); } catch { /* attach manually */ } }
  let tabSid = b.sessionByTarget.get(targetId);
  if (!tabSid) {
    tabSid = (await b.cdp.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    b.sessionByTarget.set(targetId, tabSid); b.tabSessions.set(tabSid, targetId);
  }
  b.sessionLabel.set(tabSid, `${label}:tab`);
  await ensureTabAutoAttach(b, tabSid);
  const child = await waitFor(`page child of tab ${targetId}`, () => b.pageChildren.get(tabSid), 15000, 100);
  await child.ready; // domains enabled, then resumed
  b.sessionLabel.set(child.sid, label);
  return { sid: child.sid, pageTargetId: child.targetId, tabTargetId: targetId, tabSid, targetType: 'tab', childWasWaiting: child.waitingForDebugger, tabWasWaiting: b.tabWaiting ? b.tabWaiting.get(tabSid) : undefined, tabAutoAttached: b.autoAttach };
}
async function evalIn(b, sid, expression, ms = 8000) {
  const r = await b.cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid, ms);
  if (r.exceptionDetails) throw new Error(`page eval failed: ${trunc(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text, 200)}`);
  return r.result.value;
}
const inPage = (fn, arg) => `(${fn.toString()})(${JSON.stringify(arg)})`;

// Runs inside the page: everything needed to judge "app booted, worker activated, cache complete, sentinel".
async function pageProbe(a) {
  const ga = window.__ga, pwa = ga && ga.pwa, g = ga && ga.game;
  const out = {
    href: location.href, hasGa: !!(ga && g && pwa), canvas: !!document.querySelector('canvas'),
    registered: !!(pwa && pwa.registered), controlled: !!navigator.serviceWorker.controller,
    standalone: matchMedia('(display-mode: standalone)').matches,
    displayModes: ['browser', 'minimal-ui', 'standalone', 'fullscreen', 'window-controls-overlay'].filter(m => matchMedia(`(display-mode: ${m})`).matches),
    chrome: { menubar: window.menubar.visible, toolbar: window.toolbar.visible, locationbar: window.locationbar.visible },
    marker: (document.querySelector('meta[name="ga-pwa-smoke"]') || {}).content || null,
    sentinel: localStorage.getItem(a.sentinelKey), reg: null, cache: null,
  };
  const r = await navigator.serviceWorker.getRegistration(a.scopeUrl);
  if (r) out.reg = { scope: r.scope, activeUrl: r.active && r.active.scriptURL, activeState: r.active && r.active.state, waiting: !!r.waiting, installingState: r.installing ? r.installing.state : null, waitingState: r.waiting ? r.waiting.state : null, controllerUrl: navigator.serviceWorker.controller && navigator.serviceWorker.controller.scriptURL };
  const names = await caches.keys();
  const pick = a.cacheName && names.includes(a.cacheName) ? a.cacheName : null;
  out.cache = { names, pick, count: null, hasShell: false, hasManifest: false, probeBody: null, mainJsBytes: null };
  if (pick) {
    const c = await caches.open(pick);
    const paths = (await c.keys()).map(x => new URL(x.url).pathname);
    out.cache.count = paths.length; out.cache.hasShell = paths.includes(a.shell); out.cache.hasManifest = paths.includes(a.manifest);
    if (a.deep) {
      const pr = await c.match(a.probeUrl); out.cache.probeBody = pr ? await pr.text() : null;
      const mj = a.mainJs && await c.match(a.mainJs); out.cache.mainJsBytes = mj ? (await mj.arrayBuffer()).byteLength : null;
      const nav = performance.getEntriesByType('navigation')[0];
      out.perfNav = nav ? { workerStart: nav.workerStart, type: nav.type, deliveryType: nav.deliveryType || null, responseStart: nav.responseStart, transferSize: nav.transferSize } : null;
    }
  }
  return out;
}

// ---- PWA protocol -----------------------------------------------------------------------------------------------------
let schema = null; // { cmds: {name: {params:[{name,type,optional,enum}], returns}}, types: {id: {type, enum}} }
function summarizeProtocol(json) {
  const dom = (json.domains || []).find(d => d.domain === 'PWA');
  if (!dom) return null;
  const cmds = {};
  for (const c of dom.commands || []) {
    cmds[c.name] = { experimental: !!c.experimental, params: (c.parameters || []).map(p => ({ name: p.name, type: p.type || p.$ref, optional: !!p.optional, enum: p.enum })), returns: (c.returns || []).map(p => ({ name: p.name, type: p.type || p.$ref })) };
  }
  const types = {};
  for (const t of dom.types || []) types[t.id] = { type: t.type, enum: t.enum };
  return { version: json.version, cmds, types };
}
function buildParams(method, desired) {
  const c = schema.cmds[method];
  if (!c) throw new Blocked(`PWA.${method} is not in this browser's protocol`);
  const out = {};
  for (const p of c.params) {
    if (p.name in desired) out[p.name] = desired[p.name];
    else if (!p.optional) throw new Blocked(`PWA.${method} requires unexpected parameter ${p.name} (${p.type})`);
  }
  return out;
}
async function pwa(b, method, desired, ms = 10000) {
  const params = buildParams(method, desired);
  try { return await b.cdp.send(`PWA.${method}`, params, undefined, ms); }
  catch (e) { if (e.cdp && e.cdp.code === -32601) throw new Blocked(`PWA.${method} unsupported over ${PWA_TRANSPORT}: ${e.message}`); throw e; }
}
// Observed Chrome158 response: exact error code AND exact owned manifest ID; generic protocol errors are never absence.
const isNoAppErrorFor = (e, id) => !(e instanceof Blocked) && e.cdp && e.cdp.code === -32602 &&
  e.cdp.message === 'Unknown web-app manifest id ' + id;
const isNoAppError = e => isNoAppErrorFor(e, st.manifestId);

// ---- helpers ----------------------------------------------------------------------------------------------------------
async function jfetch(pathname, init = {}, ms = 4000) {
  const res = await fetch(origin + pathname, { ...init, signal: AbortSignal.timeout(cap(ms)) });
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${pathname} -> ${res.status}`);
  return res.json();
}
async function originReachable() {
  try { await fetch(origin + CTRL + 'meta', { signal: AbortSignal.timeout(cap(1500)) }); return true; } catch { return false; }
}
function gitInfo() {
  const run = args => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', windowsHide: true, timeout: 4000 }).trim();
  try { return { head: run(['rev-parse', 'HEAD']), dirtyEntries: run(['status', '--porcelain']).split('\n').filter(Boolean).length }; }
  catch (e) { return { head: null, error: trunc(e.message, 120) }; }
}

// ---- --trace-historical-worker (opt-in observer; see header) -----------------------------------------------------------
const WT_MAX_EVENTS = 400, WT_MAX_REQ = 150, WT_MAX_ATTACH = 4, WT_MAX_SW = 60, WT_MAX_TARGETS = 40, WT_MAX_ERR = 30;
// Read-only literal read of the fixture A worker's GA_PRECACHE (never fetched from the server, never evaluated).
function readOldPrecache(buildDir, fxA) {
  const out = { source: 'GA_PRECACHE JSON literal read from fixture A ga-sw.js on disk (read-only; not fetched, not evaluated)', path: null, sha256: null, version: null, versionMatchesFixtureA: null, urls: null, error: null };
  try {
    const file = path.join(buildDir, base.replace(/^\/+|\/+$/g, ''), 'A', 'ga-sw.js');
    if (!file.startsWith(buildDir + path.sep)) throw new Error('worker path escapes buildDir');
    const fst = fs.lstatSync(file);
    if (!fst.isFile() || fst.size > (1 << 20)) throw new Error('not a regular file <= 1 MiB');
    const bytes = fs.readFileSync(file), text = bytes.toString('utf8');
    out.path = file; out.sha256 = createHash('sha256').update(bytes).digest('hex');
    const vm = /const GA_VERSION = '([^']*)';/.exec(text);
    out.version = vm ? vm[1] : null; out.versionMatchesFixtureA = !!vm && vm[1] === fxA.version;
    const m = /const GA_PRECACHE = (\[[\s\S]*?\]);/.exec(text);
    if (!m) throw new Error('GA_PRECACHE literal not found');
    const urls = JSON.parse(m[1]);
    if (!Array.isArray(urls) || !urls.every(u => typeof u === 'string')) throw new Error('GA_PRECACHE is not a string array');
    out.urls = urls;
  } catch (e) { out.error = errText(e); }
  return out;
}
// Starts browser-level discovery (service_worker only) and manually attaches the exact fixture worker script. Resolves after discovery is on.
async function startWorkerTrace(b, scriptUrl, precache) {
  const t0 = Date.now(), rel = () => Date.now() - t0;
  const tr = { scriptUrl, b, t0, rel, precache, stopped: false, discovery: null, attaching: new Set(), attachments: [], swSid: null, swDomain: null,
    swVersions: new Map(), swHistory: [], swRegistrations: [], swErrors: [], targets: [], events: [], eventsDropped: 0, errors: [], requests: new Map(), requestsDropped: 0 };
  b.traceSessions = new Map(); // sessionId -> worker targetId; onEvent ignores these sessions
  const ev = o => { if (tr.events.length < WT_MAX_EVENTS) tr.events.push({ t: rel(), ...o }); else tr.eventsDropped++; };
  tr.terr = (where, e) => { if (tr.errors.length < WT_MAX_ERR) tr.errors.push({ where, t: rel(), message: errText(e), ...(e && e.cdp ? { cdpCode: e.cdp.code } : {}) }); };
  const attach = async ti => {
    if (tr.stopped || tr.attaching.has(ti.targetId) || tr.attachments.length >= WT_MAX_ATTACH) return;
    tr.attaching.add(ti.targetId);
    const a = { targetId: ti.targetId, url: ti.url, requestedAt: rel(), sessionId: null, attachedAt: null, enabled: {}, error: null };
    tr.attachments.push(a);
    try {
      // Manual attach: no waitForDebuggerOnStart, so the worker is never paused; existing tab/page auto-attach state is untouched.
      const r = await b.cdp.send('Target.attachToTarget', { targetId: ti.targetId, flatten: true }, undefined, 5000);
      a.sessionId = r.sessionId; a.attachedAt = rel(); b.traceSessions.set(r.sessionId, ti.targetId);
      if (tr.stopped) {
        try { await b.cdp.send('Target.detachFromTarget', { sessionId: r.sessionId }, undefined, 3000); a.lateDetach = 'ok'; }
        catch (e) { a.lateDetach = errText(e); tr.terr('detach late worker attachment', e); }
        return;
      }
      await Promise.all(['Network', 'Runtime', 'Log'].map(d => b.cdp.send(`${d}.enable`, {}, r.sessionId, 5000)
        .then(() => { a.enabled[d] = rel(); }, e => { a.enabled[d] = `error: ${errText(e)}`; tr.terr(`${d}.enable(worker)`, e); })));
    } catch (e) { a.error = errText(e); tr.terr('Target.attachToTarget', e); }
  };
  const getReq = (id, firstSeenAs, url) => {
    let r = tr.requests.get(id);
    if (!r) {
      if (tr.requests.size >= WT_MAX_REQ) { tr.requestsDropped++; return null; }
      r = { requestId: id, url: url ? trunc(url, 200) : null, firstSeenAs, state: 'sent', sentAt: null, bytes: 0, encodedBytes: 0, dataEvents: 0 };
      tr.requests.set(id, r);
    }
    return r;
  };
  const hdr = (h, k) => { if (!h) return undefined; const key = Object.keys(h).find(x => x.toLowerCase() === k); return key === undefined ? undefined : trunc(h[key], 80); };
  tr.handler = m => {
    try {
      if (tr.stopped) return;
      const p = m.params || {}, sid = m.sessionId;
      if (!sid) {
        const ti = p.targetInfo || {};
        if ((m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') && ti.type === 'service_worker') {
          const match = ti.url === scriptUrl;
          if (tr.targets.length < WT_MAX_TARGETS) tr.targets.push({ t: rel(), event: m.method.slice(7), targetId: ti.targetId, url: trunc(ti.url, 200), attached: ti.attached, match });
          if (match) attach(ti);
        } else if (m.method === 'Target.targetDestroyed' && tr.attaching.has(p.targetId)) ev({ kind: 'worker-target-destroyed', targetId: p.targetId });
        else if (m.method === 'Target.attachedToTarget' && ti.type === 'service_worker' && tr.attaching.has(ti.targetId)) b.traceSessions.set(p.sessionId, ti.targetId);
        else if (m.method === 'Target.detachedFromTarget' && b.traceSessions.has(p.sessionId)) ev({ kind: 'worker-detached', targetId: b.traceSessions.get(p.sessionId) });
        else if (m.method === 'Target.targetCrashed' && tr.attaching.has(p.targetId)) ev({ kind: 'worker-crashed', status: p.status, errorCode: p.errorCode });
        return;
      }
      if (sid === tr.swSid) { // ServiceWorker domain on the legacy tab session (other tab events are handled normally by onEvent)
        if (m.method === 'ServiceWorker.workerVersionUpdated') {
          for (const v of p.versions || []) {
            if (v.scriptURL !== scriptUrl) continue;
            const s = { versionId: v.versionId, registrationId: v.registrationId, status: v.status, runningStatus: v.runningStatus, targetId: v.targetId || null, controlledClients: (v.controlledClients || []).length };
            const prev = tr.swVersions.get(v.versionId);
            if (!prev || prev.status !== s.status || prev.runningStatus !== s.runningStatus) {
              tr.swVersions.set(v.versionId, { ...s, t: rel() });
              if (tr.swHistory.length < WT_MAX_SW) tr.swHistory.push({ t: rel(), ...s });
            }
          }
        } else if (m.method === 'ServiceWorker.workerRegistrationUpdated') {
          for (const r of p.registrations || []) if (r.scopeURL === origin + base && tr.swRegistrations.length < WT_MAX_SW) tr.swRegistrations.push({ t: rel(), registrationId: r.registrationId, isDeleted: r.isDeleted });
        } else if (m.method === 'ServiceWorker.workerErrorReported') {
          const e = p.errorMessage || {};
          if (tr.swErrors.length < WT_MAX_SW) tr.swErrors.push({ t: rel(), message: trunc(e.errorMessage), versionId: e.versionId, sourceURL: trunc(e.sourceURL || '', 200), line: e.lineNumber, column: e.columnNumber });
        }
        return;
      }
      if (!b.traceSessions.has(sid)) return;
      switch (m.method) {
        case 'Network.requestWillBeSent': {
          const r = getReq(p.requestId, 'requestWillBeSent', p.request && p.request.url); if (!r) break;
          if (p.redirectResponse) r.redirects = (r.redirects || 0) + 1;
          r.url = trunc(p.request && p.request.url, 200); r.method = p.request && p.request.method; r.type = p.type; r.initiator = p.initiator && p.initiator.type; r.sentAt = rel();
          ev({ kind: 'request', url: r.url }); break;
        }
        case 'Network.requestServedFromCache': { const r = getReq(p.requestId, 'requestServedFromCache'); if (r) r.servedFromCache = true; break; }
        case 'Network.responseReceived': {
          const x = p.response || {}, r = getReq(p.requestId, 'responseReceived', x.url); if (!r) break;
          Object.assign(r, { state: 'headers', headersAt: rel(), status: x.status, protocol: x.protocol, mimeType: x.mimeType, fromDiskCache: !!x.fromDiskCache, fromServiceWorker: !!x.fromServiceWorker,
            fromPrefetchCache: !!x.fromPrefetchCache, connectionId: x.connectionId, connectionReused: x.connectionReused, encodedAtHeaders: x.encodedDataLength,
            headers: { contentLength: hdr(x.headers, 'content-length'), contentType: hdr(x.headers, 'content-type'), cacheControl: hdr(x.headers, 'cache-control'), contentEncoding: hdr(x.headers, 'content-encoding') } });
          ev({ kind: 'response', url: r.url, status: x.status, protocol: x.protocol }); break;
        }
        case 'Network.dataReceived': { const r = getReq(p.requestId, 'dataReceived'); if (r) { r.bytes += p.dataLength || 0; r.encodedBytes += p.encodedDataLength || 0; r.dataEvents++; r.lastDataAt = rel(); } break; }
        case 'Network.loadingFinished': { const r = getReq(p.requestId, 'loadingFinished'); if (r) { r.state = 'finished'; r.finishedAt = rel(); r.encodedDataLength = p.encodedDataLength; ev({ kind: 'finished', url: r.url, encoded: p.encodedDataLength }); } break; }
        case 'Network.loadingFailed': { const r = getReq(p.requestId, 'loadingFailed'); if (r) { Object.assign(r, { state: 'failed', failedAt: rel(), errorText: p.errorText, canceled: !!p.canceled, blockedReason: p.blockedReason }); ev({ kind: 'failed', url: r.url, errorText: p.errorText, canceled: !!p.canceled }); } break; }
        case 'Runtime.exceptionThrown': ev({ kind: 'exception', text: trunc((p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || 'exception') }); break;
        case 'Runtime.consoleAPICalled': ev({ kind: `console.${p.type}`, text: trunc((p.args || []).map(a => a.value !== undefined ? a.value : a.description || a.type).join(' ')) }); break;
        case 'Log.entryAdded': if (p.entry) ev({ kind: `log.${p.entry.level}`, source: p.entry.source, text: trunc(p.entry.text), url: p.entry.url ? trunc(p.entry.url, 200) : undefined }); break;
        case 'Inspector.detached': ev({ kind: 'inspector-detached', reason: p.reason }); break;
        case 'Inspector.targetCrashed': ev({ kind: 'worker-crashed' }); break;
        default:
      }
    } catch (e) { tr.terr('handler', e); } // never reaches result.errors
  };
  b.cdp.handlers.add(tr.handler);
  result.historicalWorkerTrace = { status: 'started', scriptUrl, browser: b.label, startedRunMs: t0 - T0 };
  try { await b.cdp.send('Target.setDiscoverTargets', { discover: true, filter: [{ type: 'service_worker' }, { exclude: true }] }, undefined, 5000); tr.discovery = { ok: true, filter: 'service_worker only', at: rel() }; }
  catch (e) { tr.discovery = { ok: false, error: errText(e) }; tr.terr('Target.setDiscoverTargets', e); }
  return tr;
}
async function traceSwDomain(tr, sid) {
  tr.swSid = sid;
  try { await tr.b.cdp.send('ServiceWorker.enable', {}, sid, 5000); tr.swDomain = { ok: true, session: 'legacy-tab', enabledAt: tr.rel() }; }
  catch (e) { tr.swDomain = { ok: false, error: errText(e) }; tr.terr('ServiceWorker.enable', e); }
}
function summarizeWorkerTrace(tr, reason, serverMetrics) {
  const now = tr.rel(), done = s => s === 'finished' || s === 'failed';
  const reqs = [...tr.requests.values()];
  const states = {}; for (const r of reqs) states[r.state] = (states[r.state] || 0) + 1;
  const pending = reqs.filter(r => !done(r.state)).map(r => ({ url: r.url, state: r.state, firstSeenAs: r.firstSeenAs, sentAt: r.sentAt, headersAt: r.headersAt, status: r.status, protocol: r.protocol,
    contentLength: r.headers && r.headers.contentLength, bytes: r.bytes, encodedBytes: r.encodedBytes, dataEvents: r.dataEvents, lastDataAt: r.lastDataAt, ageMs: r.sentAt === null ? null : now - r.sentAt }));
  let precache = { ...tr.precache, urls: undefined, count: tr.precache.urls ? tr.precache.urls.length : null };
  if (tr.precache.urls) {
    const byPath = new Map();
    for (const r of reqs) { try { const u = new URL(r.url); if (u.origin === origin) { if (!byPath.has(u.pathname)) byPath.set(u.pathname, []); byPath.get(u.pathname).push(r); } } catch { /* null/odd url */ } }
    const sm = serverMetrics && serverMetrics.byPath ? serverMetrics.byPath : null;
    const corr = tr.precache.urls.map((u, i) => { const rs = byPath.get(u) || [], last = rs[rs.length - 1];
      return { i, url: u, worker: last ? last.state : 'not-seen', ...(rs.length > 1 ? { workerCount: rs.length } : {}), ...(last && last.status !== undefined ? { status: last.status } : {}), ...(sm ? { serverCount: sm[u] || 0 } : {}) }; });
    const firstNot = pred => { const c = corr.find(pred); return c ? { i: c.i, url: c.url, worker: c.worker } : null; };
    precache = { ...precache, correlation: corr, firstNotFinished: firstNot(c => c.worker !== 'finished'), firstNotSeen: firstNot(c => c.worker === 'not-seen'),
      note: 'worker = last state seen on the attached worker session (not-seen may mean issued before Network.enable). serverCount = fixture server total for that path (page + worker combined).' };
  }
  const versions = [...tr.swVersions.values()].sort((a, c) => a.t - c.t);
  const firstNetworkEnable = tr.attachments.map(a => a.enabled.Network).find(x => typeof x === 'number');
  return {
    status: 'stopped', reason, scriptUrl: tr.scriptUrl, browser: tr.b.label, startedRunMs: tr.t0 - T0, summaryAtTraceMs: now, summaryAtRunMs: Date.now() - T0,
    discovery: tr.discovery, attachments: tr.attachments, workerNetworkEnabledAtTraceMs: firstNetworkEnable === undefined ? null : firstNetworkEnable,
    serviceWorkerDomain: tr.swDomain, lastServiceWorkerStatus: versions.length ? versions[versions.length - 1] : null, swHistory: tr.swHistory, swRegistrations: tr.swRegistrations, swErrors: tr.swErrors,
    targets: tr.targets, requestsTotal: reqs.length, requestsDropped: tr.requestsDropped, requestStates: states, pending,
    requests: reqs.slice(0, 60).map(r => ({ url: r.url, state: r.state, firstSeenAs: r.firstSeenAs, sentAt: r.sentAt, headersAt: r.headersAt, finishedAt: r.finishedAt, failedAt: r.failedAt, status: r.status, protocol: r.protocol,
      fromDiskCache: r.fromDiskCache, servedFromCache: r.servedFromCache, connectionId: r.connectionId, bytes: r.bytes, encodedDataLength: r.encodedDataLength, errorText: r.errorText })),
    precache, events: tr.events, eventsDropped: tr.eventsDropped, errors: tr.errors,
    notes: ['Observer only: no pause/resume, body reads, interception, cache-mode or worker-source changes.',
      'DevTools attachment and Network observation may affect worker lifecycle/timing; those effects are not measured here. Early requests before workerNetworkEnabledAtTraceMs may not be observed.',
      'Correlation is not causation; a different outcome while tracing is an observer-effect lead only.'],
  };
}
// Snapshot first, then detach/disable everything the trace turned on. Never throws; trace sessions stay ignored by onEvent afterwards.
async function stopWorkerTrace(tr, reason, serverMetrics) {
  if (!tr || tr.stopped) return null;
  let summary;
  try { summary = summarizeWorkerTrace(tr, reason, serverMetrics); } catch (e) { summary = { status: 'summary-failed', reason, error: errText(e) }; }
  tr.stopped = true;
  const b = tr.b, steps = [];
  try { b.cdp.handlers.delete(tr.handler); } catch { /* ignore */ }
  const step = async (label, fn) => { try { await fn(); steps.push(`${label}: ok`); } catch (e) { steps.push(`${label}: ${errText(e)}`); } };
  for (const sid of b.traceSessions.keys()) await step(`detach ${sid}`, () => b.cdp.send('Target.detachFromTarget', { sessionId: sid }, undefined, 3000));
  // Enable commands can have taken effect even if their replies timed out.
  if (tr.swDomain) await step('ServiceWorker.disable', () => b.cdp.send('ServiceWorker.disable', {}, tr.swSid, 3000));
  if (tr.discovery) await step('setDiscoverTargets(false)', () => b.cdp.send('Target.setDiscoverTargets', { discover: false }, undefined, 3000));
  summary.stop = { atRunMs: Date.now() - T0, steps };
  result.historicalWorkerTrace = summary;
  return summary;
}

// ---- main flow --------------------------------------------------------------------------------------------------------
async function run() {
  result.source = gitInfo();

  phase = 'fixture';
  const meta = await jfetch(CTRL + 'meta');
  const buildDir = path.resolve(String(meta.buildDir || ''));
  const tasksRoot = path.join(REPO, '.tasks') + path.sep;
  const buildOk = buildDir.startsWith(tasksRoot) && path.basename(buildDir).startsWith('pwa-smoke-') && meta.origin === origin;
  check('fixture meta is the expected local pwa-smoke fixture (origin matches, buildDir inside REPO/.tasks/pwa-smoke-*)', buildOk, { origin: meta.origin, buildDir });
  if (!buildOk) throw new Error('refusing to use (and later shut down) a server that is not the repo pwa-smoke fixture');
  if (meta.identityMigration) throw new Error('fixture server runs --identity-migration; use --identity-migration here or restart it without that flag');
  if (meta.historicalMigration) throw new Error('fixture server runs --historical-migration; use --historical-migration here or restart it without that flag');
  if (!check('fixture has a unique desktop test app name', /^TTDefense Test [0-9a-f]{10}$/.test(meta.installTestName || ''), meta.installTestName)) {
    throw new Error('start the fixture server with --desktop-smoke to avoid OS shortcut-name collisions');
  }
  result.installTestName = meta.installTestName;
  const sel = await jfetch(CTRL + 'select', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ base, version: 'A' }) });
  check('fixture base selected as version A', sel.ok && sel.selected && sel.selected[base] === 'A', sel.selected);
  const fx = meta.bases[base].A;
  const cacheName = fx.cacheName || (fx.cachePrefix ? fx.cachePrefix + fx.version : null);
  const shell = new URL(fx.shellUrl, origin).pathname, manifestPath = new URL(fx.manifestUrl, origin).pathname;
  const mainJs = fx.mainJsUrl ? new URL(fx.mainJsUrl, origin + base).pathname : null;
  result.fixture = { origin, buildDir, base, version: 'A', fixtureVersion: fx.version, cacheName, precacheCount: fx.precacheCount, shellUrl: fx.shellUrl, manifestUrl: fx.manifestUrl, mainJsUrl: fx.mainJsUrl, probeUrl: fx.probeUrl, synthetic: meta.synthetic };
  const probeArgs = deep => ({ sentinelKey: SENTINEL_KEY, scopeUrl: origin + base, cacheName, shell, manifest: manifestPath, mainJs, probeUrl: fx.probeUrl, deep });
  const probe = (b, sid, deep = false) => evalIn(b, sid, inPage(pageProbe, probeArgs(deep)));
  const ready = (s, deep) => !!(s && s.hasGa && s.canvas && s.registered && s.controlled && s.marker === 'A' && s.reg && s.reg.scope === origin + base && s.reg.activeState === 'activated' &&
    s.reg.activeUrl === origin + base + 'ga-sw.js' && s.cache && s.cache.pick && s.cache.count === fx.precacheCount && s.cache.hasShell && s.cache.hasManifest &&
    (!deep || (s.cache.probeBody === fx.probeBody && s.cache.mainJsBytes > 0)));
  const readyView = s => s && ({ href: s.href, hasGa: s.hasGa, canvas: s.canvas, controlled: s.controlled, reg: s.reg, cache: s.cache && { pick: s.cache.pick, count: s.cache.count, hasShell: s.cache.hasShell, hasManifest: s.cache.hasManifest, mainJsBytes: s.cache.mainJsBytes, probeBodyMatches: s.cache.probeBody === fx.probeBody } });

  phase = 'launch-1';
  const b1 = await startBrowser('install');
  result.browser.versionMatchesExpected158 = /^Chrome\/158\./.test(b1.launch.product || '');

  phase = 'protocol';
  const pj = await (await fetch(`${b1.http}/json/protocol`, { signal: AbortSignal.timeout(cap(6000)) })).json();
  schema = summarizeProtocol(pj);
  if (!schema) throw new Blocked('this browser has no PWA protocol domain');
  result.protocol = { source: `${b1.http}/json/protocol`, version: pj.version, commands: schema.cmds, types: schema.types, official: 'https://chromedevtools.github.io/devtools-protocol/tot/PWA/' };
  for (const need of ['install', 'launch', 'uninstall', 'getOsAppState']) {
    if (!check(`PWA.${need} present in this browser's protocol`, !!schema.cmds[need], schema.cmds[need])) throw new Blocked(`PWA.${need} missing`);
  }

  phase = 'open-page';
  const { targetId: tabId } = await b1.cdp.send('Target.createTarget', { url: origin + base });
  const tab = await openSession(b1, tabId, 'install-tab');
  const s1 = await waitFor('app boot + activated worker + full cache in install tab', async () => { const s = await probe(b1, tab); return ready(s) ? s : null; }, 25000, 300);
  check('install tab: __ga game/pwa + canvas, worker activated for scope, full precache present', true, readyView(s1));

  phase = 'manifest';
  let appManifest = null;
  try {
    appManifest = await b1.cdp.send('Page.getAppManifest', {}, tab, 8000);
    let parsed = null; try { parsed = appManifest.data ? JSON.parse(appManifest.data) : (appManifest.manifest || null); } catch { /* keep null */ }
    result.manifest = { url: appManifest.url, errors: appManifest.errors, parsed: parsed && { id: parsed.id, name: parsed.name, short_name: parsed.short_name, start_url: parsed.start_url, scope: parsed.scope, display: parsed.display, icons: (parsed.icons || []).length } };
    if (!parsed || parsed.name !== meta.installTestName || parsed.short_name !== meta.installTestName) throw new Error('manifest test name does not match fixture metadata');
    appManifest.parsedObj = parsed;
    check('Page.getAppManifest returned the fixture manifest with no manifest errors', appManifest.url === origin + fx.manifestUrl && !(appManifest.errors || []).length, result.manifest);
  } catch (e) { recordError('getAppManifest', e); check('Page.getAppManifest supported and succeeded', false, errText(e)); }
  try {
    const ie = await b1.cdp.send('Page.getInstallabilityErrors', {}, tab, 8000);
    result.installability = ie.installabilityErrors || [];
    check('Page.getInstallabilityErrors reports no errors', result.installability.length === 0, result.installability);
  } catch (e) { recordError('getInstallabilityErrors', e); check('Page.getInstallabilityErrors supported and succeeded', false, errText(e)); }
  if (!appManifest || appManifest.parsedObj?.name !== meta.installTestName) throw new Error('refusing installation without verified unique test manifest name');

  // Manifest id: a manifest `id` resolves against start_url's ORIGIN (so "./" is the origin root even under /TTDefense/). The
  // runtime Page.getAppId value is the only proof; computedId is informational and never substitutes for it.
  let computedId = null;
  try {
    const mf = (appManifest && appManifest.parsedObj) || {};
    const startUrl = new URL(mf.start_url || '.', appManifest ? appManifest.url : origin + base);
    const u = new URL(mf.id !== undefined ? mf.id : startUrl.href, startUrl.origin); u.hash = '';
    computedId = u.href;
  } catch (e) { recordError('compute-manifest-id', e); }
  let reportedId = null, recommendedId = null, getAppIdRaw = null;
  try { const r = await b1.cdp.send('Page.getAppId', {}, tab, 5000); getAppIdRaw = r; reportedId = r.appId || null; recommendedId = r.recommendedId || null; result.manifest = { ...(result.manifest || {}), getAppId: r }; } catch (e) { recordError('getAppId', e); }
  const expectedId = origin + base;
  let recommendedResolved = null; try { recommendedResolved = recommendedId ? new URL(recommendedId, origin).href : null; } catch { /* keep null */ }
  const manifestId = reportedId;
  result.install = { manifestId, manifestIdSource: 'Page.getAppId.appId (runtime)', expectedId, computedId, reportedId, recommendedId, recommendedResolved, mismatch: !!(computedId && reportedId && computedId !== reportedId) };
  // Regression guard: the app identity must be the base URL itself (not the origin root shared by sibling apps).
  const idOk = check('Page.getAppId.appId equals origin+base (identity is this app, not the origin root)', reportedId === expectedId, { appId: reportedId, expectedId });
  const recOk = check('Page.getAppId.recommendedId (when reported) resolves to origin+base', recommendedId === null || recommendedResolved === expectedId, { recommendedId, recommendedResolved, expectedId });
  if (!idOk || !recOk) throw new Error(`manifest id is wrong (appId=${reportedId}, recommendedId=${recommendedId}, expected ${expectedId}); refusing to install an app with the wrong identity`);
  st.manifestId = manifestId;

  phase = 'install';
  st.installed = true; // from here cleanup must try to uninstall
  try { await pwa(b1, 'install', { manifestId, installUrlOrBundleUrl: origin + base }, 15000); }
  catch (e) {
    // Blocked = definitive -32601 / missing method: the command never ran, so there is nothing to clean up. Anything else is uncertain.
    if (e instanceof Blocked) { st.installed = false; result.install.installNotRun = e.message; }
    throw e;
  }
  const os1 = await waitFor('PWA.getOsAppState succeeds after install', async () => pwa(b1, 'getOsAppState', { manifestId }, 4000), 10000, 400);
  result.install.osAppState = os1;
  check('PWA.install accepted and PWA.getOsAppState succeeds for the same manifestId', true, os1);

  const cs = schema.cmds.changeAppUserSettings;
  const dm = cs && cs.params.find(p => p.name === 'displayMode');
  const dmType = dm && schema.types[dm.type];
  if (dm && dmType && (dmType.enum || []).includes('standalone')) {
    try { await pwa(b1, 'changeAppUserSettings', { manifestId, displayMode: 'standalone' }, 6000); result.install.displayModeSet = 'standalone'; check('PWA.changeAppUserSettings displayMode=standalone accepted', true); }
    catch (e) { recordError('changeAppUserSettings', e); result.install.displayModeSet = 'failed'; check('PWA.changeAppUserSettings displayMode=standalone accepted', false, errText(e)); }
  } else { result.install.displayModeSet = 'unsupported-by-schema'; result.install.displayModeSchema = dm ? { param: dm, type: dmType } : null; }

  phase = 'launch-app';
  b1.cdp.send('Target.closeTarget', { targetId: tabId }, undefined, 4000).catch(e => recordError('close-install-tab', e));
  b1.sessionByTarget.delete(tabId);
  const l1 = await pwa(b1, 'launch', { manifestId }, 15000);
  check('PWA.launch returned a targetId', !!l1.targetId, l1);
  const app1 = await openAppPage(b1, l1.targetId, 'app-1');
  const appSid = app1.sid;
  result.app.firstTargets = { ...app1 };
  const a1 = await waitFor('app window boot + activated worker + full cache', async () => { const s = await probe(b1, appSid); return s && s.href === origin + base && ready(s) ? s : null; }, 25000, 300);
  check('app window URL is exactly the expected start URL', a1.href === origin + base, a1.href);
  check('app window matchMedia(display-mode: standalone) is true', a1.standalone, { standalone: a1.standalone, displayModes: a1.displayModes, chrome: a1.chrome });
  check('app window: game booted (__ga.game/pwa + canvas), worker activated, full cache', true, readyView(a1));
  const sentinel = `ga-pwa-desktop-${randomBytes(6).toString('hex')}`;
  await evalIn(b1, appSid, `localStorage.setItem(${JSON.stringify(SENTINEL_KEY)}, ${JSON.stringify(sentinel)}) , localStorage.getItem(${JSON.stringify(SENTINEL_KEY)})`);
  try { result.window.app1 = await b1.cdp.send('Browser.getWindowForTarget', { targetId: app1.pageTargetId }, undefined, 4000); } catch (e) { recordError('getWindowForTarget', e); }
  try {
    const am = await b1.cdp.send('Page.getAppManifest', {}, appSid, 6000);
    result.app.manifestInAppWindow = { url: am.url, errors: am.errors };
  } catch (e) { recordError('getAppManifest(app)', e); }
  result.app.first = { targetId: l1.targetId, href: a1.href, standalone: a1.standalone, sentinel, reg: a1.reg };

  phase = 'offline-prep';
  const auth = b1.pid;
  const sd = await fetch(origin + CTRL + 'shutdown', { method: 'POST', signal: AbortSignal.timeout(cap(3000)) });
  st.fixtureShutdown = sd.ok;
  check('fixture accepted POST shutdown (explicitly authorized)', sd.ok, sd.status);
  await waitFor('origin HTTP unavailable', async () => !(await originReachable()), 8000, 300);
  check('origin HTTP is unreachable from Node (fixture gone)', true);

  phase = 'close-1';
  const c1 = await closeBrowser(b1);
  if (!check(`first owned browser shut down normally after Browser.close (exit code 0, not killed; path: ${c1.closePath})`, c1.normalShutdown, c1)) throw new Error('cold launch requires the first browser to shut down normally');

  phase = 'launch-2';
  const b2 = await startBrowser('cold-offline');
  check('second launch has a distinct PID and fresh debug endpoint', b2.pid !== auth && b2.launch.debugPort !== undefined, { pid1: auth, pid2: b2.pid, port2: b2.launch.debugPort });
  check('two distinct owned browser PIDs', new Set([auth, b2.pid]).size === 2);
  // Browser level: attach TABS only (waitForDebuggerOnStart pauses each new tab). Each tab's handler auto-attaches its page child
  // paused first, then resumes the tab (Runtime.runIfWaitingForDebugger is the only Runtime call a tab gets); the page child
  // enables its domains and is resumed last, so the launch navigation response is observed.
  try { await b2.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'tab' }, { exclude: true }] }, undefined, 5000); b2.autoAttach = true; }
  catch (e) { recordError('setAutoAttach', e); }
  result.coldOffline.autoAttach = b2.autoAttach;
  const os2 = await pwa(b2, 'getOsAppState', { manifestId }, 6000);
  check('install persisted: PWA.getOsAppState succeeds after browser restart (server still down)', true, os2);

  phase = 'launch-app-offline';
  check('origin still unreachable before offline launch', !(await originReachable()));
  const l2 = await pwa(b2, 'launch', { manifestId }, 15000);
  check('PWA.launch (no server) returned a targetId', !!l2.targetId, l2);
  const app2Pages = await openAppPage(b2, l2.targetId, 'app-2');
  const app2 = app2Pages.sid;
  result.coldOffline.targets = { ...app2Pages };
  const a2 = await waitFor('offline app window boot + activated worker + full cache', async () => { const s = await probe(b2, app2, true); return s && s.href === origin + base && ready(s, true) ? s : null; }, 25000, 400);
  check('cold offline: URL exactly matches expected start URL', a2.href === origin + base, a2.href);
  check('cold offline: matchMedia(display-mode: standalone) is true', a2.standalone, { standalone: a2.standalone, displayModes: a2.displayModes, chrome: a2.chrome });
  check('cold offline: game booted, worker activated, full cache (probe asset + main JS bodies actually cached)', true, readyView(a2));
  check('cold offline: page controlled by the activated worker', a2.controlled && a2.reg.controllerUrl === a2.reg.activeUrl, a2.reg);
  check('cold offline: storage sentinel restored from the persistent profile', a2.sentinel === sentinel, { expected: sentinel, got: a2.sentinel });
  check('origin HTTP still unreachable after offline launch', !(await originReachable()));
  const nav = result.navEvidence.filter(n => n.browser === 'cold-offline' && n.sessionId === app2 && n.url === origin + base);
  // A service worker's persistent Cache Storage response may also carry fromDiskCache=true after a cold start.
  // Require the explicit worker/cache-storage provenance, not a contradictory assumption about that disk flag.
  const viaSw = nav.find(n => n.fromServiceWorker && n.status === 200 && n.serviceWorkerResponseSource === 'cache-storage');
  if (viaSw) { result.coldOffline.navEvidence = { kind: 'Network.responseReceived fromServiceWorker=true', entry: viaSw }; check('cold offline navigation response came fromServiceWorker (Network.responseReceived)', true, viaSw); }
  else {
    const pn = a2.perfNav;
    const weak = !!(pn && pn.workerStart > 0);
    result.coldOffline.navEvidence = { kind: 'fallback: performance.navigation workerStart>0 + cache bodies + origin HTTP unreachable (no fromServiceWorker response captured)', observedResponses: nav, perfNav: pn, limit: 'Network events for the launch navigation were not observed; this does not directly prove the document bytes came from the worker.' };
    check('cold offline navigation has direct service-worker response evidence (workerStart alone is insufficient)', false, { ...result.coldOffline.navEvidence, workerInvolvement: weak });
  }
  try { result.window.app2 = await b2.cdp.send('Browser.getWindowForTarget', { targetId: app2Pages.pageTargetId }, undefined, 4000); } catch (e) { recordError('getWindowForTarget(2)', e); }
  result.coldOffline.second = { targetId: l2.targetId, href: a2.href, standalone: a2.standalone, perfNav: a2.perfNav, sentinel: a2.sentinel, reg: a2.reg };
  check('page exceptions during the run: none (console/log/network errors are recorded in pageIssues, not failed on)', !result.pageIssues.some(i => i.kind === 'exception'), result.pageIssues.filter(i => i.kind === 'exception'));

  phase = 'uninstall';
  await pwa(b2, 'uninstall', { manifestId }, 15000);
  let noApp = { ok: false };
  try { const r = await pwa(b2, 'getOsAppState', { manifestId }, 5000); noApp = { ok: false, stillInstalled: r }; }
  catch (e) { if (e instanceof Blocked) throw e; noApp = { ok: !!isNoAppError(e), rawError: errText(e), cdp: e.cdp }; }
  result.install.afterUninstall = noApp;
  st.uninstalled = noApp.ok;
  check('after PWA.uninstall, PWA.getOsAppState reports the exact owned manifest ID is unknown', noApp.ok, noApp);

  phase = 'close-2';
  const c2 = await closeBrowser(b2);
  check(`second owned browser shut down normally after Browser.close (exit code 0, not killed; path: ${c2.closePath})`, c2.normalShutdown, c2);
}

// ---- --identity-migration (opt-in) ------------------------------------------------------------------------------------
// SYNTHETIC controlled identity-only transition on the SAME current game: legacy manifest id './' (fixture A, name "... Legacy")
// -> current production manifest with no id member (fixture B, name "... Scoped"). It is NOT a real old released binary migration.
// It OBSERVES whether Chrome keeps the old identity and whether the new identity is absent; it never assumes automatic migration.
async function runIdentity() {
  result.source = gitInfo();
  const J = JSON.stringify;
  const hist = opts.historical;
  const idn = result.identity = {
    kind: hist
      ? 'RECONSTRUCTED-SOURCE migration (old commit e6966cf rebuilt as A, current HEAD rebuilt as B at /tabletop/); NOT the original deployed binary'
      : 'SYNTHETIC identity-only transition (legacy manifest id "./" -> current no-id manifest, same game); NOT a real old released binary migration',
    mode: hist ? 'historical-migration' : 'identity-migration',
    stages: [], observations: {}, legacyId: null, scopedId: null, legacyName: null, scopedName: null, installedStates: {},
  };
  const stage = (name, data) => { idn.stages.push({ name, tMs: Date.now() - T0, ...(data === undefined ? {} : { data }) }); log(`stage ${name}`); };

  phase = 'fixture';
  const meta = await jfetch(CTRL + 'meta');
  const buildDir = path.resolve(String(meta.buildDir || ''));
  const buildOk = buildDir.startsWith(path.join(REPO, '.tasks') + path.sep) && path.basename(buildDir).startsWith('pwa-smoke-') && meta.origin === origin;
  check('fixture meta is the expected local pwa-smoke fixture', buildOk, { origin: meta.origin, buildDir });
  if (!buildOk) throw new Error('refusing to use (and later shut down) a server that is not the repo pwa-smoke fixture');
  const fxA = meta.bases && meta.bases[base] && meta.bases[base].A, fxB = meta.bases && meta.bases[base] && meta.bases[base].B;
  const nameRe = /^TTDefense Test [0-9a-f]{10} (Legacy|Scoped)$/;
  const modeFlags = hist ? meta.historicalMigration === true && meta.identityMigration === false : meta.identityMigration === true && !meta.historicalMigration;
  const guard = modeFlags && nameRe.test(meta.legacyName || '') && nameRe.test(meta.scopedName || '') &&
    / Legacy$/.test(meta.legacyName) && / Scoped$/.test(meta.scopedName) && meta.legacyName !== meta.scopedName &&
    Object.keys(meta.bases || {}).join() === base && !!fxA && !!fxB && fxA.testName === meta.legacyName && fxB.testName === meta.scopedName &&
    fxA.manifestIdMember === './' && fxB.manifestIdMember === null;
  check(hist ? 'fixture is a --historical-migration server: /tabletop/ only, A (old source) id "./" Legacy, B (current) no id Scoped, distinct unique names'
    : 'fixture is an --identity-migration server: TTDefense only, A id "./" Legacy, B no id Scoped, distinct unique names', guard,
  { identityMigration: meta.identityMigration, historicalMigration: meta.historicalMigration, legacy: meta.legacyName, scoped: meta.scopedName, bases: Object.keys(meta.bases || {}) });
  if (!guard) throw new Error(`start the fixture with: node scripts/pwa-smoke-server.mjs --desktop-smoke ${hist ? '--historical-migration' : '--identity-migration'} (and use the matching runner flag)`);
  idn.legacyName = meta.legacyName; idn.scopedName = meta.scopedName; idn.synthetic = meta.synthetic;
  if (hist) { // historical transport must match what the runner was told, BEFORE anything is installed
    const T = meta.transport || {};
    const wantH2 = !!opts.h2;
    const tOk = wantH2 ? T.kind === 'h2' && T.allowHTTP1 === true && T.origin === origin && path.resolve(T.certPath || '').toLowerCase() === opts.h2.certPath.toLowerCase() &&
      opts.h2.certPath.toLowerCase() === path.join(buildDir, 'tls', 'cert.pem').toLowerCase() && T.spkiSha256Base64 === opts.h2.spkiSha256Base64
      : T.kind === 'http/1.1';
    check(wantH2 ? 'fixture transport is h2 with the exact cert path + SPKI given to --historical-h2-cert, and https origin' : 'fixture transport is plain HTTP/1.1', tOk, { transport: T, origin });
    if (!tOk) throw new Error('fixture transport does not match the runner options; refusing to install');
    idn.transport = wantH2 ? { kind: 'h2', origin, certPath: opts.h2.certPath, spkiSha256Base64: opts.h2.spkiSha256Base64, scope: 'Chrome --ignore-certificate-errors-spki-list (this owned browser only) + process-only NODE_EXTRA_CA_CERTS' } : { kind: 'http/1.1' };
  }
  if (hist) {
    // Provenance, verified before anything is installed. Any mismatch aborts: the run must not claim a reconstruction it cannot vouch for.
    const P = meta.provenance || {}, L = P.legacy || {}, C = P.current || {};
    const sha40 = /^[0-9a-f]{40}$/, sha64 = /^[0-9a-f]{64}$/;
    const scopedPrefix = 'ga-scope-app:' + encodeURIComponent(base) + ':';
    const prov = {
      'old commit is the known deployed e6966cf (full sha) in server provenance and fixture A': L.commit === HIST_OLD_COMMIT && fxA.sourceCommit === HIST_OLD_COMMIT,
      'old worker template hash is the known historical template': L.workerTemplateSha256 === HIST_OLD_TEMPLATE_SHA256 && fxA.workerTemplateSha256 === HIST_OLD_TEMPLATE_SHA256,
      'current commit is a full sha, differs from old, equals this checkout HEAD, and matches fixture B': sha40.test(C.commit || '') && C.commit !== L.commit && C.commit === result.source.head && fxB.sourceCommit === C.commit,
      'current worker template differs from the old one (own template used for B)': sha64.test(C.workerTemplateSha256 || '') && C.workerTemplateSha256 !== L.workerTemplateSha256 && fxB.workerTemplateSha256 === C.workerTemplateSha256,
      'old cache family is the literal "ga-app-" and cacheName = prefix + version': fxA.cachePrefix === HIST_OLD_CACHE_PREFIX && fxA.cacheName === HIST_OLD_CACHE_PREFIX + fxA.version && fxA.cacheFamily === 'legacy-literal',
      'current cache family is the scoped family for this base': fxB.cachePrefix === scopedPrefix && fxB.cacheName === scopedPrefix + fxB.version && fxB.cacheFamily === 'scoped',
      'old and current share lock + package.json hashes (current deps reuse legitimate)': !!L.lockSha256 && L.lockSha256 === C.lockSha256 && L.packageJsonSha256 === C.packageJsonSha256 && P.dependencyReuse && P.dependencyReuse.allowed === true,
      'archive hashes + tree ids recorded for both sides': sha64.test(L.archiveSha256 || '') && sha64.test(C.archiveSha256 || '') && sha40.test(L.tree || '') && sha40.test(C.tree || ''),
      'production proto-web/shared-data was clean versus HEAD at fixture build': P.productionWorkingTreeClean === true,
      'fixture is labelled a reconstruction, not the original binary': /NOT the original deployed binary/.test(P.label || '') && meta.synthetic === P.label,
      'A/B worker versions differ and each has a precache count': !!fxA.version && !!fxB.version && fxA.version !== fxB.version && fxA.precacheCount > 0 && fxB.precacheCount > 0,
    };
    for (const [name, ok] of Object.entries(prov)) check(`provenance: ${name}`, ok);
    result.historical = { label: P.label, provenance: P, oldCommit: HIST_OLD_COMMIT, fixtures: {
      A: { commit: fxA.sourceCommit, cachePrefix: fxA.cachePrefix, cacheName: fxA.cacheName, files: fxA.precacheCount, version: fxA.version },
      B: { commit: fxB.sourceCommit, cachePrefix: fxB.cachePrefix, cacheName: fxB.cacheName, files: fxB.precacheCount, version: fxB.version } } };
    if (!Object.values(prov).every(Boolean)) throw new Error('historical provenance verification failed; refusing to install');
  }
  const select = async version => { const r = await jfetch(CTRL + 'select', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ base, version }) }); return check(`fixture base selected as ${version}`, r.ok && r.selected && r.selected[base] === version, r.selected); };
  await select('A');
  result.fixture = { origin, buildDir, base, A: { version: fxA.version, cacheName: fxA.cacheName, files: fxA.precacheCount }, B: { version: fxB.version, cacheName: fxB.cacheName, files: fxB.precacheCount }, synthetic: meta.synthetic };

  const cacheOf = fx => fx.cacheName || (fx.cachePrefix ? fx.cachePrefix + fx.version : null);
  const argsFor = (fx, deep) => ({ sentinelKey: SENTINEL_KEY, scopeUrl: origin + base, cacheName: cacheOf(fx), shell: new URL(fx.shellUrl, origin).pathname,
    manifest: new URL(fx.manifestUrl, origin).pathname, mainJs: fx.mainJsUrl ? new URL(fx.mainJsUrl, origin + base).pathname : null, probeUrl: fx.probeUrl, deep });
  const probeFx = (b, sid, fx, deep = false) => evalIn(b, sid, inPage(pageProbe, argsFor(fx, deep)));
  const readyFx = (s, fx, marker, deep) => !!(s && s.hasGa && s.canvas && s.registered && s.controlled && s.marker === marker && s.reg && s.reg.scope === origin + base &&
    s.reg.activeState === 'activated' && s.reg.activeUrl === origin + base + 'ga-sw.js' && s.cache && s.cache.pick && s.cache.count === fx.precacheCount && s.cache.hasShell &&
    s.cache.hasManifest && (!deep || (s.cache.probeBody === fx.probeBody && s.cache.mainJsBytes > 0)));
  const waitReady = async (b, sid, fx, marker, deep, label) => {
    let last = null;
    try { return await waitFor(label, async () => { last = await probeFx(b, sid, fx, deep); return last && last.href === origin + base && readyFx(last, fx, marker, deep) ? last : null; }, 25000, 300); }
    catch (e) {
      // `last` is the final probe snapshot, including reg.{activeState,installingState,waitingState} for the installing/waiting/active worker.
      idn.readinessFailure = { label, browser: b.label, sid, expectedMarker: marker, expectedCache: cacheOf(fx), last };
      if (hist) { // one read-only server metrics fetch for HTTP/1 install-stall diagnosis; no retry, no tuning
        try { idn.readinessFailure.serverMetrics = await jfetch(CTRL + 'metrics', {}, 2000); } catch (me) { idn.readinessFailure.serverMetrics = { error: errText(me) }; }
      }
      throw e;
    }
  };
  const bestNow = (b, sid) => evalIn(b, sid, `(() => { const s = window.__ga && window.__ga.scores; return s && typeof s.bestFor === 'function' ? s.bestFor(${J(HIST_SCORE.map)}, ${J(HIST_SCORE.difficulty)}, ${J(HIST_SCORE.players)}) : 'no-bestFor'; })()`);
  const storageNow = (b, sid) => evalIn(b, sid, `({ s: localStorage.getItem(${J(SENTINEL_KEY)}), sc: localStorage.getItem(${J(SCORE_KEY)}) })`);
  async function pageIdentity(b, sid) {
    const am = await b.cdp.send('Page.getAppManifest', {}, sid, 8000);
    let parsed = null; try { parsed = am.data ? JSON.parse(am.data) : null; } catch { /* keep null */ }
    const ai = await b.cdp.send('Page.getAppId', {}, sid, 5000);
    return { manifestUrl: am.url, errors: am.errors, name: parsed && parsed.name, hasIdMember: !!parsed && 'id' in parsed, idMember: parsed ? parsed.id : null, startUrl: parsed && parsed.start_url, appId: ai.appId || null, recommendedId: ai.recommendedId || null };
  }
  // Exact states only: installed:true, unknownId:true (exact -32602 message for THIS id), or installed:null (generic error, never counted as absent).
  async function osState(b, id) {
    try { return { installed: true, state: await pwa(b, 'getOsAppState', { manifestId: id }, 5000) }; }
    catch (e) {
      if (e instanceof Blocked) throw e;
      if (isNoAppErrorFor(e, id)) return { installed: false, unknownId: true, error: e.message };
      return { installed: null, genericError: true, error: errText(e) };
    }
  }
  const observe = async (b, label) => {
    const o = { legacy: await osState(b, idn.legacyId) };
    if (idn.scopedId) o.scoped = await osState(b, idn.scopedId);
    idn.observations[label] = o; idn.installedStates[label] = { legacy: o.legacy.installed, scoped: o.scoped ? o.scoped.installed : 'n/a' };
    return o;
  };
  async function installId(b, id, role, name) {
    st.ids.set(id, { id, role, name, gone: false }); // recorded BEFORE the call so cleanup always attempts it
    await pwa(b, 'install', { manifestId: id, installUrlOrBundleUrl: origin + base }, 15000);
    const os = await waitFor(`getOsAppState after ${role} install`, () => pwa(b, 'getOsAppState', { manifestId: id }, 4000), 10000, 400);
    const cs = schema.cmds.changeAppUserSettings, dm = cs && cs.params.find(p => p.name === 'displayMode'), dt = dm && schema.types[dm.type];
    let mode = 'unsupported-by-schema';
    if (dm && dt && (dt.enum || []).includes('standalone')) { try { await pwa(b, 'changeAppUserSettings', { manifestId: id, displayMode: 'standalone' }, 6000); mode = 'standalone'; } catch (e) { recordError('changeAppUserSettings', e); mode = 'failed'; } }
    return { os, displayMode: mode };
  }
  async function uninstallConfirm(b, id) {
    const rec = st.ids.get(id); let uninstallError = null, last = null;
    try { await pwa(b, 'uninstall', { manifestId: id }, 15000); } catch (e) { if (e instanceof Blocked) throw e; if (!isNoAppErrorFor(e, id)) uninstallError = errText(e); }
    for (let i = 0; i < 3; i++) { await sleep(300); last = await osState(b, id); if (last.unknownId) break; }
    const ok = !!(last && last.unknownId);
    if (rec) rec.gone = ok;
    return { id, ok, uninstallError, last };
  }
  const nonGeneric = o => !!o && o.legacy.installed !== null && (!o.scoped || o.scoped.installed !== null);
  let sentinel = null, scoreValue = null;
  const targetGone = async (b, targetId) => {
    try { await b.cdp.send('Target.getTargetInfo', { targetId }, undefined, 3000); return false; }
    catch (e) { if (e.cdp && /no target/i.test(e.cdp.message || '')) return true; throw e; }
  };
  // Close an app PAGE target we own and await its actual destruction (and its tab's, when it had one) before continuing.
  async function closeAppPage(b, app, label) {
    const ids = [app.pageTargetId, app.tabTargetId].filter(Boolean);
    await b.cdp.send('Target.closeTarget', { targetId: app.pageTargetId }, undefined, 5000);
    await waitFor(`${label}: page target ${app.pageTargetId} destroyed`, async () => { for (const id of ids) if (!(await targetGone(b, id))) return false; return true; }, 8000, 250);
    for (const id of ids) b.sessionByTarget.delete(id);
    if (app.tabSid) { b.pageChildren.delete(app.tabSid); b.tabAutoAttach.delete(app.tabSid); b.tabSessions.delete(app.tabSid); }
    check(`${label}: app page target closed and destroyed`, true, { closed: ids });
    return ids;
  }
  async function launchVerify(b, id, label, { offline = false, navProof = false, distinctFrom = null } = {}) {
    const l = await pwa(b, 'launch', { manifestId: id }, 15000);
    const app = await openAppPage(b, l.targetId, label);
    if (distinctFrom) {
      const fresh = !distinctFrom.includes(app.pageTargetId) && !distinctFrom.includes(l.targetId) && !(app.tabTargetId && distinctFrom.includes(app.tabTargetId));
      if (!check(`${label}: PWA.launch returned a genuinely new page target (not any previously closed one)`, fresh, { returned: l.targetId, page: app.pageTargetId, tab: app.tabTargetId, closed: distinctFrom })) throw new Error(`${label}: launch reused a closed target`);
    }
    const s = await waitReady(b, app.sid, fxB, 'B', true, `${label}: B booted with worker + full cache`);
    if (distinctFrom && !check(`${label}: new page is standalone`, s.standalone, { standalone: s.standalone, displayModes: s.displayModes })) throw new Error(`${label}: relaunched page is not standalone`);
    const store = await storageNow(b, app.sid);
    check(`${label}: exact start URL, standalone, B document/worker/cache complete`, s.href === origin + base && s.standalone && s.marker === 'B', { href: s.href, standalone: s.standalone, marker: s.marker, cache: s.cache && { pick: s.cache.pick, count: s.cache.count }, reg: s.reg });
    check(`${label}: same-origin sentinel + score baseline preserved`, store.s === sentinel && store.sc === scoreValue, { sentinelOk: store.s === sentinel, scoreOk: store.sc === scoreValue });
    if (hist) {
      const best = await bestNow(b, app.sid);
      check(`${label}: current game reads the legacy score through window.__ga.scores.bestFor`, best === HIST_SCORE.score, { best, expected: HIST_SCORE.score });
    }
    if (offline) check(`${label}: origin HTTP still unreachable`, !(await originReachable()));
    let nav = null;
    if (navProof) {
      const n = result.navEvidence.filter(x => x.browser === b.label && x.sessionId === app.sid && x.url === origin + base);
      nav = n.find(x => x.fromServiceWorker && x.status === 200 && x.serviceWorkerResponseSource === 'cache-storage');
      check(`${label}: launch navigation HTTP 200 fromServiceWorker via cache-storage`, !!nav && nav.cacheStorageCacheName === cacheOf(fxB), nav || { observed: n, allDocs: result.navEvidence.filter(x => x.browser === b.label), sid: app.sid, tabWasWaiting: app.tabWasWaiting, childWasWaiting: app.childWasWaiting, autoAttach: b.autoAttach });
    }
    return { app, s, nav };
  }

  phase = 'launch-1';
  const b1 = await startBrowser('install-legacy');
  const pj = await (await fetch(`${b1.http}/json/protocol`, { signal: AbortSignal.timeout(cap(6000)) })).json();
  schema = summarizeProtocol(pj);
  if (!schema) throw new Blocked('this browser has no PWA protocol domain');
  result.protocol = { source: `${b1.http}/json/protocol`, version: pj.version, commands: schema.cmds, types: schema.types };
  for (const need of ['install', 'launch', 'uninstall', 'getOsAppState']) if (!check(`PWA.${need} present in this browser's protocol`, !!schema.cmds[need])) throw new Blocked(`PWA.${need} missing`);

  // ---- stage 1: legacy A install, standalone launch, sentinel + score baseline
  phase = 'legacy-install';
  // Opt-in observer only (--trace-historical-worker): armed BEFORE the initial A navigation, stopped when this one readiness wait ends.
  // The wait itself (same predicate, same 25 s) is unchanged; the trace never decides or relaxes any check.
  const wtr = hist && opts.traceWorker ? await startWorkerTrace(b1, origin + base + 'ga-sw.js', readOldPrecache(buildDir, fxA)) : null;
  let tabId, tab;
  try {
    ({ targetId: tabId } = await b1.cdp.send('Target.createTarget', { url: origin + base }));
    tab = await openSession(b1, tabId, 'legacy-tab');
    if (wtr) await traceSwDomain(wtr, tab);
    await waitReady(b1, tab, fxA, 'A', false, 'legacy A boot + worker + full cache');
  } finally {
    if (wtr) {
      const rf = idn.readinessFailure;
      const sum = await stopWorkerTrace(wtr, rf ? 'legacy-tab-readiness-failed' : 'legacy-tab-ready-or-other-exit', rf && rf.serverMetrics);
      if (rf && sum) rf.workerTrace = { see: 'result.historicalWorkerTrace', lastServiceWorkerStatus: sum.lastServiceWorkerStatus, requestStates: sum.requestStates, pending: sum.pending, firstNotFinished: sum.precache && sum.precache.firstNotFinished };
    }
  }
  const idL = await pageIdentity(b1, tab);
  if (hist) {
    // Seed a REAL score payload + sentinel in the initial A tab BEFORE install/first app launch, so the freshly launched legacy app
    // window's ScoreBook loads it. The payload is never overwritten afterwards.
    sentinel = `ga-pwa-historical-${randomBytes(6).toString('hex')}`;
    scoreValue = J({ v: 1, records: { [`${HIST_SCORE.map}|${HIST_SCORE.difficulty}|${HIST_SCORE.players}`]: { score: HIST_SCORE.score, won: false } } });
    const seeded = await evalIn(b1, tab, `localStorage.setItem(${J(SENTINEL_KEY)}, ${J(sentinel)}); localStorage.setItem(${J(SCORE_KEY)}, ${J(scoreValue)}); ({ s: localStorage.getItem(${J(SENTINEL_KEY)}), sc: localStorage.getItem(${J(SCORE_KEY)}) })`);
    check('historical: sentinel + valid score payload seeded in the initial legacy A tab before install', seeded.s === sentinel && seeded.sc === scoreValue, { key: `${HIST_SCORE.map}|${HIST_SCORE.difficulty}|${HIST_SCORE.players}`, score: HIST_SCORE.score });
  }
  const rootId = origin + '/';
  check('legacy A manifest: unique "Legacy" name, id member "./", no manifest errors', idL.name === meta.legacyName && idL.idMember === './' && !(idL.errors || []).length, idL);
  check('browser-reported legacy appId is the origin root (documented collision premise)', idL.appId === rootId, { appId: idL.appId, expected: rootId, recommendedId: idL.recommendedId });
  if (idL.name !== meta.legacyName || idL.appId !== rootId) throw new Error(`legacy identity premise invalid (appId=${idL.appId}); refusing to install`);
  idn.legacyId = idL.appId;
  const ie = await b1.cdp.send('Page.getInstallabilityErrors', {}, tab, 8000).catch(e => { recordError('getInstallabilityErrors', e); return { installabilityErrors: ['query failed'] }; });
  check('legacy A: no installability errors', !(ie.installabilityErrors || []).length, ie.installabilityErrors);
  const instL = await installId(b1, idn.legacyId, 'legacy', meta.legacyName);
  check('legacy identity installed (getOsAppState ok)', true, instL);
  b1.cdp.send('Target.closeTarget', { targetId: tabId }, undefined, 4000).catch(e => recordError('close-legacy-tab', e));
  b1.sessionByTarget.delete(tabId);
  const l1 = await pwa(b1, 'launch', { manifestId: idn.legacyId }, 15000);
  const app1 = await openAppPage(b1, l1.targetId, 'legacy-app');
  const sA = await waitReady(b1, app1.sid, fxA, 'A', false, 'legacy app window A boot');
  check('legacy app window: exact start URL + standalone', sA.href === origin + base && sA.standalone, { href: sA.href, standalone: sA.standalone, displayModes: sA.displayModes });
  if (hist) {
    // No writes to storage here: only an in-memory token (proves the reload onto B) and read-back of what the tab seeded.
    const base1 = await evalIn(b1, app1.sid, `window.__gaIdToken = 'before-update'; ({ s: localStorage.getItem(${J(SENTINEL_KEY)}), sc: localStorage.getItem(${J(SCORE_KEY)}) })`);
    check('legacy app window sees the seeded sentinel + score payload unchanged', base1.s === sentinel && base1.sc === scoreValue);
    const bestL = await bestNow(b1, app1.sid);
    check('legacy app window: actual legacy window.__ga.scores.bestFor(orbital-crossing, medium, 2) === 4321', bestL === HIST_SCORE.score, { best: bestL });
  } else {
    sentinel = `ga-pwa-identity-${randomBytes(6).toString('hex')}`;
    scoreValue = J({ v: 1, records: { 'ga-pwa-identity-unknown-map|normal|1': { score: 4321, won: false } } }); // unknown map key: ignored by the game, preserved unless a run improves a real record
    const base1 = await evalIn(b1, app1.sid, `localStorage.setItem(${J(SENTINEL_KEY)}, ${J(sentinel)}); localStorage.setItem(${J(SCORE_KEY)}, ${J(scoreValue)}); window.__gaIdToken = 'before-update'; ({ s: localStorage.getItem(${J(SENTINEL_KEY)}), sc: localStorage.getItem(${J(SCORE_KEY)}) })`);
    check('sentinel + score baseline written in legacy app window', base1.s === sentinel && base1.sc === scoreValue);
  }
  stage('legacy-installed-and-launched', { legacyId: idn.legacyId, name: meta.legacyName });

  // ---- stage 2: SYNTHETIC revision B (scoped id) via the REAL PwaController update path
  // Register BOTH owned identity cleanup obligations before the update can let the browser create either one (legacy was registered by installId).
  idn.scopedId = origin + base; // expected; hard-verified against the browser-reported appId after the update
  st.ids.set(idn.legacyId, { ...(st.ids.get(idn.legacyId) || { id: idn.legacyId, role: 'legacy', name: meta.legacyName }), gone: false });
  st.ids.set(idn.scopedId, { id: idn.scopedId, role: 'scoped', name: meta.scopedName, gone: false });
  phase = 'update-to-B';
  const updateNavStart = result.navEvidence.length;
  await select('B');
  await evalIn(b1, app1.sid, '(window.__ga.pwa.update(), 1)');
  await waitFor('PwaController reports B ready (waiting installed)', async () => {
    const x = await evalIn(b1, app1.sid, `(async () => { const r = await navigator.serviceWorker.getRegistration(${J(origin + base)}); const p = window.__ga.pwa; return { u: p.updateState, w: r && r.waiting ? r.waiting.state : null }; })()`);
    return x.u === 'ready' && x.w === 'installed' ? x : null;
  }, 20000, 400);
  await evalIn(b1, app1.sid, '(window.__ga.pwa.update(), 1)'); // apply: fresh planning state is safe, so exactly one reload
  const sB1 = await waitFor('legacy app window reloaded onto B (new document)', async () => {
    const s = await probeFx(b1, app1.sid, fxB, true); const tk = await evalIn(b1, app1.sid, 'window.__gaIdToken || null');
    return s && s.href === origin + base && readyFx(s, fxB, 'B', true) && tk === null ? s : null;
  }, 25000, 400);
  const st1 = await storageNow(b1, app1.sid);
  check('after update: document marker B, B cache complete, worker activated', sB1.marker === 'B' && sB1.cache.pick === cacheOf(fxB), { marker: sB1.marker, cache: sB1.cache.pick, reg: sB1.reg });
  check('after update: sentinel + score baseline preserved', st1.s === sentinel && st1.sc === scoreValue);
  if (hist) {
    const updateNav = result.navEvidence.slice(updateNavStart).find(n => n.browser === b1.label && n.sessionId === app1.sid &&
      n.url === origin + base && n.status === 200 && n.fromServiceWorker && n.serviceWorkerResponseSource === 'cache-storage' && n.cacheStorageCacheName === cacheOf(fxB));
    idn.updateNavigation = updateNav || null;
    if (!check('after update: actual reload served by B cache with no waiting worker', !!updateNav && !sB1.reg.waitingState &&
      sB1.reg.controllerUrl === sB1.reg.activeUrl, { navigation: updateNav || null, reg: sB1.reg })) {
      throw new Error('B controller provenance missing; cannot attribute old-cache fallback to B');
    }
    const bestB = await bestNow(b1, app1.sid);
    check('after update: current game window.__ga.scores.bestFor still returns the legacy score', bestB === HIST_SCORE.score, { best: bestB });
    // Old A cache must survive B's activation, and B's worker must serve A's unique probe (B's server has no such file, so a body match proves cache provenance).
    const oldA = await evalIn(b1, app1.sid, `(async () => { const A = ${J(cacheOf(fxA))}, U = ${J(fxA.probeUrl)}; const names = await caches.keys(); const has = names.includes(A);
      let cached = null; if (has) { const r = await (await caches.open(A)).match(U); cached = r ? await r.text() : null; }
      let status = null, fetched = null; try { const r = await fetch(U, { cache: 'no-store' }); status = r.status; fetched = await r.text(); } catch (e) { fetched = 'ERR ' + (e && e.message); }
      return { names, has, cached, status, fetched }; })()`);
    idn.oldCacheAfterUpdate = { cacheName: cacheOf(fxA), has: oldA.has, names: oldA.names, status: oldA.status };
    check('after update: old A cache (ga-app-<oldversion>) is still present with its unique probe', oldA.has && oldA.cached === fxA.probeBody, { cacheName: cacheOf(fxA), has: oldA.has, cachedMatches: oldA.cached === fxA.probeBody, names: oldA.names });
    check('after update: fetching the old A probe through the current worker returns the old unique body', oldA.status === 200 && oldA.fetched === fxA.probeBody, { status: oldA.status, matches: oldA.fetched === fxA.probeBody });
    check('after update: B complete cache present alongside the old A cache', oldA.names.includes(cacheOf(fxB)), oldA.names);
  }
  const idB = await pageIdentity(b1, app1.sid);
  check('after update: manifest is the Scoped fixture (no id member) and getAppId reports the scoped base URL', idB.name === meta.scopedName && !idB.hasIdMember && idB.appId === origin + base, idB);
  if (idB.appId !== origin + base) throw new Error(`scoped identity wrong (appId=${idB.appId})`);
  idn.scopedId = idB.appId; idn.pageIdentity = { legacyPage: idL, scopedPage: idB };
  const obs1 = await observe(b1, 'after-update-reload-same-browser');
  check('installed-state observation after update is definitive for both ids (no generic errors)', nonGeneric(obs1), idn.installedStates['after-update-reload-same-browser']);
  stage('updated-to-B', idn.installedStates['after-update-reload-same-browser']);

  // ---- stage 3: one bounded browser restart (server still up) to force a fresh manifest read; observe only
  phase = 'restart-observe';
  const c1 = await closeBrowser(b1);
  if (!check(`first browser shut down normally for the restart (Browser.close, exit code 0, not killed; path: ${c1.closePath})`, c1.normalShutdown, c1)) throw new Error('restart requires a normal shutdown');
  const b2 = await startBrowser('restart-observe');
  const obs2 = await observe(b2, 'after-browser-restart');
  check('installed-state observation after restart is definitive for both ids', nonGeneric(obs2), idn.installedStates['after-browser-restart']);
  if (obs2.legacy.installed === true) {
    try {
      const lr = await pwa(b2, 'launch', { manifestId: idn.legacyId }, 15000);
      const ap = await openAppPage(b2, lr.targetId, 'legacy-after-restart');
      const sx = await waitFor('legacy app after restart boots', async () => { const s = await probeFx(b2, ap.sid, fxB); return s && s.href === origin + base && s.hasGa ? s : null; }, 15000, 400);
      idn.observations.legacyLaunchAfterRestart = { href: sx.href, marker: sx.marker, standalone: sx.standalone, sentinelPreserved: sx.sentinel === sentinel };
    } catch (e) { idn.observations.legacyLaunchAfterRestart = { error: errText(e) }; }
  }
  stage('restart-observed', idn.installedStates['after-browser-restart']);

  // ---- stage 4: install the corrected scoped identity (unique Scoped name) alongside whatever legacy state remains
  phase = 'scoped-install';
  const { targetId: tab2Id } = await b2.cdp.send('Target.createTarget', { url: origin + base });
  const tab2 = await openSession(b2, tab2Id, 'scoped-tab');
  await waitReady(b2, tab2, fxB, 'B', false, 'scoped B tab boot');
  const idB2 = await pageIdentity(b2, tab2);
  // Hard guards: this proves a MANUAL scoped install, so every precondition must hold or the run stops before installing.
  if (!check('pre-install guard: scoped tab manifest name is the Scoped fixture, id member omitted, no manifest errors, runtime appId = origin+base',
    idB2.name === meta.scopedName && !idB2.hasIdMember && !(idB2.errors || []).length && idB2.appId === idn.scopedId && idB2.appId === origin + base, idB2)) {
    throw new Error('scoped manifest/runtime identity guard failed; refusing to install');
  }
  const pre = await observe(b2, 'immediately-before-scoped-install');
  idn.observations.scopedAutoAppearedBeforeInstall = pre.scoped.installed === true;
  idn.observations.scopedAutoAppearedAfterRestart = obs2.scoped.installed === true;
  if (!check('pre-install guard: legacy definitively installed AND scoped exact Unknown-manifest-id absent (no automatic scoped appearance)',
    pre.legacy.installed === true && pre.scoped.unknownId === true, idn.installedStates['immediately-before-scoped-install'])) {
    throw new Error('manual-install proof invalid: legacy not definitively installed or scoped identity not exactly absent (automatic appearance is recorded in observations); not installing');
  }
  const instS = await installId(b2, idn.scopedId, 'scoped', meta.scopedName);
  check('scoped identity explicitly installed (getOsAppState ok)', true, instS);
  b2.cdp.send('Target.closeTarget', { targetId: tab2Id }, undefined, 4000).catch(e => recordError('close-scoped-tab', e));
  b2.sessionByTarget.delete(tab2Id);
  const obs3 = await observe(b2, 'both-installed');
  check('BOTH installed identities proven: legacy and scoped getOsAppState succeed', obs3.legacy.installed === true && obs3.scoped.installed === true, idn.installedStates['both-installed']);
  await launchVerify(b2, idn.scopedId, 'scoped-online');
  stage('scoped-installed', idn.installedStates['both-installed']);

  // ---- stage 5: stop server, clean close, cold restart of the SAME profile, offline launches
  phase = 'offline-prep';
  if (opts.h2) { // one metrics read BEFORE the server is shut down: HTTP/2 must really have carried fixture asset requests (control routes are not counted)
    let m; try { m = await jfetch(CTRL + 'metrics', {}, 3000); } catch (e) { m = { error: errText(e) }; }
    const h2n = m && m.ok200ByHttpVersion ? m.ok200ByHttpVersion['2.0'] || 0 : 0;
    const h2Assets = (m && m.recent || []).filter(r => r.httpVersion === '2.0' && r.alpn === 'h2' && r.method === 'GET' && r.completed === true && r.status === 200 && r.path.startsWith(base + 'assets/'));
    const assetH2 = h2Assets.length;
    idn.transport.observed = { byHttpVersion: m.byHttpVersion, ok200ByHttpVersion: m.ok200ByHttpVersion, byAlpn: m.byAlpn, requests: m.requests, totalConnections: m.totalConnections, maxOpenConnections: m.maxOpenConnections, recentH2AssetOk: assetH2, completedAssetExamples: h2Assets.slice(0, 3) };
    if (!check('HTTP/2 observed by the server for fixture asset requests (200, req.httpVersion 2.0, ALPN h2)', h2n > 0 && assetH2 > 0 && (m.byAlpn || {}).h2 > 0, idn.transport.observed)) {
      throw new Error('HTTP/2 not observed for fixture assets; not claiming an h2 comparison');
    }
  }
  const sd = await fetch(origin + CTRL + 'shutdown', { method: 'POST', signal: AbortSignal.timeout(cap(3000)) });
  st.fixtureShutdown = sd.ok;
  check('fixture accepted POST shutdown (explicitly authorized)', sd.ok, sd.status);
  await waitFor('origin HTTP unavailable', async () => !(await originReachable()), 8000, 300);
  const c2 = await closeBrowser(b2);
  if (!check(`second browser shut down normally before the cold launch (Browser.close, exit code 0, not killed; path: ${c2.closePath})`, c2.normalShutdown, c2)) throw new Error('cold launch requires a normal shutdown');
  phase = 'cold-offline';
  // Each offline launch case is the FIRST app launch in a FRESH owned Chrome process on the SAME isolated profile,
  // so no warm renderer/tab can race the paused-tab auto-attach (no relaxed navProof, no forced reload).
  const armAutoAttach = async (b) => {
    try { await b.cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'tab' }, { exclude: true }] }, undefined, 5000); b.autoAttach = true; }
    catch (e) { recordError('setAutoAttach', e); }
  };
  const b3 = await startBrowser('cold-offline');
  check('cold launch has a distinct PID', ![b1.pid, b2.pid].includes(b3.pid), { pids: [b1.pid, b2.pid, b3.pid] });
  await armAutoAttach(b3);
  const obs4 = await observe(b3, 'cold-offline-start');
  check('both identities still installed after cold restart (server down)', obs4.legacy.installed === true && obs4.scoped.installed === true, idn.installedStates['cold-offline-start']);
  check('origin unreachable before offline launches', !(await originReachable()));
  const cs = await launchVerify(b3, idn.scopedId, 'scoped-cold-offline', { offline: true, navProof: true });
  idn.coldOfflineScoped = { href: cs.s.href, standalone: cs.s.standalone, nav: cs.nav, reg: cs.s.reg };
  // Close the scoped app window and wait for its destruction (fresh-target proof), then shut this process down.
  const closedScopedTargets = await closeAppPage(b3, cs.app, 'scoped-cold-offline');
  phase = 'close-3';
  const c3 = await closeBrowser(b3);
  if (!check(`scoped cold browser shut down normally (Browser.close, exit code 0, not killed; path: ${c3.closePath})`, c3.normalShutdown, c3)) throw new Error('legacy cold launch requires a normal shutdown');

  // ---- stage 5b: legacy cold offline launch in its own fresh process (optional)
  phase = 'cold-offline-legacy';
  const b4 = await startBrowser('cold-offline-legacy');
  check('legacy cold launch has a distinct PID', ![b1.pid, b2.pid, b3.pid].includes(b4.pid), { pids: [b1.pid, b2.pid, b3.pid, b4.pid] });
  await armAutoAttach(b4);
  check('origin unreachable before legacy offline launch', !(await originReachable()));
  if (left() > 40000 && obs4.legacy.installed === true) {
    try { await launchVerify(b4, idn.legacyId, 'legacy-cold-offline', { offline: true, navProof: true }); }
    catch (e) { recordError('legacy-offline-launch', e); check('legacy identity cold offline launch', false, errText(e)); }
  } else idn.observations.legacyOfflineSkipped = 'time budget or legacy not installed';

  // ---- stage 6: uninstall LEGACY only (in b4); scoped must remain installed
  phase = 'uninstall-legacy';
  const ul = await uninstallConfirm(b4, idn.legacyId);
  check('legacy test identity uninstalled; exact Unknown web-app manifest id for it', ul.ok, ul);
  const obsL = await observe(b4, 'after-legacy-uninstall');
  check('legacy identity exactly absent (Unknown web-app manifest id) and scoped STILL installed after legacy uninstall', obsL.legacy.unknownId === true && obsL.scoped.installed === true, idn.installedStates['after-legacy-uninstall']);
  const osS = await osState(b4, idn.scopedId);
  check('scoped identity STILL installed after legacy uninstall', osS.installed === true, osS);
  phase = 'close-4';
  const c4 = await closeBrowser(b4);
  if (!check(`legacy cold browser shut down normally (Browser.close, exit code 0, not killed; path: ${c4.closePath})`, c4.normalShutdown, c4)) throw new Error('post-uninstall cold launch requires a normal shutdown');

  // ---- stage 7: scoped cold offline launch after legacy uninstall, in a third fresh process
  phase = 'cold-offline-after-legacy-uninstall';
  const b5 = await startBrowser('cold-offline-after-legacy-uninstall');
  check('post-legacy-uninstall cold launch has a distinct PID', ![b1.pid, b2.pid, b3.pid, b4.pid].includes(b5.pid), { pids: [b1.pid, b2.pid, b3.pid, b4.pid, b5.pid] });
  await armAutoAttach(b5);
  check('origin unreachable before post-uninstall offline launch', !(await originReachable()));
  await launchVerify(b5, idn.scopedId, 'scoped-after-legacy-uninstall', { offline: true, navProof: true, distinctFrom: closedScopedTargets });
  stage('legacy-uninstalled-scoped-ok');

  phase = 'uninstall-scoped';
  const us = await uninstallConfirm(b5, idn.scopedId);
  check('scoped test identity uninstalled; exact Unknown web-app manifest id for it', us.ok, us);
  const fin = await observe(b5, 'final');
  check('final: both identities unknown (exact errors)', fin.legacy.unknownId === true && fin.scoped.unknownId === true, idn.installedStates.final);
  check('page exceptions during the run: none', !result.pageIssues.some(i => i.kind === 'exception'), result.pageIssues.filter(i => i.kind === 'exception'));
  phase = 'close-5';
  const c5 = await closeBrowser(b5);
  check(`final cold browser shut down normally (Browser.close, exit code 0, not killed; path: ${c5.closePath})`, c5.normalShutdown, c5);
}

async function cleanupIdentities(c) {
  const pending = [...st.ids.values()].filter(r => !r.gone);
  if (!pending.length) { c.uninstall = { ok: true, ids: [...st.ids.values()], note: st.ids.size ? 'all owned identities uninstalled in main flow' : 'nothing was installed' }; return; }
  const results = [];
  let live = browsers.find(b => !refreshExit(b) && b.cdp && !b.cdp.closed);
  try {
    // startBrowser waits (bounded) for any previous owned browser still exiting, then relaunches on the same profile.
    if (!live) { c.relaunchedForUninstall = true; live = await startBrowser('cleanup'); }
    if (!schema) throw new Error('no PWA schema; cannot uninstall');
    await sleep(500);
  } catch (e) { recordError('cleanup-launch', e); }
  // Dispatch EVERY owned uninstall before awaiting any, so one slow identity cannot starve the other of the shared deadline.
  const dispatched = pending.map(rec => (live ? pwa(live, 'uninstall', { manifestId: rec.id }, 6000) : Promise.reject(new Error('no browser available')))
    .then(() => null, e => (isNoAppErrorFor(e, rec.id) ? null : e)));
  const uninstallErrors = await Promise.all(dispatched);
  const CLOSE_RESERVE = 5000; // keep time for the owned-browser close that follows
  for (let k = 0; k < pending.length; k++) { // verify every identity serially, each with a bounded share of what is left
    const rec = pending[k], r = { id: rec.id, role: rec.role, name: rec.name, ok: false };
    if (uninstallErrors[k]) r.uninstallError = errText(uninstallErrors[k]);
    const end = Date.now() + Math.max(1000, Math.floor((left() - CLOSE_RESERVE) / (pending.length - k)));
    while (live && !r.ok && Date.now() < end) {
      await sleep(300);
      try { await pwa(live, 'getOsAppState', { manifestId: rec.id }, Math.max(500, Math.min(3000, end - Date.now()))); r.lastObserved = 'installed'; }
      catch (e) { if (isNoAppErrorFor(e, rec.id)) r.ok = true; else r.lastObserved = `inconclusive: ${errText(e)}`; } // generic errors are never absence
    }
    if (!r.ok) recordError('cleanup-uninstall', new Error(`identity ${rec.id} not verified absent (${r.uninstallError || r.lastObserved || 'no browser'})`));
    rec.gone = r.ok; results.push(r);
  }
  c.uninstall = { ok: results.every(r => r.ok), ids: results, profile: PROFILE };
}

async function cleanup() {
  deadline = Math.min(Date.now() + CLEAN_MS, T0 + HARD_MS);
  const c = result.cleanup;
  if (migration) { try { await cleanupIdentities(c); } catch (e) { recordError('cleanup', e); c.uninstall = c.uninstall || { ok: false, error: errText(e) }; } }
  else try {
    if (st.installed && !st.uninstalled && st.manifestId && schema) {
      let live = browsers.find(b => !refreshExit(b) && b.cdp && !b.cdp.closed);
      try {
        if (!live) { c.relaunchedForUninstall = true; live = await startBrowser('cleanup'); }
        // Always attempt uninstall after an uncertain install; generic protocol errors never mean app absence.
        await sleep(500);
        try { await pwa(live, 'uninstall', { manifestId: st.manifestId }, 8000); }
        catch (e) { if (!isNoAppError(e)) throw e; }
        let gone = false;
        for (let i = 0; i < 2; i++) {
          await sleep(300);
          try { await pwa(live, 'getOsAppState', { manifestId: st.manifestId }, 3000); gone = false; break; }
          catch (e) { if (!isNoAppError(e)) throw e; gone = true; }
        }
        c.uninstall = { ok: gone, uninstalled: true };
        st.uninstalled = c.uninstall.ok;
      } catch (e) { c.uninstall = { ok: false, error: errText(e) }; recordError('cleanup-uninstall', e); }
    } else if (st.installed) c.uninstall = st.uninstalled ? { ok: true, note: 'uninstalled in main flow' } : { ok: false, note: 'no manifestId/protocol to uninstall with' };
    else c.uninstall = { ok: true, note: 'nothing was installed' };
  } catch (e) { recordError('cleanup', e); }
  c.browsers = [];
  for (const b of browsers) {
    try {
      // A browser whose close was already attempted may have finished exiting since: report the real current state, keep the original verdict.
      if (b.closeInfo && refreshExit(b)) c.browsers.push({ ...b.closeInfo, exited: true, exitCode: b.exitEvent ? b.exitEvent.code : b.closeInfo.exitCode, exitSignal: b.exitEvent ? b.exitEvent.signal : b.closeInfo.exitSignal, exitVia: b.exitVia, exitObservedAfterCloseReport: !b.closeInfo.exited });
      else c.browsers.push(await closeBrowser(b));
    } catch (e) { c.browsers.push({ label: b.label, pid: b.pid, error: errText(e) }); recordError('cleanup-close', e); }
  }
  c.allBrowsersExited = browsers.every(b => refreshExit(b));
  c.fixtureShutdownByThisRun = st.fixtureShutdown;
  c.profileKept = PROFILE; // never deleted
}

function finish(status) {
  result.status = status;
  result.durationMs = Date.now() - T0;
  try { fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 1)); } catch (e) { console.error('could not write result file', e.message); }
  const passed = checks.filter(c => c.ok).length;
  console.log(JSON.stringify({ status, checksPassed: passed, checksFailed: checks.length - passed, errors: result.errors.length, pageIssues: result.pageIssues.length, pids: result.browser.launches.map(l => l.pid), cleanupOk: !!(result.cleanup.allBrowsersExited && result.cleanup.uninstall && result.cleanup.uninstall.ok), durationMs: result.durationMs, result: RESULT_FILE }));
  process.exit(status === 'PASS' ? 0 : status === 'BLOCKED' ? 3 : 1);
}

const watchdog = setTimeout(() => {
  result.errors.push({ phase, message: `hard ${HARD_MS / 1000} s limit reached; owned browsers force-killed` });
  for (const b of browsers) { try { if (!b.exited) b.child.kill(); } catch { /* ignore */ } }
  result.cleanup.hardTimeout = true;
  result.cleanup.uninstall = migration
    ? { ok: false, unverified: true, ids: [...st.ids.values()], profile: PROFILE }
    : { ok: st.uninstalled, unverified: !st.uninstalled, manifestId: st.manifestId, testName: result.installTestName, profile: PROFILE };
  finish('FAIL');
}, HARD_MS - 500);
watchdog.unref?.();

let blocked = false;
try { await (migration ? runIdentity() : run()); }
catch (e) { blocked = e instanceof Blocked; recordError(phase, e); if (blocked) result.blocked = e.message; log(`${blocked ? 'BLOCKED' : 'FAILED'} in ${phase}: ${errText(e)}`); }
try { await cleanup(); } catch (e) { recordError('cleanup', e); }
const cleanOk = !!(result.cleanup.allBrowsersExited && result.cleanup.uninstall && result.cleanup.uninstall.ok);
if (!cleanOk) check('cleanup: app uninstalled and every owned browser exited', false, result.cleanup);
const allOk = checks.every(c => c.ok) && !result.errors.length;
finish(blocked ? 'BLOCKED' : allOk && cleanOk ? 'PASS' : 'FAIL');
