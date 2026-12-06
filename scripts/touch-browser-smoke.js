/*
 * Galactic Defense - bounded EMULATED-touch browser input regression (single self-contained async function expression).
 *
 * Run it (parent/coordinator only) with Playwright MCP `browser_run_code_unsafe` { filename: "scripts/touch-browser-smoke.js" }
 * AFTER `node scripts/pwa-smoke-server.mjs` printed its ready line (production fixture, default http://127.0.0.1:4187/).
 * Host globals required: URL, setTimeout, clearTimeout, Promise. No imports/exports. Chromium only (CDP).
 *
 *   await touchSmoke(existingPage, options = {})
 *
 * `existingPage` is used ONLY to reach `existingPage.context().browser()`; it is never navigated, closed or modified.
 * The helper opens its OWN fresh context (hasTouch:true, serviceWorkers:'block', loopback-only request guard), its OWN
 * page and CDP session, and always closes them (success, failure, ~90 s deadline + 5 s bounded cleanup).
 *
 * Options (all validated BEFORE any context is created; unknown keys rejected):
 *   url                'http://127.0.0.1:4187/' default; http only, loopback host, explicit port, no credentials/query/hash.
 *   viewport           { width, height } CSS px, default { width: 1280, height: 800 } (run 390x844 separately).
 *   deviceScaleFactor  1..3, default 1 (run 2 for the phone-sized run).
 *   isMobile           boolean, default false (Playwright mobile emulation flag; touch is on either way).
 *   layouts            'all' (default, the 9 current layouts) or an array of layout ids, e.g. ['2p-phone','3p-edges'].
 *   cases              subset of ['multi','samecell','cancel','focus','funds'] (default all five).
 *
 * What is REAL: Input.dispatchTouchEvent through CDP -> Chromium touch -> trusted PointerEvents (pointerType 'touch') on the
 * canvas -> src/inputDom.ts -> InputController. What is NOT: no physical screen, digitiser, palm rejection, OS gestures, thermal
 * or GPU behaviour; the "focus" case dispatches a SYNTHETIC window 'blur' (an explicit DOM lifecycle subcase, not an OS alt-tab).
 * The page is only READ (game/input/layout state) plus a passive pointer-event log. No game/input method is patched.
 * SETUP BYPASS (recorded in result.setupBypass, never counted as UI tests): layout switching and match reset call the same
 * button callback the settings UI uses (`__ga.input.hooks.button('p3'|'screen'|'reset')`) instead of clicking the settings panel.
 * Geometry (dock slot centres, board cell centres, touch lift, viewport fit) is derived from the live layout and then VERIFIED
 * against what the game actually observed (owner, turret, cell, world coordinates, measured lift).
 * CDP finger ids (101+) are NOT browser pointerIds; the mapping is derived from observed pointerdown coordinates.
 */
async (existingPage, options = {}) => {
  const DEADLINE_MS = 90000, CLEANUP_MS = 5000;
  const LIFT = 60;                                   // src/input.ts TOUCH_LIFT; measured value is checked against it
  const GRID_W = 28, GRID_H = 16, CELL = 32;
  const LAYOUT_TABLE = [
    ['2p-opposing', 2], ['2p-phone', 2], ['1p-base', 1], ['1p-phone', 1], ['3p-edges', 3],
    ['3p-2v1', 3], ['4p-edges', 4], ['4p-2x2', 4], ['4p-corners', 4],
  ];
  const ALL_CASES = ['multi', 'samecell', 'cancel', 'focus', 'funds'];
  const LOOP = ['127.0.0.1', 'localhost', '[::1]'];
  const t0 = Date.now();
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const result = {
    timestamp: new Date(t0).toISOString(), kind: 'ga-emulated-touch-browser-smoke', ok: false, invalid: false,
    config: null, environment: null, build: null,
    counts: { checks: 0, passed: 0, failed: 0 }, failures: [], warnings: [],
    setupBypass: { layoutSwitchCalls: 0, resetCalls: 0, note: 'layout switch + match reset use __ga.input.hooks.button (same callback as settings UI); NOT a layout-button UI test' },
    releaseStrategy: null, layouts: [], pageErrors: [], console: { errors: 0, samples: [] },
    network: { blocked: [], unexpected: [] }, cleanup: null, durationMs: 0,
    limits: [
      'Emulated touch via Chromium CDP on this machine: no physical multi-touch, digitiser, palm rejection, OS gestures, DPI comfort, thermal or performance claims.',
      "'focus' case dispatches a synthetic window blur (explicit DOM lifecycle subcase); it is not OS alt-tab/focus-loss proof.",
      'Layout switching and match reset use the settings callback via debug input (setup bypass), not clicks on the settings panel.',
      'Placement/overspend evidence is for default wallets and the first map only; walling stress paths are covered by unit tests, not here.',
    ],
  };
  const fail = msg => { if (result.failures.length < 80) result.failures.push(msg); result.counts.failed++; };

  // ---------------- validate before any side effect ----------------
  const bad = [];
  if (options === null || typeof options !== 'object' || Array.isArray(options)) bad.push('options must be a plain object');
  else {
    const allowed = ['url', 'viewport', 'deviceScaleFactor', 'isMobile', 'layouts', 'cases'];
    const unk = Object.keys(options).filter(k => !allowed.includes(k));
    if (unk.length) bad.push('unknown option(s): ' + unk.join(', '));
  }
  if (!existingPage || typeof existingPage.context !== 'function') bad.push('existingPage must be a Playwright page');
  const o = bad.length ? {} : options;
  let url = null;
  try {
    const u = new URL(o.url === undefined ? 'http://127.0.0.1:4187/' : o.url);
    if (u.protocol !== 'http:' || !LOOP.includes(u.hostname) || !u.port || u.username || u.password || u.search || u.hash) bad.push('url must be http://<127.0.0.1|localhost|[::1]>:<port>/<path> with no credentials/query/hash');
    else url = u.href;
  } catch { bad.push('url is not a valid URL'); }
  let viewport = { width: 1280, height: 800 };
  if (o.viewport !== undefined) {
    const v = o.viewport;
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => k !== 'width' && k !== 'height') ||
      !Number.isInteger(v.width) || !Number.isInteger(v.height) || v.width < 240 || v.width > 3840 || v.height < 240 || v.height > 2400) bad.push('viewport must be { width, height } integers (240..3840 x 240..2400)');
    else viewport = { width: v.width, height: v.height };
  }
  let dsf = 1;
  if (o.deviceScaleFactor !== undefined) {
    if (typeof o.deviceScaleFactor !== 'number' || !(o.deviceScaleFactor >= 1 && o.deviceScaleFactor <= 3)) bad.push('deviceScaleFactor must be a number in 1..3');
    else dsf = o.deviceScaleFactor;
  }
  if (o.isMobile !== undefined && typeof o.isMobile !== 'boolean') bad.push('isMobile must be boolean');
  const isMobile = o.isMobile === true;
  let layoutIds = LAYOUT_TABLE.map(l => l[0]);
  if (o.layouts !== undefined && o.layouts !== 'all') {
    const ls = o.layouts;
    if (!Array.isArray(ls) || !ls.length || ls.some(x => !LAYOUT_TABLE.some(l => l[0] === x)) || new Set(ls).size !== ls.length) bad.push('layouts must be "all" or a non-empty unique array of: ' + layoutIds.join(', '));
    else layoutIds = ls.slice();
  }
  let caseNames = ALL_CASES.slice();
  if (o.cases !== undefined) {
    const cs = o.cases;
    if (!Array.isArray(cs) || !cs.length || cs.some(x => !ALL_CASES.includes(x)) || new Set(cs).size !== cs.length) bad.push('cases must be a non-empty unique array of: ' + ALL_CASES.join(', '));
    else caseNames = ALL_CASES.filter(c => cs.includes(c));
  }
  result.config = { url, viewport, deviceScaleFactor: dsf, isMobile, layouts: layoutIds, cases: caseNames, deadlineMs: DEADLINE_MS };
  if (bad.length) { bad.forEach(fail); result.counts.failed = 0; result.invalid = true; return result; }
  let browser = null;
  try { browser = existingPage.context().browser(); } catch { browser = null; }
  if (!browser) { fail('existingPage has no browser() (persistent context?); cannot open an isolated context'); result.invalid = true; return result; }
  let browserName = null;
  try { browserName = browser.browserType().name(); } catch { browserName = null; }
  if (browserName !== 'chromium') { fail('Chromium required (CDP Input.dispatchTouchEvent); got ' + browserName); result.invalid = true; return result; }

  // ---------------- state shared by helpers ----------------
  const aborted = { v: false };
  let ctx = null, ctxPromise = null, page = null, cdp = null, where = 'setup';
  let curCase = null;
  const active = new Map();                 // CDP finger id -> {id,x,y}
  let strat = null;                         // chosen single-finger release strategy

  const chk = (name, pass, detail) => {
    result.counts.checks++;
    if (pass) { result.counts.passed++; if (curCase) curCase.n++; return true; }
    const msg = `${where}: ${name}${detail === undefined ? '' : ' ' + JSON.stringify(detail).slice(0, 300)}`;
    fail(msg);
    if (curCase) { curCase.n++; if (curCase.failed.length < 12) curCase.failed.push(msg); }
    return false;
  };
  const need = (name, pass, detail) => { if (!chk(name, pass, detail)) throw new Error('required check failed: ' + name); };
  const alive = () => { if (aborted.v) throw new Error('aborted'); };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;

  // ---------------- pure geometry (mirrors src/layout.ts; verified at runtime against what the game observes) ----------------
  const slotRect = (i, n) => (n === 6 ? { x: 7 + i * 77, y: 30, w: 73, h: 84 } : { x: 9 + i * 92, y: 30, w: 86, h: 84 });
  const dockToWorld = (d, lx, ly) => {
    const px = (lx - d.w / 2) * d.scale, py = (ly - d.h / 2) * d.scale, c = Math.cos(d.rot), s = Math.sin(d.rot);
    return { x: d.cx + px * c - py * s, y: d.cy + px * s + py * c };
  };
  const upOf = d => ({ x: Math.sin(d.rot), y: -Math.cos(d.rot) });
  const cellCenter = (G, gx, gy) => {
    const b = G.board, lx = (gx + 0.5) * CELL, ly = (gy + 0.5) * CELL;
    return G.rotated
      ? { x: b.x + b.w - (ly / (GRID_H * CELL)) * b.w, y: b.y + (lx / (GRID_W * CELL)) * b.h }
      : { x: b.x + (lx / (GRID_W * CELL)) * b.w, y: b.y + (ly / (GRID_H * CELL)) * b.h };
  };
  const toClient = (G, w) => ({ x: G.rect.left + G.ox + w.x * G.scale, y: G.rect.top + G.oy + w.y * G.scale });
  const toWorldPt = (G, c) => ({ x: (c.x - G.rect.left - G.ox) / G.scale, y: (c.y - G.rect.top - G.oy) / G.scale });
  const dockOf = (G, owner) => G.docks.find(d => d.player === owner);
  const slotClient = (G, owner, slot) => {
    const d = dockOf(G, owner), r = slotRect(slot, G.slotCount);
    return toClient(G, dockToWorld(d, r.x + r.w / 2, r.y + r.h / 2));
  };
  const aimClient = (G, owner, cell) => {                    // finger position whose lifted aim point is the cell centre
    const d = dockOf(G, owner), c = cellCenter(G, cell.x, cell.y), u = upOf(d);
    return toClient(G, { x: c.x - u.x * LIFT, y: c.y - u.y * LIFT });
  };
  const onScreen = (G, p) => p.x >= 4 && p.y >= 4 && p.x <= G.inner.w - 4 && p.y <= G.inner.h - 4;
  const segCross = (a, b, c, d) => {
    const cr = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0;
  };

  // ---------------- CDP touch primitives (finger ids are CDP-side, not pointerIds) ----------------
  const pt = p => ({ x: p.x, y: p.y, id: p.id });
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(pt) });
  const touchDown = async fingers => {
    for (const f of fingers) active.set(f.cdpId, { id: f.cdpId, x: f.start.x, y: f.start.y });
    await send('touchStart', [...active.values()]);
  };
  const touchMoveTo = async (fingers, targets, steps = 6) => {
    const starts = fingers.map(f => ({ x: active.get(f.cdpId).x, y: active.get(f.cdpId).y }));
    for (let s = 1; s <= steps; s++) {
      alive();
      const t = s / steps;
      fingers.forEach((f, i) => { const p = active.get(f.cdpId); p.x = starts[i].x + (targets[i].x - starts[i].x) * t; p.y = starts[i].y + (targets[i].y - starts[i].y) * t; });
      await send('touchMove', [...active.values()]);
      await sleep(14);
    }
  };
  // Commands that release the given finger ids; the LAST remaining finger always uses touchEnd with no points.
  const planRelease = (ids, how) => {
    const cmds = [];
    for (const id of ids) {
      const f = active.get(id);
      if (!f) continue;
      const rest = [...active.values()].filter(p => p !== f);
      if (!rest.length) cmds.push(['touchEnd', []]);
      else if (how === 'S1') cmds.push(['touchEnd', [f]]);
      else cmds.push(['touchMove', rest.map(p => ({ ...p }))]);
      active.delete(id);
    }
    return cmds;
  };
  const release = async (ids, pipelined) => {
    const cmds = planRelease(ids, strat);
    if (pipelined) await Promise.all(cmds.map(c => send(c[0], c[1])));
    else for (const c of cmds) { await send(c[0], c[1]); await sleep(30); }
  };
  const cancelAllTouches = async () => { active.clear(); await send('touchCancel', []); };
  const liftAll = async () => { if (active.size) { active.clear(); await send('touchEnd', []); } };

  // ---------------- page-side read-only helpers ----------------
  const installProbe = () => page.evaluate(() => {
    if (window.__gaTouchLog) return true;
    const c = document.querySelector('canvas');
    const S = window.__gaTouchLog = { events: [], moves: {}, seen: {}, untrusted: 0, nonTouch: 0, offCanvasDown: 0, overflow: 0, win: { blur: 0, focus: 0, scroll: 0, resize: 0, visibility: 0, wheel: 0, vvScroll: 0, vvResize: 0 } };
    const rec = e => {
      const pid = e.pointerId; S.seen[pid] = 1;
      if (!e.isTrusted) S.untrusted++;
      if (e.pointerType !== 'touch') S.nonTouch++;
      if (e.type === 'pointermove') { const m = S.moves[pid] || (S.moves[pid] = { n: 0, x: 0, y: 0 }); m.n++; m.x = e.clientX; m.y = e.clientY; return; }
      if (S.events.length >= 400) { S.overflow++; return; }
      S.events.push({ t: e.type, id: pid, pt: e.pointerType, trusted: e.isTrusted, x: e.clientX, y: e.clientY, cap: c.hasPointerCapture(pid), ts: Math.round(e.timeStamp * 100) / 100, primary: e.isPrimary });
    };
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture'].forEach(t => c.addEventListener(t, rec));
    window.addEventListener('pointerdown', e => { if (e.target !== c) S.offCanvasDown++; }, true);
    window.addEventListener('blur', () => S.win.blur++);
    window.addEventListener('focus', () => S.win.focus++);
    window.addEventListener('scroll', () => S.win.scroll++);
    window.addEventListener('resize', () => S.win.resize++);
    window.addEventListener('wheel', () => S.win.wheel++, { passive: true });
    document.addEventListener('visibilitychange', () => S.win.visibility++);
    if (window.visualViewport) { window.visualViewport.addEventListener('scroll', () => S.win.vvScroll++); window.visualViewport.addEventListener('resize', () => S.win.vvResize++); }
    return true;
  });
  const logReset = () => page.evaluate(() => { const S = window.__gaTouchLog; S.events = []; S.moves = {}; S.seen = {}; S.untrusted = 0; S.nonTouch = 0; S.offCanvasDown = 0; S.overflow = 0; return true; });
  const logRead = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__gaTouchLog)));
  const frames = n => page.evaluate(k => new Promise(res => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : res(true)); f(); }), n);
  const readState = () => page.evaluate(() => {
    const ga = window.__ga, g = ga.game, inp = ga.input, c = document.querySelector('canvas'), r = c.getBoundingClientRect(), vv = window.visualViewport, se = document.scrollingElement;
    const r3 = n => Math.round(n * 1000) / 1000;
    return {
      runId: g.runId, paused: g.paused, over: g.over, pc: g.playerCount, credits: g.credits.slice(), spent: g.ledger.spent,
      towers: g.towers.map(t => ({ o: t.owner, x: t.x, y: t.y, d: t.def.id })),
      pointers: inp.pointers.size, pointerIds: [...inp.pointers.keys()], creditDrags: inp.creditDrags.size, radials: inp.openRadials.size, settingsOpen: !!inp.settingsOpen,
      drags: [...inp.drags.values()].map(d => ({ pid: d.pointerId, o: d.owner, tid: d.turretId, px: d.px, py: d.py, ax: d.ax, ay: d.ay, touch: d.touch, cell: d.cell ? { x: d.cell.x, y: d.cell.y } : null, ok: d.result ? d.result.ok : null, why: d.result ? d.result.reason : null })),
      captured: Object.keys(window.__gaTouchLog.seen).filter(id => c.hasPointerCapture(+id)).map(Number),
      env: {
        layout: ga.layout().id, rect: [r3(r.left), r3(r.top), r3(r.width), r3(r.height)], scroll: [window.scrollX, window.scrollY, se ? se.scrollLeft : 0, se ? se.scrollTop : 0],
        vv: vv ? [r3(vv.scale), r3(vv.offsetLeft), r3(vv.offsetTop), r3(vv.pageLeft), r3(vv.pageTop), r3(vv.width), r3(vv.height)] : null,
        dpr: window.devicePixelRatio, inner: [window.innerWidth, window.innerHeight], canvasPx: [c.width, c.height],
      },
    };
  });
  const readGeo = () => page.evaluate(() => {
    const ga = window.__ga, g = ga.game, L = ga.layout(), c = document.querySelector('canvas'), r = c.getBoundingClientRect();
    const heal = ['mars-storms', 'medieval-frenzy', 'volcano-lava-geyser', 'containment-breach'].includes(g.currentMap.mechanic);
    const order = heal ? ['pulse', 'plasma', 'stasis', 'railgun', 'swarm', 'healer'] : ['pulse', 'plasma', 'stasis', 'railgun', 'swarm'];
    const scale = Math.min(r.width / L.stageW, r.height / L.stageH);
    return {
      id: L.id, playerCount: g.playerCount, layoutPlayers: L.playerCount, rotated: !!L.boardRotated, board: { ...L.board }, stageW: L.stageW, stageH: L.stageH,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height }, inner: { w: window.innerWidth, h: window.innerHeight },
      scale, ox: (r.width - L.stageW * scale) / 2, oy: (r.height - L.stageH * scale) / 2,
      docks: L.docks.map(d => ({ player: d.player, cx: d.cx, cy: d.cy, rot: d.rot, scale: d.scale, w: d.w, h: d.h })),
      slotCount: order.length, order, costs: order.map(id => { const t = g.turretById.get(id); return t ? t.cost : null; }),
      map: { index: g.mapIndex, id: g.currentMap.id || null, name: g.currentMap.name || null, mechanic: g.currentMap.mechanic || null },
      hooksOk: !!(ga.input && ga.input.hooks && typeof ga.input.hooks.button === 'function'),
    };
  });
  const legalCells = cells => page.evaluate(cs => { const g = window.__ga.game; return cs.map(c => g.check(0, 'pulse', c[0], c[1], true).ok); }, cells);
  const pressButton = id => page.evaluate(b => { window.__ga.input.hooks.button(b); return window.__ga.layout().id; }, id);

  // ---------------- setup helpers (bypass; recorded) ----------------
  const resetMatch = async () => {
    await liftAll().catch(() => {});
    await pressButton('reset'); result.setupBypass.resetCalls++;
    await frames(3);
    const st = await readState();
    need('setup reset left no pointers/drags/towers', st.pointers === 0 && st.drags.length === 0 && st.towers.length === 0, { p: st.pointers, d: st.drags.length, t: st.towers.length });
    await logReset();
    return st;
  };
  const gotoLayout = async (id) => {
    const want = LAYOUT_TABLE.find(l => l[0] === id);
    let cur = (await readGeo());
    if (cur.id !== id) {
      if (cur.layoutPlayers !== want[1]) { await pressButton('p' + want[1]); result.setupBypass.layoutSwitchCalls++; await frames(3); cur = await readGeo(); }
      for (let i = 0; i < 3 && cur.id !== id; i++) { await pressButton('screen'); result.setupBypass.layoutSwitchCalls++; await frames(3); cur = await readGeo(); }
    }
    await frames(4);
    return readGeo();
  };

  const chooseCells = async (G, k, avoid = []) => {
    const cands = [];
    for (let y = 1; y < GRID_H - 1; y++) for (let x = 1; x < GRID_W - 1; x++) cands.push([x, y, Math.hypot(x - 13.5, y - 7.5)]);
    cands.sort((a, b) => a[2] - b[2]);
    const legal = await legalCells(cands.map(c => [c[0], c[1]]));
    const owners = G.docks.map(d => d.player);
    const out = [];
    for (let i = 0; i < cands.length && out.length < k; i++) {
      if (!legal[i]) continue;
      const cell = { x: cands[i][0], y: cands[i][1] };
      if ([...out, ...avoid].some(c => Math.max(Math.abs(c.x - cell.x), Math.abs(c.y - cell.y)) < 3)) continue;
      if (!owners.every(o => onScreen(G, aimClient(G, o, cell)))) continue;
      out.push(cell);
    }
    return out;
  };
  const mkFinger = (G, owner, slot, cdpId, jitter) => {
    const s = slotClient(G, owner, slot);
    return { cdpId, owner, slot, turretId: G.order[slot], cost: G.costs[slot], start: { x: s.x + (jitter || 0), y: s.y + (jitter || 0) }, pid: null };
  };
  const slotFor = (G, owner, credits) => {
    for (const s of [owner % 3, 0]) if (G.costs[s] !== null && G.costs[s] <= credits[owner] + 1e-9) return s;
    return -1;
  };
  const mapPointers = async fingers => {
    for (let i = 0; i < 40; i++) {
      const log = await logRead();
      const downs = log.events.filter(e => e.t === 'pointerdown');
      const used = new Set();
      let all = true;
      for (const f of fingers) {
        f.pid = null;
        let best = null;
        for (const e of downs) {
          if (used.has(e.id)) continue;
          const d = Math.hypot(e.x - f.start.x, e.y - f.start.y);
          if (d <= 1.5 && (!best || d < best.d)) best = { id: e.id, d };
        }
        if (best) { f.pid = best.id; used.add(best.id); } else all = false;
      }
      if (all) return true;
      await sleep(25);
    }
    return false;
  };
  const waitDrags = async (G, fingers, tolCss = 1.5) => {
    let st = null;
    for (let i = 0; i < 60; i++) {
      alive();
      st = await readState();
      const okAll = fingers.every(f => {
        const d = st.drags.find(x => x.pid === f.pid), p = active.get(f.cdpId);
        if (!d || !p) return false;
        const w = toWorldPt(G, p);
        return Math.abs(d.px - w.x) * G.scale <= tolCss && Math.abs(d.py - w.y) * G.scale <= tolCss;
      });
      if (okAll && st.drags.length === fingers.length) return st;
      await sleep(25);
    }
    return st;
  };
  const checkHeld = (G, label, fingers, st, expectCells) => {
    chk(`${label}: exactly ${fingers.length} active drag(s) / ${fingers.length} distinct browser pointerIds`, st.drags.length === fingers.length && new Set(st.drags.map(d => d.pid)).size === fingers.length, { drags: st.drags.length });
    fingers.forEach((f, i) => {
      const d = st.drags.find(x => x.pid === f.pid);
      if (!chk(`${label}: finger ${f.cdpId} (P${f.owner + 1}) has its own drag`, !!d, { pid: f.pid })) return;
      chk(`${label}: P${f.owner + 1} drag keeps owner ${f.owner} and turret ${f.turretId}`, d.o === f.owner && d.tid === f.turretId && d.touch === true, { o: d.o, tid: d.tid, touch: d.touch });
      const lift = Math.hypot(d.ax - d.px, d.ay - d.py);
      chk(`${label}: measured touch lift equals ${LIFT} world px`, near(lift, LIFT, 0.01), { lift });
      if (expectCells) chk(`${label}: P${f.owner + 1} ghost cell = ${expectCells[i].x},${expectCells[i].y}`, !!d.cell && d.cell.x === expectCells[i].x && d.cell.y === expectCells[i].y, { cell: d.cell });
      if (expectCells) chk(`${label}: P${f.owner + 1} preview is placeable`, d.ok === true, { ok: d.ok, why: d.why });
    });
  };
  const envSame = (a, b) => {
    const eq = (x, y) => Array.isArray(x) ? x.length === y.length && x.every((v, i) => near(v, y[i], 0.01)) : near(x, y, 0.01);
    return a.layout === b.layout && eq(a.rect, b.rect) && eq(a.scroll, b.scroll) && eq(a.inner, b.inner) && eq(a.canvasPx, b.canvasPx) && a.dpr === b.dpr && (a.vv === null ? b.vv === null : eq(a.vv, b.vv));
  };
  const expectClean = (label, st) => {
    chk(`${label}: no pointers/drags/credit drags/captures left`, st.pointers === 0 && st.drags.length === 0 && st.creditDrags === 0 && st.captured.length === 0, { pointers: st.pointers, drags: st.drags.length, creditDrags: st.creditDrags, captured: st.captured });
  };
  const checkLogTrust = (label, log) => {
    chk(`${label}: all pointer events trusted touch (no mouse/untrusted/off-canvas)`, log.untrusted === 0 && log.nonTouch === 0 && log.offCanvasDown === 0, { untrusted: log.untrusted, nonTouch: log.nonTouch, off: log.offCanvasDown });
  };
  const driftCheck = (label, a, b, log) => {
    chk(`${label}: no canvas/scroll/zoom/viewport drift across gesture`, envSame(a, b), { before: a, after: b });
    chk(`${label}: no scroll/resize/wheel/visualViewport events during gesture`, log.win.scroll === 0 && log.win.resize === 0 && log.win.wheel === 0 && log.win.vvScroll === 0 && log.win.vvResize === 0, log.win);
  };
  // One fresh single-finger gesture (proves input still works after cancel/focus loss) and exact placement/charge.
  const freshGesture = async (G, label, owner, cell, before) => {
    const slot = 0, f = mkFinger(G, owner, slot, 190, 0);
    await logReset();
    await touchDown([f]);
    chk(`${label}: fresh finger mapped to a browser pointerId`, await mapPointers([f]));
    await touchMoveTo([f], [aimClient(G, owner, cell)], 4);
    const held = await waitDrags(G, [f]);
    checkHeld(G, `${label} fresh`, [f], held, [cell]);
    await release([f.cdpId], false);
    await frames(2);
    const after = await readState();
    const placed = after.towers.find(t => t.x === cell.x && t.y === cell.y);
    chk(`${label}: fresh gesture placed exactly one tower for P${owner + 1}`, after.towers.length === before.towers.length + 1 && !!placed && placed.o === owner && placed.d === f.turretId, { towers: after.towers.length, placed });
    chk(`${label}: fresh gesture charged exactly ${f.cost}`, near(before.credits[owner] - after.credits[owner], f.cost, 1e-9) && near(after.spent - before.spent, f.cost, 1e-9), { before: before.credits[owner], after: after.credits[owner] });
    expectClean(`${label} fresh`, after);
    return after;
  };

  // ---------------- cases ----------------
  const caseMulti = async G => {
    const st0 = await resetMatch();
    const pc = G.playerCount, owners = [...Array(pc).keys()];
    const cells = await chooseCells(G, pc);
    need('enough legal on-screen cells for every owner', cells.length === pc, { found: cells.length, need: pc });
    const fingers = owners.map(ow => { const s = slotFor(G, ow, st0.credits); need(`P${ow + 1} can afford a starting turret`, s >= 0, { credits: st0.credits[ow], costs: G.costs }); return mkFinger(G, ow, s, 101 + ow, 0); });
    const ev = { fingers: [], crossingLegPairs: 0, note: pc === 1 ? 'single-player layout: ownership independence not exercised (see samecell/funds)' : null };
    const env0 = st0.env;
    await logReset();
    await touchDown(fingers);
    need('every finger mapped to a distinct browser pointerId by start coordinates', await mapPointers(fingers) && new Set(fingers.map(f => f.pid)).size === pc, fingers.map(f => f.pid));
    const heldStart = await readState();
    chk('simultaneous: all players have an independent drag the moment they are held', heldStart.drags.length === pc && owners.every(ow => heldStart.drags.some(d => d.o === ow)), heldStart.drags.map(d => d.o));
    // Phase A: every finger aims at the NEXT player's destination cell (paths cross / destinations swap visually).
    const viaCells = fingers.map((f, i) => cells[(i + 1) % pc]);
    const viaTargets = fingers.map((f, i) => aimClient(G, f.owner, viaCells[i]));
    for (let i = 0; i < pc; i++) for (let j = i + 1; j < pc; j++) if (segCross(fingers[i].start, viaTargets[i], fingers[j].start, viaTargets[j])) ev.crossingLegPairs++;
    await touchMoveTo(fingers, viaTargets, 6);
    const midA = await waitDrags(G, fingers);
    checkHeld(G, 'swap phase', fingers, midA, viaCells);
    const wmeas = midA.drags[0] ? Math.hypot(midA.drags[0].ax - midA.drags[0].px, midA.drags[0].ay - midA.drags[0].py) : null;
    // Phase B: settle on own distinct destination.
    const targets = fingers.map((f, i) => aimClient(G, f.owner, cells[i]));
    await touchMoveTo(fingers, targets, 6);
    const held = await waitDrags(G, fingers);
    checkHeld(G, 'settled', fingers, held, cells);
    fingers.forEach((f, i) => {
      const d = held.drags.find(x => x.pid === f.pid);
      ev.fingers.push({ owner: f.owner, cdpFingerId: f.cdpId, browserPointerId: f.pid, turret: f.turretId, start: { x: +f.start.x.toFixed(1), y: +f.start.y.toFixed(1) }, fingerEnd: { x: +targets[i].x.toFixed(1), y: +targets[i].y.toFixed(1) }, cell: cells[i], observedCell: d ? d.cell : null });
    });
    ev.liftWorldPx = wmeas; ev.liftCssPx = wmeas === null ? null : +(wmeas * G.scale).toFixed(2); ev.cellCssPx = +(G.board.w / (G.rotated ? GRID_H : GRID_W) * G.scale).toFixed(2);
    // Release one finger at a time (staggered); all destinations are distinct.
    const order = [...fingers].reverse();
    await release(order.map(f => f.cdpId), false);
    await frames(2);
    const after = await readState(), log = await logRead();
    chk(`${pc} towers added, exactly`, after.towers.length === pc, { towers: after.towers.length });
    fingers.forEach((f, i) => {
      const t = after.towers.find(x => x.x === cells[i].x && x.y === cells[i].y);
      chk(`P${f.owner + 1} tower at ${cells[i].x},${cells[i].y} has owner ${f.owner} and turret ${f.turretId}`, !!t && t.o === f.owner && t.d === f.turretId, { t });
      chk(`P${f.owner + 1} wallet charged exactly ${f.cost}`, near(st0.credits[f.owner] - after.credits[f.owner], f.cost, 1e-9), { before: st0.credits[f.owner], after: after.credits[f.owner] });
    });
    chk('ledger spent equals the sum of the placed turret costs', near(after.spent - st0.spent, fingers.reduce((s, f) => s + f.cost, 0), 1e-9), { delta: after.spent - st0.spent });
    expectClean('after release', after);
    const ups = log.events.filter(e => e.t === 'pointerup');
    chk('one trusted touch pointerup per finger', ups.length === pc && ups.every(e => e.trusted && e.pt === 'touch'), ups.map(e => e.id));
    ev.releaseOrderBrowserPointerIds = ups.map(e => e.id);
    ev.captureAtDown = log.events.filter(e => e.t === 'pointerdown').map(e => e.cap);
    chk('every pointerdown had pointer capture set by the game/browser', ev.captureAtDown.length === pc && ev.captureAtDown.every(Boolean), ev.captureAtDown);
    checkLogTrust('multi', log); driftCheck('multi', env0, after.env, log);
    return ev;
  };

  const caseSameCell = async G => {
    const st0 = await resetMatch();
    const pc = G.playerCount, o2 = pc > 1 ? 1 : 0;
    const cells = await chooseCells(G, 1);
    need('a legal on-screen cell exists', cells.length === 1, { found: cells.length });
    const cell = cells[0];
    const fingers = [mkFinger(G, 0, 0, 111, o2 === 0 ? -5 : 0), mkFinger(G, o2, 0, 112, o2 === 0 ? 5 : 0)];
    for (const f of fingers) need(`P${f.owner + 1} can afford pulse`, f.cost !== null && f.cost <= st0.credits[f.owner] + 1e-9, { credits: st0.credits[f.owner], cost: f.cost });
    const ev = { cell, owners: [0, o2] };
    await logReset();
    await touchDown(fingers);
    need('both fingers mapped', await mapPointers(fingers), fingers.map(f => f.pid));
    await touchMoveTo(fingers, fingers.map(f => aimClient(G, f.owner, cell)), 6);
    const held = await waitDrags(G, fingers);
    checkHeld(G, 'same-cell', fingers, held, [cell, cell]);
    const tA = Date.now();
    await release(fingers.map(f => f.cdpId), true);
    ev.releaseDispatchMs = Date.now() - tA;
    await frames(2);
    const after = await readState(), log = await logRead();
    const ups = log.events.filter(e => e.t === 'pointerup');
    ev.releaseOrderBrowserPointerIds = ups.map(e => e.id);
    ev.releaseOrderOwners = ups.map(e => (fingers.find(f => f.pid === e.id) || {}).owner);
    ev.releaseGapMs = ups.length === 2 ? +(ups[1].ts - ups[0].ts).toFixed(2) : null;
    chk('both fingers produced a trusted pointerup', ups.length === 2 && ups.every(e => e.trusted && e.pt === 'touch'), ups.map(e => e.id));
    chk('exactly one tower at the contested cell', after.towers.length === 1 && after.towers[0].x === cell.x && after.towers[0].y === cell.y, { towers: after.towers });
    const winner = ev.releaseOrderOwners[0];
    const winningFinger = fingers.find(f => f.pid === (ups[0] && ups[0].id));
    chk('tower owner is the first-released finger owner', after.towers.length === 1 && after.towers[0].o === winner, { owner: after.towers[0] && after.towers[0].o, winner });
    chk('contested tower has the winning turret type', !!winningFinger && after.towers.length === 1 && after.towers[0].d === winningFinger.turretId);
    const deltas = after.credits.map((c, i) => st0.credits[i] - c);
    const spentTotal = deltas.reduce((s, d) => s + d, 0);
    chk('only the winning wallet was charged its exact turret cost', !!winningFinger && deltas.every((d, i) => near(d, i === winner ? winningFinger.cost : 0, 1e-9)), { winner, deltas });
    chk('exactly one charge (no overlap / no double spend)', near(spentTotal, fingers[0].cost, 1e-9) && near(after.spent - st0.spent, fingers[0].cost, 1e-9) && after.credits.every(c => c >= 0), { deltas, ledger: after.spent - st0.spent });
    expectClean('same-cell after release', after);
    checkLogTrust('samecell', log); driftCheck('samecell', st0.env, after.env, log);
    return ev;
  };

  const caseCancel = async G => {
    const st0 = await resetMatch();
    const pc = G.playerCount, owners = [...Array(pc).keys()];
    const cells = await chooseCells(G, pc + 1);
    need('enough legal on-screen cells (players + one for the fresh gesture)', cells.length === pc + 1, { found: cells.length });
    const fingers = owners.map(ow => { const s = slotFor(G, ow, st0.credits); need(`P${ow + 1} can afford a starting turret`, s >= 0, { credits: st0.credits[ow] }); return mkFinger(G, ow, s, 121 + ow, 0); });
    const ev = {};
    await logReset();
    await touchDown(fingers);
    need('fingers mapped', await mapPointers(fingers), fingers.map(f => f.pid));
    await touchMoveTo(fingers, fingers.map((f, i) => aimClient(G, f.owner, cells[i])), 6);
    const held = await waitDrags(G, fingers);
    checkHeld(G, 'before cancel', fingers, held, cells.slice(0, pc));
    await cancelAllTouches();
    await frames(3);
    const after = await readState(), log = await logRead();
    const cancels = log.events.filter(e => e.t === 'pointercancel');
    ev.pointercancelCount = cancels.length; ev.pointercancelIds = cancels.map(e => e.id); ev.lostCaptureCount = log.events.filter(e => e.t === 'lostpointercapture').length;
    chk('touchCancel created no towers and no charge', after.towers.length === 0 && after.credits.every((c, i) => near(c, st0.credits[i], 1e-9)) && near(after.spent, st0.spent, 1e-9), { towers: after.towers.length, credits: after.credits });
    expectClean('after touchCancel', after);
    chk('browser delivered a trusted touch pointercancel for each pointer', cancels.length === pc && cancels.every(e => e.trusted && e.pt === 'touch'), { n: cancels.length });
    checkLogTrust('cancel', log); driftCheck('cancel', st0.env, after.env, log);
    ev.fresh = true;
    await freshGesture(G, 'after cancel', 0, cells[pc], after);
    return ev;
  };

  const caseFocus = async G => {
    const st0 = await resetMatch();
    const pc = G.playerCount, owners = [...Array(pc).keys()];
    const cells = await chooseCells(G, pc + 1);
    need('enough legal on-screen cells', cells.length === pc + 1, { found: cells.length });
    const fingers = owners.map(ow => { const s = slotFor(G, ow, st0.credits); need(`P${ow + 1} can afford a starting turret`, s >= 0, { credits: st0.credits[ow] }); return mkFinger(G, ow, s, 131 + ow, 0); });
    const ev = { synthetic: 'window blur dispatched as a DOM Event; NOT OS alt-tab / real focus loss' };
    await logReset();
    await touchDown(fingers);
    need('fingers mapped', await mapPointers(fingers), fingers.map(f => f.pid));
    await touchMoveTo(fingers, fingers.map((f, i) => aimClient(G, f.owner, cells[i])), 6);
    const held = await waitDrags(G, fingers);
    checkHeld(G, 'before blur', fingers, held, cells.slice(0, pc));
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });   // SYNTHETIC lifecycle event
    await frames(3);
    const mid = await readState();
    chk('[synthetic blur] drags/pointers cleared and match paused', mid.pointers === 0 && mid.drags.length === 0 && mid.paused === true, { pointers: mid.pointers, drags: mid.drags.length, paused: mid.paused });
    await release(fingers.map(f => f.cdpId), false);       // fingers still physically "held": lifting them must not place anything
    await frames(3);
    const after = await readState(), log = await logRead();
    chk('[synthetic blur] late finger release created no tower and no charge', after.towers.length === 0 && after.credits.every((c, i) => near(c, st0.credits[i], 1e-9)) && near(after.spent, st0.spent, 1e-9), { towers: after.towers.length, credits: after.credits });
    expectClean('after blur + release', after);
    ev.blurEvents = log.win.blur;
    checkLogTrust('focus', log); driftCheck('focus', st0.env, after.env, log);
    await freshGesture(G, 'after blur', 0, cells[pc], after);
    return ev;
  };

  const caseFunds = async G => {
    const st0 = await resetMatch();
    const c0 = st0.credits[0], n = G.slotCount;
    let pair = null;
    for (let a = 0; a < n && !pair; a++) for (let b = a; b < n && !pair; b++) {
      const ca = G.costs[a], cb = G.costs[b];
      if (ca !== null && cb !== null && ca <= c0 + 1e-9 && cb <= c0 + 1e-9 && ca + cb > c0 + 1e-9) pair = [a, b];
    }
    if (!pair) return { skipped: true, reason: 'default wallet has no pair of turrets that are each affordable but jointly over budget', credits0: c0, costs: G.costs, order: G.order };
    const cells = await chooseCells(G, 2);
    need('two legal on-screen cells', cells.length === 2, { found: cells.length });
    const jit = pair[0] === pair[1] ? 5 : 0;
    const fingers = [mkFinger(G, 0, pair[0], 141, -jit), mkFinger(G, 0, pair[1], 142, jit)];
    const ev = { credits0: c0, turrets: fingers.map(f => f.turretId), costs: fingers.map(f => f.cost), cells };
    await logReset();
    await touchDown(fingers);
    need('fingers mapped', await mapPointers(fingers), fingers.map(f => f.pid));
    await touchMoveTo(fingers, fingers.map((f, i) => aimClient(G, 0, cells[i])), 6);
    const held = await waitDrags(G, fingers);
    checkHeld(G, 'funds', fingers, held, cells);
    await release([fingers[0].cdpId], false);
    await release([fingers[1].cdpId], false);
    await frames(2);
    const after = await readState(), log = await logRead();
    chk('only the first drop placed (exactly one tower at the first cell)', after.towers.length === 1 && after.towers[0].x === cells[0].x && after.towers[0].y === cells[0].y, { towers: after.towers });
    chk('P1 charged exactly once; no overspend', near(c0 - after.credits[0], fingers[0].cost, 1e-9) && after.credits[0] >= 0 && near(after.spent - st0.spent, fingers[0].cost, 1e-9), { before: c0, after: after.credits[0] });
    chk('second turret was unaffordable at its drop (remaining credits < its cost)', after.credits[0] + 1e-9 < fingers[1].cost, { credits: after.credits[0], cost: fingers[1].cost });
    expectClean('funds after release', after);
    checkLogTrust('funds', log); driftCheck('funds', st0.env, after.env, log);
    return ev;
  };
  const CASE_FN = { multi: caseMulti, samecell: caseSameCell, cancel: caseCancel, focus: caseFocus, funds: caseFunds };

  // ---------------- single-finger release probe (which CDP encoding releases exactly one finger?) ----------------
  const probeRelease = async G => {
    const found = [];
    const mid = cellCenter(G, 13, 7);
    const p1 = toClient(G, mid), p2 = { x: p1.x + 12, y: p1.y };
    // Try schema-compatible changed-point semantics first; older Chromium input paths need S1.
    for (const how of ['S2', 'S1']) {
      await resetMatch();
      const f = [{ cdpId: 91, start: p1 }, { cdpId: 92, start: p2 }];
      await touchDown(f);
      await sleep(60);
      const mapped = await mapPointers(f);
      strat = how;
      const cmds = planRelease([91], how);
      let commandError = null;
      try { for (const c of cmds) await send(c[0], c[1]); } catch (e) { commandError = String(e && e.message || e); }
      await sleep(80);
      const st = await readState(), log = await logRead();
      const ups = log.events.filter(e => e.t === 'pointerup').map(e => e.id);
      const okProbe = !commandError && mapped && ups.length === 1 && ups[0] === f[0].pid && st.pointers === 1 && st.pointerIds[0] === f[1].pid;
      found.push({ how, pointerups: ups, expectedReleased: f[0].pid, expectedRetained: f[1].pid, pointersLeft: st.pointerIds, commandError, ok: okProbe });
      await cancelAllTouches();
      await sleep(60);
      if (okProbe) { result.releaseStrategy = { chosen: how, description: how === 'S1' ? "touchEnd carrying only the released finger" : "touchMove carrying only the remaining fingers", probes: found }; return true; }
    }
    strat = null;
    result.releaseStrategy = { chosen: null, probes: found };
    return false;
  };

  // ---------------- main ----------------
  const run = async () => {
    where = 'context';
    ctxPromise = browser.newContext({ viewport, deviceScaleFactor: dsf, hasTouch: true, isMobile, serviceWorkers: 'block' }).then(c => {
      if (aborted.v) { c.close().catch(() => {}); throw new Error('context resolved after deadline; closing it without use'); }
      return c;
    });
    ctx = await ctxPromise;
    alive();
    await ctx.route('**/*', route => {
      let u = null;
      try { u = new URL(route.request().url()); } catch { u = null; }
      const okProto = u && ['data:', 'blob:', 'about:'].includes(u.protocol);
      const loop = u && ['http:', 'ws:'].includes(u.protocol) && LOOP.includes(u.hostname);
      if (okProto || loop) return route.continue();
      if (result.network.blocked.length < 20) result.network.blocked.push(String(route.request().url()).slice(0, 120));
      return route.abort();
    });
    alive();
    page = await ctx.newPage();
    alive();
    try { cdp = await ctx.newCDPSession(page); } catch (e) { throw new Error('CDP session unavailable (Chromium only): ' + (e && e.message ? e.message : e)); }
    page.on('pageerror', e => { if (result.pageErrors.length < 20) result.pageErrors.push({ where, message: String(e && e.message || e).slice(0, 300) }); });
    page.on('console', m => { if (m.type() !== 'error') return; result.console.errors++; if (result.console.samples.length < 10) result.console.samples.push({ where, text: String(m.text()).slice(0, 200) }); });
    page.on('response', r => {
      let p; try { p = new URL(r.url()); } catch { return; }
      if (r.status() >= 400 && result.network.unexpected.length < 20) result.network.unexpected.push({ where, path: p.pathname, status: r.status() });
    });
    where = 'load';
    await page.goto(url, { waitUntil: 'load', timeout: 20000 });
    for (let i = 0; ; i++) {
      alive();
      const ready = await page.evaluate(() => !!(window.__ga && window.__ga.game && window.__ga.input && window.__ga.layout && document.querySelector('canvas'))).catch(() => false);
      if (ready) break;
      if (i > 200) throw new Error('game did not boot within 20 s');
      await sleep(100);
    }
    await installProbe();
    result.environment = await page.evaluate(() => ({
      userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, pointerCoarse: matchMedia('(pointer: coarse)').matches, hoverNone: matchMedia('(hover: none)').matches,
      dpr: window.devicePixelRatio, inner: [window.innerWidth, window.innerHeight], touchActive: getComputedStyle(document.querySelector('canvas')).touchAction,
    }));
    try { result.environment.browserVersion = browser.version(); } catch { result.environment.browserVersion = null; }
    result.build = await page.evaluate(async () => {
      const out = { href: location.href, swVersion: null, swError: null, devServer: false, mainScript: null, marker: (document.querySelector('meta[name="ga-pwa-smoke"]') || {}).content || null };
      const scripts = Array.from(document.scripts).filter(s => s.src);
      const main = scripts.find(s => s.type === 'module') || scripts[scripts.length - 1] || null;
      out.mainScript = main ? main.src : null;
      out.devServer = scripts.some(s => /\/src\/main\.[jt]s|@vite\/client/.test(s.src));
      try {
        const res = await fetch(new URL('ga-sw.js', location.href).href, { cache: 'no-store' });
        const m = /GA_VERSION\s*=\s*'([^']*)'/.exec(await res.text());
        if (m && m[1] && m[1] !== '__GA_VERSION__') out.swVersion = m[1]; else out.swError = 'GA_VERSION not found';
      } catch (e) { out.swError = String(e && e.message || e).slice(0, 100); }
      return out;
    });
    if (result.build.devServer) result.warnings.push('page looks like a dev server, not a production build');
    if (result.build.swVersion === null) result.warnings.push('build version unavailable: ' + result.build.swError);

    where = 'preflight';
    const g0 = await readGeo();
    need('debug handle exposes input.hooks.button (setup bypass available)', g0.hooksOk);
    await probeRelease(await gotoLayout(layoutIds[0]));
    need('a CDP encoding releases exactly one finger while others stay held', strat !== null, result.releaseStrategy);

    for (const id of layoutIds) {
      alive();
      if (Date.now() - t0 > DEADLINE_MS - 4000) { chk(`layout ${id} started before the deadline`, false); continue; }
      where = id;
      const errsBefore = result.pageErrors.length + result.console.errors;
      const L = { id, observedLayoutId: null, playerCount: null, ok: false, geometry: null, cases: {} };
      result.layouts.push(L);
      try {
        const G = await gotoLayout(id);
        L.observedLayoutId = G.id; L.playerCount = G.playerCount;
        curCase = { n: 0, failed: [] };
        chk('layout reached with the requested id', G.id === id, { want: id, got: G.id });
        chk('docks match the player count', G.docks.length === G.playerCount && G.playerCount === LAYOUT_TABLE.find(l => l[0] === id)[1], { docks: G.docks.length, pc: G.playerCount });
        const slotCss = G.docks.length ? { w: +(slotRect(0, G.slotCount).w * G.docks[0].scale * G.scale).toFixed(1), h: +(slotRect(0, G.slotCount).h * G.docks[0].scale * G.scale).toFixed(1) } : null;
        L.geometry = {
          stage: [G.stageW, G.stageH], fitScale: +G.scale.toFixed(4), canvasCss: [+G.rect.width.toFixed(1), +G.rect.height.toFixed(1)], canvasPx: null, dpr: null,
          cellCssPx: +(G.board.w / (G.rotated ? GRID_H : GRID_W) * G.scale).toFixed(2), touchLiftCssPx: +(LIFT * G.scale).toFixed(2),
          touchLiftCells: +(LIFT / (G.board.w / (G.rotated ? GRID_H : GRID_W))).toFixed(2), dockScales: G.docks.map(d => d.scale), slotCssPx: slotCss, boardRotated: G.rotated, map: G.map,
        };
        const st = await readState();
        L.geometry.canvasPx = st.env.canvasPx; L.geometry.dpr = st.env.dpr;
        L.setup = { checks: curCase.n, failed: curCase.failed.slice() };
        curCase = null;
        for (const name of caseNames) {
          alive();
          if (Date.now() - t0 > DEADLINE_MS - 3000) { curCase = { n: 0, failed: [] }; chk(`case ${name} started before the deadline`, false); L.cases[name] = { status: 'fail', checks: 0, failed: curCase.failed }; curCase = null; continue; }
          where = `${id}/${name}`;
          curCase = { n: 0, failed: [] };
          let evidence = null, threw = null;
          try { evidence = await CASE_FN[name](G); } catch (e) { threw = String(e && e.message || e).slice(0, 200); if (!/^required check failed/.test(threw)) chk('case threw', false, threw); }
          const skipped = evidence && evidence.skipped === true;
          L.cases[name] = { status: skipped ? 'skipped' : (curCase.failed.length || threw ? 'fail' : 'pass'), checks: curCase.n, failed: curCase.failed, evidence };
          curCase = null;
          await liftAll().catch(() => {});
        }
      } catch (e) {
        curCase = null;
        chk('layout run completed', false, String(e && e.message || e).slice(0, 200));
      }
      const newErrs = result.pageErrors.length + result.console.errors - errsBefore;
      L.errors = newErrs;
      L.ok = !Object.values(L.cases).some(c => c.status === 'fail') && L.observedLayoutId === id && newErrs === 0 && caseNames.every(c => L.cases[c]);
    }
    where = 'final';
    chk('no page or console errors during the run', result.pageErrors.length === 0 && result.console.errors === 0, { pageErrors: result.pageErrors.length, console: result.console.errors });
    chk('no blocked (non-loopback) requests', result.network.blocked.length === 0, result.network.blocked);
    const real = result.network.unexpected.filter(x => x.path !== '/favicon.ico');
    chk('no HTTP >= 400 responses (favicon excepted)', real.length === 0, real.slice(0, 5));
    if (result.network.unexpected.length !== real.length) result.warnings.push('favicon.ico returned >= 400');
  };

  // ---------------- deadline + always-bounded cleanup ----------------
  let timer = null;
  const deadline = new Promise((_, rej) => { timer = setTimeout(() => { aborted.v = true; rej(new Error(`deadline ${DEADLINE_MS} ms exceeded`)); }, DEADLINE_MS); });
  const runP = run();
  runP.catch(() => {});
  try { await Promise.race([runP, deadline]); }
  catch (e) { aborted.v = true; fail(`${where}: ${String(e && e.message || e).slice(0, 300)}`); }
  finally {
    clearTimeout(timer);
    aborted.v = true;
    const tc = Date.now();
    const cleanupDeadline = tc + CLEANUP_MS;
    const bounded = (p, label) => Promise.race([p, sleep(Math.max(0, cleanupDeadline - Date.now())).then(() => { throw new Error(label + ' timed out'); })]);
    const cleanup = { cdpDetached: null, contextClosed: null, errors: [] };
    try {
      if (!ctx && ctxPromise) ctx = await bounded(ctxPromise, 'late context');
    } catch (e) { cleanup.errors.push(String(e && e.message || e)); }
    if (cdp) { try { await bounded(cdp.detach(), 'cdp detach'); cleanup.cdpDetached = true; } catch (e) { cleanup.cdpDetached = false; cleanup.errors.push(String(e && e.message || e).slice(0, 120)); } }
    if (ctx) { try { await bounded(ctx.close(), 'context close'); cleanup.contextClosed = true; } catch (e) { cleanup.contextClosed = false; cleanup.errors.push(String(e && e.message || e).slice(0, 120)); } }
    cleanup.ms = Date.now() - tc;
    result.cleanup = cleanup;
    if (cleanup.errors.length || cleanup.contextClosed === false) fail('cleanup: ' + cleanup.errors.join('; '));
  }
  result.durationMs = Date.now() - t0;
  const layoutsRun = result.layouts.length;
  result.ok = result.failures.length === 0 && layoutsRun === layoutIds.length && result.counts.failed === 0 && result.cleanup && result.cleanup.contextClosed === true;
  result.summary = { layoutsRequested: layoutIds.length, layoutsRun, layoutsOk: result.layouts.filter(l => l.ok).length, casesPerLayout: caseNames.length, caseStatus: { pass: 0, fail: 0, skipped: 0 } };
  for (const l of result.layouts) for (const c of Object.values(l.cases)) result.summary.caseStatus[c.status]++;
  return result;
}
