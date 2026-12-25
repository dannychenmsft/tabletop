import { describe, expect, it, vi } from 'vitest';
import { loadData } from '../src/data';
import {
  GamepadRouter, PAD_BUTTON as B, readGamepads, spatialNext, type PadRead, type PadSnapshot,
} from '../src/gamepad';
import { InputController, reasonText, type InputHooks } from '../src/input';
import {
  adaptLayout, boardCellCenter, cycleScreenLayout, laptopLayoutId, LAYOUTS, mapDropdownItemRects, SETTINGS_BUTTON_IDS,
  selectPlayersLayout, settingsButtonRects, SUMMARY_BUTTON_IDS, summaryButtonRects,
  type ButtonId, type PlayerCount,
} from '../src/layout';
import { Game } from '../src/sim/game';
import type { GameData } from '../src/types';
import { laneData } from './helpers';

const W = 1280, H = 800;

function harness(o: { layoutId?: string; fixed?: PlayerCount; data?: GameData } = {}) {
  let layoutIdx = LAYOUTS.findIndex(l => l.id === (o.layoutId ?? '1p-base'));
  let layout = adaptLayout(LAYOUTS[layoutIdx], W, H, 'bottom');
  const setLayout = (idx: number) => { layoutIdx = idx; layout = adaptLayout(LAYOUTS[idx], W, H, 'bottom'); };
  const game = new Game(o.data ?? loadData(), layout.playerCount);
  const toasts: string[] = [], sounds: string[] = [], buttons: string[] = [], counts: number[] = [];
  const flies: { from: number; to: number; amount: number }[] = [];
  let input!: InputController;
  // Mirrors main.ts: map/layout changes keep Settings open but cancel every other interaction.
  const keepSettings = (f: () => void) => { const keep = input.settingsOpen; input.cancelAll(); input.settingsOpen = keep; f(); };
  const relayout = (next: number) => {
    if (next === layoutIdx) return;
    setLayout(next);
    keepSettings(() => game.reset(layout.playerCount));
  };
  const onButton = (id: ButtonId) => {
    buttons.push(id);
    switch (id) {
      case 'wave': game.launchWave(); break;
      case 'pause': game.togglePause(); break;
      case 'settings': input.toggleSettings(); break;
      case 'close': input.closeSettings(); break;
      case 'map-list': input.toggleMapDropdown(); break;
      case 'map': keepSettings(() => game.setMap(game.mapIndex + 1)); break;
      case 'reset': case 'play-again': input.cancelAll(); game.reset(); break;
      case 'next-map': input.cancelAll(); game.setMap(game.mapIndex + 1); break;
      case 'add-waves': if (game.addMoreWaves(5)) input.cancelAll(); break;
      case 'p1': case 'p2': case 'p3': case 'p4': relayout(selectPlayersLayout(layoutIdx, Number(id[1]) as PlayerCount)); break;
      case 'screen': relayout(cycleScreenLayout(layoutIdx)); break;
      default: break;
    }
  };
  const hooks: InputHooks = {
    toast: m => { toasts.push(m); },
    button: onButton,
    selectMap: i => keepSettings(() => game.setMap(i)),
    creditFly: (from, to, amount) => { flies.push({ from, to, amount }); },
    sound: ev => { sounds.push(ev); },
  };
  input = new InputController(game, () => layout, hooks);
  const router = new GamepadRouter(game, () => layout, input, {
    ...hooks,
    applyControllerCount: count => {
      counts.push(count);
      setLayout(LAYOUTS.findIndex(l => l.id === laptopLayoutId(count)));
      keepSettings(() => game.reset(count));
    },
  }, { fixedCount: o.fixed ?? null });

  const pads = new Map<number, PadSnapshot>();
  let now = 1000;
  const frame = (f: { focused?: boolean; dt?: number; read?: PadRead } = {}) => {
    now += f.dt ?? 16;
    router.update(f.read ?? { status: 'ok', pads: [...pads.values()], error: null }, now, f.focused ?? true);
  };
  const connect = (index: number, id = `Xbox Wireless Controller #${index}`, mapping = 'standard') => {
    pads.set(index, {
      index, id, connected: true, mapping, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    });
  };
  const hold = (index: number, button: number, on = true) => {
    const b = pads.get(index)!.buttons[button];
    b.pressed = on;
    b.value = on ? 1 : 0;
  };
  const press = (idx: number | number[], button: number) => {
    const list = Array.isArray(idx) ? idx : [idx];
    for (const i of list) hold(i, button);
    frame();
    for (const i of list) hold(i, button, false);
    frame();
  };
  const stick = (index: number, x: number, y: number) => {
    const a = pads.get(index)!.axes;
    a[0] = x;
    a[1] = y;
  };
  const join = (...idxs: number[]) => {
    for (const i of idxs) if (!pads.has(i)) connect(i);
    press(idxs, B.A);
  };
  const player = (p: number) => router.players[p];
  /** Presses D-pad down until the player's open menu focuses `id`. */
  const menuTo = (pad: number, p: number, id: string) => {
    for (let i = 0; i < 8 && player(p).menu?.focus !== id; i++) press(pad, B.DOWN);
    expect(player(p).menu?.focus).toBe(id);
  };
  return {
    game, input, router, toasts, sounds, buttons, counts, flies, pads, onButton,
    frame, connect, hold, press, stick, join, player, menuTo, layout: () => layout,
  };
}

function legalCell(game: Game, owner: number, skip: { x: number; y: number }[] = []): { x: number; y: number } {
  for (let y = 0; y < game.h; y++) {
    for (let x = 0; x < game.w; x++) {
      if (skip.some(s => s.x === x && s.y === y)) continue;
      if (game.check(owner, 'pulse', x, y).ok) return { x, y };
    }
  }
  throw new Error('no legal cell');
}

describe('controller auto-join setup', () => {
  it('keeps the touch default until a standard pad presses A', () => {
    const h = harness();
    const run0 = h.game.runId;
    h.frame();
    h.frame({ read: readGamepads({}) });
    expect(h.router.api).toBe('absent');
    h.connect(0);
    h.press(0, B.B);
    h.stick(0, 1, 0);
    h.frame();
    expect(h.router.mode).toBe('touch');
    expect(h.router.pendingPads()).toBe(1);
    expect(h.layout().id).toBe('1p-base');
    expect(h.game.runId).toBe(run0);
    expect(h.toasts).toEqual([]);
  });

  it('joins 1 -> 2 -> 3 -> 4 controllers into matching upright laptop layouts without building', () => {
    const h = harness();
    for (let i = 0; i < 4; i++) {
      h.join(i);
      expect(h.layout().id).toBe(`${i + 1}p-laptop`);
      expect(h.game.playerCount).toBe(i + 1);
      expect(h.player(i)).toMatchObject({ joined: true, connected: true, padIndex: i });
    }
    expect(h.counts).toEqual([1, 2, 3, 4]);
    expect(h.router.mode).toBe('auto');
    expect(h.game.towers).toHaveLength(0);
    expect(h.router.untouched).toBe(true);
    expect(new Set(h.router.players.map(p => `${p.cursor.x},${p.cursor.y}`)).size).toBe(4);
    expect(h.router.host).toBe(0);
  });

  it('processes four same-frame joins on sparse pad indices; held join presses never build', () => {
    const h = harness();
    const idx = [0, 2, 5, 7];
    for (const i of idx) { h.connect(i); h.hold(i, B.A); }
    h.frame();
    expect(h.layout().id).toBe('4p-laptop');
    expect(h.counts).toEqual([4]);
    expect(h.router.players.map(p => p.padIndex)).toEqual(idx);
    for (let f = 0; f < 10; f++) h.frame();
    expect(h.game.towers).toHaveLength(0);
    for (const i of idx) h.hold(i, B.A, false);
    h.frame();
    h.player(2).cursor = legalCell(h.game, 2);
    h.press(5, B.A);
    expect(h.game.towers.map(t => t.owner)).toEqual([2]);
  });

  it('a join that changes the count drops another pad\'s same-frame A; a fixed-count join does not', () => {
    const auto = harness();
    auto.join(0);
    auto.player(0).cursor = legalCell(auto.game, 0);
    auto.connect(1);
    auto.hold(0, B.A);
    auto.hold(1, B.A);
    auto.frame();
    auto.frame();
    expect(auto.layout().id).toBe('2p-laptop');
    expect(auto.game.towers).toHaveLength(0);
    auto.hold(0, B.A, false);
    auto.hold(1, B.A, false);
    auto.frame();
    auto.press(0, B.A);
    expect(auto.game.towers.map(t => t.owner)).toEqual([0]);

    const fixed = harness({ layoutId: '2p-laptop', fixed: 2 });
    fixed.join(0);
    fixed.player(0).cursor = legalCell(fixed.game, 0);
    fixed.player(1).cursor = { ...fixed.player(0).cursor };
    const p2Credits = fixed.game.credits[1];
    fixed.connect(1);
    fixed.hold(0, B.A);
    fixed.hold(1, B.A);
    for (let f = 0; f < 5; f++) fixed.frame();
    expect(fixed.player(1).joined).toBe(true);
    expect(fixed.game.towers.map(t => t.owner)).toEqual([0]);
    expect(fixed.game.credits[1]).toBe(p2Credits);
    expect(fixed.layout().id).toBe('2p-laptop');
  });

  it('locks the count once the run is touched (sell and give-back included) until a reset', () => {
    const h = harness();
    h.join(0, 1);
    h.player(0).cursor = legalCell(h.game, 0);
    h.press(0, B.A);
    h.press(0, B.A);
    expect(h.player(0).menu?.kind).toBe('tower');
    h.menuTo(0, 0, 'sell');
    h.press(0, B.A);
    h.menuTo(0, 0, 'confirm');
    h.press(0, B.A);
    expect(h.game.towers).toHaveLength(0);
    expect(h.router.untouched).toBe(false);
    h.connect(2);
    h.press(2, B.A);
    expect(h.toasts).toContain('Match in progress (2P): reset from Settings to add players');
    expect(h.game.playerCount).toBe(2);
    expect(h.router.debugState().pads.find(p => p.index === 2)?.player).toBeNull();

    h.onButton('reset');
    h.frame();
    expect(h.router.untouched).toBe(true);
    h.press(2, B.A);
    expect(h.layout().id).toBe('3p-laptop');

    // Two players swapping equal gifts in one frame leave equal wallets but still touch the run.
    h.press([0, 1], B.Y);
    h.hold(0, B.A);
    h.hold(1, B.A);
    h.frame();
    expect(h.game.credits[0]).toBe(h.game.credits[1]);
    expect(h.flies).toHaveLength(2);
    expect(h.router.untouched).toBe(false);
  });
});

describe('controller hotplug', () => {
  it('renumbers seats and follows the joined count before anything is built', () => {
    const h = harness();
    h.join(0, 1, 2, 3);
    h.pads.delete(3); // fourth disconnect: 4 -> 3
    h.frame();
    expect(h.layout().id).toBe('3p-laptop');
    h.pads.delete(1); // middle disconnect: P3 moves into the P2 seat, 3 -> 2
    h.frame();
    expect(h.layout().id).toBe('2p-laptop');
    expect(h.router.players.map(p => [p.joined, p.padIndex])).toEqual([[true, 0], [true, 2], [false, null], [false, null]]);
    expect(h.router.debugState().pads.find(p => p.index === 2)?.player).toBe(1);
    expect(h.toasts).toContain('P3 is now P2');
    h.frame();
    h.player(1).cursor = legalCell(h.game, 1);
    h.press(2, B.A); // the renumbered pad acts for its new seat
    expect(h.game.towers.map(t => t.owner)).toEqual([1]);

    const g = harness();
    g.join(0, 1, 2);
    g.pads.delete(0); // host leaves: the others shift down and the next pad becomes host
    g.frame();
    expect(g.layout().id).toBe('2p-laptop');
    expect(g.router.players.map(p => p.padIndex)).toEqual([1, 2, null, null]);
    g.pads.delete(1);
    g.pads.delete(2); // everyone gone: one waiting seat
    g.frame();
    expect(g.layout().id).toBe('1p-laptop');
    expect(g.router.host).toBeNull();
    g.join(9);
    expect(g.player(0)).toMatchObject({ joined: true, padIndex: 9 });
    g.join(4);
    expect(g.layout().id).toBe('2p-laptop');
  });

  it('after building, a disconnect pauses and reserves the seat and wallet; rejoin on a new index is latched', () => {
    const h = harness();
    h.join(0, 1);
    h.player(1).cursor = legalCell(h.game, 1);
    h.press(1, B.A);
    h.press(0, B.MENU);
    expect(h.game.paused).toBe(false);
    const credits = h.game.credits[1];
    const cursor = { ...h.player(1).cursor };
    const id = h.pads.get(1)!.id;
    h.pads.delete(1);
    h.frame();
    expect(h.game.paused).toBe(true);
    expect(h.player(1)).toMatchObject({ joined: true, connected: false });
    expect(h.game.playerCount).toBe(2);
    expect(h.toasts).toContain('P2 controller disconnected - paused. Press A on a controller to rejoin');

    h.connect(4); // an unrelated pad cannot add a third player to the touched run
    h.connect(3, id);
    h.hold(3, B.A);
    for (let f = 0; f < 5; f++) h.frame();
    expect(h.player(1)).toMatchObject({ connected: true, padIndex: 3, cursor });
    expect(h.toasts).toContain('P2 reconnected');
    expect(h.game.towers).toHaveLength(1);
    expect(h.game.credits[1]).toBe(credits);
    h.hold(3, B.A, false);
    h.frame();
    h.press(3, B.RB);
    expect(h.player(1).turretId).toBe('plasma');
    h.press(4, B.A);
    expect(h.game.playerCount).toBe(2);
    expect(h.toasts).toContain('Match in progress (2P): reset from Settings to add players');
  });

  it('degrades cleanly for unsupported mappings and an absent or throwing API', () => {
    const h = harness();
    h.connect(0, 'Generic USB Joystick', '');
    h.press(0, B.A);
    h.press(0, B.A);
    expect(h.router.mode).toBe('touch');
    expect(h.router.unsupportedPads()).toBe(1);
    expect(h.toasts.filter(t => t.includes('not supported'))).toHaveLength(1);

    expect(readGamepads(undefined).status).toBe('absent');
    const thrown = readGamepads({ getGamepads() { throw new Error('blocked by policy'); } });
    expect(thrown).toEqual({ status: 'error', pads: [], error: 'blocked by policy' });
    const sparse = readGamepads({
      getGamepads: () => [null, { index: 1, id: 'x', connected: true, mapping: 'standard', buttons: [{ pressed: true, value: 1 }], axes: [NaN, 0.5] },
        { index: 2, id: 'y', connected: false }],
    });
    expect(sparse.pads.map(p => [p.index, p.axes])).toEqual([[1, [0, 0.5]]]);

    const f = harness({ layoutId: '1p-laptop', fixed: 1 });
    f.join(0);
    f.press(0, B.MENU);
    f.frame({ read: thrown });
    expect(f.router.debugState()).toMatchObject({ api: 'error', apiError: 'blocked by policy' });
    expect(f.player(0).connected).toBe(false);
    expect(f.game.paused).toBe(true);
    f.join(0);
    expect(f.player(0)).toMatchObject({ connected: true, padIndex: 0 });
  });
});

describe('controller board play', () => {
  it('uses a stick deadzone, delayed D-pad/stick repeat and a bounded dt', () => {
    const h = harness({ layoutId: '1p-laptop', fixed: 1 });
    h.join(0);
    const p = h.player(0);
    p.cursor = { x: 10, y: 8 };
    h.stick(0, 0.3, 0.1);
    for (let f = 0; f < 10; f++) h.frame();
    expect(p.cursor).toEqual({ x: 10, y: 8 });
    h.stick(0, 0.6, 0);
    h.frame();
    expect(p.cursor.x).toBe(11);
    for (let f = 0; f < 17; f++) h.frame();
    expect(p.cursor.x).toBe(11);
    h.frame();
    expect(p.cursor.x).toBe(12);
    h.stick(0, 0, 0);
    h.frame();
    h.stick(0, 0.5, 0.5);
    h.frame();
    expect(p.cursor).toEqual({ x: 13, y: 9 });
    h.stick(0, 0, 0);
    h.frame();
    h.hold(0, B.RIGHT);
    h.frame();
    for (let f = 0; f < 3; f++) h.frame({ dt: 10_000 }); // a suspended tab resumes without a burst of steps
    expect(p.cursor.x).toBe(15);
    h.hold(0, B.RIGHT, false);
    p.cursor = { x: 0, y: 0 };
    h.press(0, B.LEFT);
    h.press(0, B.UP);
    expect(p.cursor).toEqual({ x: 0, y: 0 });
  });

  it('builds once per A press, cycles every active tower with LB/RB and caches previews', () => {
    const h = harness({ layoutId: '1p-laptop', fixed: 1 });
    h.join(0);
    const p = h.player(0);
    const first = legalCell(h.game, 0);
    p.cursor = { ...first };
    const before = h.game.credits[0];
    h.hold(0, B.A);
    for (let f = 0; f < 30; f++) h.frame();
    p.cursor = legalCell(h.game, 0, [first]);
    h.frame();
    expect(h.game.towers).toHaveLength(1);
    expect(h.game.credits[0]).toBe(before - h.game.turretById.get('pulse')!.cost);
    expect(h.sounds.filter(s => s === 'ui-place')).toHaveLength(1);
    h.hold(0, B.A, false);
    h.frame();

    h.press(0, B.RB);
    expect(p.turretId).toBe('plasma');
    h.press(0, B.LB);
    h.press(0, B.LB);
    expect(p.turretId).toBe('swarm');

    const spy = vi.spyOn(h.game, 'check');
    for (let f = 0; f < 20; f++) h.frame();
    expect(spy.mock.calls.length).toBeGreaterThan(0);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
    spy.mockRestore();

    h.game.setMap(h.game.maps.findIndex(m => m.mechanic === 'mars-storms'));
    h.frame();
    p.turretId = 'pulse';
    h.press(0, B.LB);
    expect(p.turretId).toBe('healer');
  });

  it('resolves a contested same-frame cell through Game: one tower, one debit', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    const cell = legalCell(h.game, 0);
    h.player(0).cursor = { ...cell };
    h.player(1).cursor = { ...cell };
    const c0 = h.game.credits[0], c1 = h.game.credits[1];
    h.press([0, 1], B.A);
    expect(h.game.towers.map(t => [t.owner, t.x, t.y])).toEqual([[0, cell.x, cell.y]]);
    expect(h.game.credits[0]).toBeLessThan(c0);
    expect(h.game.credits[1]).toBe(c1);
    expect(h.toasts).toContain("P1's tower");
  });

  it('shows and enforces Game placement rules (path blocking, funds)', () => {
    const h = harness({ layoutId: '1p-laptop', fixed: 1, data: laneData() });
    h.join(0);
    const p = h.player(0);
    p.cursor = { x: 2, y: 0 };
    h.frame();
    expect(p.preview).toMatchObject({ ok: true });
    h.press(0, B.A);
    p.cursor = { x: 2, y: 2 };
    h.frame();
    expect(p.preview).toMatchObject({ ok: false, reason: 'blocks-path' });
    h.press(0, B.A);
    expect(h.toasts.at(-1)).toBe(reasonText('blocks-path', h.game.currentMap.theme));
    h.game.credits[0] = 0;
    p.cursor = { x: 4, y: 0 };
    h.press(0, B.A);
    expect(h.toasts.at(-1)).toBe(reasonText('funds', h.game.currentMap.theme));
    expect(h.game.towers).toHaveLength(1);
    expect(h.sounds.at(-1)).toBe('ui-error');
  });

  it('opens actions only for the player\'s own tower; sell needs confirmation and B backs out', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    const p2Credits = h.game.credits[1];
    const cell = legalCell(h.game, 0);
    h.player(0).cursor = { ...cell };
    h.press(0, B.A);
    const tower = h.game.towers[0];
    h.player(1).cursor = { ...cell };
    h.press(1, B.A);
    expect(h.player(1).menu).toBeNull();
    expect(h.toasts.at(-1)).toBe("P1's tower");

    h.press(0, B.A);
    expect(h.player(0).menu).toMatchObject({ kind: 'tower', focus: 'upgrade' });
    h.press(0, B.B);
    expect(h.player(0).menu).toBeNull();
    h.press(0, B.A);
    h.menuTo(0, 0, 'priority');
    const prio = tower.priority;
    h.press(0, B.A);
    expect(tower.priority).not.toBe(prio);
    h.menuTo(0, 0, 'upgrade');
    h.press(0, B.A);
    expect(tower.tier).toBe(1);
    expect(h.player(0).menu).toBeNull();

    tower.hp = 40;
    h.press(0, B.A);
    expect(h.router.menuItems(h.player(0)).map(i => i.id)).toEqual(['upgrade', 'priority', 'repair', 'sell', 'close']);
    h.menuTo(0, 0, 'repair');
    const beforeRepair = h.game.credits[0];
    h.press(0, B.A);
    expect(tower.hp).toBe(tower.maxHp);
    expect(h.game.credits[0]).toBeLessThan(beforeRepair);

    h.press(0, B.A);
    h.menuTo(0, 0, 'sell');
    h.press(0, B.A);
    expect(h.player(0).menu).toMatchObject({ kind: 'sell-confirm', focus: 'cancel' });
    h.press(0, B.B);
    expect(h.player(0).menu).toMatchObject({ kind: 'tower', focus: 'sell' });
    h.press(0, B.A);
    h.press(0, B.A); // "Keep tower" is the default
    expect(h.game.towers).toHaveLength(1);
    h.press(0, B.A);
    h.menuTo(0, 0, 'confirm');
    const beforeSell = h.game.credits[0];
    h.press(0, B.A);
    expect(h.game.towers).toHaveLength(0);
    expect(h.game.credits[0]).toBeGreaterThan(beforeSell);
    expect(h.game.credits[1]).toBe(p2Credits);
  });

  it('shares the selected amount from the own wallet to a chosen teammate', () => {
    const h = harness({ layoutId: '3p-laptop', fixed: 3 });
    h.join(0, 1, 2);
    const [c0, c1, c2] = h.game.credits;
    h.press(0, B.Y);
    expect(h.router.menuItems(h.player(0)).map(i => i.id)).toEqual(['give-1', 'give-2', 'amount', 'close']);
    h.menuTo(0, 0, 'give-2');
    h.press(0, B.A);
    const amount = h.input.shareAmount(0);
    expect(h.game.credits).toEqual([c0 - amount, c1, c2 + amount]);
    expect(h.flies).toEqual([{ from: 0, to: 2, amount }]);
    h.menuTo(0, 0, 'amount');
    h.press(0, B.A);
    expect(h.input.shareAmount(0)).not.toBe(amount);
    h.press(0, B.B);
    expect(h.player(0).menu).toBeNull();

    const solo = harness({ layoutId: '1p-laptop', fixed: 1 });
    solo.join(0);
    solo.press(0, B.Y);
    expect(solo.player(0).menu).toBeNull();
    expect(solo.toasts.at(-1)).toBe('No teammates to share with');
  });

  it('keeps movement screen-relative on a rotated board', () => {
    const h = harness({ layoutId: '2p-phone', fixed: 2 });
    expect(h.layout().boardRotated).toBe(true);
    h.join(0);
    const p = h.player(0);
    p.cursor = { x: 10, y: 8 };
    const pos = () => boardCellCenter(h.layout().board, p.cursor.x, p.cursor.y, true);
    const a = pos();
    h.press(0, B.RIGHT);
    const b = pos();
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.y).toBeCloseTo(a.y);
    h.press(0, B.DOWN);
    const c = pos();
    expect(c.y).toBeGreaterThan(b.y);
    expect(c.x).toBeCloseTo(b.x);
  });
});

describe('controller lifecycle and shared actions', () => {
  it('never acts while unfocused and requires a release after refocus', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.player(1).cursor = legalCell(h.game, 1);
    h.press(0, B.Y);
    expect(h.player(0).menu?.kind).toBe('share');
    h.frame({ focused: false });
    expect(h.player(0).menu).toBeNull();
    expect(h.game.paused).toBe(true);
    h.hold(0, B.MENU);
    h.hold(1, B.A);
    for (let f = 0; f < 5; f++) h.frame({ focused: false });
    h.frame();
    h.frame();
    expect(h.game.paused).toBe(true);
    expect(h.game.towers).toHaveLength(0);
    h.hold(0, B.MENU, false);
    h.hold(1, B.A, false);
    h.frame();
    h.press(0, B.MENU);
    expect(h.game.paused).toBe(false);
    h.press(1, B.A);
    expect(h.game.towers).toHaveLength(1);
  });

  it('suspends immediately on focus loss even when no unfocused poll runs before the return', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.player(1).cursor = legalCell(h.game, 1);
    h.press(0, B.Y);
    h.router.suspend(); // blur / hidden tab: the ticker may not run again until the page is back
    expect(h.player(0).menu).toBeNull();
    h.hold(1, B.A); // pressed while away
    h.hold(0, B.X);
    h.frame();
    h.frame();
    expect(h.game.towers).toHaveLength(0);
    expect(h.game.waveCursor).toBe(0);
    h.hold(1, B.A, false);
    h.hold(0, B.X, false);
    h.frame();
    h.press(1, B.A);
    expect(h.game.towers).toHaveLength(1);
  });

  it('drops held actions across external resets, layout changes and a same-frame Settings open', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.player(1).cursor = legalCell(h.game, 1);
    h.onButton('reset');
    h.hold(1, B.A);
    h.frame();
    h.frame();
    expect(h.game.towers).toHaveLength(0);
    h.hold(1, B.A, false);
    h.frame();

    h.hold(0, B.VIEW);
    h.hold(1, B.A);
    h.frame();
    expect(h.input.settingsOpen).toBe(true);
    expect(h.game.towers).toHaveLength(0);
    h.hold(0, B.VIEW, false);
    h.frame();
    h.router.settingsFocus = 'screen';
    h.press(0, B.A);
    expect(h.layout().id).not.toBe('2p-laptop');
    expect(h.input.settingsOpen).toBe(true);
    h.press(0, B.B);
    expect(h.input.settingsOpen).toBe(false);
    h.frame();
    expect(h.game.towers).toHaveLength(0);
    h.hold(1, B.A, false);
    h.frame();
    h.press(1, B.A);
    expect(h.game.towers.map(t => t.owner)).toEqual([1]);
  });

  it('lets only the host drive Settings and the map list', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.press(1, B.VIEW);
    expect(h.input.settingsOpen).toBe(false);
    h.press(0, B.VIEW);
    expect(h.input.settingsOpen).toBe(true);
    expect(h.router.settingsFocus).toBe('map');
    h.press(1, B.B);
    expect(h.input.settingsOpen).toBe(true);
    h.press(0, B.A);
    expect(h.game.mapIndex).toBe(1);
    expect(h.router.settingsFocus).toBe('map');
    const rects = settingsButtonRects(h.layout());
    const right = spatialNext(SETTINGS_BUTTON_IDS.map(key => ({ key, rect: rects[key] })), 'map', 1, 0);
    h.press(0, B.RIGHT);
    expect(right).not.toBe('map');
    expect(h.router.settingsFocus).toBe(right);

    h.router.settingsFocus = 'map-list';
    h.press(0, B.A);
    expect(h.input.mapDropdownOpen).toBe(true);
    expect(h.router.mapFocus).toBe(1);
    const items = mapDropdownItemRects(h.layout(), h.game.maps.length).map((rect, key) => ({ key, rect }));
    const below = spatialNext(items, 1, 0, 1);
    h.press(0, B.DOWN);
    expect(h.router.debugState().mapFocus).toBe(below);
    h.press(0, B.A);
    expect(h.game.mapIndex).toBe(below);
    expect(h.input.mapDropdownOpen).toBe(false);
    expect(h.input.settingsOpen).toBe(true);
    h.router.settingsFocus = 'map-list';
    h.press(0, B.A);
    h.press(0, B.B);
    expect(h.input.mapDropdownOpen).toBe(false);
    expect(h.router.settingsFocus).toBe('map-list');
    h.press(0, B.B);
    expect(h.input.settingsOpen).toBe(false);
    expect(h.buttons.at(-1)).toBe('close');
  });

  it('navigates the summary with the host pad and blocks stale builds into the next run', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.player(1).cursor = legalCell(h.game, 1);
    h.game.over = 'won';
    h.frame();
    expect(h.router.debugState().summaryFocus).toBe('play-again');
    h.press(1, B.A);
    expect(h.buttons).not.toContain('play-again');
    const rects = summaryButtonRects(h.layout());
    const left = spatialNext(SUMMARY_BUTTON_IDS.map(key => ({ key, rect: rects[key] })), 'play-again', -1, 0);
    h.press(0, B.LEFT);
    expect(h.router.summaryFocus).toBe(left);
    h.router.summaryFocus = 'play-again';
    const run = h.game.runId;
    h.hold(0, B.A);
    h.hold(1, B.A);
    h.frame();
    h.frame();
    expect(h.game.runId).toBe(run + 1);
    expect(h.game.over).toBeNull();
    expect(h.game.towers).toHaveLength(0);

    h.hold(0, B.A, false);
    h.hold(1, B.A, false);
    h.game.over = 'lost';
    h.frame();
    for (const d of [B.LEFT, B.RIGHT, B.UP, B.DOWN, B.LEFT]) {
      h.press(0, d);
      expect(h.router.summaryFocus).not.toBe('add-waves');
    }
  });

  it('coalesces simultaneous wave and pause presses from different pads', () => {
    const h = harness({ layoutId: '2p-laptop', fixed: 2 });
    h.join(0, 1);
    h.press([0, 1], B.X);
    expect(h.game.waveCursor).toBe(1);
    h.hold(1, B.X);
    h.frame({ dt: 100 });
    h.hold(1, B.X, false);
    h.frame({ dt: 600 });
    expect(h.game.waveCursor).toBe(1);
    h.press(1, B.X);
    expect(h.game.waveCursor).toBe(2);
    const paused = h.game.paused;
    h.press([0, 1], B.MENU);
    expect(h.game.paused).toBe(!paused);
    expect(h.buttons.filter(b => b === 'pause')).toHaveLength(1);
  });
});
