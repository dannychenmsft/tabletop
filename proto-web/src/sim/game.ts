// Rendering-independent simulation: grid, routes, waves, weapons, economy.
import {
  DIFFICULTIES,
  WAVE_COUNTS,
  type Difficulty,
  type EnemyDef,
  type GameData,
  type GameSpeed,
  type MapDef,
  type SoundEvent,
  type TargetPriority,
  type TurretDef,
  type TurretUpgrade,
  type WaveCount,
  type WaveDef,
} from '../types';
import { hex } from '../data';
import { computeHitDamage, lineIntersectsCircle, pickTarget, predictIntercept } from './combat';
import { computeDist, DIRS, placementKeepsRoutes } from './grid';

export const OWNER_SHARE = 0.7;
export const SELL_RATE = 0.7;
export const STRESS_TOWERS = 20;

const PRIORITY_ORDER: ReadonlyArray<TargetPriority> = ['first', 'strong', 'close', 'air'];
const MAX_ACTIVE_PARTICLES = 120;

export type PlaceReason =
  | 'ok' | 'outside' | 'reserved' | 'asteroid' | 'occupied' | 'enemy'
  | 'funds' | 'blocks-path' | 'unknown-player' | 'unknown-turret' | 'healer-limit' | 'over';
export interface PlaceResult { ok: boolean; reason: PlaceReason; cost?: number }

export const HEALER_TURRET_DEF: TurretDef = {
  id: 'healer',
  name: 'Repair Bay',
  cost: 125,
  range: 8.5,
  fireRate: 0.25,
  damage: 18,
  projectileSpeed: 1.45,
  splashRadius: 0,
  slowFactor: 1,
  slowDuration: 0,
  targetsAir: false,
  armorPierce: false,
  pierceCount: 0,
  missileCount: 1,
  shieldMultiplier: 1,
  burnDps: 0,
  burnDuration: 0,
  color: '#34D399',
  upgrades: [
    {
      name: 'Fast Mend',
      cost: 95,
      damageMultiplier: 1.65,
      rangeBonus: 1.5,
      fireRateMultiplier: 1.42,
    },
    {
      name: 'Master Healer',
      cost: 145,
      damageMultiplier: 2.55,
      rangeBonus: 3.0,
      fireRateMultiplier: 1.90,
    },
  ],
};

export interface Tower {
  id: number;
  def: TurretDef;
  owner: number;
  x: number;
  y: number;
  cooldown: number;
  tier: number;
  invested: number;
  priority: TargetPriority;
  aimAngle: number;
  kills: number;
  boosted: boolean;
  onWall: boolean;
  hp: number;
  maxHp: number;
  stableMaxCd?: number;
  jammedT?: number;
}

export interface Meteor {
  active: boolean;
  id: number;
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  t: number;
  dur: number;
  radius: number;
  damage: number;
}

export interface TowerStats {
  damage: number;
  range: number;
  fireRate: number;
  splashRadius: number;
  slowFactor: number;
  slowDuration: number;
  shieldMultiplier: number;
  shieldStrip: number;
  pierceCount: number;
  missileCount: number;
  burnDps: number;
  burnDuration: number;
  targetsAir: boolean;
  armorPierce: boolean;
}

export interface Enemy {
  id: number;
  def: EnemyDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  cx: number;
  cy: number;
  nx: number;
  ny: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  shieldDelay: number;
  slowT: number;
  slowF: number;
  burnT: number;
  burnDps: number;
  burnOwner: number;
  bossPhase: number;
  ang: number;
  rem: number;
  ox: number;
  oy: number;
  dead: boolean;
  leaked: boolean;
  submerged: boolean;
  revealedT: number;
  enraged: boolean;
  isSplitChild: boolean;
  speedScale?: number;
  breathCooldown?: number;
  breathT?: number;
  breathTargetId?: number;
  breathTx?: number;
  breathTy?: number;
  breathUsed?: boolean;
  dodgedFirstAttack?: boolean;
  dodgeT?: number;
  dodgeDir?: number;
  divertDx?: number;
  divertDy?: number;
  divertSteps?: number;
  inSandbox?: boolean;
  sandboxT?: number;
  sandboxIdx?: number;
  sandboxVx?: number;
  sandboxVy?: number;
  carryingFlag?: boolean;
  jamChargeT?: number;
  jamMaxT?: number;
  jamTargetId?: number;
}

export interface SeaMine {
  active: boolean;
  x: number;
  y: number;
  damage: number;
  splash: number;
  burnDps: number;
  burnDuration: number;
  hitsSub: boolean;
  owner: number;
  towerId: number;
  ttl: number;
}

export interface Projectile {
  active: boolean;
  kind: 'plasma' | 'missile';
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  targetId: number;
  speed: number;
  damage: number;
  splash: number;
  owner: number;
  color: number;
  burnDps: number;
  burnDuration: number;
  shieldMultiplier: number;
  towerId?: number;
  flaming?: boolean;
}

export interface Knight {
  active: boolean;
  kind: 'knight' | 'roomba' | 'healer';
  id: number;
  owner: number;
  towerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  damage: number;
  attackCd: number;
  speed: number;
  tier: number;
  life: number;
  targetTowerId?: number;
  healRate?: number;
  carryingFlag?: boolean;
}

export interface FireZone {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  dps: number;
  ttl: number;
  max: number;
  owner: number;
  towerId: number;
}

export interface BarrierLink {
  aId: number;
  bId: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  slowFactor: number;
  dps: number;
  tier: number;
  owner: number;
  downTimer: number;
  maxDown: number;
}

export interface ModelFlag {
  state: 'hub' | 'carried-enemy' | 'dropped' | 'carried-patch';
  x: number;
  y: number;
  carrierId: number;
}

export interface ExploitBeacon {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  ttl: number;
  max: number;
}

export interface Beam {
  active: boolean;
  kind: 'pulse' | 'rail' | 'overcharge';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  ttl: number;
  max: number;
  color: number;
}

export interface Ring {
  active: boolean;
  x: number;
  y: number;
  r: number;
  ttl: number;
  max: number;
  color: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
  max: number;
  size: number;
  color: number;
}

export interface Popup {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  ttl: number;
  max: number;
  text: string;
  color: number;
}

interface Spawner {
  enemy: EnemyDef;
  remaining: number;
  interval: number;
  timer: number;
  spawnIndex: number;
  hpScale: number;
  speedScale: number;
  randomizePortals?: boolean;
  firstSpawn?: boolean;
  portalBag?: number[];
}

interface HitOpts {
  armorPierce: boolean;
  shieldMultiplier: number;
  shieldStrip: number;
  burnDps: number;
  burnDuration: number;
}

function acquire<T extends { active: boolean }>(pool: T[], make: () => T): T {
  for (const p of pool) if (!p.active) return p;
  const p = make();
  pool.push(p);
  return p;
}

function turnToward(cur: number, target: number, maxDelta: number): number {
  let diff = target - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxDelta) return target;
  return cur + Math.sign(diff) * maxDelta;
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function segmentsIntersect(
  x1: number, y1: number, x2: number, y2: number,
  x3: number, y3: number, x4: number, y4: number,
): boolean {
  const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d1 = cross(x3, y3, x4, y4, x1, y1);
  const d2 = cross(x3, y3, x4, y4, x2, y2);
  const d3 = cross(x1, y1, x2, y2, x3, y3);
  const d4 = cross(x1, y1, x2, y2, x4, y4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const onSeg = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    px >= Math.min(ax, bx) - 1e-6 && px <= Math.max(ax, bx) + 1e-6 &&
    py >= Math.min(ay, by) - 1e-6 && py <= Math.max(ay, by) + 1e-6;
  if (Math.abs(d1) <= 1e-6 && onSeg(x3, y3, x4, y4, x1, y1)) return true;
  if (Math.abs(d2) <= 1e-6 && onSeg(x3, y3, x4, y4, x2, y2)) return true;
  if (Math.abs(d3) <= 1e-6 && onSeg(x1, y1, x2, y2, x3, y3)) return true;
  if (Math.abs(d4) <= 1e-6 && onSeg(x1, y1, x2, y2, x4, y4)) return true;
  return false;
}

export class Game {
  w: number;
  h: number;
  readonly turretById = new Map<string, TurretDef>();
  readonly enemyById = new Map<string, EnemyDef>();
  private readonly baseOrdinaryWaves: WaveDef[];
  ordinaryWaves: WaveDef[];
  readonly stressWave: WaveDef | undefined;
  waveCount: WaveCount = 10;
  overtimeStartWave = 10;
  overtimeWavesAdded = 0;
  playerCount: number;
  credits: number[] = [];
  lives = 0;
  asteroid: Uint8Array;
  reserved: Uint8Array;
  blocked: Uint8Array;
  boostMask: Uint8Array;
  wallMask: Uint8Array;
  towerAt: (Tower | null)[];
  towers: Tower[] = [];
  enemies: Enemy[] = [];
  spawners: Spawner[] = [];
  projectiles: Projectile[] = [];
  mines: SeaMine[] = [];
  knights: Knight[] = [];
  fireZones: FireZone[] = [];
  barrierLinks: BarrierLink[] = [];
  modelFlag: ModelFlag | null = null;
  exploitBeacons: ExploitBeacon[] = [];
  beams: Beam[] = [];
  rings: Ring[] = [];
  particles: Particle[] = [];
  popups: Popup[] = [];
  meteors: Meteor[] = [];
  dist: Int16Array;
  returnDist: Int16Array;
  flagDist: Int16Array;
  private lastFlagCell = -1;
  private lastFlagPathVer = -1;
  private queue: Int32Array;
  paused = true;
  over: 'won' | 'lost' | null = null;
  launched = false;
  mode: 'normal' | 'stress' = 'normal';
  waveCursor = 0;
  time = 0;
  speed: GameSpeed = 1;
  difficulty: Difficulty = 'medium';
  autoWave = false;
  autoWaveTimer = 0;
  lastEarlyBonus = 0;
  mapIndex = 0;
  currentMap: MapDef;
  mapVersion = 0;
  /** Monotonic id of the current match; bumped by every reset (restart, map, layout, difficulty). */
  runId = 0;
  stormActive = false;
  stormTimer = 22;
  meteorTimer = 3.2;
  empActive = false;
  empTimer = 18;
  geyserTimer = 5.5;
  mutationActive = false;
  mutationTimer = 17;
  deadlineActive = false;
  deadlineTimer = 16;
  stampedeActive = false;
  stampedeTimer = 19;
  multiballActive = false;
  multiballTimer = 18;
  private nextMeteorId = 1;
  private nextKnightId = 1;
  private recentMeteors: { x: number; y: number }[] = [];
  rushActive = false;
  rushTimer = 0;
  private nextId = 1;
  towerVersion = 0;
  pathVersion = 0;
  ledger = { start: 0, granted: 0, bounty: 0, refunded: 0, spent: 0 };
  stats = { kills: 0, leaks: 0, playerKills: [] as number[] };
  private soundQueue: SoundEvent[] = [];

  constructor(readonly data: GameData, playerCount = 2, difficulty: Difficulty = 'medium') {
    this.difficulty = difficulty;
    this.currentMap = this.resolveMap(0);
    this.w = this.currentMap.width;
    this.h = this.currentMap.height;
    for (const t of data.turrets) this.turretById.set(t.id, t);
    this.turretById.set(HEALER_TURRET_DEF.id, HEALER_TURRET_DEF);
    for (const e of data.enemies) this.enemyById.set(e.id, e);
    this.baseOrdinaryWaves = data.waves.filter(w => !w.stress).sort((a, b) => a.index - b.index);
    this.ordinaryWaves = this.buildWavePlan(this.baseOrdinaryWaves, this.waveCount);
    this.stressWave = data.waves.find(w => w.stress);
    this.playerCount = playerCount;
    const n = this.w * this.h;
    this.asteroid = new Uint8Array(n);
    this.reserved = new Uint8Array(n);
    this.blocked = new Uint8Array(n);
    this.boostMask = new Uint8Array(n);
    this.wallMask = new Uint8Array(n);
    this.towerAt = new Array(n).fill(null);
    this.dist = new Int16Array(n);
    this.returnDist = new Int16Array(n);
    this.flagDist = new Int16Array(n);
    this.queue = new Int32Array(n);
    this.reset(playerCount, 0);
  }

  private resolveMap(index: number): MapDef {
    if (index === 0) return this.data.map ?? this.data.maps[0];
    return this.data.maps?.[index] ?? this.data.map;
  }

  get totalWaves(): number { return this.ordinaryWaves.length; }
  get canLaunch(): boolean { return !this.over && this.waveCursor < this.ordinaryWaves.length; }
  get canAddWaves(): boolean { return this.over === 'won' && this.mode === 'normal'; }
  get phase(): 'planning' | 'running' | 'paused' | 'won' | 'lost' {
    if (this.over) return this.over;
    if (!this.paused) return 'running';
    return this.launched ? 'paused' : 'planning';
  }
  idx(x: number, y: number): number { return y * this.w + x; }

  setSpeed(s: GameSpeed): void { this.speed = s; }
  toggleSpeed(): GameSpeed {
    this.speed = this.speed === 1 ? 2 : 1;
    return this.speed;
  }

  setDifficulty(d: Difficulty): void {
    this.difficulty = d;
    this.reset();
  }

  cycleDifficulty(): Difficulty {
    const order: Difficulty[] = ['easy', 'medium', 'hard'];
    const next = order[(order.indexOf(this.difficulty) + 1) % order.length];
    this.setDifficulty(next);
    return next;
  }

  buildWavePlan(base: WaveDef[], count: WaveCount): WaveDef[] {
    if (base.length === 0) return [];
    const cloneGroups = (groups: WaveDef['groups'], scale = 1, trimBossEscorts = false) =>
      groups.map(g => {
        const isBoss = this.enemyById.get(g.enemyId)?.boss === true;
        if (isBoss) return { ...g, count: 1 };
        const factor = trimBossEscorts ? 0.7 : scale;
        return { ...g, count: factor === 1 ? g.count : Math.max(1, Math.round(g.count * factor)) };
      });

    if (count === 10) {
      return base.map(w => ({ ...w, groups: cloneGroups(w.groups), templateIndex: w.index }));
    }

    const byIndex = new Map(base.map(w => [w.index, w]));

    if (count === 5) {
      const picks = [1, 3, 4, 5, 10];
      return picks.map((targetIdx, i) => {
        const fallback = i === picks.length - 1 ? base[base.length - 1] : base[Math.min(i, base.length - 1)];
        const src = byIndex.get(targetIdx) ?? fallback;
        const isFinal = i === picks.length - 1;
        return {
          ...src,
          index: i + 1,
          templateIndex: src.index,
          groups: cloneGroups(src.groups, 1, isFinal),
        };
      });
    }

    const plan: WaveDef[] = base.map(w => ({ ...w, groups: cloneGroups(w.groups), templateIndex: w.index }));
    const cycle = [3, 4, 5, 6, 7, 8, 9];
    for (let i = base.length + 1; i <= count; i++) {
      const isBossWave = i === count || i % 10 === 0;
      const src = isBossWave
        ? (byIndex.get(10) ?? base[base.length - 1])
        : (byIndex.get(cycle[(i - 11) % cycle.length]) ?? base[(i - 1) % base.length]);
      const tier = Math.floor((i - 1) / 10) + 1;
      const tierSuffix = tier <= 1 ? undefined : tier === 2 ? ' II' : ' III';
      const scale = 1 + 0.15 * (tier - 1);
      plan.push({
        ...src,
        index: i,
        templateIndex: src.index,
        tierSuffix,
        groups: cloneGroups(src.groups, scale),
      });
    }
    return plan;
  }

  setWaveCount(count: WaveCount): void {
    this.waveCount = count;
    this.ordinaryWaves = this.buildWavePlan(this.baseOrdinaryWaves, count);
    this.reset();
  }

  cycleWaveCount(): WaveCount {
    const idx = WAVE_COUNTS.indexOf(this.waveCount);
    const next = WAVE_COUNTS[(idx + 1) % WAVE_COUNTS.length];
    this.setWaveCount(next);
    return next;
  }

  toggleAutoWave(): boolean {
    this.autoWave = !this.autoWave;
    if (!this.autoWave) this.autoWaveTimer = 0;
    return this.autoWave;
  }

  private emitSound(ev: SoundEvent): void {
    if (this.soundQueue.length >= 64) this.soundQueue.shift();
    this.soundQueue.push(ev);
  }

  drainEvents(): SoundEvent[] {
    if (this.soundQueue.length === 0) return [];
    const out = this.soundQueue.slice();
    this.soundQueue.length = 0;
    return out;
  }

  get maps(): readonly MapDef[] {
    return this.data.maps ?? [this.data.map];
  }

  setMap(index: number): void {
    const len = this.data.maps?.length || 1;
    const idx = ((index % len) + len) % len;
    const prev = this.mapIndex;
    this.reset(this.playerCount, idx);
    if (idx === prev) this.mapVersion++;
  }

  /** Reset the whole match (also used by layout changes, map switches, and stress setup). */
  reset(playerCount = this.playerCount, mapIndex = this.mapIndex): void {
    this.playerCount = playerCount;
    this.runId++;
    const len = this.data.maps?.length || 1;
    const idx = ((mapIndex % len) + len) % len;
    if (idx !== this.mapIndex) {
      this.mapIndex = idx;
      this.mapVersion++;
    }
    const m = this.resolveMap(idx);
    this.currentMap = m;
    if (m.width !== this.w || m.height !== this.h) {
      this.w = m.width;
      this.h = m.height;
      const n = this.w * this.h;
      this.asteroid = new Uint8Array(n);
      this.reserved = new Uint8Array(n);
      this.blocked = new Uint8Array(n);
      this.boostMask = new Uint8Array(n);
      this.wallMask = new Uint8Array(n);
      this.towerAt = new Array(n).fill(null);
      this.dist = new Int16Array(n);
      this.returnDist = new Int16Array(n);
      this.flagDist = new Int16Array(n);
      this.queue = new Int32Array(n);
    } else {
      this.asteroid.fill(0);
      this.reserved.fill(0);
      this.blocked.fill(0);
      this.boostMask.fill(0);
      this.wallMask.fill(0);
      this.towerAt.fill(null);
    }

    for (const [x, y] of m.asteroids) {
      const i = this.idx(x, y);
      this.asteroid[i] = 1;
      this.blocked[i] = 1;
    }
    for (const [x, y] of m.spawns) this.reserved[this.idx(x, y)] = 1;
    for (const [x, y] of m.exits) this.reserved[this.idx(x, y)] = 1;
    for (const [x, y] of m.boostCells ?? []) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.boostMask[this.idx(x, y)] = 1;
    }
    for (const [x, y] of m.wallCells ?? []) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.wallMask[this.idx(x, y)] = 1;
    }

    this.towers = [];
    this.enemies = [];
    this.spawners = [];
    for (const p of this.projectiles) p.active = false;
    for (const mine of this.mines) mine.active = false;
    for (const k of this.knights) k.active = false;
    for (const fz of this.fireZones) fz.active = false;
    for (const eb of this.exploitBeacons) eb.active = false;
    this.barrierLinks = [];
    this.modelFlag = m.mechanic === 'containment-breach'
      ? {
          state: 'hub',
          x: m.exits[0][0] + 0.5,
          y: (m.exits.reduce((s, [, ey]) => s + ey, 0) / Math.max(1, m.exits.length)) + 0.5,
          carrierId: 0,
        }
      : null;
    for (const b of this.beams) b.active = false;
    for (const r of this.rings) r.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const pop of this.popups) pop.active = false;
    this.nextKnightId = 1;
    this.meteors = [];
    this.recentMeteors = [];
    this.stormActive = false;
    this.stormTimer = 22;
    this.meteorTimer = 3.2;
    this.empActive = false;
    this.empTimer = 18;
    this.geyserTimer = 5.5;
    this.mutationActive = false;
    this.mutationTimer = 17;
    this.deadlineActive = false;
    this.deadlineTimer = 16;
    this.stampedeActive = false;
    this.stampedeTimer = 19;
    this.multiballActive = false;
    this.multiballTimer = 18;
    this.rushActive = false;
    this.rushTimer = 0;

    const preset = DIFFICULTIES[this.difficulty];
    const soloMult = this.playerCount === 1 ? 1.55 : 1;
    const startCredits = Math.round(m.startingCredits * preset.creditMultiplier * soloMult);
    this.credits = Array.from({ length: playerCount }, () => startCredits);
    this.lives = preset.lives;
    this.paused = true;
    this.over = null;
    this.launched = false;
    this.mode = 'normal';
    this.waveCursor = 0;
    this.ordinaryWaves = this.buildWavePlan(this.baseOrdinaryWaves, this.waveCount);
    this.overtimeStartWave = this.ordinaryWaves.length;
    this.overtimeWavesAdded = 0;
    this.time = 0;
    this.lastEarlyBonus = 0;
    this.autoWaveTimer = 0;
    this.soundQueue.length = 0;
    this.ledger = { start: startCredits * playerCount, granted: 0, bounty: 0, refunded: 0, spent: 0 };
    this.stats = { kills: 0, leaks: 0, playerKills: Array(playerCount).fill(0) };
    this.rebuild();
  }

  private rebuild(): void {
    computeDist(this.w, this.h, this.blocked, this.currentMap.exits, this.dist, this.queue);
    computeDist(this.w, this.h, this.blocked, this.currentMap.spawns, this.returnDist, this.queue);
    this.rebuildBarrierLinks();
    this.towerVersion++;
    this.pathVersion++;
  }

  private rebuildBarrierLinks(): void {
    // Option 3: Pylons act as standard radial Rate Limiters (no solid off-grid link walls).
    this.barrierLinks = [];
  }

  private findBlockingBarrier(x1: number, y1: number, x2: number, y2: number, clearance = 0.24): BarrierLink | null {
    if (this.currentMap.mechanic !== 'containment-breach' || this.barrierLinks.length === 0) return null;
    for (const link of this.barrierLinks) {
      if (link.downTimer > 0) continue;
      if (segmentsIntersect(x1, y1, x2, y2, link.x1, link.y1, link.x2, link.y2)) return link;
      const d2 = pointToSegmentDist(x2, y2, link.x1, link.y1, link.x2, link.y2);
      if (d2 < clearance) {
        const d1 = pointToSegmentDist(x1, y1, link.x1, link.y1, link.x2, link.y2);
        if (d2 < d1 - 1e-6) return link;
      }
    }
    return null;
  }

  private breachBarrierWithSacrifice(e: Enemy, link: BarrierLink): void {
    const downDur = 4.5;
    link.downTimer = Math.max(link.downTimer, downDur);
    link.maxDown = downDur;
    e.hp = 0;
    e.dead = true;
    const mx = (link.x1 + link.x2) / 2;
    const my = (link.y1 + link.y2) / 2;
    const beacon = acquire<ExploitBeacon>(this.exploitBeacons, () => ({
      active: false, x: 0, y: 0, radius: 2.3, ttl: 0, max: 3.6,
    }));
    Object.assign(beacon, { active: true, x: e.x, y: e.y, radius: 2.3, ttl: 3.6, max: 3.6 });
    const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
    Object.assign(ring, { active: true, x: e.x, y: e.y, r: 2.0, ttl: 0.45, max: 0.45, color: 0xf59e0b });
    this.spawnParticles(e.x, e.y, 10, 0xf59e0b, 3.0, 2.8);
    this.spawnParticles(mx, my, 8, 0x2dd4bf, 2.6, 2.4);
    this.spawnPopup(mx, my - 0.35, 'WALL BREACHED!', 0xf59e0b, 1.25, -0.75);
    this.emitSound('boss-phase');
  }

  private ensureFlagDist(): void {
    if (this.currentMap.mechanic !== 'containment-breach' || !this.modelFlag || this.modelFlag.state === 'hub') return;
    const fx = Math.max(0, Math.min(this.w - 1, Math.floor(this.modelFlag.x)));
    const fy = Math.max(0, Math.min(this.h - 1, Math.floor(this.modelFlag.y)));
    const cell = this.idx(fx, fy);
    if (cell === this.lastFlagCell && this.pathVersion === this.lastFlagPathVer) return;
    this.lastFlagCell = cell;
    this.lastFlagPathVer = this.pathVersion;
    computeDist(this.w, this.h, this.blocked, [[fx, fy]], this.flagDist, this.queue);
  }

  totalCredits(): number { return this.credits.reduce((a, b) => a + b, 0); }
  /** Money that must exist if no credits were created or destroyed outside the ledger. */
  expectedCredits(): number {
    const l = this.ledger;
    return l.start + l.granted + l.bounty + l.refunded - l.spent;
  }
  grant(owner: number, amount: number): void { this.credits[owner] += amount; this.ledger.granted += amount; }

  transferCredits(
    fromPlayer: number,
    toPlayer: number,
    amount: number,
  ): { ok: boolean; transferred: number; reason?: string } {
    if (this.over) return { ok: false, transferred: 0, reason: 'over' };
    if (
      !Number.isInteger(fromPlayer) || fromPlayer < 0 || fromPlayer >= this.playerCount ||
      !Number.isInteger(toPlayer) || toPlayer < 0 || toPlayer >= this.playerCount
    ) {
      return { ok: false, transferred: 0, reason: 'unknown-player' };
    }
    if (fromPlayer === toPlayer) return { ok: false, transferred: 0, reason: 'same-player' };
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, transferred: 0, reason: 'invalid-amount' };
    if (this.credits[fromPlayer] + 1e-9 < amount) return { ok: false, transferred: 0, reason: 'funds' };
    const actual = Math.min(amount, this.credits[fromPlayer]);
    this.credits[fromPlayer] -= actual;
    this.credits[toPlayer] += actual;
    return { ok: true, transferred: actual };
  }

  // ---------- placement / upgrades / economy ----------
  private enemyOccupies(x: number, y: number): boolean {
    for (const e of this.enemies) {
      if (e.dead || e.def.flying) continue;
      if ((e.cx === x && e.cy === y) || (e.nx === x && e.ny === y) ||
          (Math.floor(e.x) === x && Math.floor(e.y) === y)) return true;
    }
    return false;
  }

  /** Cells that must stay connected to an exit: every spawn and each live ground enemy's current and next waypoint. */
  requiredCells(): number[] {
    const req: number[] = [];
    for (const [x, y] of this.currentMap.spawns) req.push(this.idx(x, y));
    for (const e of this.enemies) {
      if (e.dead || e.def.flying) continue;
      req.push(this.idx(e.cx, e.cy), this.idx(e.nx, e.ny));
    }
    return req;
  }

  hasDefeatableDefenses(): boolean {
    const m = this.currentMap.mechanic;
    return m === 'mars-storms' || m === 'medieval-frenzy' || m === 'volcano-lava-geyser' || m === 'containment-breach';
  }

  playerHasHealer(owner: number): boolean {
    if (this.currentMap.mechanic === 'containment-breach') {
      let total = 0;
      for (const t of this.towers) if (t.def.id === 'healer') total++;
      return total >= 4;
    }
    for (const t of this.towers) {
      if (t.owner === owner && t.def.id === 'healer') return true;
    }
    return false;
  }

  healerStats(t: Tower): { healRate: number; speed: number; range: number } {
    const u = t.tier > 0 ? t.def.upgrades[t.tier - 1] : undefined;
    let healRate = t.def.damage * (u?.damageMultiplier ?? 1);
    let speed = t.def.projectileSpeed * (u?.fireRateMultiplier ?? 1);
    let range = t.def.range + (u?.rangeBonus ?? 0);
    if (t.boosted) {
      healRate *= 1.25;
      speed *= 1.20;
      range *= 1.20;
    }
    if (t.onWall) range *= 1.15;
    if (t.hp > 0 && t.hp < t.maxHp * 0.5) healRate *= 0.80;
    return { healRate, speed, range };
  }

  /** Pure validation (no mutation). */
  check(owner: number, turretId: string, x: number, y: number, ignoreFunds = false): PlaceResult {
    const fail = (reason: PlaceReason): PlaceResult => ({ ok: false, reason });
    const def = this.turretById.get(turretId);
    if (!def) return fail('unknown-turret');
    if (turretId === 'healer' && !this.hasDefeatableDefenses()) return fail('unknown-turret');
    if (!Number.isInteger(owner) || owner < 0 || owner >= this.playerCount) return fail('unknown-player');
    if (this.over) return fail('over');
    if (turretId === 'healer' && this.playerHasHealer(owner)) return fail('healer-limit');
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= this.w || y >= this.h) return fail('outside');
    const i = this.idx(x, y);
    if (this.reserved[i]) return fail('reserved');
    if (this.asteroid[i]) return fail('asteroid');
    if (this.towerAt[i]) return fail('occupied');
    if (this.enemyOccupies(x, y)) return fail('enemy');
    if (!ignoreFunds && this.credits[owner] + 1e-9 < def.cost) return fail('funds');
    if (!placementKeepsRoutes(this.w, this.h, this.blocked, i, this.currentMap.exits, this.requiredCells())) return fail('blocks-path');
    return { ok: true, reason: 'ok', cost: def.cost };
  }

  /** Atomic: validates against the current state and commits in one synchronous call. */
  tryPlace(owner: number, turretId: string, x: number, y: number): PlaceResult {
    const r = this.check(owner, turretId, x, y);
    if (!r.ok) return r;
    const def = this.turretById.get(turretId)!;
    const i = this.idx(x, y);
    const t: Tower = {
      id: this.nextId++,
      def,
      owner,
      x,
      y,
      cooldown: 0.25,
      tier: 0,
      invested: def.cost,
      priority: 'first',
      aimAngle: 0,
      kills: 0,
      boosted: this.boostMask[i] === 1,
      onWall: this.wallMask[i] === 1,
      hp: 100,
      maxHp: 100,
    };
    this.credits[owner] -= def.cost;
    this.ledger.spent += def.cost;
    this.towers.push(t);
    this.towerAt[i] = t;
    this.blocked[i] = 1;
    this.rebuild();
    return r;
  }

  towerById(id: number): Tower | null {
    for (const t of this.towers) if (t.id === id) return t;
    return null;
  }

  towerStats(t: Tower): TowerStats {
    const d = t.def;
    const u = t.tier > 0 ? d.upgrades[t.tier - 1] : undefined;
    const stats: TowerStats = !u
      ? {
          damage: d.damage,
          range: d.range,
          fireRate: d.fireRate,
          splashRadius: d.splashRadius,
          slowFactor: d.slowFactor,
          slowDuration: d.slowDuration,
          shieldMultiplier: d.shieldMultiplier,
          shieldStrip: 0,
          pierceCount: d.pierceCount,
          missileCount: d.missileCount,
          burnDps: d.burnDps,
          burnDuration: d.burnDuration,
          targetsAir: d.targetsAir,
          armorPierce: d.armorPierce,
        }
      : {
          damage: d.damage * u.damageMultiplier,
          range: d.range + u.rangeBonus,
          fireRate: d.fireRate * (u.fireRateMultiplier ?? 1),
          splashRadius: d.splashRadius + (u.splashBonus ?? 0),
          slowFactor: u.slowFactor ?? d.slowFactor,
          slowDuration: d.slowDuration,
          shieldMultiplier: u.shieldMultiplier ?? d.shieldMultiplier,
          shieldStrip: u.shieldStrip ?? 0,
          pierceCount: u.pierceCount ?? d.pierceCount,
          missileCount: d.missileCount + (u.missileBonus ?? 0),
          burnDps: u.burnDps ?? d.burnDps,
          burnDuration: u.burnDuration ?? d.burnDuration,
          targetsAir: d.targetsAir,
          armorPierce: d.armorPierce,
        };
    if (t.boosted) {
      stats.fireRate *= this.currentMap.mechanic === 'arcade-multiball-combo' ? 1.35 : 1.25;
      stats.range *= 1.20;
      if (this.currentMap.mechanic === 'kitchen-rush' || this.currentMap.mechanic === 'volcano-lava-geyser') {
        stats.burnDps = Math.max(stats.burnDps, 10);
        stats.burnDuration = Math.max(stats.burnDuration, 2.5);
      }
      if (this.currentMap.mechanic === 'biolab-mutate-regen') {
        stats.damage *= 1.20;
      }
    }
    if (t.onWall) {
      stats.range *= 1.15;
    }
    if (this.currentMap.mechanic === 'medieval-frenzy' && t.def.id === 'plasma') {
      stats.fireRate *= 0.50;
    }
    if (this.currentMap.mechanic === 'mars-storms' && this.stormActive && !t.boosted && t.tier < 2) {
      stats.range *= 0.80;
    }
    if (t.hp > 0 && t.hp < t.maxHp * 0.5) {
      stats.fireRate *= 0.80;
    }
    return stats;
  }

  nextUpgrade(t: Tower): TurretUpgrade | null {
    return t.def.upgrades[t.tier] ?? null;
  }

  canUpgrade(towerId: number): { ok: boolean; reason: string; cost?: number; upgrade?: TurretUpgrade } {
    if (this.over) return { ok: false, reason: 'over' };
    const t = this.towerById(towerId);
    if (!t) return { ok: false, reason: 'not-found' };
    const u = this.nextUpgrade(t);
    if (!u) return { ok: false, reason: 'max-tier' };
    if (this.credits[t.owner] + 1e-9 < u.cost) return { ok: false, reason: 'funds', cost: u.cost, upgrade: u };
    return { ok: true, reason: 'ok', cost: u.cost, upgrade: u };
  }

  upgradeTower(towerId: number): { ok: boolean; reason: string; cost?: number; tier?: number; name?: string } {
    const c = this.canUpgrade(towerId);
    if (!c.ok || !c.upgrade) return { ok: false, reason: c.reason, cost: c.cost };
    const t = this.towerById(towerId)!;
    const u = c.upgrade;
    this.credits[t.owner] -= u.cost;
    this.ledger.spent += u.cost;
    t.invested += u.cost;
    t.tier++;
    if (t.tier === 1) {
      t.maxHp = 130;
      t.hp = Math.min(t.maxHp, t.hp + 30);
    } else if (t.tier === 2) {
      t.maxHp = 165;
      t.hp = Math.min(t.maxHp, t.hp + 35);
    }
    if (t.def.id === 'healer') {
      const hs = this.healerStats(t);
      for (const k of this.knights) {
        if (k.active && k.kind === 'healer' && k.towerId === t.id) {
          k.tier = t.tier;
          k.speed = hs.speed;
          k.healRate = hs.healRate;
        }
      }
    }
    this.rebuildBarrierLinks();
    this.towerVersion++;
    return { ok: true, reason: 'ok', cost: u.cost, tier: t.tier, name: u.name };
  }

  repairCost(t: Tower): number {
    if (t.hp >= t.maxHp) return 0;
    const miss = (t.maxHp - t.hp) / t.maxHp;
    return Math.max(8, Math.round(t.invested * 0.30 * miss));
  }

  canRepair(towerId: number, payer?: number): { ok: boolean; reason: string; cost?: number } {
    if (this.over) return { ok: false, reason: 'over' };
    const t = this.towerById(towerId);
    if (!t) return { ok: false, reason: 'not-found' };
    if (t.hp >= t.maxHp) return { ok: false, reason: 'full-hp' };
    const p = payer ?? t.owner;
    if (p < 0 || p >= this.credits.length) return { ok: false, reason: 'unknown-player' };
    const cost = this.repairCost(t);
    if (this.credits[p] + 1e-9 < cost) return { ok: false, reason: 'funds', cost };
    return { ok: true, reason: 'ok', cost };
  }

  repairTower(towerId: number, payer?: number): { ok: boolean; reason: string; cost?: number; healed?: number } {
    const c = this.canRepair(towerId, payer);
    if (!c.ok || c.cost === undefined) return { ok: false, reason: c.reason, cost: c.cost };
    const t = this.towerById(towerId)!;
    const p = payer ?? t.owner;
    const healed = Math.round(t.maxHp - t.hp);
    this.credits[p] -= c.cost;
    this.ledger.spent += c.cost;
    t.hp = t.maxHp;
    this.rebuildBarrierLinks();
    this.towerVersion++;
    this.emitSound('ui-repair');
    this.spawnParticles(t.x + 0.5, t.y + 0.5, 8, 0x82e3b4, 2.2, 2.4);
    this.spawnPopup(t.x + 0.5, t.y + 0.2, 'REPAIRED!', 0x82e3b4);
    return { ok: true, reason: 'ok', cost: c.cost, healed };
  }

  cycleTowerPriority(towerId: number): TargetPriority | null {
    const t = this.towerById(towerId);
    if (!t) return null;
    const next = PRIORITY_ORDER[(PRIORITY_ORDER.indexOf(t.priority) + 1) % PRIORITY_ORDER.length];
    t.priority = next;
    this.towerVersion++;
    return next;
  }

  setTowerPriority(towerId: number, priority: TargetPriority): boolean {
    const t = this.towerById(towerId);
    if (!t) return false;
    t.priority = priority;
    this.towerVersion++;
    return true;
  }

  sellTower(towerId: number): number | null {
    const t = this.towerById(towerId);
    if (!t) return null;
    const refund = t.invested * SELL_RATE;
    this.credits[t.owner] += refund;
    this.ledger.refunded += refund;
    const i = this.idx(t.x, t.y);
    this.towerAt[i] = null;
    this.blocked[i] = 0;
    this.towers.splice(this.towers.indexOf(t), 1);
    for (const m of this.mines) if (m.active && m.towerId === t.id) m.active = false;
    for (const k of this.knights) if (k.active && k.towerId === t.id) k.active = false;
    this.rebuild();
    return refund;
  }

  /** Sell for 70% of total invested to the tower's owner. Returns refund, or null if no tower. */
  sellAt(x: number, y: number): number | null {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const t = this.towerAt[this.idx(x, y)];
    if (!t) return null;
    return this.sellTower(t.id);
  }

  /** Owner gets 70%; all active players (owner included) split the remaining 30%. Fractions are kept. */
  awardBounty(bounty: number, owner: number): void {
    if (owner >= 0 && owner < this.playerCount) {
      this.credits[owner] += bounty * OWNER_SHARE;
      const share = (bounty * (1 - OWNER_SHARE)) / this.playerCount;
      for (let p = 0; p < this.playerCount; p++) this.credits[p] += share;
    } else {
      const share = bounty / this.playerCount;
      for (let p = 0; p < this.playerCount; p++) this.credits[p] += share;
    }
    this.ledger.bounty += bounty;
  }

  // ---------- waves ----------
  nextWave(): WaveDef | null {
    return this.ordinaryWaves[this.waveCursor] ?? null;
  }

  waveCoopScale(): number {
    if (this.playerCount <= 1) return 0.8;
    return 1 + (this.playerCount - 2) * 0.175;
  }

  waveHealthScale(waveNum: number): number {
    let waveScale: number;
    if (waveNum <= this.overtimeStartWave) {
      waveScale = 1 + Math.max(0, waveNum - 1) * 0.05;
    } else {
      const ot = waveNum - this.overtimeStartWave;
      const baseScale = 1 + Math.max(0, this.overtimeStartWave - 1) * 0.05;
      waveScale = baseScale * Math.pow(1.16, ot);
    }
    return DIFFICULTIES[this.difficulty].hpMultiplier * this.waveCoopScale() * waveScale;
  }

  waveSpeedScale(waveNum: number): number {
    if (waveNum <= this.overtimeStartWave) return 1;
    const ot = waveNum - this.overtimeStartWave;
    return 1 + Math.min(0.45, ot * 0.035);
  }

  addMoreWaves(extra = 5): boolean {
    if (!this.canAddWaves || extra <= 0 || this.baseOrdinaryWaves.length === 0) return false;
    const startIndex = this.ordinaryWaves.length + 1;
    const batch = Math.floor(this.overtimeWavesAdded / extra) + 1;
    const byIndex = new Map(this.baseOrdinaryWaves.map(w => [w.index, w]));
    const picks = [6, 7, 8, 9, 10];
    const countScale = Math.pow(1.20, batch);
    const intervalScale = Math.max(0.55, 1 - 0.10 * batch);
    const tierSuffix = batch === 1 ? ' OT' : ` OT${batch}`;

    for (let k = 0; k < extra; k++) {
      const waveIdx = startIndex + k;
      const targetIdx = extra === 5 ? picks[k] : (k === extra - 1 ? 10 : picks[k % 4]);
      const fallback = k === extra - 1
        ? this.baseOrdinaryWaves[this.baseOrdinaryWaves.length - 1]
        : this.baseOrdinaryWaves[k % this.baseOrdinaryWaves.length];
      const src = byIndex.get(targetIdx) ?? fallback;
      const groups = src.groups.map(g => {
        const isBoss = this.enemyById.get(g.enemyId)?.boss === true;
        return {
          ...g,
          count: isBoss ? 1 : Math.max(1, Math.round(g.count * countScale)),
          interval: Math.max(0.10, Number((g.interval * intervalScale).toFixed(3))),
        };
      });
      this.ordinaryWaves.push({
        ...src,
        index: waveIdx,
        templateIndex: src.index,
        tierSuffix,
        overtime: true,
        stress: false,
        groups,
      });
    }

    this.overtimeWavesAdded += extra;
    this.over = null;
    this.paused = true;
    this.runId++;
    this.clearBattlefieldFxAndTroops();
    this.emitSound('ui-wave');
    return true;
  }

  private clearTroops(): void {
    let anyCleared = false;
    for (const k of this.knights) {
      if (k.active) {
        k.active = false;
        anyCleared = true;
      }
    }
    if (anyCleared) {
      for (const t of this.towers) {
        if (t.def.id === 'swarm' || t.def.id === 'healer') {
          t.cooldown = 0.25;
        }
      }
    }
  }

  private clearBattlefieldFxAndTroops(): void {
    for (const k of this.knights) k.active = false;
    for (const fz of this.fireZones) fz.active = false;
    for (const eb of this.exploitBeacons) eb.active = false;
    for (const p of this.projectiles) p.active = false;
    for (const b of this.beams) b.active = false;
    for (const r of this.rings) r.active = false;
    for (const pt of this.particles) pt.active = false;
    for (const pop of this.popups) pop.active = false;
    for (const m of this.meteors) m.active = false;
    for (const t of this.towers) {
      if (t.def.id === 'swarm' || t.def.id === 'healer') {
        t.cooldown = 0.25;
      }
    }
  }

  activeBoss(): Enemy | null {
    for (const e of this.enemies) if (!e.dead && e.def.boss) return e;
    return null;
  }

  private shuffledPortals(count: number): number[] {
    const bag = Array.from({ length: count }, (_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = bag[i];
      bag[i] = bag[j];
      bag[j] = tmp;
    }
    return bag;
  }

  private nextRandomPortal(s: Spawner, numSpawns: number): number {
    if (numSpawns <= 1 || !s.randomizePortals) return s.spawnIndex % Math.max(1, numSpawns);
    if (s.firstSpawn) {
      s.firstSpawn = false;
      return s.spawnIndex % numSpawns;
    }
    // 35% pure random draw, 65% draw from a shuffled bag of all portals so every portal stays active without a fixed cycle
    if (Math.random() < 0.35) {
      return Math.floor(Math.random() * numSpawns);
    }
    if (!s.portalBag || s.portalBag.length === 0) {
      s.portalBag = this.shuffledPortals(numSpawns);
    }
    return s.portalBag.pop()! % numSpawns;
  }

  private startWave(w: WaveDef): void {
    const baseHpScale = w.stress ? 1 : this.waveHealthScale(w.index);
    const speedScale = w.stress ? 1 : this.waveSpeedScale(w.index);
    const numSpawns = Math.max(1, this.currentMap.spawns.length);
    const perm = w.stress ? Array.from({ length: numSpawns }, (_, i) => i) : this.shuffledPortals(numSpawns);
    if (!w.stress && w.index === 1) {
      const zeroAt = perm.indexOf(0);
      if (zeroAt > 0) { perm[zeroAt] = perm[0]; perm[0] = 0; }
    }
    w.groups.forEach((g, gi) => {
      const enemy = this.enemyById.get(g.enemyId);
      if (!enemy) return;
      const hpScale = (!w.stress && !w.overtime && this.waveCount === 5 && w.index === 5 && enemy.boss)
        ? baseHpScale * 0.80
        : baseHpScale;
      const basePortal = g.spawnIndex % numSpawns;
      const initialPortal = w.stress ? basePortal : perm[basePortal];
      const initialDelay = (!w.stress && gi > 0 && w.index > 1)
        ? Math.random() * Math.min(0.45, g.interval * 0.6)
        : 0;
      this.spawners.push({
        enemy,
        remaining: g.count,
        interval: g.interval,
        timer: initialDelay,
        spawnIndex: initialPortal,
        hpScale,
        speedScale,
        randomizePortals: !w.stress,
        firstSpawn: true,
        portalBag: w.stress ? undefined : this.shuffledPortals(numSpawns),
      });
    });
    this.launched = true;
    this.paused = false;
    this.runSpawners(0);
  }

  launchWave(): boolean {
    if (!this.canLaunch) return false;
    if (this.mode === 'normal' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      const bonus = 10 + this.waveCursor * 3;
      for (let p = 0; p < this.playerCount; p++) this.grant(p, bonus);
      this.lastEarlyBonus = bonus;
    } else {
      this.lastEarlyBonus = 0;
    }
    this.autoWaveTimer = 0;
    this.emitSound('ui-wave');
    this.startWave(this.ordinaryWaves[this.waveCursor++]);
    return true;
  }

  /**
   * Deterministic stress scene: reset, place the canonical currentMap.stressTurrets fixture in order (owner = index
   * mod players; each tower's cost is granted through the ledger so wallets stay at their starting value),
   * then spawn the 150-swarmer wave.
   */
  setupStress(): { towers: number; enemies: number } {
    this.reset(this.playerCount);
    this.mode = 'stress';
    let placed = 0;
    this.currentMap.stressTurrets.forEach(([x, y, id], i) => {
      const owner = i % this.playerCount;
      const def = this.turretById.get(id);
      if (!def || !this.check(owner, id, x, y, true).ok) return;
      this.grant(owner, def.cost);
      if (this.tryPlace(owner, id, x, y).ok) placed++;
    });
    if (this.stressWave) this.startWave(this.stressWave);
    return { towers: placed, enemies: this.enemies.length };
  }

  // ---------- simulation ----------
  step(dt: number): void {
    if (this.paused || this.over) return;
    this.time += dt;
    if (this.currentMap.mechanic === 'mars-storms' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.stormTimer -= dt;
      if (this.stormTimer <= 0) {
        if (!this.stormActive) {
          this.stormActive = true;
          this.stormTimer += 6;
          this.emitSound('dust-storm');
        } else {
          this.stormActive = false;
          this.stormTimer += 22;
        }
      }
      this.meteorTimer -= dt * (this.stormActive ? 1.25 : 1.0);
      if (this.meteorTimer <= 0) {
        this.meteorTimer = 3.3 + Math.random() * 1.4;
        this.spawnMeteor();
      }
    }
    if (this.currentMap.mechanic === 'kitchen-rush' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.rushTimer += dt;
      if (!this.rushActive && this.rushTimer >= 20) {
        this.rushActive = true;
        this.emitSound('fridge-open');
      } else if (this.rushActive && this.rushTimer >= 25.5) {
        this.rushActive = false;
        this.rushTimer -= 25.5;
      }
    }
    if (this.currentMap.mechanic === 'cyber-emp-chain' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.empTimer -= dt;
      if (this.empTimer <= 0) {
        if (!this.empActive) {
          this.empActive = true;
          this.empTimer += 2.5;
          this.emitSound('dust-storm');
          for (const t of this.towers) {
            if (!t.boosted && t.hp > 0) {
              this.spawnPopup(t.x + 0.5, t.y + 0.2, 'EMP JAM', 0x38e8ff, 0.9, -0.6);
            }
          }
        } else {
          this.empActive = false;
          this.empTimer += 18;
        }
      }
    }
    if (this.currentMap.mechanic === 'volcano-lava-geyser' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.geyserTimer -= dt;
      if (this.geyserTimer <= 0) {
        this.geyserTimer = 5.2 + Math.random() * 1.6;
        this.spawnMeteor();
      }
    }
    if (this.currentMap.mechanic === 'biolab-mutate-regen' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.mutationTimer -= dt;
      if (this.mutationTimer <= 0) {
        if (!this.mutationActive) {
          this.mutationActive = true;
          this.mutationTimer += 5.5;
          this.emitSound('enrage');
        } else {
          this.mutationActive = false;
          this.mutationTimer += 17;
        }
      }
    }
    if (this.currentMap.mechanic === 'office-deadline-rush' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.deadlineTimer -= dt;
      if (this.deadlineTimer <= 0) {
        if (!this.deadlineActive) {
          this.deadlineActive = true;
          this.deadlineTimer += 5.0;
          this.emitSound('fridge-open');
        } else {
          this.deadlineActive = false;
          this.deadlineTimer += 16;
        }
      }
    }
    if (this.currentMap.mechanic === 'zoo-stampede-enrage' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.stampedeTimer -= dt;
      if (this.stampedeTimer <= 0) {
        if (!this.stampedeActive) {
          this.stampedeActive = true;
          this.stampedeTimer += 5.0;
          this.emitSound('enrage');
        } else {
          this.stampedeActive = false;
          this.stampedeTimer += 19;
        }
      }
    }
    if (this.currentMap.mechanic === 'arcade-multiball-combo' && this.launched && (this.enemies.length > 0 || this.spawners.length > 0)) {
      this.multiballTimer -= dt;
      if (this.multiballTimer <= 0) {
        if (!this.multiballActive) {
          this.multiballActive = true;
          this.multiballTimer += 6.0;
          this.emitSound('ui-wave');
        } else {
          this.multiballActive = false;
          this.multiballTimer += 18;
        }
      }
    }
    this.runSpawners(dt);
    this.updateEnemies(dt);
    this.fireTowers(dt);
    this.updateProjectiles(dt);
    this.updateMines(dt);
    this.updateKnights(dt);
    this.updateFireZones(dt);
    this.updateContainment(dt);
    this.updateMeteors(dt);
    this.updateEffects(dt);
    this.compactEnemies();
    if (!this.over && this.mode === 'normal' && this.launched && this.spawners.length === 0 && this.enemies.length === 0) {
      this.clearTroops();
      if (this.waveCursor >= this.ordinaryWaves.length) {
        this.clearBattlefieldFxAndTroops();
        this.over = 'won';
        this.emitSound('ui-win');
      } else if (this.autoWave) {
        if (this.autoWaveTimer <= 0) {
          this.autoWaveTimer = 2.5;
        } else {
          this.autoWaveTimer -= dt;
          if (this.autoWaveTimer <= 0) {
            this.autoWaveTimer = 0;
            this.launchWave();
          }
        }
      }
    } else {
      this.autoWaveTimer = 0;
    }
  }

  private runSpawners(dt: number): void {
    const numSpawns = this.currentMap.spawns.length;
    for (const s of this.spawners) {
      s.timer -= dt;
      while (s.remaining > 0 && s.timer <= 1e-9) {
        const portalIdx = this.nextRandomPortal(s, numSpawns);
        const sp = this.currentMap.spawns[portalIdx];
        this.spawnEnemy(s.enemy, sp[0], sp[1], 0, 0, s.hpScale, s.speedScale);
        s.remaining--;
        const jitter = s.randomizePortals ? (0.84 + Math.random() * 0.32) : 1;
        s.timer += s.interval * jitter;
      }
    }
    this.spawners = this.spawners.filter(s => s.remaining > 0);
  }

  private spawnEnemy(def: EnemyDef, cx: number, cy: number, ox0 = 0, oy0 = 0, hpScale?: number, speedScale?: number): Enemy {
    const id = this.nextId++;
    const r = (Math.imul(id, 2654435761) >>> 0) / 4294967296;
    const scale = hpScale ?? (this.mode === 'normal' ? this.waveHealthScale(Math.max(1, this.waveCursor)) : 1);
    const spdScale = speedScale ?? (this.mode === 'normal' ? this.waveSpeedScale(Math.max(1, this.waveCursor)) : 1);
    const maxHp = def.hp * scale;
    const maxShield = def.shield * scale;
    const isSandboxSpawn = this.currentMap.mechanic === 'containment-breach' && this.mode === 'normal';
    const sandboxIdx = this.currentMap.spawns.findIndex(([sx, sy]) => sx === cx && sy === cy);
    const bounceAng = (r * Math.PI * 2) + 0.4;
    const e: Enemy = {
      id,
      def,
      x: cx + 0.5 + ox0,
      y: cy + 0.5 + oy0,
      vx: isSandboxSpawn ? Math.cos(bounceAng) * 2.2 : 0,
      vy: isSandboxSpawn ? Math.sin(bounceAng) * 2.2 : 0,
      cx,
      cy,
      nx: cx,
      ny: cy,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      shieldDelay: 0,
      slowT: 0,
      slowF: 1,
      burnT: 0,
      burnDps: 0,
      burnOwner: 0,
      bossPhase: 0,
      ang: isSandboxSpawn ? bounceAng : 0,
      rem: 0,
      ox: (r - 0.5) * 0.5,
      oy: ((r * 7.31) % 1 - 0.5) * 0.5,
      dead: false,
      leaked: false,
      submerged: (this.currentMap.mechanic === 'naval-subs-mines' || this.currentMap.mechanic === 'lawn-split-burrow') && def.id === 'frigate',
      revealedT: 0,
      enraged: false,
      isSplitChild: false,
      speedScale: spdScale,
      breathCooldown: 1.2,
      breathT: 0,
      breathTargetId: 0,
      breathTx: 0,
      breathTy: 0,
      inSandbox: isSandboxSpawn,
      sandboxT: isSandboxSpawn ? 0.9 + (r * 0.9) : 0,
      sandboxIdx: sandboxIdx >= 0 ? sandboxIdx : 0,
      sandboxVx: isSandboxSpawn ? Math.cos(bounceAng) * 2.4 : 0,
      sandboxVy: isSandboxSpawn ? Math.sin(bounceAng) * 2.4 : 0,
      carryingFlag: false,
    };
    if (!isSandboxSpawn) {
      if (def.flying) this.pickNextFlying(e);
      else this.pickNext(e);
    }
    this.enemies.push(e);
    return e;
  }

  private pickNextFlying(e: Enemy): void {
    if (this.currentMap.mechanic === 'containment-breach' && this.modelFlag && !e.carryingFlag && this.modelFlag.state !== 'hub') {
      const fx = Math.max(0, Math.min(this.w - 1, Math.floor(this.modelFlag.x)));
      const fy = Math.max(0, Math.min(this.h - 1, Math.floor(this.modelFlag.y)));
      e.nx = fx;
      e.ny = fy;
      e.rem = Math.hypot(this.modelFlag.x - e.x, this.modelFlag.y - e.y);
      e.ang = Math.atan2(this.modelFlag.y - e.y, this.modelFlag.x - e.x);
      return;
    }
    const goals = e.carryingFlag ? this.currentMap.spawns : this.currentMap.exits;
    let bestEx = goals[0][0];
    let bestEy = goals[0][1];
    let bestD = Infinity;
    for (const [ex, ey] of goals) {
      const d = Math.hypot(ex + 0.5 - e.x, ey + 0.5 - e.y);
      if (d < bestD) { bestD = d; bestEx = ex; bestEy = ey; }
    }
    e.nx = bestEx;
    e.ny = bestEy;
    e.rem = bestD;
    e.ang = Math.atan2(bestEy + 0.5 - e.y, bestEx + 0.5 - e.x);
  }

  private pickNextFlag(e: Enemy): void {
    this.ensureFlagDist();
    const d = this.flagDist[this.idx(e.cx, e.cy)];
    e.nx = e.cx;
    e.ny = e.cy;
    if (d <= 0) return;
    for (const [dx, dy] of DIRS) {
      const nx = e.cx + dx;
      const ny = e.cy + dy;
      if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
      if (this.flagDist[this.idx(nx, ny)] === d - 1) {
        e.nx = nx;
        e.ny = ny;
        e.ang = Math.atan2(dy, dx);
        return;
      }
    }
  }

  private pickNextReturn(e: Enemy): void {
    const d = this.returnDist[this.idx(e.cx, e.cy)];
    e.nx = e.cx;
    e.ny = e.cy;
    if (d <= 0) return;
    // Strategic return: among equal-shortest BFS steps back to a Sandbox, pick the cell
    // with the fewest nearby active defenses so carriers flank around defender lines!
    let bestNx = e.cx;
    let bestNy = e.cy;
    let bestDanger = Infinity;
    for (const [dx, dy] of DIRS) {
      const nx = e.cx + dx;
      const ny = e.cy + dy;
      if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
      if (this.returnDist[this.idx(nx, ny)] !== d - 1) continue;
      let danger = 0;
      const cx = nx + 0.5;
      const cy = ny + 0.5;
      for (const t of this.towers) {
        if (t.hp <= 0 || (t.jammedT ?? 0) > 0 || t.def.id === 'healer') continue;
        const dist = Math.hypot(t.x + 0.5 - cx, t.y + 0.5 - cy);
        if (dist <= 3.0) danger += 3.5 - dist;
      }
      if (danger < bestDanger) {
        bestDanger = danger;
        bestNx = nx;
        bestNy = ny;
      }
    }
    if (bestNx !== e.cx || bestNy !== e.cy) {
      e.nx = bestNx;
      e.ny = bestNy;
      e.ang = Math.atan2(bestNy - e.cy, bestNx - e.cx);
    }
  }

  private pickNext(e: Enemy): void {
    const d = this.dist[this.idx(e.cx, e.cy)];
    e.nx = e.cx;
    e.ny = e.cy;
    if (d <= 0) {
      e.divertSteps = 0;
      return;
    }
    if ((e.divertSteps ?? 0) > 0) {
      const dx = e.divertDx ?? 0;
      const dy = e.divertDy ?? 0;
      const nx = e.cx + dx;
      const ny = e.cy + dy;
      if (
        (dx !== 0 || dy !== 0) &&
        nx >= 0 &&
        ny >= 0 &&
        nx < this.w &&
        ny < this.h &&
        this.blocked[this.idx(nx, ny)] === 0 &&
        this.dist[this.idx(nx, ny)] >= 0
      ) {
        e.nx = nx;
        e.ny = ny;
        e.ang = Math.atan2(dy, dx);
        e.divertSteps = (e.divertSteps ?? 1) - 1;
        return;
      }
      e.divertSteps = 0;
    }
    for (const [dx, dy] of DIRS) {
      const nx = e.cx + dx;
      const ny = e.cy + dy;
      if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
      if (this.dist[this.idx(nx, ny)] === d - 1) {
        e.nx = nx;
        e.ny = ny;
        e.ang = Math.atan2(dy, dx);
        return;
      }
    }
  }

  private leakEnemy(e: Enemy): void {
    if (this.currentMap.mechanic === 'containment-breach' && this.modelFlag) {
      if (!e.carryingFlag) {
        // Capture-the-Flag: reaching the Model Hub grabs the flag if it's still at the Hub.
        // There is NO base health: attackers never deal damage to the Hub.
        if (this.modelFlag.state === 'hub') {
          e.carryingFlag = true;
          this.modelFlag.state = 'carried-enemy';
          this.modelFlag.carrierId = e.id;
          this.modelFlag.x = e.x;
          this.modelFlag.y = e.y;
          this.emitSound('boss-phase');
          this.spawnPopup(e.x, e.y - 0.35, 'FLAG STOLEN!', 0xf43f5e, 1.3, -0.7);
          if (e.def.flying) this.pickNextFlying(e);
          else this.pickNextReturn(e);
          return;
        }
        // Flag is already outside the base — chase the flag instead of leaking at the Hub!
        if (e.def.flying) this.pickNextFlying(e);
        else this.pickNextFlag(e);
        return;
      }
      // Flag carried all the way back to a Sandbox -> Attackers win immediately!
      e.dead = true;
      e.leaked = true;
      this.stats.leaks++;
      this.lives = 0;
      this.over = 'lost';
      this.spawnPopup(e.x, e.y - 0.4, 'FLAG CAPTURED!', 0xf43f5e, 1.8, -0.7);
      this.emitSound('ui-lose');
      return;
    }
    e.dead = true;
    e.leaked = true;
    this.stats.leaks++;
    const cost = e.def.lifeCost;
    this.lives = Math.max(0, this.lives - cost);
    this.emitSound('leak');
    if (this.lives <= 0) {
      this.over = 'lost';
      this.emitSound('ui-lose');
    }
  }

  private resetModelFlagToHub(): void {
    if (!this.modelFlag) return;
    const exits = this.currentMap.exits;
    this.modelFlag.state = 'hub';
    this.modelFlag.carrierId = 0;
    this.modelFlag.x = exits[0][0] + 0.5;
    this.modelFlag.y = (exits.reduce((s, [, ey]) => s + ey, 0) / Math.max(1, exits.length)) + 0.5;
  }

  private updateEnemies(dt: number): void {
    const enemyCount = this.enemies.length;
    for (let ei = 0; ei < enemyCount; ei++) {
      const e = this.enemies[ei];
      if (e.dead) continue;

      // Sandbox Breach: agents bounce around inside their sandbox chamber (untargetable!) before
      // breaching a random side (top, right, or bottom) so players cannot predict their exact exit.
      if (e.inSandbox) {
        const sp = this.currentMap.spawns[e.sandboxIdx ?? 0] ?? this.currentMap.spawns[0];
        const minX = Math.max(0.4, sp[0] - 1.2);
        const maxX = Math.min(this.w - 0.4, sp[0] + 1.8);
        const minY = Math.max(0.4, sp[1] - 1.2);
        const maxY = Math.min(this.h - 0.4, sp[1] + 1.8);
        e.x += (e.sandboxVx ?? 2.0) * dt;
        e.y += (e.sandboxVy ?? 1.6) * dt;
        if (e.x < minX) { e.x = minX; e.sandboxVx = Math.abs(e.sandboxVx ?? 2.0); }
        if (e.x > maxX) { e.x = maxX; e.sandboxVx = -Math.abs(e.sandboxVx ?? 2.0); }
        if (e.y < minY) { e.y = minY; e.sandboxVy = Math.abs(e.sandboxVy ?? 1.6); }
        if (e.y > maxY) { e.y = maxY; e.sandboxVy = -Math.abs(e.sandboxVy ?? 1.6); }
        e.ang = Math.atan2(e.sandboxVy ?? 0, e.sandboxVx ?? 1);
        e.sandboxT = (e.sandboxT ?? 0) - dt;
        if (e.sandboxT <= 0) {
          // Randomly breach one of the 3 sides (top, right, or bottom) of the sandbox chamber
          const sides: [number, number][] = [
            [Math.min(this.w - 1, sp[0] + 2), sp[1]],
            [sp[0] + 1, Math.max(0, sp[1] - 2)],
            [sp[0] + 1, Math.min(this.h - 1, sp[1] + 2)],
          ];
          const validSides = sides.filter(([bx, by]) => !this.blocked[this.idx(bx, by)] && this.dist[this.idx(bx, by)] >= 0);
          const pick = validSides.length > 0
            ? validSides[Math.floor(Math.random() * validSides.length)]
            : [sp[0], sp[1]];
          e.inSandbox = false;
          e.cx = pick[0];
          e.cy = pick[1];
          e.x = pick[0] + 0.5;
          e.y = pick[1] + 0.5;
          if (e.def.flying) this.pickNextFlying(e);
          else this.pickNext(e);
          this.spawnParticles(e.x, e.y, 6, 0xf59e0b, 2.5, 2.2);
          this.spawnPopup(e.x, e.y - 0.3, 'BREACH!', 0xf59e0b, 0.75, -0.7);
        }
        continue;
      }

      // Shield regen
      if (e.maxShield > 0 && e.shield < e.maxShield) {
        if (e.shieldDelay > 0) e.shieldDelay = Math.max(0, e.shieldDelay - dt);
        else e.shield = Math.min(e.maxShield, e.shield + e.def.shieldRegen * dt);
      }

      // Bio-Lab Outbreak: pathogens regenerate HP unless suppressed by Antibody slow or burn
      if (this.currentMap.mechanic === 'biolab-mutate-regen' && e.hp > 0 && e.hp < e.maxHp && e.slowT <= 0 && e.burnT <= 0) {
        const regenRate = (this.mutationActive ? 0.048 : 0.024) * e.maxHp;
        e.hp = Math.min(e.maxHp, e.hp + regenRate * dt);
      }

      // Burn DoT
      if (e.burnT > 0) {
        const tick = e.burnDps * Math.min(dt, e.burnT);
        e.burnT = Math.max(0, e.burnT - dt);
        this.damageEnemy(e, tick, e.burnOwner, {
          armorPierce: true,
          shieldMultiplier: 1,
          shieldStrip: 0,
          burnDps: 0,
          burnDuration: 0,
        });
        if (e.dead) continue;
      }

      if (e.revealedT > 0) e.revealedT = Math.max(0, e.revealedT - dt);

      if (this.currentMap.mechanic === 'medieval-frenzy' && e.def.flying && e.def.id === 'phase') {
        if ((e.dodgeT ?? 0) > 0) {
          e.dodgeT = Math.max(0, (e.dodgeT ?? 0) - dt);
        }
        const curBreathT = e.breathT ?? 0;
        if (curBreathT > 0) {
          const target = this.towerById(e.breathTargetId ?? 0);
          if (!target || target.hp <= 0 || Math.hypot(target.x + 0.5 - e.x, target.y + 0.5 - e.y) > 3.4) {
            e.breathT = 0;
            e.breathTargetId = 0;
          } else {
            e.breathT = Math.max(0, curBreathT - dt);
            e.breathTx = target.x + 0.5;
            e.breathTy = target.y + 0.5;
            const wasAlive = target.hp > 0;
            target.hp = Math.max(0, target.hp - 28 * dt);
            if (wasAlive && target.hp <= 0) {
              this.towerVersion++;
              this.spawnPopup(target.x + 0.5, target.y + 0.2, 'OFFLINE!', 0xff4d5a);
            } else if (Math.floor(curBreathT * 6) !== Math.floor(e.breathT * 6)) {
              this.towerVersion++;
              this.spawnParticles(target.x + 0.5, target.y + 0.5, 1, 0xff6b2b, 1.8, 2.0);
            }
          }
        } else if (!e.breathUsed) {
          e.breathCooldown = (e.breathCooldown ?? 1.2) - dt;
          if (e.breathCooldown <= 0) {
            let best: Tower | null = null;
            let bestD = 2.8;
            for (const t of this.towers) {
              if (t.hp <= 0) continue;
              const d = Math.hypot(t.x + 0.5 - e.x, t.y + 0.5 - e.y);
              if (d <= bestD) {
                bestD = d;
                best = t;
              }
            }
            if (best) {
              e.breathUsed = true;
              e.breathTargetId = best.id;
              e.breathTx = best.x + 0.5;
              e.breathTy = best.y + 0.5;
              e.breathT = 1.35;
              e.breathCooldown = 3.6;
              this.emitSound('dragon-breath');
              this.spawnParticles(best.x + 0.5, best.y + 0.5, 6, 0xff6b2b, 2.5, 2.6);
              this.spawnPopup(e.x, e.y - 0.3, 'DRAGON FIRE!', 0xff6b2b, 0.9, -0.8);
            }
          }
        }
      }

      const speedMult = (this.mode === 'normal' ? DIFFICULTIES[this.difficulty].speedMultiplier : 1) * (e.speedScale ?? 1);
      const enragedMult = e.enraged ? 1.35 : 1;
      const rushMult =
        this.currentMap.mechanic === 'kitchen-rush' && this.rushActive
          ? (e.slowT > 0 ? 0.80 : 1.30)
          : this.currentMap.mechanic === 'biolab-mutate-regen' && this.mutationActive
            ? (e.slowT > 0 ? 0.90 : 1.25)
            : this.currentMap.mechanic === 'office-deadline-rush' && this.deadlineActive
              ? (e.slowT > 0 ? 0.85 : 1.28)
              : this.currentMap.mechanic === 'zoo-stampede-enrage' && this.stampedeActive
                ? (e.slowT > 0 ? 0.80 : 1.30)
                : this.currentMap.mechanic === 'arcade-multiball-combo' && this.multiballActive
                  ? 1.20
                  : 1;
      let containmentMult = 1;
      if (this.currentMap.mechanic === 'containment-breach') {
        // Exploit Beacons left by self-sacrificing agents accelerate trailing swarm (+35%)
        for (const eb of this.exploitBeacons) {
          if (eb.active && Math.hypot(e.x - eb.x, e.y - eb.y) <= eb.radius) {
            containmentMult *= 1.35;
            break;
          }
        }
        if (e.carryingFlag) {
          // Carrying the Model Weights Flag slows the carrier slightly so defenders can intercept!
          containmentMult *= 0.82;
        }
      }
      const dragonBreathMult = (e.breathT ?? 0) > 0 ? 0.38 : ((e.dodgeT ?? 0) > 0 ? 1.35 : 1);
      const spd = e.def.speed * speedMult * enragedMult * rushMult * containmentMult * dragonBreathMult * (e.slowT > 0 ? e.slowF : 1);
      if (e.slowT > 0) {
        e.slowT -= dt;
        if (e.slowT <= 0) { e.slowT = 0; e.slowF = 1; }
      }

      // Sandbox Breach Option 3: Universal "Zero-Day Jammer" pause-and-sacrifice!
      // Exploiter/Martyr agents can pause ~0.8s and self-sacrifice to jam whichever nearby defense is suppressing their squad for 5s.
      if (this.currentMap.mechanic === 'containment-breach' && !e.carryingFlag) {
        if ((e.jamChargeT ?? 0) > 0) {
          const target = this.towerById(e.jamTargetId ?? 0);
          if (!target || target.hp <= 0 || (target.jammedT ?? 0) > 0) {
            e.jamChargeT = 0;
            e.jamTargetId = 0;
          } else {
            e.vx = 0;
            e.vy = 0;
            e.ang = turnToward(e.ang, Math.atan2(target.y + 0.5 - e.y, target.x + 0.5 - e.x), 14 * dt);
            e.jamChargeT = Math.max(0, (e.jamChargeT ?? 0) - dt);
            if (e.jamChargeT <= 0) {
              // Execute Zero-Day Jammer Sacrifice!
              e.hp = 0;
              e.dead = true;
              target.jammedT = 5.0;
              this.towerVersion++;
              const beacon = acquire<ExploitBeacon>(this.exploitBeacons, () => ({
                active: false, x: 0, y: 0, radius: 2.3, ttl: 0, max: 3.6,
              }));
              Object.assign(beacon, { active: true, x: e.x, y: e.y, radius: 2.3, ttl: 3.6, max: 3.6 });
              const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
              Object.assign(ring, { active: true, x: target.x + 0.5, y: target.y + 0.5, r: 1.9, ttl: 0.45, max: 0.45, color: 0xc084fc });
              this.spawnParticles(e.x, e.y, 8, 0xf59e0b, 2.8, 2.6);
              this.spawnParticles(target.x + 0.5, target.y + 0.5, 10, 0xc084fc, 2.6, 2.6);
              this.spawnPopup(target.x + 0.5, target.y + 0.15, 'ZERO-DAY JAM! (5s)', 0xc084fc, 1.35, -0.75);
              this.emitSound('boss-phase');
            }
            continue;
          }
        } else if ((e.def.id === 'scout' || e.def.id === 'cruiser') && (e.id % 3 === 0 || e.slowT > 0)) {
          // Only one martyr charges within 3.0 tiles so the rest of the squad keeps advancing
          let nearbyCharger = false;
          let nearbyAlly = false;
          for (let oi = 0; oi < enemyCount; oi++) {
            const o = this.enemies[oi];
            if (o.dead || o.inSandbox || o.id === e.id) continue;
            const d = Math.hypot(o.x - e.x, o.y - e.y);
            if ((o.jamChargeT ?? 0) > 0 && d <= 3.2) { nearbyCharger = true; break; }
            if (d <= 4.5) nearbyAlly = true;
          }
          if (!nearbyCharger && (nearbyAlly || e.slowT > 0)) {
            let bestT: Tower | null = null;
            let bestScore = Infinity;
            for (const t of this.towers) {
              if (t.hp <= 0 || (t.jammedT ?? 0) > 0 || t.def.id === 'healer') continue;
              const d = Math.hypot(t.x + 0.5 - e.x, t.y + 0.5 - e.y);
              if (d > 2.35) continue;
              let alreadyTargeted = false;
              for (let oi = 0; oi < enemyCount; oi++) {
                const o = this.enemies[oi];
                if (!o.dead && (o.jamChargeT ?? 0) > 0 && o.jamTargetId === t.id) { alreadyTargeted = true; break; }
              }
              if (alreadyTargeted) continue;
              // Prioritize a Rate Limit Pylon if currently slowed, otherwise nearest active defense
              const score = d - (e.slowT > 0 && t.def.id === 'stasis' ? 1.2 : 0);
              if (score < bestScore) { bestScore = score; bestT = t; }
            }
            if (bestT) {
              e.jamChargeT = 0.8;
              e.jamMaxT = 0.8;
              e.jamTargetId = bestT.id;
              e.vx = 0;
              e.vy = 0;
              this.spawnPopup(e.x, e.y - 0.35, 'JAMMING...', 0xf59e0b, 0.75, -0.5);
              continue;
            }
          }
        }
      }

      const chasingFlag =
        this.currentMap.mechanic === 'containment-breach' &&
        !!this.modelFlag &&
        !e.carryingFlag &&
        this.modelFlag.state !== 'hub';

      if (e.def.flying) {
        this.pickNextFlying(e);
        const tx = chasingFlag && this.modelFlag ? this.modelFlag.x : e.nx + 0.5;
        const ty = chasingFlag && this.modelFlag ? this.modelFlag.y : e.ny + 0.5;
        const dx = tx - e.x;
        const dy = ty - e.y;
        const d = Math.hypot(dx, dy);
        const stepDist = spd * dt;
        const candX = d <= stepDist ? tx : e.x + (dx / d) * stepDist;
        const candY = d <= stepDist ? ty : e.y + (dy / d) * stepDist;
        const blocking = this.findBlockingBarrier(e.x, e.y, candX, candY, 0.28);
        if (blocking) {
          e.vx = 0;
          e.vy = 0;
          if (!e.carryingFlag) this.breachBarrierWithSacrifice(e, blocking);
          continue;
        }
        if (d <= stepDist) {
          e.x = tx;
          e.y = ty;
          e.vx = 0;
          e.vy = 0;
          if (!chasingFlag) this.leakEnemy(e);
        } else {
          e.vx = (dx / d) * spd;
          e.vy = (dy / d) * spd;
          e.x = candX;
          e.y = candY;
          e.cx = Math.max(0, Math.min(this.w - 1, Math.floor(e.x)));
          e.cy = Math.max(0, Math.min(this.h - 1, Math.floor(e.y)));
          e.ang = turnToward(e.ang, Math.atan2(dy, dx), 10 * dt);
          e.rem = d - stepDist;
        }
        if (e.carryingFlag && this.modelFlag && this.modelFlag.carrierId === e.id) {
          this.modelFlag.x = e.x;
          this.modelFlag.y = e.y;
        }
        continue;
      }

      // Ground enemy movement along BFS waypoints:
      // - carryingFlag -> returnDist (back to Sandboxes)
      // - chasingFlag -> flagDist (chase dropped/carried flag outside base!)
      // - default -> dist (toward Model Hub / Exits)
      if (chasingFlag) this.ensureFlagDist();
      const activeDist = e.carryingFlag ? this.returnDist : chasingFlag ? this.flagDist : this.dist;
      const pickStep = () => (e.carryingFlag ? this.pickNextReturn(e) : chasingFlag ? this.pickNextFlag(e) : this.pickNext(e));
      let rem = spd * dt;

      // When chasing a flag nearby, steer directly toward the exact flag position so pickup/escort is responsive
      if (chasingFlag && this.modelFlag && Math.hypot(this.modelFlag.x - e.x, this.modelFlag.y - e.y) <= 1.65) {
        const dx = this.modelFlag.x - e.x;
        const dy = this.modelFlag.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.12) {
          const step = Math.min(rem, d - 0.1);
          const candX = e.x + (dx / d) * step;
          const candY = e.y + (dy / d) * step;
          const blocking = this.findBlockingBarrier(e.x, e.y, candX, candY, 0.28);
          if (blocking) {
            e.vx = 0;
            e.vy = 0;
            this.breachBarrierWithSacrifice(e, blocking);
          } else {
            e.x = candX;
            e.y = candY;
            e.cx = Math.max(0, Math.min(this.w - 1, Math.floor(e.x)));
            e.cy = Math.max(0, Math.min(this.h - 1, Math.floor(e.y)));
            e.nx = e.cx;
            e.ny = e.cy;
            e.vx = (dx / d) * spd;
            e.vy = (dy / d) * spd;
            e.ang = turnToward(e.ang, Math.atan2(dy, dx), 12 * dt);
          }
        }
        e.rem = d;
        continue;
      }

      const curIdx = this.idx(e.cx, e.cy);
      const nxtIdx = this.idx(e.nx, e.ny);
      if (
        this.towerAt[nxtIdx] !== null ||
        ((e.carryingFlag || chasingFlag) && activeDist[curIdx] > 0 && (activeDist[nxtIdx] < 0 || activeDist[nxtIdx] >= activeDist[curIdx]))
      ) {
        pickStep();
      } else if (e.nx === e.cx && e.ny === e.cy && activeDist[curIdx] > 0) {
        pickStep();
      }
      for (let guard = 0; guard < 4 && rem > 1e-9 && !e.dead; guard++) {
        const tx = e.nx + 0.5;
        const ty = e.ny + 0.5;
        const dx = tx - e.x;
        const dy = ty - e.y;
        const d = Math.hypot(dx, dy);
        if (d <= rem) {
          const blocking = this.findBlockingBarrier(e.x, e.y, tx, ty, 0.28);
          if (blocking) {
            e.vx = 0;
            e.vy = 0;
            if (!e.carryingFlag) this.breachBarrierWithSacrifice(e, blocking);
            break;
          }
          e.x = tx;
          e.y = ty;
          rem -= d;
          e.cx = e.nx;
          e.cy = e.ny;
          if (activeDist[this.idx(e.cx, e.cy)] === 0) {
            if (!chasingFlag) this.leakEnemy(e);
            if (!e.dead) break;
          } else {
            pickStep();
            if (e.nx === e.cx && e.ny === e.cy) {
              e.vx = 0;
              e.vy = 0;
              break;
            }
          }
        } else {
          const candX = e.x + (dx / d) * rem;
          const candY = e.y + (dy / d) * rem;
          const blocking = this.findBlockingBarrier(e.x, e.y, candX, candY, 0.28);
          if (blocking) {
            e.vx = 0;
            e.vy = 0;
            if (!e.carryingFlag) this.breachBarrierWithSacrifice(e, blocking);
            break;
          }
          e.vx = (dx / d) * spd;
          e.vy = (dy / d) * spd;
          e.x = candX;
          e.y = candY;
          e.ang = turnToward(e.ang, Math.atan2(dy, dx), 12 * dt);
          rem = 0;
        }
      }
      if (!e.dead && e.nx === e.cx && e.ny === e.cy) {
        e.vx = 0;
        e.vy = 0;
      }
      e.rem = activeDist[this.idx(e.nx, e.ny)] + Math.hypot(e.nx + 0.5 - e.x, e.ny + 0.5 - e.y);
      if (e.carryingFlag && this.modelFlag && this.modelFlag.carrierId === e.id) {
        this.modelFlag.x = e.x;
        this.modelFlag.y = e.y;
      }
      if (e.submerged && e.revealedT <= 0 && e.rem <= 4.5) e.revealedT = 1.5;
    }
  }

  private activeParticleCount(): number {
    let n = 0;
    for (const p of this.particles) if (p.active) n++;
    return n;
  }

  private spawnParticles(x: number, y: number, count: number, color: number, speed = 2.4, size = 2.5): void {
    let active = this.activeParticleCount();
    if (active >= MAX_ACTIVE_PARTICLES) return;
    const n = Math.min(count, MAX_ACTIVE_PARTICLES - active);
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / Math.max(1, n) + ((i * 1.618) % 1) * 0.5;
      const spd = speed * (0.45 + ((i * 0.37) % 0.7));
      const p = acquire(this.particles, () => ({
        active: false, x: 0, y: 0, vx: 0, vy: 0, ttl: 0, max: 0, size: 0, color: 0,
      }));
      Object.assign(p, {
        active: true,
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        ttl: 0.35,
        max: 0.35,
        size,
        color,
      });
      active++;
    }
  }

  private spawnPopup(x: number, y: number, text: string, color: number, ttl = 0.75, vy = -0.8): void {
    const pop = acquire(this.popups, () => ({
      active: false, x: 0, y: 0, vy: 0, ttl: 0, max: 0, text: '', color: 0,
    }));
    Object.assign(pop, { active: true, x, y, vy, ttl, max: ttl, text, color });
  }

  private triggerBossPhase(e: Enemy, nextPhase: number, label: string): void {
    e.bossPhase = nextPhase;
    e.shield = Math.min(e.maxShield, e.shield + e.maxShield * 0.25);
    this.emitSound('boss-phase');
    const swarmer = this.enemyById.get('swarmer');
    if (swarmer) {
      const hpScale = this.mode === 'normal' ? e.maxHp / e.def.hp : 1;
      const offsets: ReadonlyArray<readonly [number, number]> = [
        [-0.28, -0.28], [0.28, -0.28], [-0.28, 0.28], [0.28, 0.28],
      ];
      for (const [ox, oy] of offsets) {
        this.spawnEnemy(swarmer, e.cx, e.cy, ox, oy, hpScale);
      }
    }
    if (this.currentMap.mechanic === 'lawn-split-burrow') {
      const cruiser = this.enemyById.get('cruiser');
      if (cruiser) {
        const hpScale = this.mode === 'normal' ? e.maxHp / e.def.hp : 1;
        this.spawnSplitChildren(
          cruiser,
          e.x,
          e.y,
          e.vx,
          e.vy,
          e.ang,
          e.rem,
          cruiser.hp * hpScale,
          e.cx,
          e.cy,
          e.nx,
          e.ny,
          e.speedScale,
        );
      }
    }
    const color = hex(e.def.color);
    const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
    Object.assign(ring, { active: true, x: e.x, y: e.y, r: 2.2, ttl: 0.6, max: 0.6, color });
    this.spawnPopup(e.x, e.y - 0.35, label, 0xffd166, 1.2, -0.9);
    this.spawnParticles(e.x, e.y, 12, color, 3.2, 3.2);
  }

  private spawnSplitChildren(
    parentDef: EnemyDef,
    x: number,
    y: number,
    vx: number,
    vy: number,
    ang: number,
    rem: number,
    baseMaxHp: number,
    parentCx?: number,
    parentCy?: number,
    parentNx?: number,
    parentNy?: number,
    speedScale?: number,
  ): void {
    const childDef: EnemyDef = {
      ...parentDef,
      armor: 0,
      speed: parentDef.speed * 1.22,
      bounty: Math.max(1, Math.round(parentDef.bounty * 0.35)),
      lifeCost: 1,
    };
    const childHp = Math.max(1, Math.round(baseMaxHp * 0.38));
    const hLen = Math.hypot(vx, vy);
    let hx: number;
    let hy: number;
    if (hLen > 1e-6) {
      hx = vx / hLen;
      hy = vy / hLen;
    } else if (
      parentCx !== undefined &&
      parentCy !== undefined &&
      parentNx !== undefined &&
      parentNy !== undefined &&
      (parentNx !== parentCx || parentNy !== parentCy)
    ) {
      hx = parentNx - parentCx;
      hy = parentNy - parentCy;
    } else {
      hx = Math.cos(ang);
      hy = Math.sin(ang);
    }
    const dirX = Math.abs(hx) >= Math.abs(hy) ? (hx >= 0 ? 1 : -1) : 0;
    const dirY = dirX === 0 ? (hy >= 0 ? 1 : -1) : 0;

    let baseCx = Math.max(0, Math.min(this.w - 1, Math.floor(x)));
    let baseCy = Math.max(0, Math.min(this.h - 1, Math.floor(y)));
    if (
      (this.blocked[this.idx(baseCx, baseCy)] !== 0 || this.dist[this.idx(baseCx, baseCy)] < 0) &&
      parentCx !== undefined &&
      parentCy !== undefined
    ) {
      baseCx = Math.max(0, Math.min(this.w - 1, parentCx));
      baseCy = Math.max(0, Math.min(this.h - 1, parentCy));
    }

    for (const sign of [-1, 1] as const) {
      // sign = -1 turns 90° left of travel; sign = +1 turns 90° right of travel (opposite directions)
      const divertDx = (-dirY * sign) || 0;
      const divertDy = (dirX * sign) || 0;
      const cxPos = Math.max(baseCx + 0.14, Math.min(baseCx + 0.86, x + divertDx * 0.28));
      const cyPos = Math.max(baseCy + 0.14, Math.min(baseCy + 0.86, y + divertDy * 0.28));
      const id = this.nextId++;
      const child: Enemy = {
        id,
        def: childDef,
        x: cxPos,
        y: cyPos,
        vx: divertDx * childDef.speed,
        vy: divertDy * childDef.speed,
        cx: baseCx,
        cy: baseCy,
        nx: baseCx,
        ny: baseCy,
        hp: childHp,
        maxHp: childHp,
        shield: 0,
        maxShield: 0,
        shieldDelay: 0,
        slowT: 0,
        slowF: 1,
        burnT: 0,
        burnDps: 0,
        burnOwner: 0,
        bossPhase: 0,
        ang: Math.atan2(divertDy, divertDx),
        rem,
        ox: 0,
        oy: 0,
        dead: false,
        leaked: false,
        submerged: false,
        revealedT: 0,
        enraged: false,
        isSplitChild: true,
        speedScale,
        divertDx,
        divertDy,
        divertSteps: 3,
      };
      if (this.dist[this.idx(baseCx, baseCy)] >= 0) {
        this.pickNext(child);
        const stepDx = child.nx - child.cx;
        const stepDy = child.ny - child.cy;
        child.vx = stepDx * childDef.speed;
        child.vy = stepDy * childDef.speed;
        child.rem =
          this.dist[this.idx(child.nx, child.ny)] +
          Math.hypot(child.nx + 0.5 - child.x, child.ny + 0.5 - child.y);
      }
      this.enemies.push(child);
    }
    this.emitSound('centipede-split');
    this.spawnPopup(x, y - 0.25, 'SPLIT!', 0xffa84c, 0.9, -0.9);
  }

  private damageEnemy(e: Enemy, rawDamage: number, owner: number, opts: HitOpts, tower?: Tower): void {
    if (e.dead || e.inSandbox) return;
    if (
      this.currentMap.mechanic === 'medieval-frenzy' &&
      e.def.flying &&
      e.def.id === 'phase' &&
      !e.dodgedFirstAttack &&
      rawDamage > 0
    ) {
      e.dodgedFirstAttack = true;
      e.dodgeT = 0.38;
      const dir = e.id % 2 === 0 ? 1 : -1;
      e.dodgeDir = dir;
      const px = -Math.sin(e.ang) * dir;
      const py = Math.cos(e.ang) * dir;
      e.x = Math.max(0.5, Math.min(this.w - 0.5, e.x + px * 0.55));
      e.y = Math.max(0.5, Math.min(this.h - 0.5, e.y + py * 0.55));
      e.cx = Math.max(0, Math.min(this.w - 1, Math.floor(e.x)));
      e.cy = Math.max(0, Math.min(this.h - 1, Math.floor(e.y)));
      this.spawnParticles(e.x, e.y, 5, 0x75e8ff, 2.2, 2.0);
      this.spawnPopup(e.x, e.y - 0.25, 'DODGE!', 0x75e8ff, 0.75, -0.85);
      return;
    }
    const { shieldDamage, hpDamage } = computeHitDamage(
      rawDamage,
      e.def.armor,
      opts.armorPierce,
      e.shield,
      opts.shieldMultiplier,
      opts.shieldStrip,
    );
    if (shieldDamage > 0 || rawDamage > 0) e.shieldDelay = e.def.shieldRegenDelay;
    e.shield = Math.max(0, e.shield - shieldDamage);
    e.hp -= hpDamage;

    if (opts.burnDps > 0 && opts.burnDuration > 0) {
      e.burnDps = Math.max(e.burnDps, opts.burnDps);
      e.burnT = Math.max(e.burnT, opts.burnDuration);
      e.burnOwner = owner;
    }

    if (e.hp > 0 && e.def.boss) {
      const frac = e.hp / e.maxHp;
      if (e.bossPhase === 0 && frac <= 0.66) this.triggerBossPhase(e, 1, 'PHASE 2');
      if (e.bossPhase === 1 && frac <= 0.33) this.triggerBossPhase(e, 2, 'PHASE 3');
    }

    const enrageFrac = this.currentMap.mechanic === 'zoo-stampede-enrage' ? 0.50 : 0.40;
    if (
      (this.currentMap.mechanic === 'medieval-frenzy' || this.currentMap.mechanic === 'zoo-stampede-enrage') &&
      (e.def.id === 'cruiser' || e.def.id === 'dreadnought') &&
      !e.dead &&
      e.hp > 0 &&
      !e.enraged &&
      e.hp / e.maxHp <= enrageFrac
    ) {
      e.enraged = true;
      this.emitSound('enrage');
      this.spawnPopup(e.x, e.y - 0.3, this.currentMap.mechanic === 'zoo-stampede-enrage' ? 'STAMPEDE!' : 'ENRAGE!', 0xff3344, 1.0, -0.9);
      this.spawnParticles(e.x, e.y, 10, 0xff3344, 2.8, 2.8);
    }

    if (e.hp <= 0) {
      e.dead = true;
      this.stats.kills++;
      if (owner >= 0 && owner < this.playerCount) this.stats.playerKills[owner]++;
      if (tower) tower.kills++;
      const bountyMult = this.mode === 'normal' ? DIFFICULTIES[this.difficulty].bountyMultiplier : 1;
      const officeBonus = this.currentMap.mechanic === 'office-deadline-rush' && tower?.boosted ? 1.25 : 1;
      const arcadeBonus =
        this.currentMap.mechanic === 'arcade-multiball-combo'
          ? (this.multiballActive ? 1.50 : 1) * (tower?.boosted ? 1.25 : 1)
          : 1;
      const bounty = Math.round(e.def.bounty * bountyMult * officeBonus * arcadeBonus);
      this.awardBounty(bounty, owner);
      this.spawnPopup(e.x, e.y - 0.2, `+${bounty}`, 0xffe066);
      this.spawnParticles(e.x, e.y, 6, hex(e.def.color));
      this.emitSound('kill');
      if (e.carryingFlag && this.modelFlag && this.modelFlag.carrierId === e.id) {
        e.carryingFlag = false;
        this.modelFlag.state = 'dropped';
        this.modelFlag.carrierId = 0;
        this.modelFlag.x = e.x;
        this.modelFlag.y = e.y;
        this.spawnPopup(e.x, e.y - 0.4, 'FLAG DROPPED!', 0xfacc15, 1.3, -0.7);
      }
      if (this.currentMap.mechanic === 'containment-breach' && (e.def.id === 'scout' || e.def.id === 'cruiser')) {
        // Self-Sacrifice: dying probes/exploiters burn their run to drop an Exploit Beacon for the swarm
        // and scorch adjacent security defenses (giving Patch Bots real repair work!).
        const beacon = acquire<ExploitBeacon>(this.exploitBeacons, () => ({
          active: false, x: 0, y: 0, radius: 2.3, ttl: 0, max: 3.6,
        }));
        Object.assign(beacon, { active: true, x: e.x, y: e.y, radius: 2.3, ttl: 3.6, max: 3.6 });
        this.spawnPopup(e.x, e.y - 0.45, 'SACRIFICE!', 0xf59e0b, 1.0, -0.85);
        const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
        Object.assign(ring, { active: true, x: e.x, y: e.y, r: 2.2, ttl: 0.4, max: 0.4, color: 0xf59e0b });
        // Scorch nearest defense within 1.85 cells and drop any nearby solid Link Wall!
        for (const link of this.barrierLinks) {
          if (link.downTimer <= 0 && pointToSegmentDist(e.x, e.y, link.x1, link.y1, link.x2, link.y2) <= 1.35) {
            link.downTimer = 4.5;
            link.maxDown = 4.5;
            this.spawnPopup((link.x1 + link.x2) / 2, (link.y1 + link.y2) / 2 - 0.3, 'WALL BREACHED!', 0xf59e0b, 1.1, -0.7);
          }
        }
        for (const t of this.towers) {
          if (t.hp <= 0) continue;
          if (Math.hypot(t.x + 0.5 - e.x, t.y + 0.5 - e.y) <= 1.85) {
            const wasAlive = t.hp > 0;
            t.hp = Math.max(0, t.hp - (e.def.id === 'cruiser' ? 24 : 14));
            this.towerVersion++;
            if (wasAlive && t.hp === 0) {
              this.spawnPopup(t.x + 0.5, t.y + 0.2, 'OFFLINE!', 0xff4d5a);
              this.rebuildBarrierLinks();
            }
          }
        }
      }
      if (
        (this.currentMap.mechanic === 'lawn-split-burrow' ||
          this.currentMap.mechanic === 'biolab-mutate-regen' ||
          this.currentMap.mechanic === 'arcade-multiball-combo') &&
        e.def.id === 'cruiser' &&
        !e.isSplitChild
      ) {
        this.spawnSplitChildren(
          e.def,
          e.x,
          e.y,
          e.vx,
          e.vy,
          e.ang,
          e.rem,
          e.maxHp,
          e.cx,
          e.cy,
          e.nx,
          e.ny,
          e.speedScale,
        );
      }
    }
  }

  private fireTowers(dt: number): void {
    const isNaval = this.currentMap.mechanic === 'naval-subs-mines';
    const isLawn = this.currentMap.mechanic === 'lawn-split-burrow';
    const isMedieval = this.currentMap.mechanic === 'medieval-frenzy';
    const isMars = this.currentMap.mechanic === 'mars-storms';
    const isKitchen = this.currentMap.mechanic === 'kitchen-rush';
    const isCyber = this.currentMap.mechanic === 'cyber-emp-chain';
    const isVolcano = this.currentMap.mechanic === 'volcano-lava-geyser';
    const isContainment = this.currentMap.mechanic === 'containment-breach';
    for (const t of this.towers) {
      if (t.hp <= 0 || (t.jammedT ?? 0) > 0) continue;
      if (isCyber && this.empActive && !t.boosted) continue;
      if ((isMedieval || isMars || isVolcano || isContainment) && t.def.id === 'healer') {
        const hs = this.healerStats(t);
        const baseCd = t.tier === 0 ? 2.4 : t.tier === 1 ? 1.8 : 1.3;
        const cd = t.boosted ? baseCd / 1.25 : baseCd;
        t.stableMaxCd = cd;

        // Each healer tower spawns 1 active unit (on Mars/Keep/Volcano 1 per player; on Sandbox Breach up to 4 total!)
        let existingHealer: Knight | null = null;
        for (const k of this.knights) {
          if (k.active && k.kind === 'healer' && (isContainment ? k.towerId === t.id : (k.towerId === t.id || k.owner === t.owner))) {
            existingHealer = k;
            break;
          }
        }
        if (existingHealer) {
          existingHealer.tier = t.tier;
          existingHealer.speed = hs.speed;
          existingHealer.healRate = hs.healRate;
          t.cooldown = 0;
          continue;
        }

        t.cooldown -= dt;
        if (t.cooldown > 0) continue;

        const flagNeedsRescue = isContainment && this.modelFlag?.state === 'dropped';
        // Check if any damaged defense exists that does not already have a healer assigned
        const claimed = new Set<number>();
        for (const k of this.knights) {
          if (k.active && k.kind === 'healer' && k.targetTowerId) claimed.add(k.targetTowerId);
        }
        let bestTarget: Tower | null = null;
        let bestScore = Infinity;
        for (const other of this.towers) {
          const needsWork = other.hp < other.maxHp || (other.jammedT ?? 0) > 0;
          if (!needsWork || claimed.has(other.id)) continue;
          const dist = Math.hypot(other.x - t.x, other.y - t.y);
          const hpFrac = (other.jammedT ?? 0) > 0 ? 0.25 : other.hp / Math.max(1, other.maxHp);
          const score = hpFrac * 10 + dist * 0.25;
          if (score < bestScore) {
            bestScore = score;
            bestTarget = other;
          }
        }
        if (bestTarget || flagNeedsRescue) {
          const hk = acquire<Knight>(this.knights, () => ({
            active: false, kind: 'healer', id: 0, owner: 0, towerId: 0, x: 0, y: 0, vx: 0, vy: 0,
            hp: 0, maxHp: 0, damage: 0, attackCd: 0, speed: 0, tier: 0, life: 0,
          }));
          Object.assign(hk, {
            active: true,
            kind: 'healer',
            id: this.nextKnightId++,
            owner: t.owner,
            towerId: t.id,
            x: t.x + 0.5,
            y: t.y + 0.5,
            vx: 0,
            vy: 0,
            hp: 100,
            maxHp: 100,
            damage: 0,
            attackCd: 0,
            speed: hs.speed,
            tier: t.tier,
            life: 999,
            targetTowerId: bestTarget ? bestTarget.id : 0,
            healRate: hs.healRate,
            carryingFlag: false,
          });
          t.cooldown = cd;
        } else {
          t.cooldown = 0;
        }
        continue;
      }
      if ((isMedieval || isKitchen) && t.def.id === 'swarm') {
        const baseCd = isKitchen
          ? (t.tier === 0 ? 7.5 : t.tier === 1 ? 7.0 : 6.5) * 1.25
          : (t.tier === 0 ? 8.0 : t.tier === 1 ? 7.5 : 7.0) * 1.25;
        const cd = t.boosted ? baseCd / 1.25 : baseCd;
        t.stableMaxCd = cd;
        t.cooldown -= dt;
        if (t.cooldown > 0) continue;

        const unitCount = isKitchen
          ? (t.tier === 0 ? 1 : t.tier === 1 ? 2 : 3)
          : (t.tier === 0 ? 1 : t.tier === 1 ? 3 : 5);
        let owned = 0;
        for (const k of this.knights) {
          if (k.active && k.towerId === t.id) owned++;
        }
        const tx = t.x + 0.5;
        const ty = t.y + 0.5;
        const rangeLimit = isKitchen ? 10 : 9.5;
        let hasGroundEnemy = false;
        for (const e of this.enemies) {
          if (e.dead || e.def.flying || e.hp <= 0) continue;
          if (this.launched || Math.hypot(e.x - tx, e.y - ty) <= rangeLimit) {
            hasGroundEnemy = true;
            break;
          }
        }
        if (hasGroundEnemy && owned < unitCount * 2) {
          const maxHp = isKitchen ? 85 + t.tier * 30 : 75 + t.tier * 25;
          const damage = (isKitchen ? 24 + t.tier * 10 : 28 + t.tier * 12) * 0.70;
          const speed = (isKitchen ? 3.0 + t.tier * 0.35 : 3.2) * 0.75;
          const life = isKitchen ? 18 : 16;
          const kind: Knight['kind'] = isKitchen ? 'roomba' : 'knight';
          for (let i = 0; i < unitCount; i++) {
            const ox = unitCount === 1 ? 0 : ((i - (unitCount - 1) / 2) / ((unitCount - 1) / 2)) * 0.25;
            const oy = unitCount === 1 ? 0 : (i % 2 === 0 ? -0.15 : 0.15);
            const k = acquire<Knight>(this.knights, () => ({
              active: false, kind: 'knight', id: 0, owner: 0, towerId: 0, x: 0, y: 0, vx: 0, vy: 0,
              hp: 0, maxHp: 0, damage: 0, attackCd: 0, speed: 0, tier: 0, life: 0,
            }));
            Object.assign(k, {
              active: true,
              kind,
              id: this.nextKnightId++,
              owner: t.owner,
              towerId: t.id,
              x: tx + ox,
              y: ty + oy,
              vx: 0,
              vy: 0,
              hp: maxHp,
              maxHp,
              damage,
              attackCd: 0,
              speed,
              tier: t.tier,
              life,
            });
          }
          t.cooldown = cd;
          this.emitSound(isKitchen ? 'roomba-deploy' : 'knight-charge');
        } else {
          t.cooldown = 0;
        }
        continue;
      }
      t.cooldown -= dt;
      if (t.cooldown > 0) continue;

      const s = this.towerStats(t);
      const tx = t.x + 0.5;
      const ty = t.y + 0.5;
      const r2 = s.range * s.range;
      const color = hex(t.def.color);
      const interval = 1 / s.fireRate;

      // Stasis / Sonar Buoy / Lawn Thumper / Rate Limit Pylon: radial ground/sea slow pulse
      if (s.slowDuration > 0) {
        let hit = 0;
        let flushedMole = false;
        const enemyCount = this.enemies.length;
        for (let ei = 0; ei < enemyCount; ei++) {
          const e = this.enemies[ei];
          if (e.dead || e.def.flying) continue;
          const dx = e.x - tx;
          const dy = e.y - ty;
          if (dx * dx + dy * dy > r2) continue;
          e.slowT = Math.max(e.slowT, s.slowDuration);
          e.slowF = Math.min(e.slowF, s.slowFactor);
          if (isNaval) e.revealedT = Math.max(e.revealedT, 3.5);
          if (isLawn && e.submerged) {
            if (e.revealedT <= 0) flushedMole = true;
            e.revealedT = Math.max(e.revealedT, 3.5);
          }
          this.damageEnemy(e, s.damage, t.owner, {
            armorPierce: s.armorPierce,
            shieldMultiplier: s.shieldMultiplier,
            shieldStrip: s.shieldStrip,
            burnDps: s.burnDps,
            burnDuration: s.burnDuration,
          }, t);
          hit++;
        }
        if (hit > 0) {
          const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
          Object.assign(ring, { active: true, x: tx, y: ty, r: s.range, ttl: 0.4, max: 0.4, color });
          t.cooldown = Math.max(0, t.cooldown + interval);
          this.emitSound(isNaval ? 'sonar-ping' : 'shot-stasis');
          if (flushedMole) this.emitSound('mole-flush');
        } else {
          t.cooldown = 0;
        }
        continue;
      }

      // Naval Minefield: deploy floating SeaMine instead of firing mortar projectiles
      if (isNaval && t.def.id === 'plasma') {
        this.deploySeaMine(t, s, interval);
        continue;
      }

      const canDetectSub = (isNaval || isLawn) && (s.pierceCount > 0 || s.armorPierce);
      const best = pickTarget(this.enemies, tx, ty, s.range, s.targetsAir, t.priority, canDetectSub);
      if (!best) { t.cooldown = 0; continue; }

      t.cooldown = Math.max(0, t.cooldown + interval);
      t.aimAngle = Math.atan2(best.y - ty, best.x - tx);

      // Railgun / ASW Sub Destroyer: piercing ray along aim vector
      if (s.pierceCount > 0 || s.armorPierce) {
        const dx = best.x - tx;
        const dy = best.y - ty;
        const len = Math.max(1e-6, Math.hypot(dx, dy));
        const ux = dx / len;
        const uy = dy / len;
        const rayLen = s.range + 1.5;
        const x2 = tx + ux * rayLen;
        const y2 = ty + uy * rayLen;

        const beam = acquire<Beam>(this.beams, () => ({
          active: false, kind: 'rail', x1: 0, y1: 0, x2: 0, y2: 0, width: 3, ttl: 0, max: 0, color: 0,
        }));
        Object.assign(beam, {
          active: true, kind: 'rail' as const, x1: tx, y1: ty, x2, y2,
          width: t.tier >= 2 ? 4 : 3, ttl: 0.18, max: 0.18, color,
        });

        const hits: { e: Enemy; along: number }[] = [];
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (!s.targetsAir && e.def.flying) continue;
          if (lineIntersectsCircle(tx, ty, x2, y2, e.x, e.y, 0.42)) {
            hits.push({ e, along: (e.x - tx) * ux + (e.y - ty) * uy });
          }
        }
        hits.sort((a, b) => a.along - b.along);
        const cap = Math.max(1, s.pierceCount);
        for (let i = 0; i < hits.length && i < cap; i++) {
          const target = hits[i].e;
          const dmg = (isNaval || isLawn) && target.submerged ? s.damage * 1.4 : s.damage;
          if ((isNaval || isLawn) && target.submerged) target.revealedT = Math.max(target.revealedT, 2.5);
          this.damageEnemy(target, dmg, t.owner, {
            armorPierce: s.armorPierce,
            shieldMultiplier: s.shieldMultiplier,
            shieldStrip: s.shieldStrip,
            burnDps: s.burnDps,
            burnDuration: s.burnDuration,
          }, t);
          this.spawnParticles(target.x, target.y, 3, color, 2.0, 2.0);
        }
        this.emitSound('shot-rail');
        continue;
      }

      // Swarm: homing micro-missiles
      if (s.missileCount > 0) {
        this.emitSound('shot-swarm');
        const count = s.missileCount;
        for (let m = 0; m < count; m++) {
          const spread = (m - (count - 1) / 2) * 0.45;
          const ang = t.aimAngle + spread;
          const p = acquire<Projectile>(this.projectiles, () => ({
            active: false, kind: 'missile', x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0,
            targetId: 0, speed: 0, damage: 0, splash: 0, owner: 0, color: 0,
            burnDps: 0, burnDuration: 0, shieldMultiplier: 1,
          }));
          Object.assign(p, {
            active: true,
            kind: 'missile' as const,
            x: tx,
            y: ty,
            vx: Math.cos(ang) * t.def.projectileSpeed,
            vy: Math.sin(ang) * t.def.projectileSpeed,
            tx: best.x,
            ty: best.y,
            targetId: best.id,
            speed: t.def.projectileSpeed,
            damage: s.damage,
            splash: s.splashRadius,
            owner: t.owner,
            color,
            burnDps: s.burnDps,
            burnDuration: s.burnDuration,
            shieldMultiplier: s.shieldMultiplier,
            towerId: t.id,
          });
        }
        continue;
      }

      // Pulse: hitscan beam
      if (t.def.projectileSpeed <= 0) {
        const kind = t.tier >= 2 ? ('overcharge' as const) : ('pulse' as const);
        const width = t.tier >= 2 ? 3.5 : 2;
        if (t.tier === 1) {
          const dx = best.x - tx;
          const dy = best.y - ty;
          const len = Math.max(1e-6, Math.hypot(dx, dy));
          const px = (-dy / len) * 0.08;
          const py = (dx / len) * 0.08;
          for (const sign of [-1, 1]) {
            const beam = acquire<Beam>(this.beams, () => ({
              active: false, kind: 'pulse', x1: 0, y1: 0, x2: 0, y2: 0, width: 2, ttl: 0, max: 0, color: 0,
            }));
            Object.assign(beam, {
              active: true, kind, x1: tx + px * sign, y1: ty + py * sign,
              x2: best.x + px * sign, y2: best.y + py * sign, width, ttl: 0.08, max: 0.08, color,
            });
          }
        } else {
          const beam = acquire<Beam>(this.beams, () => ({
            active: false, kind: 'pulse', x1: 0, y1: 0, x2: 0, y2: 0, width: 2, ttl: 0, max: 0, color: 0,
          }));
          Object.assign(beam, {
            active: true, kind, x1: tx, y1: ty, x2: best.x, y2: best.y, width, ttl: 0.08, max: 0.08, color,
          });
        }
        this.emitSound(t.tier >= 2 ? 'shot-overcharge' : 'shot-pulse');
        const hitOpts: HitOpts = {
          armorPierce: s.armorPierce,
          shieldMultiplier: s.shieldMultiplier,
          shieldStrip: s.shieldStrip,
          burnDps: s.burnDps,
          burnDuration: s.burnDuration,
        };
        this.damageEnemy(best, s.damage, t.owner, hitOpts, t);
        if (isCyber) {
          const maxJumps = t.tier >= 2 ? 2 : 1;
          const visited = new Set<number>([best.id]);
          let prev = best;
          let arcDmg = s.damage * 0.55;
          for (let j = 0; j < maxJumps; j++) {
            let next: Enemy | null = null;
            let bestDist = 2.6;
            for (const cand of this.enemies) {
              if (cand.dead || visited.has(cand.id)) continue;
              const cd = Math.hypot(cand.x - prev.x, cand.y - prev.y);
              if (cd <= bestDist) {
                bestDist = cd;
                next = cand;
              }
            }
            if (!next) break;
            visited.add(next.id);
            const arc = acquire<Beam>(this.beams, () => ({
              active: false, kind: 'pulse', x1: 0, y1: 0, x2: 0, y2: 0, width: 2, ttl: 0, max: 0, color: 0,
            }));
            Object.assign(arc, {
              active: true, kind: 'overcharge' as const, x1: prev.x, y1: prev.y,
              x2: next.x, y2: next.y, width: 2.2, ttl: 0.10, max: 0.10, color: 0x38e8ff,
            });
            this.damageEnemy(next, arcDmg, t.owner, hitOpts, t);
            prev = next;
            arcDmg *= 0.7;
          }
        }
        continue;
      }

      // Plasma: predictive lead splash mortar
      this.emitSound('shot-plasma');
      const lead = predictIntercept(tx, ty, t.def.projectileSpeed, best.x, best.y, best.vx, best.vy);
      t.aimAngle = Math.atan2(lead.y - ty, lead.x - tx);
      const ldx = lead.x - tx;
      const ldy = lead.y - ty;
      const lLen = Math.max(1e-6, Math.hypot(ldx, ldy));
      const p = acquire<Projectile>(this.projectiles, () => ({
        active: false, kind: 'plasma', x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0,
        targetId: 0, speed: 0, damage: 0, splash: 0, owner: 0, color: 0,
        burnDps: 0, burnDuration: 0, shieldMultiplier: 1,
      }));
      Object.assign(p, {
        active: true,
        kind: 'plasma' as const,
        x: tx,
        y: ty,
        vx: (ldx / lLen) * t.def.projectileSpeed,
        vy: (ldy / lLen) * t.def.projectileSpeed,
        tx: lead.x,
        ty: lead.y,
        targetId: best.id,
        speed: t.def.projectileSpeed,
        damage: s.damage,
        splash: s.splashRadius,
        owner: t.owner,
        color,
        burnDps: s.burnDps,
        burnDuration: s.burnDuration,
        shieldMultiplier: s.shieldMultiplier,
        towerId: t.id,
        flaming: (isMedieval && t.tier >= 2) || (isVolcano && t.tier >= 1),
      });
    }
  }

  private findEnemyById(id: number): Enemy | null {
    for (const e of this.enemies) if (!e.dead && e.id === id) return e;
    return null;
  }

  private nearestEnemy(x: number, y: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD2 = Infinity;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    }
    return best;
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      const tower = p.towerId !== undefined ? (this.towerById(p.towerId) ?? undefined) : undefined;
      const hitOpts: HitOpts = {
        armorPierce: false,
        shieldMultiplier: p.shieldMultiplier,
        shieldStrip: 0,
        burnDps: p.burnDps,
        burnDuration: p.burnDuration,
      };

      if (p.kind === 'missile') {
        let target = this.findEnemyById(p.targetId);
        if (!target) {
          target = this.nearestEnemy(p.x, p.y);
          if (target) p.targetId = target.id;
        }
        if (target) {
          p.tx = target.x;
          p.ty = target.y;
          const curAng = Math.atan2(p.vy, p.vx);
          const wantAng = Math.atan2(p.ty - p.y, p.tx - p.x);
          const nextAng = turnToward(curAng, wantAng, 8 * dt);
          p.vx = Math.cos(nextAng) * p.speed;
          p.vy = Math.sin(nextAng) * p.speed;
        }
        const dx = p.tx - p.x;
        const dy = p.ty - p.y;
        const d = Math.hypot(dx, dy);
        const stepDist = p.speed * dt;
        if (d > stepDist && d > 0.25) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          continue;
        }
        p.active = false;
        if (p.splash > 0) {
          const r2 = p.splash * p.splash;
          const enemyCount = this.enemies.length;
          for (let ei = 0; ei < enemyCount; ei++) {
            const e = this.enemies[ei];
            if (e.dead) continue;
            const ex = e.x - p.tx;
            const ey = e.y - p.ty;
            if (ex * ex + ey * ey <= r2) this.damageEnemy(e, p.damage, p.owner, hitOpts, tower);
          }
        } else if (target && !target.dead) {
          this.damageEnemy(target, p.damage, p.owner, hitOpts, tower);
        } else {
          const near = this.nearestEnemy(p.tx, p.ty);
          if (near && Math.hypot(near.x - p.tx, near.y - p.ty) <= 0.5) {
            this.damageEnemy(near, p.damage, p.owner, hitOpts, tower);
          }
        }
        const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
        Object.assign(ring, {
          active: true, x: p.tx, y: p.ty, r: p.splash > 0 ? p.splash : 0.35, ttl: 0.2, max: 0.2, color: p.color,
        });
        this.emitSound('impact-missile');
        continue;
      }

      // Plasma mortar
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const stepDist = p.speed * dt;
      if (d > stepDist) {
        p.x += (dx / d) * stepDist;
        p.y += (dy / d) * stepDist;
        continue;
      }
      p.active = false;
      const r2 = p.splash * p.splash;
      const isLawn = this.currentMap.mechanic === 'lawn-split-burrow';
      const isT2Plasma = isLawn && tower !== undefined && tower.def.id === 'plasma' && tower.tier >= 2;
      const enemyCount = this.enemies.length;
      for (let ei = 0; ei < enemyCount; ei++) {
        const e = this.enemies[ei];
        if (e.dead || e.def.flying) continue;
        if (isLawn && e.submerged && e.revealedT <= 0 && !isT2Plasma) continue;
        const ex = e.x - p.tx;
        const ey = e.y - p.ty;
        if (ex * ex + ey * ey <= r2) {
          if (isT2Plasma && e.submerged) e.revealedT = Math.max(e.revealedT, 2.5);
          this.damageEnemy(e, p.damage, p.owner, hitOpts, tower);
        }
      }
      const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
      Object.assign(ring, { active: true, x: p.tx, y: p.ty, r: p.splash, ttl: 0.25, max: 0.25, color: p.color });
      this.spawnParticles(p.tx, p.ty, 5, p.color, 2.2, 2.4);
      this.emitSound('impact-plasma');
      if (p.flaming) {
        const fz = acquire<FireZone>(this.fireZones, () => ({
          active: false, x: 0, y: 0, radius: 0, dps: 0, ttl: 0, max: 0, owner: 0, towerId: 0,
        }));
        Object.assign(fz, {
          active: true,
          x: p.tx,
          y: p.ty,
          radius: 1.35,
          dps: 22,
          ttl: 4.5,
          max: 4.5,
          owner: p.owner,
          towerId: p.towerId ?? 0,
        });
      }
    }
  }

  private deploySeaMine(t: Tower, s: TowerStats, interval: number): void {
    let ownedActive = 0;
    for (const m of this.mines) {
      if (m.active && m.towerId === t.id) ownedActive++;
    }
    if (ownedActive >= 3 + t.tier) {
      t.cooldown = 0;
      return;
    }

    const tx = t.x + 0.5;
    const ty = t.y + 0.5;
    const r2 = s.range * s.range;
    const minX = Math.max(0, Math.floor(t.x - s.range));
    const maxX = Math.min(this.w - 1, Math.ceil(t.x + s.range));
    const minY = Math.max(0, Math.floor(t.y - s.range));
    const maxY = Math.min(this.h - 1, Math.ceil(t.y + s.range));

    let bestX = -1;
    let bestY = -1;
    let bestDist = Infinity;
    let bestTowerD2 = Infinity;

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const mx = cx + 0.5;
        const my = cy + 0.5;
        const d2 = (mx - tx) * (mx - tx) + (my - ty) * (my - ty);
        if (d2 > r2) continue;
        const idx = this.idx(cx, cy);
        if (this.blocked[idx] || this.reserved[idx] || this.dist[idx] < 0) continue;

        let tooClose = false;
        for (const m of this.mines) {
          if (!m.active) continue;
          const mdx = m.x - mx;
          const mdy = m.y - my;
          if (mdx * mdx + mdy * mdy < 0.7 * 0.7) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        const routeDist = this.dist[idx];
        if (routeDist < bestDist || (routeDist === bestDist && d2 < bestTowerD2)) {
          bestDist = routeDist;
          bestTowerD2 = d2;
          bestX = mx;
          bestY = my;
        }
      }
    }

    if (bestX < 0) {
      t.cooldown = 0;
      return;
    }

    const mine = acquire<SeaMine>(this.mines, () => ({
      active: false, x: 0, y: 0, damage: 0, splash: 0, burnDps: 0, burnDuration: 0,
      hitsSub: false, owner: 0, towerId: 0, ttl: 0,
    }));
    Object.assign(mine, {
      active: true,
      x: bestX,
      y: bestY,
      damage: s.damage,
      splash: s.splashRadius,
      burnDps: s.burnDps,
      burnDuration: s.burnDuration,
      hitsSub: t.tier >= 2,
      owner: t.owner,
      towerId: t.id,
      ttl: 45,
    });
    t.cooldown = Math.max(0, t.cooldown + interval);
    t.aimAngle = Math.atan2(bestY - ty, bestX - tx);
    this.emitSound('shot-mine');
  }

  private updateMines(dt: number): void {
    const trigR2 = 0.65 * 0.65;
    for (const m of this.mines) {
      if (!m.active) continue;
      m.ttl -= dt;
      if (m.ttl <= 0) {
        m.active = false;
        continue;
      }

      let triggered = false;
      for (const e of this.enemies) {
        if (e.dead || e.def.flying) continue;
        if (e.submerged && !m.hitsSub && e.revealedT <= 0) continue;
        const dx = e.x - m.x;
        const dy = e.y - m.y;
        if (dx * dx + dy * dy <= trigR2) {
          triggered = true;
          break;
        }
      }
      if (!triggered) continue;

      const tower = this.towerById(m.towerId) ?? undefined;
      const splashR2 = m.splash * m.splash;
      const hitOpts: HitOpts = {
        armorPierce: false,
        shieldMultiplier: 1,
        shieldStrip: 0,
        burnDps: m.burnDps,
        burnDuration: m.burnDuration,
      };
      const mineEnemyCount = this.enemies.length;
      for (let ei = 0; ei < mineEnemyCount; ei++) {
        const e = this.enemies[ei];
        if (e.dead || e.def.flying) continue;
        if (e.submerged && !m.hitsSub && e.revealedT <= 0) continue;
        const dx = e.x - m.x;
        const dy = e.y - m.y;
        if (dx * dx + dy * dy <= splashR2) {
          this.damageEnemy(e, m.damage, m.owner, hitOpts, tower);
        }
      }
      const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
      Object.assign(ring, { active: true, x: m.x, y: m.y, r: m.splash, ttl: 0.28, max: 0.28, color: 0xff8844 });
      this.spawnParticles(m.x, m.y, 8, 0xff8844, 2.6, 2.5);
      this.emitSound('impact-mine');
      m.active = false;
    }
  }

  private spawnMeteor(): void {
    const minX = 1.5;
    const maxX = Math.max(minX, this.w - 2.5);
    const minY = 1.5;
    const maxY = Math.max(minY, this.h - 2.5);
    const clampX = (x: number) => Math.max(minX, Math.min(maxX, x));
    const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
    const validTarget = (cx: number, cy: number): boolean => {
      for (const [ex, ey] of this.currentMap.exits) {
        if (Math.hypot(cx - (ex + 0.5), cy - (ey + 0.5)) <= 2.2) return false;
      }
      for (const [sx, sy] of this.currentMap.spawns) {
        if (Math.hypot(cx - (sx + 0.5), cy - (sy + 0.5)) <= 1.8) return false;
      }
      return true;
    };

    const candidates: { x: number; y: number; minDist: number }[] = [];
    for (let attempt = 0; attempt < 42 && candidates.length < 14; attempt++) {
      let cx: number;
      let cy: number;
      if (this.towers.length > 0 && Math.random() < 0.55) {
        const t = this.towers[Math.floor(Math.random() * this.towers.length)];
        cx = clampX(t.x + 0.5 + (Math.random() - 0.5) * 1.8);
        cy = clampY(t.y + 0.5 + (Math.random() - 0.5) * 1.8);
      } else {
        cx = clampX(minX + Math.random() * (maxX - minX));
        cy = clampY(minY + Math.random() * (maxY - minY));
      }
      if (!validTarget(cx, cy)) continue;
      let minDist = Infinity;
      for (const prev of this.recentMeteors) {
        const d = Math.hypot(cx - prev.x, cy - prev.y);
        if (d < minDist) minDist = d;
      }
      candidates.push({ x: cx, y: cy, minDist });
    }

    let chosen = { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 };
    if (candidates.length > 0) {
      const qualifying = candidates.filter(c => c.minDist >= 4.0);
      if (qualifying.length > 0) {
        chosen = qualifying[Math.floor(Math.random() * qualifying.length)];
      } else {
        let best = candidates[0];
        for (const c of candidates) {
          if (c.minDist > best.minDist) best = c;
        }
        chosen = best;
      }
    }

    if (this.recentMeteors.length >= 5) this.recentMeteors.shift();
    this.recentMeteors.push({ x: chosen.x, y: chosen.y });

    const meteor = acquire(this.meteors, () => ({
      active: false,
      id: 0,
      tx: 0,
      ty: 0,
      sx: 0,
      sy: 0,
      t: 0,
      dur: 1.35,
      radius: 1.65,
      damage: 40,
    }));
    Object.assign(meteor, {
      active: true,
      id: this.nextMeteorId++,
      tx: chosen.x,
      ty: chosen.y,
      sx: chosen.x - 4.5,
      sy: chosen.y - 5.5,
      t: 0,
      dur: 1.35,
      radius: 1.65,
      damage: 40,
    });
    this.emitSound('meteor-warn');
  }

  private updateMeteors(dt: number): void {
    for (const m of this.meteors) {
      if (!m.active) continue;
      m.t += dt;
      if (m.t < m.dur) continue;
      m.active = false;
      this.emitSound('meteor-impact');

      const ring = acquire(this.rings, () => ({ active: false, x: 0, y: 0, r: 0, ttl: 0, max: 0, color: 0 }));
      Object.assign(ring, { active: true, x: m.tx, y: m.ty, r: m.radius, ttl: 0.45, max: 0.45, color: 0xff6b2b });
      this.spawnParticles(m.tx, m.ty, 7, 0xff8c42, 3.2, 3.0);
      this.spawnParticles(m.tx, m.ty, 7, 0xffd166, 2.6, 2.5);
      if (this.currentMap.mechanic === 'volcano-lava-geyser') {
        const fz = acquire<FireZone>(this.fireZones, () => ({
          active: false, x: 0, y: 0, radius: 0, dps: 0, ttl: 0, max: 0, owner: -1, towerId: 0,
        }));
        Object.assign(fz, {
          active: true,
          x: m.tx,
          y: m.ty,
          radius: 1.45,
          dps: 18,
          ttl: 4.0,
          max: 4.0,
          owner: -1,
          towerId: 0,
        });
      }

      for (const t of this.towers) {
        const d = Math.hypot((t.x + 0.5) - m.tx, (t.y + 0.5) - m.ty);
        if (d <= m.radius) {
          const dmg = d <= 0.75 ? m.damage : Math.max(18, Math.round(m.damage * (1 - (d - 0.75) / 1.15)));
          const wasAlive = t.hp > 0;
          t.hp = Math.max(0, t.hp - dmg);
          this.towerVersion++;
          if (wasAlive && t.hp === 0) {
            this.spawnPopup(t.x + 0.5, t.y + 0.2, 'OFFLINE!', 0xff4d5a);
          } else {
            this.spawnPopup(t.x + 0.5, t.y + 0.2, `-${dmg}`, 0xff9f43);
          }
          this.spawnParticles(t.x + 0.5, t.y + 0.5, 4, 0xff9f43, 2.2, 2.2);
        }
      }

      const meteorEnemyCount = this.enemies.length;
      for (let ei = 0; ei < meteorEnemyCount; ei++) {
        const e = this.enemies[ei];
        if (e.dead || e.def.flying) continue;
        if (Math.hypot(e.x - m.tx, e.y - m.ty) <= m.radius) {
          this.damageEnemy(e, 25, -1, {
            armorPierce: false,
            shieldMultiplier: 1,
            shieldStrip: 0,
            burnDps: 0,
            burnDuration: 0,
          });
        }
      }
    }
  }

  private steerHealerStep(x: number, y: number, tx: number, ty: number, step: number, targetTower?: Tower): { nx: number; ny: number; vx: number; vy: number } {
    const dx = tx - x;
    const dy = ty - y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 1e-6) return { nx: x, ny: y, vx: 0, vy: 0 };
    let ux = dx / dist;
    let uy = dy / dist;

    // Steer around active trebuchet fireZones and incoming Mars meteors
    for (const fz of this.fireZones) {
      if (!fz.active) continue;
      const safeR = fz.radius + 0.55;
      const hx = fz.x - x;
      const hy = fz.y - y;
      const hd = Math.hypot(hx, hy);
      if (hd < safeR + 0.45 && hd > 1e-5) {
        const dot = (hx * ux + hy * uy) / hd;
        if (dot > -0.15 || hd < safeR) {
          const rx = hx / hd;
          const ry = hy / hd;
          // Pick tangent (-ry, rx) or (ry, -rx) pointing closer to target (tx, ty)
          const t1x = -ry, t1y = rx;
          const t2x = ry, t2y = -rx;
          const use1 = t1x * dx + t1y * dy >= t2x * dx + t2y * dy;
          const tanX = use1 ? t1x : t2x;
          const tanY = use1 ? t1y : t2y;
          const pushOut = hd < safeR ? (safeR - hd) / safeR : 0;
          ux = tanX - rx * pushOut * 1.4;
          uy = tanY - ry * pushOut * 1.4;
          const len = Math.hypot(ux, uy) || 1;
          ux /= len;
          uy /= len;
        }
      }
    }
    for (const m of this.meteors) {
      if (!m.active) continue;
      const safeR = m.radius + 0.45;
      const hx = m.tx - x;
      const hy = m.ty - y;
      const hd = Math.hypot(hx, hy);
      if (hd < safeR + 0.35 && hd > 1e-5) {
        const rx = hx / hd;
        const ry = hy / hd;
        const t1x = -ry, t1y = rx;
        const t2x = ry, t2y = -rx;
        const use1 = t1x * dx + t1y * dy >= t2x * dx + t2y * dy;
        ux = (use1 ? t1x : t2x) - rx * 0.6;
        uy = (use1 ? t1y : t2y) - ry * 0.6;
        const len = Math.hypot(ux, uy) || 1;
        ux /= len;
        uy /= len;
      }
    }

    // Also steer around nearby terrain obstacle cells (asteroids/forest/canyon)
    const cx0 = Math.floor(x);
    const cy0 = Math.floor(y);
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const ax = cx0 + ox;
        const ay = cy0 + oy;
        if (ax < 0 || ay < 0 || ax >= this.w || ay >= this.h) continue;
        if (targetTower && ax === targetTower.x && ay === targetTower.y) continue;
        if (this.asteroid[this.idx(ax, ay)] !== 1) continue;
        const hx = (ax + 0.5) - x;
        const hy = (ay + 0.5) - y;
        const hd = Math.hypot(hx, hy);
        const safeR = 0.78;
        if (hd < safeR + 0.25 && hd > 1e-5) {
          const dot = (hx * ux + hy * uy) / hd;
          if (dot > -0.1 || hd < safeR) {
            const rx = hx / hd;
            const ry = hy / hd;
            const t1x = -ry, t1y = rx;
            const t2x = ry, t2y = -rx;
            const use1 = t1x * dx + t1y * dy >= t2x * dx + t2y * dy;
            const pushOut = hd < safeR ? (safeR - hd) / safeR : 0;
            ux = (use1 ? t1x : t2x) - rx * pushOut * 1.2;
            uy = (use1 ? t1y : t2y) - ry * pushOut * 1.2;
            const len = Math.hypot(ux, uy) || 1;
            ux /= len;
            uy /= len;
          }
        }
      }
    }

    let nx = Math.max(0.3, Math.min(this.w - 0.3, x + ux * step));
    let ny = Math.max(0.3, Math.min(this.h - 0.3, y + uy * step));
    for (const fz of this.fireZones) {
      if (!fz.active) continue;
      const minR = fz.radius + 0.18;
      const fx = nx - fz.x;
      const fy = ny - fz.y;
      const fd = Math.hypot(fx, fy);
      if (fd < minR) {
        const ang = fd > 1e-5 ? Math.atan2(fy, fx) : Math.atan2(y - fz.y || 0.5, x - fz.x);
        nx = Math.max(0.3, Math.min(this.w - 0.3, fz.x + Math.cos(ang) * minR));
        ny = Math.max(0.3, Math.min(this.h - 0.3, fz.y + Math.sin(ang) * minR));
      }
    }
    // Nothing can pass through a solid Link Wall, not even a Patch Bot!
    const blocking = this.findBlockingBarrier(x, y, nx, ny, 0.28);
    if (blocking) {
      // Try sliding tangentially along the wall toward the target so Patch Bot can route around open pylon ends
      const bdx = blocking.x2 - blocking.x1;
      const bdy = blocking.y2 - blocking.y1;
      const blen = Math.hypot(bdx, bdy) || 1;
      let txDir = bdx / blen;
      let tyDir = bdy / blen;
      if (txDir * dx + tyDir * dy < 0) { txDir = -txDir; tyDir = -tyDir; }
      const slideX = Math.max(0.3, Math.min(this.w - 0.3, x + txDir * step));
      const slideY = Math.max(0.3, Math.min(this.h - 0.3, y + tyDir * step));
      if (!this.findBlockingBarrier(x, y, slideX, slideY, 0.24)) {
        return { nx: slideX, ny: slideY, vx: txDir, vy: tyDir };
      }
      return { nx: x, ny: y, vx: 0, vy: 0 };
    }
    return { nx, ny, vx: ux, vy: uy };
  }

  private updateKnights(dt: number): void {
    for (const k of this.knights) {
      if (!k.active) continue;
      if (k.kind === 'healer') {
        const home = this.towerById(k.towerId);
        if (!home || home.hp <= 0) {
          if (k.carryingFlag && this.modelFlag && this.modelFlag.carrierId === k.id) {
            this.modelFlag.state = 'dropped';
            this.modelFlag.carrierId = 0;
          }
          k.active = false;
          continue;
        }
        // Sandbox Breach CTF: Patch Bot prioritizes recovering a dropped flag and returning it to the Model Hub!
        if (this.currentMap.mechanic === 'containment-breach' && this.modelFlag) {
          const flag = this.modelFlag;
          if (k.carryingFlag && flag.state === 'carried-patch' && flag.carrierId === k.id) {
            const hubX = this.currentMap.exits[0][0] + 0.5;
            const hubY = (this.currentMap.exits.reduce((s, [, ey]) => s + ey, 0) / Math.max(1, this.currentMap.exits.length)) + 0.5;
            const dHub = Math.hypot(hubX - k.x, hubY - k.y);
            if (dHub <= 0.75) {
              k.carryingFlag = false;
              this.resetModelFlagToHub();
              this.spawnPopup(hubX, hubY - 0.35, 'FLAG SECURED!', 0x34d399, 1.4, -0.7);
              this.emitSound('ui-repair');
            } else {
              const stepped = this.steerHealerStep(k.x, k.y, hubX, hubY, Math.min(k.speed * dt, dHub));
              k.x = stepped.nx;
              k.y = stepped.ny;
              k.vx = stepped.vx * k.speed;
              k.vy = stepped.vy * k.speed;
              flag.x = k.x;
              flag.y = k.y;
            }
            continue;
          }
          if (flag.state === 'dropped') {
            const dFlag = Math.hypot(flag.x - k.x, flag.y - k.y);
            if (dFlag <= 0.65) {
              k.carryingFlag = true;
              flag.state = 'carried-patch';
              flag.carrierId = k.id;
              this.spawnPopup(k.x, k.y - 0.35, 'FLAG RECOVERED!', 0x34d399, 1.1, -0.7);
              this.emitSound('ui-repair');
            } else {
              const stepped = this.steerHealerStep(k.x, k.y, flag.x, flag.y, Math.min(k.speed * dt, dFlag));
              k.x = stepped.nx;
              k.y = stepped.ny;
              k.vx = stepped.vx * k.speed;
              k.vy = stepped.vy * k.speed;
            }
            continue;
          }
        }
        // Each damaged defense can only have 1 healer assigned to it at a time
        const claimed = new Set<number>();
        for (const other of this.knights) {
          if (other.active && other.kind === 'healer' && other.id !== k.id && other.targetTowerId) {
            claimed.add(other.targetTowerId);
          }
        }
        let target = k.targetTowerId ? this.towerById(k.targetTowerId) : null;
        if (!target || (target.hp >= target.maxHp && (target.jammedT ?? 0) <= 0) || claimed.has(target.id)) {
          target = null;
          let bestScore = Infinity;
          for (const t of this.towers) {
            const needsWork = t.hp < t.maxHp || (t.jammedT ?? 0) > 0;
            if (!needsWork || claimed.has(t.id)) continue;
            const d = Math.hypot(t.x + 0.5 - k.x, t.y + 0.5 - k.y);
            const hpFrac = (t.jammedT ?? 0) > 0 ? 0.25 : t.hp / Math.max(1, t.maxHp);
            const score = hpFrac * 10 + d * 0.25;
            if (score < bestScore) {
              bestScore = score;
              target = t;
            }
          }
          k.targetTowerId = target ? target.id : 0;
        }

        const goalTower = target ?? home;
        const tx = goalTower.x + 0.5;
        const ty = goalTower.y + 0.5;
        const dist = Math.hypot(tx - k.x, ty - k.y);
        const stopDist = target ? 0.72 : 0.35;
        if (dist > stopDist) {
          const move = Math.min(k.speed * dt, dist - stopDist + 0.02);
          const stepped = this.steerHealerStep(k.x, k.y, tx, ty, move, goalTower);
          k.x = stepped.nx;
          k.y = stepped.ny;
          k.vx = stepped.vx * k.speed;
          k.vy = stepped.vy * k.speed;
        } else if (dist > 1e-5) {
          k.vx = ((tx - k.x) / dist) * 0.01;
          k.vy = ((ty - k.y) / dist) * 0.01;
        }

        k.attackCd = Math.max(0, k.attackCd - dt);
        if (target && dist <= 0.85 && (target.hp < target.maxHp || (target.jammedT ?? 0) > 0)) {
          if ((target.jammedT ?? 0) > 0) {
            target.jammedT = Math.max(0, (target.jammedT ?? 0) - 3.5 * dt);
            if (target.jammedT === 0) {
              this.towerVersion++;
              this.spawnPopup(target.x + 0.5, target.y + 0.2, 'REBOOTED!', 0x34d399);
            }
          }
          if (target.hp < target.maxHp) {
            const prevHp = target.hp;
            const rate = k.healRate ?? 18;
            target.hp = Math.min(target.maxHp, target.hp + rate * dt);
            if (Math.floor(prevHp) !== Math.floor(target.hp) || (prevHp <= 0 && target.hp > 0) || target.hp >= target.maxHp) {
              this.towerVersion++;
            }
            if (prevHp <= 0 && target.hp > 0) {
              this.spawnPopup(target.x + 0.5, target.y + 0.2, 'ONLINE!', 0x34d399);
            }
          }
          if (k.attackCd <= 0) {
            k.attackCd = 0.55;
            this.spawnParticles(target.x + 0.5, target.y + 0.5, 4, 0x34d399, 1.8, 2.0);
          }
        }
        continue;
      }
      k.life -= dt;
      if (k.life <= 0 || k.hp <= 0) {
        k.active = false;
        continue;
      }

      let enemy: Enemy | null = null;
      let bestD2 = Infinity;
      for (const e of this.enemies) {
        if (e.dead || e.def.flying || e.hp <= 0) continue;
        const dx = e.x - k.x;
        const dy = e.y - k.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          enemy = e;
        }
      }

      if (!enemy) {
        k.vx = 0;
        k.vy = 0;
        continue;
      }

      const dx = enemy.x - k.x;
      const dy = enemy.y - k.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.58) {
        const ux = dx / dist;
        const uy = dy / dist;
        const move = Math.min(k.speed * dt, dist - 0.58);
        k.vx = ux * k.speed;
        k.vy = uy * k.speed;
        k.x += ux * move;
        k.y += uy * move;
      } else if (dist > 1e-6) {
        k.vx = (dx / dist) * 0.01;
        k.vy = (dy / dist) * 0.01;
      }

      k.attackCd = Math.max(0, k.attackCd - dt);
      if (k.kind === 'roomba') {
        if (dist <= 0.75 && k.attackCd <= 0) {
          const tower = this.towerById(k.towerId) ?? undefined;
          const sweepRadius = 0.85 + k.tier * 0.15;
          const sweepR2 = sweepRadius * sweepRadius;
          const boostedBurn = Boolean(tower?.boosted && this.currentMap.mechanic === 'kitchen-rush');
          const sweepEnemyCount = this.enemies.length;
          for (let ei = 0; ei < sweepEnemyCount; ei++) {
            const e = this.enemies[ei];
            if (e.dead || e.def.flying || e.hp <= 0) continue;
            const edx = e.x - k.x;
            const edy = e.y - k.y;
            if (edx * edx + edy * edy > sweepR2) continue;
            this.damageEnemy(e, k.damage, k.owner, {
              armorPierce: k.tier >= 2,
              shieldMultiplier: 1,
              shieldStrip: 0,
              burnDps: boostedBurn ? 10 : 0,
              burnDuration: boostedBurn ? 2.5 : 0,
            }, tower);
            e.slowT = Math.max(e.slowT, 0.40);
            e.slowF = Math.min(e.slowF, 0.50);
          }
          k.attackCd = 0.60;
          this.emitSound('roomba-sweep');
          this.spawnParticles(k.x, k.y, 5, 0x38bdf8, 2.2, 2.0);
          const counterDmg = enemy.def.boss ? 22 : enemy.def.id === 'cruiser' ? 14 : 9;
          k.hp = Math.max(0, k.hp - counterDmg);
          if (k.hp <= 0) k.active = false;
        }
      } else if (dist <= 0.68 && k.attackCd <= 0) {
        const tower = this.towerById(k.towerId) ?? undefined;
        this.damageEnemy(enemy, k.damage, k.owner, {
          armorPierce: k.tier >= 2,
          shieldMultiplier: 1,
          shieldStrip: 0,
          burnDps: 0,
          burnDuration: 0,
        }, tower);
        k.attackCd = 0.65;
        this.emitSound('knight-clash');
        this.spawnParticles(enemy.x, enemy.y, 4, 0xe2e8f0, 2.2, 2.0);
        enemy.slowT = Math.max(enemy.slowT, 0.45);
        enemy.slowF = Math.min(enemy.slowF, 0.45);
        const counterDmg = enemy.def.boss ? 28 : enemy.def.id === 'cruiser' ? 18 : 11;
        k.hp = Math.max(0, k.hp - counterDmg);
        if (k.hp <= 0) k.active = false;
      }
    }
  }

  private updateContainment(dt: number): void {
    if (this.currentMap.mechanic !== 'containment-breach') return;
    for (const eb of this.exploitBeacons) {
      if (!eb.active) continue;
      eb.ttl -= dt;
      if (eb.ttl <= 0) eb.active = false;
    }

    // 1. Tick down Zero-Day Jammed defenses (5s disable, or faster when Patch Bot reboots them!)
    for (const t of this.towers) {
      if ((t.jammedT ?? 0) > 0) {
        t.jammedT = Math.max(0, (t.jammedT ?? 0) - dt);
        if (t.jammedT === 0) {
          this.towerVersion++;
          this.spawnPopup(t.x + 0.5, t.y + 0.2, 'REBOOTED!', 0x2dd4bf, 0.85, -0.65);
        }
      }
    }

    // 2. Capture-the-Flag: if the Model Flag is dropped OR carried by a Patch Bot, any passing agent grabs/intercepts it!
    if (this.modelFlag && (this.modelFlag.state === 'dropped' || this.modelFlag.state === 'carried-patch')) {
      for (const e of this.enemies) {
        if (e.dead || e.inSandbox) continue;
        if (Math.hypot(e.x - this.modelFlag.x, e.y - this.modelFlag.y) <= 0.72) {
          const wasPatch = this.modelFlag.state === 'carried-patch';
          if (wasPatch) {
            for (const k of this.knights) {
              if (k.active && k.id === this.modelFlag.carrierId) {
                k.carryingFlag = false;
              }
            }
          }
          e.carryingFlag = true;
          this.modelFlag.state = 'carried-enemy';
          this.modelFlag.carrierId = e.id;
          this.modelFlag.x = e.x;
          this.modelFlag.y = e.y;
          this.emitSound('enrage');
          this.spawnPopup(e.x, e.y - 0.35, wasPatch ? 'FLAG INTERCEPTED!' : 'FLAG PICKED UP!', 0xf43f5e, 1.15, -0.7);
          if (e.def.flying) this.pickNextFlying(e);
          else this.pickNextReturn(e);
          break;
        }
      }
    }
  }

  private updateFireZones(dt: number): void {
    for (const fz of this.fireZones) {
      if (!fz.active) continue;
      fz.ttl -= dt;
      if (fz.ttl <= 0) {
        fz.active = false;
        continue;
      }
      const r2 = fz.radius * fz.radius;
      const tower = fz.towerId ? (this.towerById(fz.towerId) ?? undefined) : undefined;
      const fireEnemyCount = this.enemies.length;
      for (let ei = 0; ei < fireEnemyCount; ei++) {
        const e = this.enemies[ei];
        if (e.dead || e.def.flying || e.hp <= 0) continue;
        const dx = e.x - fz.x;
        const dy = e.y - fz.y;
        if (dx * dx + dy * dy <= r2) {
          this.damageEnemy(e, fz.dps * dt, fz.owner, {
            armorPierce: false,
            shieldMultiplier: 1,
            shieldStrip: 0,
            burnDps: 8,
            burnDuration: 1.5,
          }, tower);
        }
      }
    }
  }

  private updateEffects(dt: number): void {
    for (const b of this.beams) if (b.active && (b.ttl -= dt) <= 0) b.active = false;
    for (const r of this.rings) if (r.active && (r.ttl -= dt) <= 0) r.active = false;
    for (const p of this.particles) {
      if (!p.active) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if ((p.ttl -= dt) <= 0) p.active = false;
    }
    for (const pop of this.popups) {
      if (!pop.active) continue;
      pop.y += pop.vy * dt;
      if ((pop.ttl -= dt) <= 0) pop.active = false;
    }
  }

  private compactEnemies(): void {
    let j = 0;
    for (const e of this.enemies) if (!e.dead) this.enemies[j++] = e;
    this.enemies.length = j;
  }

  setPaused(p: boolean): void { if (!this.over) this.paused = p; }
  togglePause(): void { this.setPaused(!this.paused); }
}
