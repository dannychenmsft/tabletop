// Gamepad (Xbox / standard-mapping) controller router. Pure logic driven by supplied snapshots so it can be tested
// without a browser; main.ts feeds it `readGamepads(navigator)` once per frame. Every game mutation goes through the
// same authoritative Game APIs as touch (tryPlace, upgradeTower, sellTower, transferCredits, ...) or the shared
// ButtonId callbacks, so placement legality, funds and ownership are never re-implemented here.
import type { InputController, InputHooks } from './input';
import { CREDIT_MIN_TRANSFER, reasonText } from './input';
import {
  activeTurretOrder, boardCellCenter, creditChipRect, dockToWorld, mapDropdownItemRects, SETTINGS_BUTTON_IDS,
  settingsButtonRects, SUMMARY_BUTTON_IDS, summaryButtonRects,
  type LayoutDef, type PlayerCount, type Rect, type SettingsButtonId, type SummaryButtonId,
} from './layout';
import { SELL_RATE, type Game } from './sim/game';

/** W3C "standard" gamepad mapping indices (Xbox labels). */
export const PAD_BUTTON = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
} as const;
export const MAX_PAD_PLAYERS = 4;
export const STICK_DEADZONE = 0.35;
export const REPEAT_DELAY = 0.28;
export const REPEAT_INTERVAL = 0.085;
export const MAX_PAD_DT = 0.1;
export const SHARED_ACTION_WINDOW_MS = 500;
export const PREVIEW_REFRESH_MS = 120;
const TRACKED_BUTTONS = 16; // standard indices 0..15; 16 (Guide) belongs to the OS
const DIAGONAL_K = Math.sin(Math.PI / 8); // equal 45-degree sectors for 8-way stick directions

export interface PadButtonSnapshot { pressed: boolean; value: number }
export interface PadSnapshot {
  index: number;
  id: string;
  connected: boolean;
  mapping: string;
  buttons: PadButtonSnapshot[];
  axes: number[];
}
export type PadApiStatus = 'ok' | 'absent' | 'error';
export interface PadRead { status: PadApiStatus; pads: PadSnapshot[]; error: string | null }

interface GamepadLike {
  index?: number; id?: string; connected?: boolean; mapping?: string;
  buttons?: ArrayLike<{ pressed?: boolean; value?: number } | null>; axes?: ArrayLike<number>;
}

/** Copies `navigator.getGamepads()` into plain snapshots; an absent or throwing API is reported, never thrown. */
export function readGamepads(nav: unknown): PadRead {
  const getter = (nav as { getGamepads?: unknown } | null | undefined)?.getGamepads;
  if (typeof getter !== 'function') return { status: 'absent', pads: [], error: null };
  let list: ArrayLike<GamepadLike | null> | null | undefined;
  try {
    list = getter.call(nav) as ArrayLike<GamepadLike | null> | null | undefined;
  } catch (e) {
    return { status: 'error', pads: [], error: e instanceof Error ? e.message : String(e) };
  }
  const pads: PadSnapshot[] = [];
  const len = list && typeof list.length === 'number' ? list.length : 0;
  for (let i = 0; i < len; i++) {
    const g = list![i];
    if (!g || !g.connected) continue;
    try {
      pads.push({
        index: typeof g.index === 'number' ? g.index : i,
        id: String(g.id ?? ''),
        connected: true,
        mapping: String(g.mapping ?? ''),
        buttons: Array.from(g.buttons ?? [], b => ({ pressed: !!b?.pressed, value: Number(b?.value) || 0 })),
        axes: Array.from(g.axes ?? [], a => (Number.isFinite(a) ? Number(a) : 0)),
      });
    } catch { /* malformed pad object: skip it */ }
  }
  return { status: 'ok', pads, error: null };
}

/** A run is untouched until any placement, economy change, wave launch, stress setup or result happens. */
export function isUntouchedRun(g: Game): boolean {
  if (g.over !== null || g.launched || g.mode !== 'normal' || g.waveCursor !== 0) return false;
  if (g.towers.length || g.enemies.length || g.spawners.length) return false;
  const l = g.ledger;
  if (l.spent !== 0 || l.granted !== 0 || l.bounty !== 0 || l.refunded !== 0) return false;
  const first = g.credits[0];
  return g.credits.every(c => Math.abs(c - first) < 1e-6);
}

export type PadMenuKind = 'tower' | 'sell-confirm' | 'share';
export interface PadMenuItem { id: string; label: string; enabled: boolean }
export interface PadMenu { kind: PadMenuKind; towerId: number; focus: string }
export interface PadPreview { key: string; at: number; ok: boolean; reason: string }
export interface PadPlayer {
  player: number;
  joined: boolean;
  connected: boolean;
  padIndex: number | null;
  padId: string;
  cursor: { x: number; y: number };
  turretId: string;
  menu: PadMenu | null;
  preview: PadPreview | null;
}
interface MoveState { dx: number; dy: number; t: number; next: number }
interface PadTrack {
  index: number;
  id: string;
  mapping: string;
  supported: boolean;
  player: number | null;
  snap: PadSnapshot;
  prev: boolean[];
  /** A latched button must read released (while focused) before it can fire again. */
  latch: boolean[];
  stickLatch: boolean;
  move: MoveState;
  warned: boolean;
}

export interface GamepadRouterHooks extends Pick<InputHooks, 'toast' | 'button' | 'selectMap' | 'creditFly' | 'sound'> {
  /** Switch to the upright laptop layout for `count` players and reset the (untouched) run. */
  applyControllerCount?(count: PlayerCount): void;
}
export type PadMode = 'touch' | 'auto' | 'fixed';
export interface GamepadRouterOptions {
  /** `?controllers=N`: the laptop layout/count is fixed by the URL and joins never change it. */
  fixedCount?: PlayerCount | null;
}
type RouterInput = Pick<InputController, 'settingsOpen' | 'mapDropdownOpen' | 'shareAmount' | 'cycleShareAmount'>;

function pressed(s: PadSnapshot, i: number): boolean {
  const b = s.buttons[i];
  return !!b && (b.pressed || b.value > 0.5);
}
function readDir(s: PadSnapshot): { dx: number; dy: number } {
  const dx = (pressed(s, PAD_BUTTON.RIGHT) ? 1 : 0) - (pressed(s, PAD_BUTTON.LEFT) ? 1 : 0);
  const dy = (pressed(s, PAD_BUTTON.DOWN) ? 1 : 0) - (pressed(s, PAD_BUTTON.UP) ? 1 : 0);
  if (dx || dy) return { dx, dy };
  const ax = s.axes[0] ?? 0, ay = s.axes[1] ?? 0;
  const mag = Math.hypot(ax, ay);
  if (!(mag >= STICK_DEADZONE)) return { dx: 0, dy: 0 };
  const k = mag * DIAGONAL_K;
  return { dx: ax >= k ? 1 : ax <= -k ? -1 : 0, dy: ay >= k ? 1 : ay <= -k ? -1 : 0 };
}
function center(r: Rect): { x: number; y: number } { return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; }

/** Moves focus to the nearest item in a screen direction (no wrap). */
export function spatialNext<T>(items: readonly { key: T; rect: Rect }[], current: T, dx: number, dy: number): T {
  const cur = items.find(i => i.key === current);
  if (!cur) return items[0]?.key ?? current;
  if (dx && dy) dx = 0; // menus use the vertical component of a diagonal
  const c = center(cur.rect);
  let best: T = current, bestScore = Infinity;
  for (const it of items) {
    if (it === cur) continue;
    const o = center(it.rect);
    const ddx = o.x - c.x, ddy = o.y - c.y;
    const primary = dx ? ddx * dx : ddy * dy;
    if (primary <= 1) continue;
    const score = primary + 2.5 * (dx ? Math.abs(ddy) : Math.abs(ddx));
    if (score < bestScore) { bestScore = score; best = it.key; }
  }
  return best;
}

export class GamepadRouter {
  readonly players: PadPlayer[] = [];
  private readonly tracks = new Map<number, PadTrack>();
  api: PadApiStatus = 'ok';
  apiError: string | null = null;
  focused = true;
  mode: PadMode;
  readonly fixedCount: PlayerCount | null;
  settingsFocus: SettingsButtonId | null = null;
  mapFocus: number | null = null;
  summaryFocus: SummaryButtonId | null = null;
  private lastNow: number | null = null;
  private seenRunId: number;
  private seenLayoutId: string;
  private seenPlayerCount: number;
  private seenSettingsOpen: boolean;
  private seenOver: string | null;
  private touchedRunId = -1;
  private countDirty = false;
  private readonly lastShared = new Map<string, { at: number; player: number }>();
  private readonly frameShared = new Set<string>();

  constructor(
    private readonly game: Game,
    private readonly getLayout: () => LayoutDef,
    private readonly input: RouterInput,
    private readonly hooks: GamepadRouterHooks,
    opts: GamepadRouterOptions = {},
  ) {
    this.fixedCount = opts.fixedCount ?? null;
    this.mode = this.fixedCount ? 'fixed' : 'touch';
    for (let p = 0; p < MAX_PAD_PLAYERS; p++) {
      this.players.push({
        player: p, joined: false, connected: false, padIndex: null, padId: '',
        cursor: this.defaultCursor(p), turretId: 'pulse', menu: null, preview: null,
      });
    }
    this.seenRunId = game.runId;
    this.seenLayoutId = getLayout().id;
    this.seenPlayerCount = game.playerCount;
    this.seenSettingsOpen = input.settingsOpen;
    this.seenOver = game.over;
  }

  /** Lowest connected joined player; owns Settings and the end-of-match summary. */
  get host(): number | null {
    for (const pl of this.players) if (pl.joined && pl.connected) return pl.player;
    return null;
  }
  /** True while the current run has no placement/economy/wave activity (sticky per run). */
  get untouched(): boolean {
    if (this.touchedRunId === this.game.runId) return false;
    if (!isUntouchedRun(this.game)) { this.touchedRunId = this.game.runId; return false; }
    return true;
  }
  isActive(pl: PadPlayer): boolean { return pl.joined && pl.player < this.game.playerCount; }
  /**
   * Immediate focus-loss/hidden handling (called from blur/visibilitychange). Hidden tabs stop the ticker, so this
   * cannot wait for an unfocused poll: menus close now and every button pressed meanwhile must be released first.
   */
  suspend(): void {
    this.focused = false;
    this.suspendAll();
  }
  /** Standard pads that are connected but not yet assigned to a player. */
  pendingPads(): number {
    let n = 0;
    for (const t of this.tracks.values()) if (t.supported && t.player === null) n++;
    return n;
  }
  unsupportedPads(): number {
    let n = 0;
    for (const t of this.tracks.values()) if (!t.supported) n++;
    return n;
  }
  latched(player: number): boolean {
    for (const t of this.tracks.values()) {
      if (t.player === player) return t.stickLatch || t.latch.some(Boolean);
    }
    return false;
  }

  update(read: PadRead, nowMs: number, focused: boolean): void {
    const dt = this.lastNow === null ? 0 : Math.max(0, Math.min(MAX_PAD_DT, (nowMs - this.lastNow) / 1000));
    this.lastNow = nowMs;
    this.api = read.status;
    this.apiError = read.error;
    this.frameShared.clear();
    void this.untouched; // observe activity from the previous frame before anything else can reset the run

    this.ingest(read.pads);
    this.observeContext();

    if (!focused) {
      if (this.focused) this.suspendAll();
      this.focused = false;
      this.finishFrame();
      return;
    }
    this.focused = true;
    for (const t of this.tracks.values()) {
      for (let i = 0; i < TRACKED_BUTTONS; i++) if (t.latch[i] && !pressed(t.snap, i)) t.latch[i] = false;
      if (t.stickLatch) {
        const d = readDir(t.snap);
        if (!d.dx && !d.dy) t.stickLatch = false;
      }
    }

    // Joins run first so a same-frame count change can never let another pad's held action reach the fresh run.
    const tracks = [...this.tracks.values()].sort((a, b) => a.index - b.index);
    for (const t of tracks) {
      if (t.player !== null) continue;
      if (!t.supported) {
        if (!t.warned && t.snap.buttons.some((_, i) => this.edge(t, i))) {
          t.warned = true;
          this.toastCenter('Controller not supported (needs standard mapping)', false);
        }
        continue;
      }
      if (this.edge(t, PAD_BUTTON.A)) this.join(t);
    }
    if (this.countDirty && this.applyCount()) { this.finishFrame(); return; }

    const host = this.host;
    if (this.input.settingsOpen) {
      if (host !== null) this.settingsNav(this.trackFor(host)!, dt, nowMs);
    } else if (this.game.over !== null) {
      if (host !== null) this.summaryNav(this.trackFor(host)!, dt);
    } else {
      for (const pl of this.players) {
        const t = pl.connected ? this.trackFor(pl.player) : null;
        if (!t) continue;
        this.boardActions(pl, t, dt, nowMs);
        if (this.observeContext()) break;
      }
    }
    this.observeContext();
    for (const pl of this.players) this.refreshPreview(pl, nowMs);
    this.finishFrame();
  }

  /** Items for a player's open controller menu (recomputed from live tower/wallet state). */
  menuItems(pl: PadPlayer): PadMenuItem[] {
    const m = pl.menu;
    if (!m) return [];
    if (m.kind === 'share') {
      const amount = this.shareAmountFor(pl.player);
      const items: PadMenuItem[] = [];
      for (let q = 0; q < this.game.playerCount; q++) {
        if (q === pl.player) continue;
        items.push({ id: `give-${q}`, label: `Give ${amount} cr -> P${q + 1}`, enabled: amount >= CREDIT_MIN_TRANSFER });
      }
      items.push({ id: 'amount', label: `Amount: ${this.input.shareAmount(pl.player)} cr`, enabled: true });
      items.push({ id: 'close', label: 'Close', enabled: true });
      return items;
    }
    const t = this.game.towerById(m.towerId);
    if (!t) return [];
    const refund = (t.invested * SELL_RATE).toFixed(1);
    if (m.kind === 'sell-confirm') {
      return [
        { id: 'cancel', label: 'Keep tower', enabled: true },
        { id: 'confirm', label: `Confirm sell +${refund}`, enabled: true },
      ];
    }
    const up = this.game.nextUpgrade(t);
    const items: PadMenuItem[] = [
      { id: 'upgrade', label: up ? `Upgrade: ${up.name} (${up.cost} cr)` : 'Max tier', enabled: !!up },
      { id: 'priority', label: `Target: ${t.priority.toUpperCase()}`, enabled: true },
    ];
    if (t.hp < t.maxHp) items.push({ id: 'repair', label: `Repair (${this.game.repairCost(t)} cr)`, enabled: true });
    items.push({ id: 'sell', label: `Sell +${refund}...`, enabled: true });
    items.push({ id: 'close', label: 'Close', enabled: true });
    return items;
  }

  /** Plain JSON for automation and debugging (`window.__ga.pads.debugState()`). */
  debugState() {
    const host = this.host;
    return {
      api: this.api,
      apiError: this.apiError,
      focused: this.focused,
      mode: this.mode,
      untouched: this.untouched,
      host,
      layoutId: this.getLayout().id,
      runId: this.game.runId,
      playerCount: this.game.playerCount,
      players: this.players.map(pl => {
        const items = pl.menu ? this.menuItems(pl) : [];
        return {
          player: pl.player,
          label: `P${pl.player + 1}`,
          joined: pl.joined,
          connected: pl.connected,
          padIndex: pl.padIndex,
          padId: pl.padId,
          active: this.isActive(pl),
          cursor: { x: pl.cursor.x, y: pl.cursor.y },
          turretId: pl.turretId,
          latched: this.latched(pl.player),
          menu: pl.menu ? {
            kind: pl.menu.kind,
            towerId: pl.menu.towerId,
            items: items.map(i => i.id),
            focus: Math.max(0, items.findIndex(i => i.id === pl.menu!.focus)),
            focusId: pl.menu.focus,
          } : null,
          preview: pl.preview ? { ok: pl.preview.ok, reason: pl.preview.reason } : null,
        };
      }),
      pads: [...this.tracks.values()].sort((a, b) => a.index - b.index).map(t => ({
        index: t.index, id: t.id, mapping: t.mapping, supported: t.supported, player: t.player,
      })),
      settingsFocus: this.input.settingsOpen && host !== null ? this.settingsFocus : null,
      mapFocus: this.input.settingsOpen && this.input.mapDropdownOpen && host !== null ? this.mapFocus : null,
      summaryFocus: !this.input.settingsOpen && this.game.over !== null && host !== null ? this.summaryFocus : null,
    };
  }

  // ---- connection / lifecycle ------------------------------------------------------------------------------

  private ingest(pads: PadSnapshot[]): void {
    const seen = new Set<number>();
    for (const s of pads) {
      if (!s.connected || seen.has(s.index)) continue;
      seen.add(s.index);
      let t = this.tracks.get(s.index);
      if (t && t.id !== s.id) { this.dropTrack(t); t = undefined; }
      if (!t) {
        t = {
          index: s.index, id: s.id, mapping: s.mapping, supported: s.mapping === 'standard', player: null, snap: s,
          prev: new Array(TRACKED_BUTTONS).fill(false), latch: new Array(TRACKED_BUTTONS).fill(false),
          stickLatch: false, move: { dx: 0, dy: 0, t: 0, next: 0 }, warned: false,
        };
        this.tracks.set(s.index, t);
      }
      t.snap = s;
    }
    for (const t of [...this.tracks.values()]) if (!seen.has(t.index)) this.dropTrack(t);
  }

  private dropTrack(t: PadTrack): void {
    this.tracks.delete(t.index);
    if (t.player === null) return;
    const pl = this.players[t.player];
    pl.connected = false;
    pl.menu = null;
    pl.preview = null;
    const label = `P${pl.player + 1}`;
    if (this.mode !== 'fixed' && this.untouched) {
      pl.joined = false; // fresh setup: free the seat so the player count can follow the controllers
      pl.padIndex = null;
      pl.padId = '';
      this.countDirty = this.mode === 'auto';
      this.toastCenter(`${label} controller disconnected`, false);
    } else if (pl.player < this.game.playerCount && this.game.over === null) {
      this.game.setPaused(true);
      this.toastCenter(`${label} controller disconnected - paused. Press A on a controller to rejoin`, false);
    } else {
      this.toastCenter(`${label} controller disconnected`, false);
    }
  }

  private join(t: PadTrack): void {
    const untouched = this.mode !== 'fixed' && this.untouched;
    const limit = untouched ? MAX_PAD_PLAYERS : this.game.playerCount;
    let slot = this.players.find(pl => pl.joined && !pl.connected && pl.padId === t.id && pl.padIndex === t.index && pl.player < limit);
    slot ??= this.players.find(pl => !(pl.joined && pl.connected) && pl.player < limit);
    this.latchTrack(t); // the join press itself never builds or selects anything
    if (!slot) {
      this.toastCenter(untouched || this.game.playerCount >= MAX_PAD_PLAYERS
        ? 'All 4 controller seats are taken'
        : `Match in progress (${this.game.playerCount}P): reset from Settings to add players`, false);
      return;
    }
    const rejoin = slot.joined;
    slot.joined = true;
    slot.connected = true;
    slot.padIndex = t.index;
    slot.padId = t.id;
    slot.menu = null;
    slot.preview = null;
    if (!rejoin) {
      slot.cursor = this.defaultCursor(slot.player);
      slot.turretId = activeTurretOrder(this.game.currentMap.mechanic)[0];
    }
    t.player = slot.player;
    if (this.mode === 'touch') this.mode = 'auto';
    if (this.mode === 'auto' && untouched) this.countDirty = true;
    this.toastCenter(`P${slot.player + 1} ${rejoin ? 'reconnected' : 'joined'}`, true);
  }

  /**
   * Untouched auto setup: renumber joined controllers onto seats 0..n-1 (a middle disconnect closes the gap) and use
   * n players (at least 1) in the upright laptop layout. Returns true if the run was reset.
   */
  private applyCount(): boolean {
    this.countDirty = false;
    if (this.mode !== 'auto' || !this.untouched) return false;
    const joined = this.players.filter(pl => pl.joined);
    joined.forEach((src, seat) => {
      if (src.player === seat) return;
      const dst = this.players[seat];
      const t = this.trackFor(src.player);
      dst.joined = true;
      dst.connected = src.connected;
      dst.padIndex = src.padIndex;
      dst.padId = src.padId;
      dst.cursor = { ...src.cursor };
      dst.turretId = src.turretId;
      dst.menu = null;
      dst.preview = null;
      if (t) t.player = seat;
      src.joined = false;
      src.connected = false;
      src.padIndex = null;
      src.padId = '';
      src.menu = null;
      src.preview = null;
      this.toastCenter(`P${src.player + 1} is now P${seat + 1}`, true);
    });
    const count = Math.max(1, joined.length) as PlayerCount;
    const layout = this.getLayout();
    if (count === this.game.playerCount && layout.upright && layout.playerCount === count) {
      if (joined.some((pl, seat) => pl.player !== seat)) this.suspendAll();
      return false;
    }
    this.hooks.applyControllerCount?.(count);
    this.observeContext();
    this.suspendAll();
    return true;
  }

  /** Detects run/layout/modal changes made by anyone (touch, mouse or a pad) and drops stale pad state. */
  private observeContext(): boolean {
    const g = this.game, layout = this.getLayout();
    let changed = false;
    if (g.runId !== this.seenRunId || layout.id !== this.seenLayoutId || g.playerCount !== this.seenPlayerCount) {
      this.seenRunId = g.runId;
      this.seenLayoutId = layout.id;
      this.seenPlayerCount = g.playerCount;
      for (const pl of this.players) this.clampCursor(pl);
      changed = true;
    }
    if (this.input.settingsOpen !== this.seenSettingsOpen) {
      this.seenSettingsOpen = this.input.settingsOpen;
      this.settingsFocus = this.input.settingsOpen ? 'map' : null;
      this.mapFocus = null;
      changed = true;
    }
    if (g.over !== this.seenOver) {
      this.seenOver = g.over;
      this.summaryFocus = g.over !== null ? 'play-again' : null;
      changed = true;
    }
    if (changed) this.suspendAll();
    return changed;
  }

  /** Closes menus and requires every pad to release all buttons and centre the stick before acting again. */
  private suspendAll(): void {
    for (const pl of this.players) { pl.menu = null; pl.preview = null; }
    for (const t of this.tracks.values()) this.latchTrack(t);
  }

  private latchTrack(t: PadTrack): void {
    t.latch.fill(true);
    t.stickLatch = true;
    t.move = { dx: 0, dy: 0, t: 0, next: 0 };
  }

  private finishFrame(): void {
    for (const t of this.tracks.values()) {
      for (let i = 0; i < TRACKED_BUTTONS; i++) t.prev[i] = pressed(t.snap, i);
    }
  }

  private edge(t: PadTrack, i: number): boolean {
    return pressed(t.snap, i) && !t.prev[i] && !t.latch[i];
  }

  private trackFor(player: number): PadTrack | null {
    for (const t of this.tracks.values()) if (t.player === player) return t;
    return null;
  }

  /** One immediate step, then auto-repeat; never more than one step per frame. */
  private stepDir(t: PadTrack, dt: number): { dx: number; dy: number } | null {
    if (t.stickLatch) return null;
    const { dx, dy } = readDir(t.snap);
    const m = t.move;
    if (!dx && !dy) { t.move = { dx: 0, dy: 0, t: 0, next: 0 }; return null; }
    if (dx !== m.dx || dy !== m.dy) {
      t.move = { dx, dy, t: 0, next: REPEAT_DELAY };
      return { dx, dy };
    }
    m.t += dt;
    if (m.t < m.next) return null;
    m.next += REPEAT_INTERVAL;
    if (m.next <= m.t) m.next = m.t + REPEAT_INTERVAL;
    return { dx, dy };
  }

  // ---- board play ------------------------------------------------------------------------------------------

  private boardActions(pl: PadPlayer, t: PadTrack, dt: number, now: number): void {
    const g = this.game;
    if (this.edge(t, PAD_BUTTON.MENU) && this.shared('pause', pl.player, now)) {
      this.hooks.button('pause');
      return;
    }
    if (this.edge(t, PAD_BUTTON.VIEW)) {
      if (this.host === pl.player) this.hooks.button('settings');
      else this.toastAt(pl, `Settings: P${(this.host ?? 0) + 1} uses View`, false);
      return;
    }
    if (!this.isActive(pl)) {
      this.stepDir(t, dt);
      if (this.edge(t, PAD_BUTTON.A)) this.toastCenter(`P${pl.player + 1} is not in this ${g.playerCount}P match`, false);
      return;
    }
    if (this.edge(t, PAD_BUTTON.X) && this.shared('wave', pl.player, now)) {
      this.hooks.button('wave');
      return;
    }
    this.validateMenu(pl);
    const dir = this.stepDir(t, dt);
    if (pl.menu) {
      if (dir && dir.dy) this.moveMenuFocus(pl, dir.dy);
      if (this.edge(t, PAD_BUTTON.A)) this.activateMenu(pl);
      else if (this.edge(t, PAD_BUTTON.B)) this.menuBack(pl);
      else if (this.edge(t, PAD_BUTTON.Y) && pl.menu?.kind === 'share') pl.menu = null;
      return;
    }
    if (dir) this.moveCursor(pl, dir.dx, dir.dy);
    if (this.edge(t, PAD_BUTTON.LB)) this.cycleTurret(pl, -1);
    if (this.edge(t, PAD_BUTTON.RB)) this.cycleTurret(pl, 1);
    if (this.edge(t, PAD_BUTTON.Y)) {
      if (g.playerCount < 2) this.toastAt(pl, 'No teammates to share with', false);
      else pl.menu = { kind: 'share', towerId: -1, focus: this.menuFirst(pl, 'share') };
      return;
    }
    if (this.edge(t, PAD_BUTTON.A)) this.cellAction(pl);
  }

  private cellAction(pl: PadPlayer): void {
    const g = this.game;
    const { x, y } = pl.cursor;
    const tower = g.towerAt[g.idx(x, y)];
    const at = this.cellWorld(pl);
    if (tower) {
      if (tower.owner === pl.player) {
        pl.menu = { kind: 'tower', towerId: tower.id, focus: 'upgrade' };
      } else {
        this.hooks.toast(`P${tower.owner + 1}'s tower`, at.x, at.y, false);
        this.hooks.sound?.('ui-error');
      }
      return;
    }
    this.normalizeTurret(pl);
    const r = g.tryPlace(pl.player, pl.turretId, x, y); // authoritative: revalidates funds/paths/occupancy at commit
    this.hooks.toast(reasonText(r.reason, g.currentMap.theme), at.x, at.y, r.ok);
    this.hooks.sound?.(r.ok ? 'ui-place' : 'ui-error');
    pl.preview = null;
  }

  private validateMenu(pl: PadPlayer): void {
    const m = pl.menu;
    if (!m) return;
    if (m.kind === 'share') {
      if (this.game.playerCount < 2) pl.menu = null;
      return;
    }
    const t = this.game.towerById(m.towerId);
    if (!t || t.owner !== pl.player) pl.menu = null;
  }

  private menuFirst(pl: PadPlayer, kind: PadMenuKind): string {
    const saved = pl.menu;
    pl.menu = { kind, towerId: saved?.towerId ?? -1, focus: '' };
    const first = this.menuItems(pl)[0]?.id ?? 'close';
    pl.menu = saved;
    return first;
  }

  private moveMenuFocus(pl: PadPlayer, dy: number): void {
    const items = this.menuItems(pl);
    if (!items.length || !pl.menu) return;
    const i = Math.max(0, items.findIndex(it => it.id === pl.menu!.focus));
    pl.menu.focus = items[(i + dy + items.length) % items.length].id;
  }

  private menuBack(pl: PadPlayer): void {
    if (pl.menu?.kind === 'sell-confirm') pl.menu = { kind: 'tower', towerId: pl.menu.towerId, focus: 'sell' };
    else pl.menu = null;
  }

  private activateMenu(pl: PadPlayer): void {
    const m = pl.menu!;
    const items = this.menuItems(pl);
    const item = items.find(i => i.id === m.focus) ?? items[0];
    if (!item) { pl.menu = null; return; }
    const g = this.game;
    const theme = g.currentMap.theme;
    const at = this.cellWorld(pl);
    if (m.kind === 'share') {
      if (item.id === 'close') { pl.menu = null; return; }
      if (item.id === 'amount') {
        const next = this.input.cycleShareAmount(pl.player);
        this.hooks.toast(`Share: ${next} cr`, at.x, at.y, true);
        return;
      }
      const to = Number(item.id.slice(5));
      this.giveCredits(pl, to);
      return;
    }
    const t = g.towerById(m.towerId);
    if (!t || t.owner !== pl.player) { pl.menu = null; return; } // never mutate another player's tower
    switch (item.id) {
      case 'upgrade': {
        const r = g.upgradeTower(t.id);
        if (r.ok) {
          this.hooks.toast(r.name ? `Upgraded: ${r.name}` : `Tier ${r.tier ?? ''}`, at.x, at.y, true);
          this.hooks.sound?.('ui-upgrade');
          pl.menu = null;
        } else {
          this.hooks.toast(r.reason === 'funds' ? 'Not enough credits' : r.reason === 'max-tier' ? 'Max tier' : reasonText(r.reason, theme), at.x, at.y, false);
          this.hooks.sound?.('ui-error');
        }
        return;
      }
      case 'priority': {
        const next = g.cycleTowerPriority(t.id);
        if (next !== null) this.hooks.toast(`Target: ${next.toUpperCase()}`, at.x, at.y, true);
        return;
      }
      case 'repair': {
        const r = g.repairTower(t.id, pl.player); // the game queues the repair sound itself
        if (r.ok) this.hooks.toast(`Repaired (-${r.cost} cr)`, at.x, at.y, true);
        else {
          this.hooks.toast(reasonText(r.reason, theme), at.x, at.y, false);
          this.hooks.sound?.('ui-error');
        }
        pl.menu = null;
        return;
      }
      case 'sell':
        pl.menu = { kind: 'sell-confirm', towerId: t.id, focus: 'cancel' };
        return;
      case 'cancel':
        pl.menu = { kind: 'tower', towerId: t.id, focus: 'sell' };
        return;
      case 'confirm': {
        const refund = g.sellTower(t.id);
        if (refund !== null) {
          this.hooks.toast(`Sold +${refund.toFixed(1)}`, at.x, at.y, true);
          this.hooks.sound?.('ui-sell');
        }
        pl.menu = null;
        return;
      }
      default:
        pl.menu = null;
    }
  }

  private shareAmountFor(player: number): number {
    const credits = this.game.credits[player] ?? 0;
    return credits >= CREDIT_MIN_TRANSFER ? Math.min(this.input.shareAmount(player), Math.floor(credits)) : 0;
  }

  private giveCredits(pl: PadPlayer, to: number): void {
    const g = this.game;
    const layout = this.getLayout();
    const amount = this.shareAmountFor(pl.player);
    const at = this.cellWorld(pl);
    if (amount < CREDIT_MIN_TRANSFER) {
      this.hooks.toast('Not enough credits', at.x, at.y, false);
      this.hooks.sound?.('ui-error');
      return;
    }
    const res = g.transferCredits(pl.player, to, amount);
    if (!res.ok || res.transferred <= 0) {
      this.hooks.toast(reasonText(res.reason ?? 'funds', g.currentMap.theme), at.x, at.y, false);
      this.hooks.sound?.('ui-error');
      return;
    }
    this.touchedRunId = g.runId; // transfers leave no ledger trace; a same-frame give-back must not look untouched
    const chip = creditChipRect();
    const fromDock = layout.docks.find(d => d.player === pl.player);
    const toDock = layout.docks.find(d => d.player === to);
    const from = fromDock ? dockToWorld(fromDock, chip.x + chip.w / 2, chip.y + chip.h / 2) : at;
    const dest = toDock ? dockToWorld(toDock, chip.x + chip.w / 2, chip.y + chip.h / 2) : at;
    this.hooks.creditFly?.(pl.player, to, res.transferred, from.x, from.y, dest.x, dest.y);
    this.hooks.toast(`+${res.transferred} cr -> P${to + 1}`, dest.x, dest.y, true);
    this.hooks.sound?.('ui-share');
  }

  private moveCursor(pl: PadPlayer, dx: number, dy: number): void {
    // Screen-relative: on a rotated (phone) board, screen right is logical -y and screen down is logical +x.
    const rotated = !!this.getLayout().boardRotated;
    const gx = rotated ? dy : dx, gy = rotated ? -dx : dy;
    pl.cursor.x += gx;
    pl.cursor.y += gy;
    this.clampCursor(pl);
  }

  private clampCursor(pl: PadPlayer): void {
    pl.cursor.x = Math.max(0, Math.min(this.game.w - 1, pl.cursor.x));
    pl.cursor.y = Math.max(0, Math.min(this.game.h - 1, pl.cursor.y));
  }

  private defaultCursor(p: number): { x: number; y: number } {
    const w = this.game.w, h = this.game.h;
    return { x: Math.round(w * (p % 2 === 0 ? 0.3 : 0.7)), y: Math.round(h * (p < 2 ? 0.35 : 0.65)) };
  }

  private normalizeTurret(pl: PadPlayer): string[] {
    const order = [...activeTurretOrder(this.game.currentMap.mechanic)];
    if (!order.includes(pl.turretId)) pl.turretId = order[0];
    return order;
  }

  private cycleTurret(pl: PadPlayer, dir: number): void {
    const order = this.normalizeTurret(pl);
    pl.turretId = order[(order.indexOf(pl.turretId) + dir + order.length) % order.length];
    pl.preview = null;
  }

  private refreshPreview(pl: PadPlayer, now: number): void {
    const g = this.game;
    if (!pl.connected || !this.isActive(pl) || pl.menu || this.input.settingsOpen || g.over !== null) {
      pl.preview = null;
      return;
    }
    this.normalizeTurret(pl);
    const { x, y } = pl.cursor;
    const key = `${g.runId}|${g.pathVersion}|${g.towerVersion}|${x},${y}|${pl.turretId}|${Math.floor(g.credits[pl.player] + 1e-9)}`;
    if (pl.preview && pl.preview.key === key && now - pl.preview.at < PREVIEW_REFRESH_MS) return;
    const r = g.check(pl.player, pl.turretId, x, y); // enemies move, so even an unchanged key refreshes periodically
    pl.preview = { key, at: now, ok: r.ok, reason: r.reason };
  }

  private shared(kind: 'wave' | 'pause', player: number, now: number): boolean {
    if (this.frameShared.has(kind)) return false;
    const last = this.lastShared.get(kind);
    if (last && last.player !== player && now - last.at < SHARED_ACTION_WINDOW_MS) return false;
    this.frameShared.add(kind);
    this.lastShared.set(kind, { at: now, player });
    return true;
  }

  // ---- host-only modal navigation --------------------------------------------------------------------------

  private settingsNav(t: PadTrack, dt: number, now: number): void {
    const layout = this.getLayout();
    const pl = this.players[t.player!];
    if (this.edge(t, PAD_BUTTON.MENU) && this.shared('pause', pl.player, now)) this.hooks.button('pause');
    const dir = this.stepDir(t, dt);
    if (this.input.mapDropdownOpen) {
      const rects = mapDropdownItemRects(layout, this.game.maps.length);
      if (this.mapFocus === null || this.mapFocus >= rects.length) this.mapFocus = Math.min(this.game.mapIndex, rects.length - 1);
      if (dir) this.mapFocus = spatialNext(rects.map((rect, key) => ({ key, rect })), this.mapFocus, dir.dx, dir.dy);
      if (this.edge(t, PAD_BUTTON.A) && this.mapFocus >= 0) {
        const pick = this.mapFocus;
        this.input.mapDropdownOpen = false;
        this.mapFocus = null;
        this.hooks.selectMap?.(pick);
        this.observeContext();
      } else if (this.edge(t, PAD_BUTTON.B)) {
        this.input.mapDropdownOpen = false;
        this.mapFocus = null;
        this.settingsFocus = 'map-list';
      } else if (this.edge(t, PAD_BUTTON.VIEW)) {
        this.hooks.button('settings');
        this.observeContext();
      }
      return;
    }
    const rects = settingsButtonRects(layout);
    if (!this.settingsFocus) this.settingsFocus = 'map';
    if (dir) this.settingsFocus = spatialNext(SETTINGS_BUTTON_IDS.map(key => ({ key, rect: rects[key] })), this.settingsFocus, dir.dx, dir.dy);
    if (this.edge(t, PAD_BUTTON.A)) {
      const id = this.settingsFocus;
      this.hooks.button(id);
      if (id === 'map-list' && this.input.mapDropdownOpen) this.mapFocus = this.game.mapIndex;
      if (this.observeContext() && this.input.settingsOpen) this.settingsFocus = id; // keep focus on the pressed button
    } else if (this.edge(t, PAD_BUTTON.B) || this.edge(t, PAD_BUTTON.VIEW)) {
      this.hooks.button('close');
      this.observeContext();
    }
  }

  private summaryNav(t: PadTrack, dt: number): void {
    const layout = this.getLayout();
    if (this.edge(t, PAD_BUTTON.VIEW)) {
      this.hooks.button('settings');
      this.observeContext();
      return;
    }
    const rects = summaryButtonRects(layout);
    const ids = SUMMARY_BUTTON_IDS.filter(id => id !== 'add-waves' || this.game.canAddWaves);
    if (!this.summaryFocus || !ids.includes(this.summaryFocus)) this.summaryFocus = 'play-again';
    const dir = this.stepDir(t, dt);
    if (dir) this.summaryFocus = spatialNext(ids.map(key => ({ key, rect: rects[key] })), this.summaryFocus, dir.dx, dir.dy);
    if (this.edge(t, PAD_BUTTON.A)) {
      this.hooks.button(this.summaryFocus);
      this.observeContext();
    }
  }

  // ---- feedback --------------------------------------------------------------------------------------------

  private cellWorld(pl: PadPlayer): { x: number; y: number } {
    const layout = this.getLayout();
    return boardCellCenter(layout.board, pl.cursor.x, pl.cursor.y, layout.boardRotated);
  }
  private toastAt(pl: PadPlayer, msg: string, good: boolean): void {
    const at = this.cellWorld(pl);
    this.hooks.toast(msg, at.x, at.y, good);
  }
  private toastCenter(msg: string, good: boolean): void {
    const b = this.getLayout().board;
    this.hooks.toast(msg, b.x + b.w / 2, b.y + b.h / 2, good);
  }
}
