/**
 * 《僵尸干饭屋》v2.4 C0 终局配对实验。
 * 零改生产代码；仅通过公开玩家操作与只读遥测观测。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BITE_INTERVAL,
  bonusGold,
  cellCenter,
  COUNTER_DEFENSE_Y,
  FIXED_DT,
  RAIN_RADIUS,
} from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { FACILITIES, refundValue, serverRange } from '../src/data/facilities';
import { ZOMBIES } from '../src/data/zombies';
import type {
  CombatVisualEvent,
  Direction,
  DishEvolutionId,
  FacilityId,
  FacilityInstance,
  FlowStatus,
  RecipeId,
  ZombieState,
  ZombieType,
} from '../src/core/types';

type C0Arm = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';
type C0Strategy = 'S1' | 'S2' | 'S3' | 'S4';
type C0Outcome = 'victory' | 'defeat' | 'timeout' | 'error';
type WaveOutcome = 'cleared' | 'defeat' | 'timeout';

interface ReadonlyInternalTelemetry {
  readonly tipWaveGold: number;
  readonly spawnQueue: ReadonlyArray<{ time: number; type: ZombieType; col: number }>;
  readonly waveClearing: boolean;
  readonly catGoldGranted: number;
}

interface WaveTelemetryRecord {
  wave: number;
  startGold: number;
  endGold: number;
  startHp: number;
  endHp: number;
  buildSpent: number;
  buildRefund: number;
  refreshCount: number;
  freeRefreshUsed: number;
  zombieAndBonusIncome: number;
  catGold: number;
  tipTileGold: number;
  connectedLines: number;
  starCounts: { s1: number; s2: number; s3: number };
  totalNoDishSec: number;
  totalNoEnemySec: number;
  wokCasts: number;
  rainCasts: number;
  recipesPicked: RecipeId[];
  discoveredEvolutions: DishEvolutionId[];
  bossRemainingSatiety: number | null;
  bossBiteDamage: number;
  minionBiteDamage: number;
  unknownBiteDamage: number;
  eventTruncationFrames: number;
  prngDivergedFromR0: boolean;
  outcome: WaveOutcome;
  waveSimSec: number;
  actionSummary?: string;
}

interface GameResult {
  arm: C0Arm;
  seed: number;
  strategy: C0Strategy;
  outcome: C0Outcome;
  wave: number;
  failWave: number | null;
  reached: { 5: boolean; 10: boolean; 20: boolean; 30: boolean };
  gold: number;
  hp: number;
  fedCount: number;
  recipes: RecipeId[];
  discoveredEvolutions: DishEvolutionId[];
  totalBossBite: number;
  totalMinionBite: number;
  totalUnknownBite: number;
  totalTruncationFrames: number;
  errorMessage?: string;
  waves: WaveTelemetryRecord[];
  elapsedMs: number;
}

interface HistoricalRow {
  seed: number;
  strategy: C0Strategy;
  wave: number;
  failWave: number;
  outcome: 'defeat';
  gold: number;
  hp: number;
  fedCount: number;
}

interface ActionLog {
  refreshCount: number;
  freeRefreshUsed: number;
  buildSpent: number;
  buildRefund: number;
  ops: string[];
}

const SEEDS = [20261226, 1, 42, 99, 2026] as const;
const STRATEGIES: C0Strategy[] = ['S1', 'S2', 'S3', 'S4'];
const ALL_ARMS: C0Arm[] = ['R0', 'R1', 'R2', 'R3', 'R4'];
const MAX_WAVE_FRAMES = 6000;
const MAX_BUILD_ACTIONS = 40;
const RESERVE_GOLD = 6;
const PREWARM_SEC = 2.2;

const PREFER_R0: Record<C0Strategy, FacilityId[]> = {
  S1: ['proc_cumin', 'proc_fryer', 'stove_baozi', 'stove_xiaolong', 'stove_bone', 'proc_flame', 'proc_spotlight', 'belt_turbo'],
  S2: ['proc_flame', 'proc_ice', 'stove_hotpot', 'proc_stinky', 'proc_cumin', 'stove_baozi', 'belt_turbo'],
  S3: ['proc_cat', 'stove_baozi', 'proc_cumin', 'proc_fryer', 'belt_turbo', 'srv_runner'],
  S4: ['srv_frisbee', 'srv_catapult', 'srv_runner', 'splitter', 'proc_cumin', 'proc_flame', 'stove_xiaolong', 'belt_turbo'],
};

const PREFER_R2: Record<C0Strategy, FacilityId[]> = {
  S1: [...PREFER_R0.S1, 'srv_sniper', 'srv_catapult', 'srv_ramen', 'portal'],
  S2: [...PREFER_R0.S2, 'srv_frisbee', 'srv_ramen', 'proc_spotlight', 'proc_fryer'],
  S3: [...PREFER_R0.S3, 'srv_ramen', 'proc_spotlight', 'stove_hotpot'],
  S4: [...PREFER_R0.S4, 'proc_spotlight', 'proc_ice', 'proc_fryer', 'srv_ramen', 'stove_bone'],
};

const RECIPE_PRIORITY: Record<C0Strategy, RecipeId[]> = {
  S1: ['insta_food', 'kitchen_hustle', 'group_delivery', 'stale_baguette', 'double_cheese', 'free_refill', 'clean_plate_tip', 'secret_wok', 'laoganma', 'iced_cola', 'stinky_mania', 'steel_awning'],
  S2: ['laoganma', 'iced_cola', 'stinky_mania', 'double_cheese', 'secret_wok', 'kitchen_hustle', 'group_delivery', 'insta_food', 'free_refill', 'stale_baguette', 'clean_plate_tip', 'steel_awning'],
  S3: ['clean_plate_tip', 'kitchen_hustle', 'group_delivery', 'free_refill', 'insta_food', 'double_cheese', 'stale_baguette', 'laoganma', 'secret_wok', 'iced_cola', 'stinky_mania', 'steel_awning'],
  S4: ['group_delivery', 'free_refill', 'kitchen_hustle', 'double_cheese', 'secret_wok', 'stale_baguette', 'insta_food', 'laoganma', 'iced_cola', 'stinky_mania', 'clean_plate_tip', 'steel_awning'],
};

const HISTORICAL_R0: HistoricalRow[] = [
  { seed: 20261226, strategy: 'S1', wave: 30, failWave: 30, outcome: 'defeat', gold: 3978, hp: -2, fedCount: 715 },
  { seed: 1, strategy: 'S1', wave: 30, failWave: 30, outcome: 'defeat', gold: 3753, hp: -4, fedCount: 716 },
  { seed: 42, strategy: 'S1', wave: 5, failWave: 5, outcome: 'defeat', gold: 79, hp: -2, fedCount: 34 },
  { seed: 99, strategy: 'S1', wave: 5, failWave: 5, outcome: 'defeat', gold: 81, hp: -3, fedCount: 34 },
  { seed: 2026, strategy: 'S1', wave: 30, failWave: 30, outcome: 'defeat', gold: 4394, hp: 0, fedCount: 717 },
  { seed: 20261226, strategy: 'S2', wave: 30, failWave: 30, outcome: 'defeat', gold: 3632, hp: -4, fedCount: 715 },
  { seed: 1, strategy: 'S2', wave: 30, failWave: 30, outcome: 'defeat', gold: 4330, hp: -6, fedCount: 716 },
  { seed: 42, strategy: 'S2', wave: 30, failWave: 30, outcome: 'defeat', gold: 3670, hp: -8, fedCount: 715 },
  { seed: 99, strategy: 'S2', wave: 30, failWave: 30, outcome: 'defeat', gold: 3725, hp: -1, fedCount: 716 },
  { seed: 2026, strategy: 'S2', wave: 30, failWave: 30, outcome: 'defeat', gold: 3817, hp: -6.25, fedCount: 713 },
  { seed: 20261226, strategy: 'S3', wave: 10, failWave: 10, outcome: 'defeat', gold: 296, hp: -1, fedCount: 127 },
  { seed: 1, strategy: 'S3', wave: 6, failWave: 6, outcome: 'defeat', gold: 131, hp: -1, fedCount: 40 },
  { seed: 42, strategy: 'S3', wave: 6, failWave: 6, outcome: 'defeat', gold: 155, hp: -2, fedCount: 56 },
  { seed: 99, strategy: 'S3', wave: 30, failWave: 30, outcome: 'defeat', gold: 2853, hp: -1, fedCount: 713 },
  { seed: 2026, strategy: 'S3', wave: 6, failWave: 6, outcome: 'defeat', gold: 123, hp: -1, fedCount: 40 },
  { seed: 20261226, strategy: 'S4', wave: 20, failWave: 20, outcome: 'defeat', gold: 1627, hp: -12, fedCount: 354 },
  { seed: 1, strategy: 'S4', wave: 30, failWave: 30, outcome: 'defeat', gold: 3742, hp: -1, fedCount: 716 },
  { seed: 42, strategy: 'S4', wave: 30, failWave: 30, outcome: 'defeat', gold: 3686, hp: -7, fedCount: 715 },
  { seed: 99, strategy: 'S4', wave: 20, failWave: 20, outcome: 'defeat', gold: 2165, hp: -4, fedCount: 353 },
  { seed: 2026, strategy: 'S4', wave: 2, failWave: 2, outcome: 'defeat', gold: 1, hp: 0, fedCount: 6 },
];

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function tel(engine: Engine): ReadonlyInternalTelemetry {
  return engine as unknown as ReadonlyInternalTelemetry;
}

function occupant(engine: Engine, col: number, row: number): FacilityInstance | undefined {
  return engine.facilities.find((f) => f.col === col && f.row === row);
}

function overlayBelts(engine: Engine): Array<{ col: number; row: number }> {
  return engine.facilities
    .filter((f) => (f.facilityId === 'belt_normal' || f.facilityId === 'belt_turbo') && f.row >= 1)
    .map((f) => ({ col: f.col, row: f.row }));
}

function emptyCounters(engine: Engine): number[] {
  const cols: number[] = [];
  for (let col = 0; col <= 6; col += 1) {
    if (!occupant(engine, col, 0)) cols.push(col);
  }
  return cols;
}

function ensureLine(engine: Engine, col: number, stoveRow: number): void {
  for (let row = stoveRow - 1; row >= 1; row -= 1) {
    if (!occupant(engine, col, row) && engine.gold >= 2) engine.buyBeltAt(col, row, 'N');
  }
}

function tryPlaceR0(engine: Engine, slotIndex: number, id: FacilityId): boolean {
  const cat = FACILITIES[id].category;
  if (cat === 'server') {
    for (const col of emptyCounters(engine)) {
      if (engine.gold < (engine.shop[slotIndex]?.price ?? 99)) return false;
      if (engine.buySlotToCell(slotIndex, col, 0).ok) {
        const stove = engine.facilities.find((f) => f.category === 'stove' && f.col === col);
        if (stove) ensureLine(engine, col, stove.row);
        else if (engine.gold >= 8) {
          const stoveSlot = engine.shop.findIndex((s) => !s.sold && s.facilityId.startsWith('stove_') && engine.gold >= s.price);
          if (stoveSlot >= 0) engine.buySlotToCell(stoveSlot, col, 3);
          ensureLine(engine, col, 3);
        }
        return true;
      }
    }
    return false;
  }
  if (cat === 'stove') {
    for (let col = 0; col <= 6; col += 1) {
      if (occupant(engine, col, 3)) continue;
      if (engine.buySlotToCell(slotIndex, col, 3).ok) {
        if (!occupant(engine, col, 0)) {
          const srvSlot = engine.shop.findIndex((s) => !s.sold && FACILITIES[s.facilityId].category === 'server' && engine.gold >= s.price);
          if (srvSlot >= 0) engine.buySlotToCell(srvSlot, col, 0);
        }
        ensureLine(engine, col, 3);
        return true;
      }
    }
    return false;
  }
  const belts = overlayBelts(engine);
  belts.sort((a, b) => a.col - b.col || b.row - a.row);
  for (const cell of belts) {
    if (engine.buySlotToCell(slotIndex, cell.col, cell.row).ok) return true;
  }
  return false;
}

function shopPhaseR0(engine: Engine, strategy: C0Strategy, log: ActionLog): void {
  const goldBefore = engine.gold;
  if (engine.wave === 1) {
    const cumin = engine.shop.findIndex((s) => !s.sold && s.facilityId === 'proc_cumin');
    const flame = engine.shop.findIndex((s) => !s.sold && s.facilityId === 'proc_flame');
    if (cumin >= 0 && engine.gold >= engine.shop[cumin]!.price) {
      if (engine.buySlotToCell(cumin, 3, 2).ok) log.ops.push('W1 buy proc_cumin@(3,2)');
    }
    const flame2 = engine.shop.findIndex((s) => !s.sold && s.facilityId === 'proc_flame');
    if (flame2 >= 0 && engine.gold >= engine.shop[flame2]!.price) {
      if (engine.buySlotToCell(flame2, 3, 1).ok) log.ops.push('W1 buy proc_flame@(3,1)');
    }
    if (strategy === 'S2' && flame >= 0) {
      /* already attempted — historical defect preserved */
    }
    log.buildSpent += Math.max(0, goldBefore - engine.gold);
    return;
  }
  const prefer = PREFER_R0[strategy];
  for (let n = 0; n < 10; n += 1) {
    const ranked = engine.shop
      .map((slot, index) => ({ slot, index }))
      .filter((x) => !x.slot.sold && engine.gold >= x.slot.price)
      .sort((a, b) => {
        const ia = prefer.indexOf(a.slot.facilityId);
        const ib = prefer.indexOf(b.slot.facilityId);
        return (ia === -1 ? 50 : ia) - (ib === -1 ? 50 : ib);
      });
    let bought = false;
    for (const item of ranked) {
      if (prefer.indexOf(item.slot.facilityId) === -1 && engine.wave < 6) continue;
      const ones =
        engine.facilities.filter((f) => f.facilityId === item.slot.facilityId && f.star === 1).length +
        engine.bench.filter((f) => f?.facilityId === item.slot.facilityId && f.star === 1).length;
      if (ones >= 2 && strategy !== 'S3') continue;
      if (ones >= 2 && strategy === 'S3') {
        const stoves = engine.facilities.filter((f) => f.category === 'stove').length;
        const servers = engine.facilities.filter((f) => f.category === 'server').length;
        if (item.slot.facilityId.startsWith('stove_') && stoves < 3) continue;
        if (FACILITIES[item.slot.facilityId].category === 'server' && servers < 3) continue;
      }
      if (tryPlaceR0(engine, item.index, item.slot.facilityId)) {
        bought = true;
        log.ops.push(`buy ${item.slot.facilityId}#${item.index}`);
        break;
      }
    }
    if (!bought) {
      if (engine.gold >= 3 && n < 4) {
        const freeBefore = engine.freeRefreshLeft;
        if (engine.refreshShopPaid().ok) {
          log.refreshCount += 1;
          if (freeBefore > 0) log.freeRefreshUsed += 1;
          log.ops.push(freeBefore > 0 ? 'refresh-free' : 'refresh-paid');
        }
      } else break;
    }
  }
  for (const stove of engine.facilities.filter((f) => f.category === 'stove')) {
    if (engine.facilities.some((f) => f.category === 'server' && f.col === stove.col && f.row === 0)) {
      ensureLine(engine, stove.col, stove.row);
    }
  }
  const spent = goldBefore - engine.gold;
  if (spent > 0) log.buildSpent += spent;
  else log.buildRefund += -spent;
}

function cellTie(a: { col: number; row: number }, b: { col: number; row: number }): number {
  return Math.abs(a.col - 3) - Math.abs(b.col - 3) || a.col - b.col || b.row - a.row;
}

function preferRank(prefer: FacilityId[], id: FacilityId): number {
  const i = prefer.indexOf(id);
  return i === -1 ? 50 : i;
}

function paidRefreshCap(wave: number): number {
  if (wave < 10) return 2;
  if (wave < 20) return 5;
  return 8;
}

function countCat(engine: Engine, cat: FacilityInstance['category']): number {
  return engine.facilities.filter((f) => f.category === cat).length;
}

function canAfford(engine: Engine, cost: number, ignoreReserve: boolean): boolean {
  if (ignoreReserve) return engine.gold >= cost;
  return engine.gold - cost >= RESERVE_GOLD;
}

function netPrice(engine: Engine, slotIndex: number, col: number, row: number): number {
  const slot = engine.shop[slotIndex];
  if (!slot) return 99;
  const occ = occupant(engine, col, row);
  const overlay = Boolean(occ && occ.facilityId === 'belt_normal' && FACILITIES[slot.facilityId].aisle && slot.facilityId !== 'belt_normal');
  return overlay ? Math.max(0, slot.price - 2) : slot.price;
}

function flowAt(engine: Engine, col: number, row: number): FlowStatus {
  return engine.flowMap[`${col},${row}`] ?? 'none';
}

function nearestServerCol(engine: Engine, col: number): number | null {
  const servers = engine.facilities.filter((s) => s.category === 'server' && s.row === 0);
  if (servers.length === 0) return null;
  servers.sort((a, b) => Math.abs(a.col - col) - Math.abs(b.col - col) || a.col - b.col);
  return servers[0]!.col;
}

function preferredRepairDirs(engine: Engine, f: FacilityInstance): Direction[] {
  const targetCol = nearestServerCol(engine, f.col);
  const dirs: Direction[] = ['N'];
  if (targetCol !== null) {
    if (targetCol < f.col) dirs.push('W');
    if (targetCol > f.col) dirs.push('E');
  } else {
    dirs.push('W', 'E');
  }
  dirs.push('S');
  return dirs.filter((d, i) => dirs.indexOf(d) === i);
}

function tryRepairOnce(engine: Engine, log: ActionLog): boolean {
  const bad = engine.facilities
    .filter((f) => {
      const s = flowAt(engine, f.col, f.row);
      return s === 'dead_end' || s === 'cycle' || s === 'unpaired';
    })
    .slice()
    .sort((a, b) => cellTie(a, b));

  for (const f of bad) {
    if (f.facilityId === 'portal' && (f.portalPairIndex === undefined || f.portalPairIndex < 0) && engine.gold >= 2) {
      const beforeRole = f.portalRole;
      const beforeDir = f.dir;
      engine.selectFacility(f.id);
      for (let i = 0; i < 6; i += 1) {
        engine.rotateSelected();
        if (flowAt(engine, f.col, f.row) !== 'unpaired') {
          log.ops.push(`repair portal#${f.id} role/dir`);
          return true;
        }
      }
      engine.selectFacility(f.id);
      for (let i = 0; i < 8 && (f.portalRole !== beforeRole || f.dir !== beforeDir); i += 1) {
        engine.rotateSelected();
      }
    }

    if (f.category !== 'server' && f.facilityId !== 'proc_spotlight') {
      const oldDir = f.dir;
      for (const dir of preferredRepairDirs(engine, f)) {
        if (dir === oldDir) continue;
        if (!engine.setFacilityDir(f.id, dir).ok) continue;
        if (flowAt(engine, f.col, f.row) === 'connected') {
          log.ops.push(`repair dir ${f.facilityId}@(${f.col},${f.row})->${dir}`);
          return true;
        }
      }
      engine.setFacilityDir(f.id, oldDir);
    }

    const targetCol = nearestServerCol(engine, f.col) ?? f.col;
    const stepCol = f.col === targetCol ? f.col : f.col + (targetCol > f.col ? 1 : -1);
    const candidates: Array<{ col: number; row: number; dir: Direction }> = [];
    if (f.row >= 2) candidates.push({ col: f.col, row: f.row - 1, dir: 'N' });
    if (stepCol !== f.col && f.row >= 1) candidates.push({ col: stepCol, row: f.row, dir: targetCol > f.col ? 'E' : 'W' });
    if (f.row === 1 && !occupant(engine, targetCol, 0) && targetCol !== f.col) {
      candidates.push({ col: f.col, row: 1, dir: 'N' });
    }
    for (const cell of candidates) {
      if (cell.row < 1 || cell.row > 5 || cell.col < 0 || cell.col > 6) continue;
      if (occupant(engine, cell.col, cell.row) || engine.gold < 2) continue;
      if (engine.buyBeltAt(cell.col, cell.row, cell.dir).ok) {
        log.buildSpent += 2;
        log.ops.push(`repair belt@(${cell.col},${cell.row})${cell.dir}`);
        return true;
      }
    }
  }
  return false;
}

function tryDeepWireOnce(engine: Engine, log: ActionLog): boolean {
  if (engine.wave < 3) return false;
  const cols = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3) || a - b);
  for (const col of cols) {
    const stove = engine.facilities.find((f) => f.category === 'stove' && f.col === col && f.row <= 4);
    if (!stove) continue;
    let clear = true;
    for (let row = stove.row + 1; row <= 5; row += 1) {
      if (occupant(engine, col, row)) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    if (!engine.move(stove.id, col, 5).ok) continue;
    log.ops.push(`move stove ${stove.facilityId} (${col},${stove.row})->(${col},5)`);
    for (let row = 4; row >= 1; row -= 1) {
      if (!occupant(engine, col, row) && engine.gold >= 2) {
        if (engine.buyBeltAt(col, row, 'N').ok) {
          log.buildSpent += 2;
          log.ops.push(`belt@(${col},${row})N`);
        }
      }
    }
    return true;
  }
  return false;
}

function tryMergeOrLock(engine: Engine, strategy: C0Strategy, log: ActionLog): 'merged' | 'locked' | 'none' {
  const prefer = PREFER_R2[strategy];
  const ranked = engine.shop
    .map((slot, index) => ({ slot, index }))
    .filter((x) => !x.slot.sold)
    .sort((a, b) => preferRank(prefer, a.slot.facilityId) - preferRank(prefer, b.slot.facilityId) || a.slot.price - b.slot.price || a.index - b.index);

  for (const item of ranked) {
    const preview = engine.previewBuySlot(item.index);
    if (preview.willMergeToStar !== null && preview.canBuy) {
      const stoves = countCat(engine, 'stove');
      const servers = countCat(engine, 'server');
      if (stoves < 1 || servers < 1) continue;
      const goldBefore = engine.gold;
      if (engine.buySlot(item.index).ok) {
        log.buildSpent += Math.max(0, goldBefore - engine.gold);
        log.ops.push(`merge-buy ${item.slot.facilityId}#${item.index}->${preview.willMergeToStar}`);
        return 'merged';
      }
    }
  }
  for (const item of ranked) {
    const preview = engine.previewBuySlot(item.index);
    if (
      preview.willMergeToStar !== null &&
      preview.disabledReason === 'INSUFFICIENT_GOLD' &&
      preview.goldShortfall <= bonusGold(engine.wave) + 12 &&
      !item.slot.locked
    ) {
      if (engine.toggleLock(item.index).ok) {
        log.ops.push(`lock ${item.slot.facilityId}#${item.index}`);
        return 'locked';
      }
    }
  }
  return 'none';
}

function emptyKitchenCells(engine: Engine, row?: number): Array<{ col: number; row: number }> {
  const cells: Array<{ col: number; row: number }> = [];
  for (let r = 1; r <= 5; r += 1) {
    if (row !== undefined && r !== row) continue;
    for (let col = 0; col <= 6; col += 1) {
      if (!occupant(engine, col, r)) cells.push({ col, row: r });
    }
  }
  cells.sort(cellTie);
  return cells;
}

function overlayNormalCells(engine: Engine): Array<{ col: number; row: number }> {
  return engine.facilities
    .filter((f) => f.facilityId === 'belt_normal' && f.row >= 1)
    .map((f) => ({ col: f.col, row: f.row, connected: flowAt(engine, f.col, f.row) === 'connected' || flowAt(engine, f.col, f.row) === 'cycle' }))
    .sort((a, b) => Number(b.connected) - Number(a.connected) || cellTie(a, b))
    .map((c) => ({ col: c.col, row: c.row }));
}

function spotlightCells(engine: Engine): Array<{ col: number; row: number; dir: Direction }> {
  const mains = engine.facilities.filter((f) => f.row >= 1 && (f.facilityId === 'belt_normal' || f.facilityId === 'belt_turbo' || f.category === 'processor' || f.category === 'stove'));
  const out: Array<{ col: number; row: number; dir: Direction }> = [];
  for (const m of mains) {
    for (const dc of [-1, 1] as const) {
      const col = m.col + dc;
      if (col < 0 || col > 6) continue;
      if (occupant(engine, col, m.row)) continue;
      const dir: Direction = dc < 0 ? 'E' : 'W';
      out.push({ col, row: m.row, dir });
    }
  }
  out.sort((a, b) => cellTie(a, b));
  return out;
}

function tryBuyPreferOnce(engine: Engine, strategy: C0Strategy, log: ActionLog): boolean {
  const prefer = PREFER_R2[strategy];
  const ranked = engine.shop
    .map((slot, index) => ({ slot, index }))
    .filter((x) => !x.slot.sold)
    .sort((a, b) => preferRank(prefer, a.slot.facilityId) - preferRank(prefer, b.slot.facilityId) || a.slot.price - b.slot.price || a.index - b.index);

  for (const item of ranked) {
    if (preferRank(prefer, item.slot.facilityId) >= 50 && engine.wave < 6) continue;
    const id = item.slot.facilityId;
    const cat = FACILITIES[id].category;
    const tryCell = (col: number, row: number, ignoreReserve: boolean): boolean => {
      const cost = netPrice(engine, item.index, col, row);
      if (!canAfford(engine, cost, ignoreReserve)) return false;
      const goldBefore = engine.gold;
      if (!engine.buySlotToCell(item.index, col, row).ok) return false;
      log.buildSpent += Math.max(0, goldBefore - engine.gold);
      log.ops.push(`buy ${id}#${item.index}@(${col},${row})`);
      return true;
    };

    if (cat === 'server') {
      const cols = emptyCounters(engine).sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3) || a - b);
      for (const col of cols) {
        if (tryCell(col, 0, false)) return true;
      }
      continue;
    }
    if (cat === 'stove') {
      const row = engine.wave < 3 ? 3 : 5;
      const cols = [0, 1, 2, 3, 4, 5, 6]
        .filter((col) => !occupant(engine, col, row))
        .sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3) || a - b);
      for (const col of cols) {
        if (tryCell(col, row, false)) {
          for (let r = row - 1; r >= 1; r -= 1) {
            if (!occupant(engine, col, r) && engine.gold >= 2) {
              if (engine.buyBeltAt(col, r, 'N').ok) {
                log.buildSpent += 2;
                log.ops.push(`belt@(${col},${r})N`);
              }
            }
          }
          return true;
        }
      }
      continue;
    }
    if (id === 'proc_spotlight') {
      for (const cell of spotlightCells(engine)) {
        if (tryCell(cell.col, cell.row, false)) {
          const placed = occupant(engine, cell.col, cell.row);
          if (placed) engine.setFacilityDir(placed.id, cell.dir);
          return true;
        }
      }
      continue;
    }
    if (FACILITIES[id].aisle) {
      for (const cell of overlayNormalCells(engine)) {
        if (tryCell(cell.col, cell.row, false)) return true;
      }
      for (const cell of emptyKitchenCells(engine)) {
        if (tryCell(cell.col, cell.row, false)) return true;
      }
      continue;
    }
    for (const cell of emptyKitchenCells(engine)) {
      if (tryCell(cell.col, cell.row, false)) return true;
    }
  }
  return false;
}

function tryGoldDumpOnce(engine: Engine, strategy: C0Strategy, log: ActionLog, dumped: { done: boolean }): boolean {
  if (dumped.done) return false;
  if (engine.wave < 12 || engine.gold < 80) return false;
  const prefer = PREFER_R2[strategy];
  const strong = engine.shop
    .map((slot, index) => ({ slot, index }))
    .filter((x) => !x.slot.sold && prefer.includes(x.slot.facilityId) && x.slot.price >= 26 && (x.slot.quality === 'purple' || x.slot.quality === 'gold'))
    .sort((a, b) => preferRank(prefer, a.slot.facilityId) - preferRank(prefer, b.slot.facilityId) || a.slot.price - b.slot.price || a.index - b.index);
  if (strong.length === 0) return false;
  const target = strong[0]!;
  const preview = engine.previewBuySlot(target.index);
  if (preview.canBuy && tryBuyPreferOnce(engine, strategy, log)) {
    dumped.done = true;
    return true;
  }
  const stoves = countCat(engine, 'stove');
  const servers = countCat(engine, 'server');
  const candidates = engine.facilities
    .filter((f) => f.star === 1 && (FACILITIES[f.facilityId].quality === 'white' || FACILITIES[f.facilityId].quality === 'green'))
    .filter((f) => !(f.category === 'stove' && stoves <= 1) && !(f.category === 'server' && servers <= 1))
    .filter((f) => f.category !== 'stove' && f.category !== 'server')
    .sort((a, b) => a.star - b.star || FACILITIES[a.facilityId].price - FACILITIES[b.facilityId].price || a.id - b.id);
  const victim = candidates[0];
  if (!victim) return false;
  const refund = refundValue(victim.facilityId, victim.star);
  if (!engine.sell(victim.id).ok) return false;
  log.buildRefund += refund;
  log.ops.push(`sell ${victim.facilityId}@(${victim.col},${victim.row})`);
  dumped.done = true;
  tryBuyPreferOnce(engine, strategy, log);
  return true;
}

function failureSignature(engine: Engine): string {
  const shop = engine.shop.map((s) => `${s.facilityId}:${s.sold ? 1 : 0}:${s.locked ? 1 : 0}`).join(',');
  const fac = engine.facilities
    .map((f) => `${f.facilityId}:${f.star}:${f.col}:${f.row}:${f.dir}`)
    .sort()
    .join(',');
  return `${engine.gold}|${engine.freeRefreshLeft}|${shop}|${fac}`;
}

function shopPhaseR2(engine: Engine, strategy: C0Strategy, log: ActionLog): void {
  if (engine.wave === 1) {
    const cumin = engine.shop.findIndex((s) => !s.sold && s.facilityId === 'proc_cumin');
    if (cumin >= 0 && engine.gold >= (engine.shop[cumin]?.price ?? 99)) {
      if (engine.buySlotToCell(cumin, 3, 2).ok) {
        log.buildSpent += engine.shop[cumin]?.price ?? 0;
        log.ops.push('W1 buy proc_cumin@(3,2)');
      }
    }
    const flame2 = engine.shop.findIndex((s) => !s.sold && s.facilityId === 'proc_flame');
    if (flame2 >= 0 && engine.gold >= (engine.shop[flame2]?.price ?? 99)) {
      const price = engine.shop[flame2]!.price;
      if (engine.buySlotToCell(flame2, 3, 1).ok) {
        log.buildSpent += price;
        log.ops.push('W1 buy proc_flame@(3,1)');
      }
    }
  }

  let actions = 0;
  let paidRefresh = 0;
  let lastFail = '';
  let sameFail = 0;
  const dumped = { done: false };

  while (actions < MAX_BUILD_ACTIONS) {
    let acted = false;
    if (tryRepairOnce(engine, log)) {
      acted = true;
    } else if (tryDeepWireOnce(engine, log)) {
      acted = true;
    } else {
      const merge = tryMergeOrLock(engine, strategy, log);
      if (merge !== 'none') acted = true;
      else if (tryBuyPreferOnce(engine, strategy, log)) acted = true;
      else if (tryGoldDumpOnce(engine, strategy, log, dumped)) acted = true;
    }

    if (acted) {
      actions += 1;
      lastFail = '';
      sameFail = 0;
      continue;
    }

    const canFree = engine.freeRefreshLeft > 0;
    const canPaid = engine.gold >= RESERVE_GOLD && paidRefresh < paidRefreshCap(engine.wave);
    if (canFree || canPaid) {
      const freeBefore = engine.freeRefreshLeft;
      if (engine.refreshShopPaid().ok) {
        log.refreshCount += 1;
        if (freeBefore > 0) log.freeRefreshUsed += 1;
        else {
          paidRefresh += 1;
          log.buildSpent += 3;
        }
        log.ops.push(freeBefore > 0 ? 'refresh-free' : 'refresh-paid');
        actions += 1;
        lastFail = '';
        sameFail = 0;
        continue;
      }
    }

    const sig = failureSignature(engine);
    if (sig === lastFail) sameFail += 1;
    else {
      lastFail = sig;
      sameFail = 1;
    }
    if (sameFail >= 2) break;
    break;
  }
}

function pickRecipeR0(engine: Engine): RecipeId | undefined {
  return engine.recipeDraftChoices[0];
}

function pickRecipeR3(engine: Engine, strategy: C0Strategy): RecipeId | undefined {
  const choices = engine.recipeDraftChoices;
  if (choices.length === 0) return undefined;
  if (engine.signboardHp <= engine.signboardMaxHp * 0.65 && choices.includes('steel_awning')) return 'steel_awning';
  const order = RECIPE_PRIORITY[strategy];
  let best: RecipeId | undefined;
  let bestRank = 999;
  let bestIdx = 999;
  for (let i = 0; i < choices.length; i += 1) {
    const id = choices[i]!;
    const rank = order.indexOf(id);
    const r = rank === -1 ? 80 : rank;
    if (r < bestRank || (r === bestRank && i < bestIdx)) {
      best = id;
      bestRank = r;
      bestIdx = i;
    }
  }
  return best;
}

function livingUnsat(engine: Engine): ZombieState[] {
  return engine.zombies.filter((z) => !z.satisfied);
}

function inAnyServerRange(engine: Engine, z: ZombieState): boolean {
  for (const s of engine.facilities) {
    if (s.category !== 'server') continue;
    const origin = cellCenter(s.col, s.row);
    if (Math.hypot(origin.x - z.x, origin.y - z.y) <= serverRange(s.facilityId)) return true;
  }
  return false;
}

function pickVipTarget(engine: Engine): ZombieState | null {
  const living = livingUnsat(engine);
  const bosses = living
    .filter((z) => z.isBoss && inAnyServerRange(engine, z))
    .sort((a, b) => a.maxSatiety - a.satiety - (b.maxSatiety - b.satiety) || a.id - b.id);
  if (bosses[0]) return bosses[0];
  const elites = living.filter((z) => (z.type === 'critic' || z.type === 'fatty') && z.y >= 320).sort((a, b) => b.y - a.y || a.id - b.id);
  if (elites[0]) return elites[0];
  const near = living.filter((z) => z.y >= 460).sort((a, b) => b.y - a.y || a.id - b.id);
  return near[0] ?? null;
}

function shouldCastWok(engine: Engine): boolean {
  if (engine.wokFrenzyCd > 0) return false;
  const living = livingUnsat(engine);
  if (living.some((z) => z.isBoss && z.y >= 120)) return true;
  if (living.length >= 6) {
    const front = living.slice().sort((a, b) => b.y - a.y)[0];
    if (front && front.y >= 360) return true;
  }
  if (living.some((z) => z.y >= 540)) return true;
  if (engine.signboardHp < engine.signboardMaxHp * 0.8 && living.some((z) => z.y >= 420)) return true;
  return false;
}

function shouldCastRain(engine: Engine): boolean {
  if (engine.sampleRainCd > 0) return false;
  const living = livingUnsat(engine);
  for (const c of living) {
    if (c.y < 380) continue;
    const n = living.filter((o) => Math.hypot(o.x - c.x, o.y - c.y) <= RAIN_RADIUS).length;
    if (n >= 4) return true;
  }
  if (living.some((z) => z.y >= 580)) return true;
  if (living.some((z) => z.isBoss && z.y >= 400 && z.satiety < z.maxSatiety * 0.9)) return true;
  return false;
}

function applySkills(engine: Engine, combatFrame: number, counts: { wok: number; rain: number }): void {
  if (engine.phase !== 'combat' || tel(engine).waveClearing) return;
  if (combatFrame % 15 === 0) {
    const target = pickVipTarget(engine);
    if (target && engine.vipZombieId !== target.id) engine.setVipAt(target.x, target.y);
  }
  if (shouldCastWok(engine) && engine.castWok().ok) counts.wok += 1;
  if (shouldCastRain(engine) && engine.castRain().ok) counts.rain += 1;
}

function expectedBite(z: { type: ZombieType }, hasSteel: boolean): number {
  const base = ZOMBIES[z.type].bite;
  return hasSteel ? base * 0.75 : base;
}

function classifyBite(damage: number, hasSteel: boolean): 'boss' | 'minion' | 'unknown' {
  const threshold = hasSteel ? 8.5 : 11;
  if (damage >= threshold) return 'boss';
  if (damage > 0) return 'minion';
  return 'unknown';
}

function bossRemaining(engine: Engine): number | null {
  const live = engine.zombies.find((z) => z.isBoss && !z.satisfied);
  if (live) return Math.max(0, live.maxSatiety - live.satiety);
  const queued = tel(engine).spawnQueue.find((s) => ZOMBIES[s.type].isBoss);
  if (queued) return ZOMBIES[queued.type].baseSatiety;
  return null;
}

function starCounts(engine: Engine): { s1: number; s2: number; s3: number } {
  const out = { s1: 0, s2: 0, s3: 0 };
  for (const f of engine.facilities) {
    if (f.star === 1) out.s1 += 1;
    else if (f.star === 2) out.s2 += 1;
    else out.s3 += 1;
  }
  return out;
}

function connectedLines(engine: Engine): number {
  return engine.facilities.filter((f) => f.category === 'stove' && (flowAt(engine, f.col, f.row) === 'connected' || flowAt(engine, f.col, f.row) === 'cycle')).length;
}

function serverStarve(engine: Engine): { noDish: number; noEnemy: number } {
  let noDish = 0;
  let noEnemy = 0;
  for (const f of engine.facilities) {
    if (f.category !== 'server') continue;
    noDish += f.waveNoDishSec ?? 0;
    noEnemy += f.waveNoEnemySec ?? 0;
  }
  return { noDish, noEnemy };
}

function catGoldSum(engine: Engine): number {
  return engine.facilities.reduce((s, f) => s + (f.catWaveGoldEarned ?? 0), 0);
}

interface BiteSnap {
  id: number;
  type: ZombieType;
  isBoss: boolean;
  prevBiteTimer: number;
}

function runWave(
  engine: Engine,
  skills: boolean,
): {
  outcome: WaveOutcome;
  frames: number;
  wokCasts: number;
  rainCasts: number;
  bossBiteDamage: number;
  minionBiteDamage: number;
  unknownBiteDamage: number;
  eventTruncationFrames: number;
} {
  engine.startCombat({ prewarmSec: PREWARM_SEC });
  engine.drainVisualEvents();
  let frames = 0;
  let combatFrame = 0;
  const skillCounts = { wok: 0, rain: 0 };
  let bossBiteDamage = 0;
  let minionBiteDamage = 0;
  let unknownBiteDamage = 0;
  let eventTruncationFrames = 0;

  while (frames < MAX_WAVE_FRAMES) {
    if (engine.phase !== 'combat') break;
    if (skills) applySkills(engine, combatFrame, skillCounts);

    const hpBefore = engine.signboardHp;
    const snaps: BiteSnap[] = engine.zombies
      .filter((z) => z.y >= COUNTER_DEFENSE_Y)
      .map((z) => ({ id: z.id, type: z.type, isBoss: z.isBoss, prevBiteTimer: z.biteTimer }));

    engine.step();
    const events = engine.drainVisualEvents();
    frames += 1;
    combatFrame += 1;

    const hasSteel = engine.recipes.includes('steel_awning');
    let sumEvents = 0;
    for (const ev of events) {
      if (ev.kind !== 'counter_bite') continue;
      sumEvents += ev.damage;
      const kind = classifyBite(ev.damage, hasSteel);
      if (kind === 'boss') bossBiteDamage += ev.damage;
      else if (kind === 'minion') minionBiteDamage += ev.damage;
      else unknownBiteDamage += ev.damage;
    }

    const hpDrop = hpBefore - engine.signboardHp;
    if (Math.abs(hpDrop - sumEvents) >= 1e-6) {
      eventTruncationFrames += 1;
      let recovered = 0;
      for (const snap of snaps) {
        const cur = engine.zombies.find((z) => z.id === snap.id);
        if (!cur) continue;
        if (snap.prevBiteTimer + FIXED_DT >= BITE_INTERVAL - 1e-9 && cur.biteTimer === 0 && cur.y >= COUNTER_DEFENSE_Y) {
          const dmg = expectedBite(snap, hasSteel);
          recovered += dmg;
          if (snap.isBoss) bossBiteDamage += dmg;
          else minionBiteDamage += dmg;
        }
      }
      const residual = hpDrop - sumEvents - recovered;
      if (Math.abs(residual) >= 1e-6) unknownBiteDamage += residual;
    }
  }

  if (engine.phase === 'combat') {
    return { outcome: 'timeout', frames, wokCasts: skillCounts.wok, rainCasts: skillCounts.rain, bossBiteDamage, minionBiteDamage, unknownBiteDamage, eventTruncationFrames };
  }
  if (engine.phase === 'defeat') {
    return { outcome: 'defeat', frames, wokCasts: skillCounts.wok, rainCasts: skillCounts.rain, bossBiteDamage, minionBiteDamage, unknownBiteDamage, eventTruncationFrames };
  }
  return { outcome: 'cleared', frames, wokCasts: skillCounts.wok, rainCasts: skillCounts.rain, bossBiteDamage, minionBiteDamage, unknownBiteDamage, eventTruncationFrames };
}

function armFlags(arm: C0Arm): { skills: boolean; manage: boolean; recipe: boolean } {
  return {
    skills: arm === 'R1' || arm === 'R4',
    manage: arm === 'R2' || arm === 'R4',
    recipe: arm === 'R3' || arm === 'R4',
  };
}

function runOne(
  arm: C0Arm,
  seed: number,
  strategy: C0Strategy,
  r0Prng: Map<string, number> | null,
): GameResult {
  const t0 = Date.now();
  const flags = armFlags(arm);
  const engine = new Engine(seed);
  const reached = { 5: false, 10: false, 20: false, 30: false };
  const waves: WaveTelemetryRecord[] = [];
  const recipesPickedAll: RecipeId[] = [];
  let failWave: number | null = null;
  let outcome: C0Outcome = 'error';
  let errorMessage: string | undefined;

  try {
    for (let guard = 0; guard < 40; guard += 1) {
      if (engine.phase === 'recipe_draft') {
        const pick = flags.recipe ? pickRecipeR3(engine, strategy) : pickRecipeR0(engine);
        if (pick) {
          engine.pickRecipe(pick);
          recipesPickedAll.push(pick);
          const last = waves[waves.length - 1];
          if (last) last.recipesPicked = last.recipesPicked.concat(pick);
        }
        continue;
      }
      if (engine.phase === 'victory') {
        reached[5] = reached[10] = reached[20] = reached[30] = true;
        outcome = 'victory';
        break;
      }
      if (engine.phase === 'defeat') {
        failWave = engine.wave;
        outcome = 'defeat';
        break;
      }
      if (engine.wave >= 5) reached[5] = true;
      if (engine.wave >= 10) reached[10] = true;
      if (engine.wave >= 20) reached[20] = true;
      if (engine.wave >= 30) reached[30] = true;

      if (engine.phase !== 'build') {
        outcome = 'error';
        errorMessage = `unexpected phase ${engine.phase} at wave ${engine.wave}`;
        break;
      }

      const wave = engine.wave;
      const startGold = engine.gold;
      const startHp = engine.signboardHp;
      const goldEarnedBefore = engine.stats.totalGoldEarned;
      const catGrantedBefore = tel(engine).catGoldGranted;
      const prngKey = `${strategy}|${seed}|${wave}`;
      const prngNow = engine.prng.seed;
      if (arm === 'R0' && r0Prng) r0Prng.set(prngKey, prngNow);
      const diverged = arm === 'R0' ? false : r0Prng ? r0Prng.get(prngKey) !== prngNow : false;

      const log: ActionLog = { refreshCount: 0, freeRefreshUsed: 0, buildSpent: 0, buildRefund: 0, ops: [] };
      if (flags.manage) shopPhaseR2(engine, strategy, log);
      else shopPhaseR0(engine, strategy, log);

      const combat = runWave(engine, flags.skills);
      const starve = serverStarve(engine);
      const rec: WaveTelemetryRecord = {
        wave,
        startGold,
        endGold: engine.gold,
        startHp,
        endHp: engine.signboardHp,
        buildSpent: log.buildSpent,
        buildRefund: log.buildRefund,
        refreshCount: log.refreshCount,
        freeRefreshUsed: log.freeRefreshUsed,
        zombieAndBonusIncome: engine.stats.totalGoldEarned - goldEarnedBefore,
        catGold: catGoldSum(engine) || tel(engine).catGoldGranted - catGrantedBefore,
        tipTileGold: tel(engine).tipWaveGold,
        connectedLines: connectedLines(engine),
        starCounts: starCounts(engine),
        totalNoDishSec: starve.noDish,
        totalNoEnemySec: starve.noEnemy,
        wokCasts: combat.wokCasts,
        rainCasts: combat.rainCasts,
        recipesPicked: [],
        discoveredEvolutions: engine.discoveredEvolutions.slice(),
        bossRemainingSatiety: bossRemaining(engine),
        bossBiteDamage: combat.bossBiteDamage,
        minionBiteDamage: combat.minionBiteDamage,
        unknownBiteDamage: combat.unknownBiteDamage,
        eventTruncationFrames: combat.eventTruncationFrames,
        prngDivergedFromR0: diverged,
        outcome: combat.outcome,
        waveSimSec: combat.frames * FIXED_DT,
        actionSummary: `W${wave} ${log.ops.join(' | ') || '(no shop ops)'} :: wok=${combat.wokCasts} rain=${combat.rainCasts} refresh=${log.refreshCount}`,
      };
      waves.push(rec);

      if (combat.outcome === 'timeout') {
        failWave = wave;
        outcome = 'timeout';
        break;
      }
      if (combat.outcome === 'defeat' || engine.phase === 'defeat') {
        failWave = wave;
        outcome = 'defeat';
        break;
      }
    }
    if (outcome === 'error' && engine.phase === 'victory') outcome = 'victory';
    if (outcome === 'error' && engine.phase === 'defeat') {
      outcome = 'defeat';
      failWave = engine.wave;
    }
    if (outcome === 'error' && !errorMessage) errorMessage = `guard exhausted phase=${engine.phase} wave=${engine.wave}`;
  } catch (err) {
    outcome = 'error';
    errorMessage = err instanceof Error ? err.message : String(err);
  }

  return {
    arm,
    seed,
    strategy,
    outcome,
    wave: engine.wave,
    failWave,
    reached,
    gold: engine.gold,
    hp: engine.signboardHp,
    fedCount: engine.stats.fedCount,
    recipes: engine.recipes.slice(),
    discoveredEvolutions: engine.discoveredEvolutions.slice(),
    totalBossBite: waves.reduce((s, w) => s + w.bossBiteDamage, 0),
    totalMinionBite: waves.reduce((s, w) => s + w.minionBiteDamage, 0),
    totalUnknownBite: waves.reduce((s, w) => s + w.unknownBiteDamage, 0),
    totalTruncationFrames: waves.reduce((s, w) => s + w.eventTruncationFrames, 0),
    errorMessage,
    waves,
    elapsedMs: Date.now() - t0,
  };
}

function parseArgs(argv: string[]): { arms: C0Arm[]; repeatCheck: C0Arm | null; outDir: string } {
  let arms = ALL_ARMS.slice();
  let repeatCheck: C0Arm | null = null;
  let outDir = 'docs/reports';
  for (const raw of argv) {
    if (raw.startsWith('--arms=')) {
      arms = raw
        .slice('--arms='.length)
        .split(',')
        .map((s) => s.trim())
        .filter((s): s is C0Arm => ALL_ARMS.includes(s as C0Arm));
    } else if (raw.startsWith('--repeat-check=')) {
      const v = raw.slice('--repeat-check='.length).trim();
      if (ALL_ARMS.includes(v as C0Arm)) repeatCheck = v as C0Arm;
    } else if (raw.startsWith('--out-dir=')) {
      outDir = raw.slice('--out-dir='.length);
    }
  }
  return { arms, repeatCheck, outDir };
}

function stripRuntime(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripRuntime);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'elapsedMs' || k === 'durationMs' || k === 'wallMs') continue;
      out[k] = stripRuntime(v);
    }
    return out;
  }
  return value;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(stripRuntime(value));
}

function hashOf(value: unknown): string {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function reachedCount(rows: GameResult[], mark: 5 | 10 | 20 | 30): number {
  return rows.filter((r) => r.reached[mark] || r.outcome === 'victory' || (r.failWave !== null && r.failWave > mark) || r.wave > mark).length;
}

function summarizeArm(rows: GameResult[]) {
  const by: Record<string, unknown> = {};
  for (const strategy of STRATEGIES) {
    const subset = rows.filter((r) => r.strategy === strategy);
    by[strategy] = {
      n: subset.length,
      victory: subset.filter((r) => r.outcome === 'victory').length,
      defeat: subset.filter((r) => r.outcome === 'defeat').length,
      timeout: subset.filter((r) => r.outcome === 'timeout').length,
      error: subset.filter((r) => r.outcome === 'error').length,
      W5: `${reachedCount(subset, 5)}/${subset.length}`,
      W10: `${reachedCount(subset, 10)}/${subset.length}`,
      W20: `${reachedCount(subset, 20)}/${subset.length}`,
      W30: `${reachedCount(subset, 30)}/${subset.length}`,
      failWaves: subset.map((r) => r.failWave),
      gold: subset.map((r) => r.gold),
    };
  }
  return {
    n: rows.length,
    victory: rows.filter((r) => r.outcome === 'victory').length,
    defeat: rows.filter((r) => r.outcome === 'defeat').length,
    timeout: rows.filter((r) => r.outcome === 'timeout').length,
    error: rows.filter((r) => r.outcome === 'error').length,
    byStrategy: by,
    unknownBite: rows.reduce((s, r) => s + r.totalUnknownBite, 0),
    truncationFrames: rows.reduce((s, r) => s + r.totalTruncationFrames, 0),
    bossBite: rows.reduce((s, r) => s + r.totalBossBite, 0),
    minionBite: rows.reduce((s, r) => s + r.totalMinionBite, 0),
  };
}

function firstThreeFailWaves(rows: GameResult[]): number[] {
  const waves = [
    ...new Set(
      rows
        .filter((r) => (r.outcome === 'defeat' || r.outcome === 'timeout') && r.failWave !== null)
        .map((r) => r.failWave as number),
    ),
  ].sort((a, b) => a - b);
  return waves.slice(0, 3);
}

function isW30Game(g: GameResult): boolean {
  return g.outcome === 'victory' || g.reached[30] || g.wave >= 30 || g.failWave === 30;
}

function markActionSummaries(rows: GameResult[]): { first3FailWaves: number[]; keptGames: number } {
  const first3 = firstThreeFailWaves(rows);
  const keep = new Set<string>();
  for (const g of rows) {
    const failedOnBatch =
      (g.outcome === 'defeat' || g.outcome === 'timeout') && g.failWave !== null && first3.includes(g.failWave);
    if (failedOnBatch || isW30Game(g)) keep.add(`${g.strategy}|${g.seed}`);
  }
  for (const g of rows) {
    const keepGame = keep.has(`${g.strategy}|${g.seed}`);
    for (const w of g.waves) {
      if (!keepGame) delete w.actionSummary;
    }
  }
  return { first3FailWaves: first3, keptGames: keep.size };
}

function r0DiffTable(r0: GameResult[]): Array<Record<string, unknown>> {
  return HISTORICAL_R0.map((h) => {
    const cur = r0.find((r) => r.seed === h.seed && r.strategy === h.strategy);
    if (!cur) {
      return { seed: h.seed, strategy: h.strategy, missing: true };
    }
    const same =
      cur.wave === h.wave &&
      cur.failWave === h.failWave &&
      cur.outcome === h.outcome &&
      cur.gold === h.gold &&
      Math.abs(cur.hp - h.hp) < 1e-9 &&
      cur.fedCount === h.fedCount;
    return {
      seed: h.seed,
      strategy: h.strategy,
      histWave: h.wave,
      r0Wave: cur.wave,
      histFailWave: h.failWave,
      r0FailWave: cur.failWave,
      histOutcome: h.outcome,
      r0Outcome: cur.outcome,
      histGold: h.gold,
      r0Gold: cur.gold,
      histHp: h.hp,
      r0Hp: cur.hp,
      histFed: h.fedCount,
      r0Fed: cur.fedCount,
      identical: same,
    };
  });
}

function branchAdvice(r4: GameResult[], r0: GameResult[]): { branch: 'A' | 'B' | 'C' | 'mixed'; text: string } {
  const r4Wins = r4.filter((r) => r.outcome === 'victory').length;
  const r0Wins = r0.filter((r) => r.outcome === 'victory').length;
  const seedsWithWin = new Set(r4.filter((r) => r.outcome === 'victory').map((r) => r.seed)).size;
  const failWaves = r4.filter((r) => r.outcome !== 'victory').map((r) => r.failWave ?? r.wave);
  const uniqueFails = new Set(failWaves);
  const byStrategySpread = STRATEGIES.map((s) => {
    const waves = r4.filter((r) => r.strategy === s).map((r) => (r.outcome === 'victory' ? 31 : r.failWave ?? r.wave));
    return Math.max(...waves) - Math.min(...waves);
  });
  const maxSpread = Math.max(...byStrategySpread, 0);

  if (seedsWithWin >= 2 && r4Wins > r0Wins) {
    return {
      branch: 'A',
      text: 'R4 在多个种子自然通关且优于 R0。建议优先推进 C1 本局料理册与升星/供餐/集火/深度布线的可读性引导，暂缓改数值。',
    };
  }
  if (failWaves.length >= 16 && uniqueFails.size <= 2) {
    return {
      branch: 'B',
      text: 'R4 仍普遍折在相近波次。建议先拆 Boss 啃咬 vs 小怪啃咬、Boss 剩余需求与无菜时间，再只提 1 个可回退单变量试验交主人拍板。',
    };
  }
  if (maxSpread >= 10) {
    return {
      branch: 'C',
      text: 'R4 跨种子分化明显。建议优先分析商店保底、锁卡提示与临时补线，而不是先改战斗数值。',
    };
  }
  if (r4Wins > r0Wins && r4Wins >= 1) {
    return {
      branch: 'A',
      text: 'R4 相对 R0 有改善但未达到“多个种子通关”的分支 A 门槛。仍建议先做可读性/料理册，同时保留单变量试验作为后备。',
    };
  }
  return {
    branch: 'mixed',
    text: '信号不足以单独落入 A/B/C。请结合配对表、败波分布与啃咬拆解再判定，且不得把 5 种子脚本通关率写成硬性 CI 门槛。',
  };
}

function mdEscape(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function buildReport(payload: {
  r0: GameResult[];
  arms: Record<string, GameResult[]>;
  diff: Array<Record<string, unknown>>;
  summaries: Record<string, ReturnType<typeof summarizeArm>>;
  repeat: { enabled: boolean; ok: boolean | null; hash1: string | null; hash2: string | null };
  branch: { branch: string; text: string };
}): string {
  const identical = payload.diff.filter((d) => d.identical === true).length;
  const lines: string[] = [];
  lines.push('# 《僵尸干饭屋》v2.4 C0 终局配对实验报告');
  lines.push('');
  lines.push('- 日期：2026-12-27');
  lines.push('- 范围：仅 C0，未实施 C1，未改 `src/` / `public/` / 数值 / 商店掉率');
  lines.push('- 入口：`scripts/c0-economy-experiment.ts`');
  lines.push('- 机器结果：`docs/reports/c0-v24-paired-results.json`');
  lines.push('');
  lines.push('## 1. 只读核对');
  lines.push('');
  lines.push('- `src/core/combat.ts` 中 `steel_awning` 啃咬为 `dmg *= 0.75`，**无取整**。');
  lines.push('- 归因采用同款倍率，并以 `damage >= (hasSteelAwning ? 8.5 : 11)` 二分 Boss / 小怪。');
  lines.push('- `tipWaveGold` / `spawnQueue` / `waveClearing` / `catGoldGranted` 在当前 `Engine` 上为公开字段；脚本仍通过局部只读窄类型断言读取，未写入。');
  lines.push('');
  lines.push('## 2. R0 20 局 vs 历史 20 局');
  lines.push('');
  lines.push(`逐局完全一致：${identical}/20。未完成复现前不得声称当前版本 20 局也是 0 胜；下表为本次实测。`);
  lines.push('');
  lines.push('| 策略 | 种子 | 历史波/败波/结局/金/耐久/喂饱 | R0 波/败波/结局/金/耐久/喂饱 | 一致 |');
  lines.push('| --- | ---: | --- | --- | :---: |');
  for (const d of payload.diff) {
    lines.push(
      `| ${d.strategy} | ${d.seed} | W${d.histWave} / ${d.histFailWave} / ${d.histOutcome} / ${d.histGold} / ${d.histHp} / ${d.histFed} | W${d.r0Wave} / ${d.r0FailWave} / ${d.r0Outcome} / ${d.r0Gold} / ${mdEscape(Number(d.r0Hp))} / ${d.r0Fed} | ${d.identical ? '是' : '否'} |`,
    );
  }
  lines.push('');
  if (identical < 20) {
    lines.push('差异说明：当前仓库相对 v2.3 B 批历史脚本运行环境，可能包含主会话已修复的引导/试菜等逻辑差。R0 仍 100% 复刻旧 `economy-regression.ts` 的人造缺陷；差异以本表为准，不把历史 0 胜直接外推为当前结论。');
    lines.push('');
  } else {
    lines.push('R0 与历史 20 局在到达波次、败波、结局、余金、余耐久、喂饱数上全部一致。据此，**本次当前仓库 R0 复现结果为 20 局 0 胜**；该结论仅适用于复刻旧缺陷脚本，不代表正常会玩玩家。');
    lines.push('');
  }
  lines.push('历史 6 项人造缺陷在 R0 中全部保留：禁升星、只占第 3 行、错漏放置、零技能/VIP、零锁卡售卖、秘方固定第 0 张。');
  lines.push('');
  lines.push('## 3. R0–R4 配对统计');
  lines.push('');
  lines.push('每策略仅 5 个固定种子，下表是脚本启发式结果，**不是**真人胜率，也**不得**写成硬性 CI 通关门槛。后续商店卡会因刷新/购买/升星改变 `prng` 节奏，故逐波记录了 `prngDivergedFromR0` 与 `refreshCount`，不宣称与 R0 商店完全相同。');
  lines.push('');
  lines.push('| 组 | 胜 | 败 | 超时 | 错误 | Boss啃咬 | 小怪啃咬 | 未知啃咬 | 截断帧 |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const arm of ALL_ARMS) {
    const s = payload.summaries[arm];
    if (!s) continue;
    lines.push(`| ${arm} | ${s.victory} | ${s.defeat} | ${s.timeout} | ${s.error} | ${mdEscape(s.bossBite)} | ${mdEscape(s.minionBite)} | ${mdEscape(s.unknownBite)} | ${s.truncationFrames} |`);
  }
  lines.push('');
  for (const arm of ALL_ARMS) {
    const rows = payload.arms[arm];
    if (!rows) continue;
    lines.push(`### ${arm}`);
    lines.push('');
    lines.push('| 策略 | 胜 | W5 | W10 | W20 | W30 | 败波 |');
    lines.push('| --- | ---: | --- | --- | --- | --- | --- |');
    for (const strategy of STRATEGIES) {
      const subset = rows.filter((r) => r.strategy === strategy);
      const s = payload.summaries[arm]!.byStrategy[strategy] as { victory: number; W5: string; W10: string; W20: string; W30: string; failWaves: Array<number | null> };
      lines.push(`| ${strategy} | ${s.victory}/${subset.length} | ${s.W5} | ${s.W10} | ${s.W20} | ${s.W30} | ${s.failWaves.map((w) => w ?? '-').join(',')} |`);
    }
    lines.push('');
  }
  lines.push('## 4. 前三批失败波与 W30 可重放摘要');
  lines.push('');
  lines.push('口径：每组取失败/超时局里按 failWave 升序的前 3 个不同败波值，这 3 批上的全部对局保留摘要；另外所有到达或败于 W30 的战局（含胜利）也保留摘要。');
  lines.push('');
  for (const arm of ALL_ARMS) {
    const rows = payload.arms[arm];
    if (!rows) continue;
    const first3 = firstThreeFailWaves(rows);
    const kept = rows.filter((g) => g.waves.some((w) => w.actionSummary));
    lines.push(`### ${arm}`);
    lines.push('');
    lines.push(`- 前 3 批败波：${first3.length ? first3.map((w) => `W${w}`).join('、') : '无失败局'}`);
    lines.push(`- 保留摘要局数：${kept.length}/${rows.length}`);
    lines.push('');
    for (const g of kept) {
      lines.push(`- ${g.strategy} seed=${g.seed} outcome=${g.outcome} failWave=${g.failWave ?? '-'} gold=${g.gold} hp=${mdEscape(g.hp)}`);
      for (const w of g.waves) {
        if (!w.actionSummary) continue;
        lines.push(`  - ${w.actionSummary}`);
      }
    }
    lines.push('');
  }
  lines.push('## 5. 啃咬归因与埋点缺口');
  lines.push('');
  const unk = ALL_ARMS.reduce((s, arm) => s + (payload.summaries[arm]?.unknownBite ?? 0), 0);
  const trunc = ALL_ARMS.reduce((s, arm) => s + (payload.summaries[arm]?.truncationFrames ?? 0), 0);
  lines.push(`- 全实验 ` + '`unknownBiteDamage`' + ` 合计 ${mdEscape(unk)}，截断帧合计 ${trunc}。残差均显式入账，未静默丢弃。`);
  lines.push('- 已知生产埋点缺口（C0 只观测不改）：');
  lines.push('  1. `counter_bite` 事件缺少 `zombieId` / `isBoss`，只能靠伤害二分与 `biteTimer` 兜底。');
  lines.push('  2. `EngineSnapshot` 未暴露 `tipWaveGold` / `spawnQueue`。');
  lines.push('  3. `tickZombies` 中同帧被 DOT 吃饱的贴台僵尸仍可能多咬一次，属既有行为。');
  lines.push('- 败波不读 `lastReceipt`，改从 `engine.facilities` 汇总无菜/无目标时间，并从存活 Boss 或 `spawnQueue` 读取剩余需求。');
  lines.push('');
  lines.push('## 6. R4 一致性复跑');
  lines.push('');
  if (!payload.repeat.enabled) {
    lines.push('本次未启用 `--repeat-check=R4`。');
  } else {
    lines.push(`- repeatConsistencyOk: **${payload.repeat.ok ? 'true' : 'false'}**`);
    lines.push(`- hash1: \`${payload.repeat.hash1}\``);
    lines.push(`- hash2: \`${payload.repeat.hash2}\``);
    lines.push('- 对比时已排除运行耗时字段，其余序列化结果须 100% 一致。');
  }
  lines.push('');
  lines.push('## 7. 三分支判定建议（只建议，不改数值）');
  lines.push('');
  lines.push(`- 判定：**分支 ${payload.branch.branch}**`);
  lines.push(`- ${payload.branch.text}`);
  lines.push('');
  lines.push('| 分支 | 观测信号 | 下一步优先动作建议 |');
  lines.push('| --- | --- | --- |');
  lines.push('| A | R4 多种子自然通关且优于 R0 | 优先 C1 本局料理册与 UI 可读性，暂缓动数值 |');
  lines.push('| B | R4 仍普遍折在相同波次 | 先拆 Boss/小怪啃咬、剩余需求、无菜时间，再提 1 个可回退单变量试验 |');
  lines.push('| C | R4 跨种子大幅分化 | 优先商店保底 / 锁卡提示 / 临时补线 |');
  lines.push('');
  lines.push('## 8. 不确定性声明');
  lines.push('');
  lines.push('每策略仅 5 个固定种子，样本量不足以作为统计显著的真人胜率。报告严禁将脚本通关率写成硬性 CI 测试门槛。R1/R2/R3 为单因素脚本策略，不能直接等同真人操作分布。');
  lines.push('');
  lines.push('实现口径备忘（规格未给出逐步伪代码处，按可复现确定性落地）：`refreshReserve` 取规格已给出的 `reserveGold = 6`；R2 修复优先把断线设施改朝向北并补北向传送带；摆盘灯放主产线旁空格并朝向产线。');
  lines.push('');
  return lines.join('\n');
}

function runArm(arm: C0Arm, r0Prng: Map<string, number>): GameResult[] {
  const rows: GameResult[] = [];
  for (const strategy of STRATEGIES) {
    for (const seed of SEEDS) {
      const row = runOne(arm, seed, strategy, r0Prng);
      rows.push(row);
      console.log(JSON.stringify({ arm, seed, strategy, outcome: row.outcome, wave: row.wave, failWave: row.failWave, gold: row.gold, hp: row.hp, fed: row.fedCount }));
    }
  }
  markActionSummaries(rows);
  return rows;
}

function main(): void {
  const { arms, repeatCheck, outDir } = parseArgs(process.argv.slice(2));
  const absOut = resolve(ROOT, outDir);
  mkdirSync(absOut, { recursive: true });

  const r0Prng = new Map<string, number>();
  const needR0 = arms.includes('R0') || arms.some((a) => a !== 'R0');
  let r0Rows: GameResult[] = [];
  if (needR0) {
    console.log('RUN R0 baseline');
    r0Rows = runArm('R0', r0Prng);
  }

  const armRows: Record<string, GameResult[]> = {};
  if (arms.includes('R0')) armRows.R0 = r0Rows;
  for (const arm of arms) {
    if (arm === 'R0') continue;
    console.log(`RUN ${arm}`);
    armRows[arm] = runArm(arm, r0Prng);
  }

  const diff = r0Rows.length === 20 ? r0DiffTable(r0Rows) : [];
  if (diff.length) {
    console.log('R0 vs HISTORICAL');
    for (const d of diff) console.log(JSON.stringify(d));
  }

  let repeat = { enabled: false, ok: null as boolean | null, hash1: null as string | null, hash2: null as string | null, second: null as GameResult[] | null };
  if (repeatCheck === 'R4') {
    const first = armRows.R4 ?? runArm('R4', r0Prng);
    if (!armRows.R4) armRows.R4 = first;
    console.log('REPEAT R4');
    const second = runArm('R4', r0Prng);
    const hash1 = hashOf(first);
    const hash2 = hashOf(second);
    repeat = { enabled: true, ok: hash1 === hash2, hash1, hash2, second };
    console.log(JSON.stringify({ repeatConsistencyOk: repeat.ok, hash1, hash2 }));
  }

  const summaries: Record<string, ReturnType<typeof summarizeArm>> = {};
  const actionSummaryCoverage: Record<string, { first3FailWaves: number[]; keptGames: number; kept: Array<{ strategy: C0Strategy; seed: number; outcome: C0Outcome; failWave: number | null }> }> = {};
  for (const arm of ALL_ARMS) {
    if (!armRows[arm]) continue;
    summaries[arm] = summarizeArm(armRows[arm]!);
    const rows = armRows[arm]!;
    const kept = rows.filter((g) => g.waves.some((w) => w.actionSummary));
    actionSummaryCoverage[arm] = {
      first3FailWaves: firstThreeFailWaves(rows),
      keptGames: kept.length,
      kept: kept.map((g) => ({ strategy: g.strategy, seed: g.seed, outcome: g.outcome, failWave: g.failWave })),
    };
  }
  const branch = branchAdvice(armRows.R4 ?? [], r0Rows);

  const payload = {
    meta: {
      spec: 'docs/僵尸干饭屋_终局验证与料理指引_v2.4_01实施规格.md',
      seeds: SEEDS,
      strategies: STRATEGIES,
      arms,
      maxWaveFrames: MAX_WAVE_FRAMES,
      prewarmSec: PREWARM_SEC,
      steelAwningRounding: 'none; dmg *= 0.75',
      biteSplit: 'damage >= (hasSteelAwning ? 8.5 : 11)',
      actionSummaryRule: 'first 3 distinct failWave values among defeat/timeout games, plus every W30 game including victories',
    },
    actionSummaryCoverage,
    r0HistoricalDiff: diff,
    r0ReproducedExactly: diff.length === 20 && diff.every((d) => d.identical === true),
    arms: armRows,
    summaries,
    repeatConsistencyOk: repeat.ok,
    repeatHashes: { first: repeat.hash1, second: repeat.hash2 },
    branchAdvice: branch,
    telemetryGaps: [
      'counter_bite missing zombieId/isBoss',
      'EngineSnapshot does not expose tipWaveGold/spawnQueue',
      'tickZombies may bite on the same frame a DOT satiates a counter zombie',
    ],
  };

  const jsonPath = join(absOut, 'c0-v24-paired-results.json');
  const mdPath = join(absOut, 'c0-v24-paired-report.md');
  writeFileSync(jsonPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  writeFileSync(
    mdPath,
    buildReport({
      r0: r0Rows,
      arms: armRows,
      diff,
      summaries,
      repeat: { enabled: repeat.enabled, ok: repeat.ok, hash1: repeat.hash1, hash2: repeat.hash2 },
      branch,
    }),
    'utf8',
  );
  console.log(`WROTE ${jsonPath}`);
  console.log(`WROTE ${mdPath}`);
}

main();
