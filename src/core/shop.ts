import { BENCH_SLOTS, REFRESH_COST, SHOP_SLOTS, V23_FLAGS } from './constants';
import {
  analyzeKitchenFlow,
  autoOrientFacility,
  counterFull,
  findAt,
  firstEmptyCounter,
  firstEmptyKitchen,
  kitchenFull,
  pairPortals,
} from './grid';
import type { Prng } from './prng';
import type {
  ActionResult,
  Direction,
  EnginePhase,
  FacilityId,
  FacilityInstance,
  Quality,
  ShopSlot,
} from './types';
import { FACILITIES, refundValue, SHOP_POOL_IDS } from '../data/facilities';

export type ShopBuyDisabledReason =
  | 'NOT_BUILD_PHASE'
  | 'INVALID_SLOT'
  | 'SOLD'
  | 'INSUFFICIENT_GOLD'
  | 'STORAGE_FULL';

export interface ShopBuyPreview {
  canBuy: boolean;
  disabledReason?: ShopBuyDisabledReason;
  price: number;
  goldShortfall: number;
  owned1: number;
  owned2: number;
  owned3: number;
  willMergeToStar: 2 | 3 | null;
  needsDirectMerge: boolean;
}

export interface ShopWorld {
  wave: number;
  gold: number;
  shop: ShopSlot[];
  bench: Array<FacilityInstance | null>;
  facilities: FacilityInstance[];
  nextFacilityId: number;
  freeRefreshLeft: number;
  prng: Prng;
}

const QUALITY_BANDS: Array<{ maxWave: number; weights: Record<Quality, number> }> = [
  { maxWave: 4, weights: { white: 70, green: 25, blue: 5, purple: 0, gold: 0 } },
  { maxWave: 9, weights: { white: 45, green: 35, blue: 15, purple: 5, gold: 0 } },
  { maxWave: 14, weights: { white: 30, green: 32, blue: 24, purple: 12, gold: 2 } },
  { maxWave: 20, weights: { white: 18, green: 27, blue: 28, purple: 20, gold: 7 } },
  { maxWave: 30, weights: { white: 10, green: 20, blue: 28, purple: 27, gold: 15 } },
];

export function qualityWeights(wave: number): Record<Quality, number> {
  for (const band of QUALITY_BANDS) {
    if (wave <= band.maxWave) return band.weights;
  }
  return QUALITY_BANDS[QUALITY_BANDS.length - 1]!.weights;
}

function rollQuality(prng: Prng, wave: number): Quality {
  const w = qualityWeights(wave);
  const total = w.white + w.green + w.blue + w.purple + w.gold;
  let r = prng.next() * total;
  const order: Quality[] = ['white', 'green', 'blue', 'purple', 'gold'];
  for (const q of order) {
    r -= w[q];
    if (r <= 0) return q;
  }
  return 'white';
}

function idsOfQuality(quality: Quality): FacilityId[] {
  return SHOP_POOL_IDS.filter((id) => FACILITIES[id].quality === quality);
}

export function rollShopSlot(prng: Prng, wave: number, index: number, locked: boolean, prev?: ShopSlot): ShopSlot {
  if (locked && prev) return { ...prev, locked: true };
  let quality = rollQuality(prng, wave);
  let pool = idsOfQuality(quality);
  if (pool.length === 0) {
    quality = 'white';
    pool = idsOfQuality('white');
  }
  const facilityId = prng.pick(pool);
  return {
    index,
    facilityId,
    quality: FACILITIES[facilityId].quality,
    price: FACILITIES[facilityId].price,
    locked: false,
    sold: false,
  };
}

export function refreshShop(world: ShopWorld, paid: boolean): ActionResult {
  if (paid) {
    if (world.freeRefreshLeft > 0) {
      world.freeRefreshLeft -= 1;
    } else if (world.gold < REFRESH_COST) {
      return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    } else {
      world.gold -= REFRESH_COST;
    }
  }
  world.shop = world.shop.map((slot, i) => rollShopSlot(world.prng, world.wave, i, slot.locked, slot));
  return { ok: true };
}

export function makeFacility(
  world: ShopWorld,
  facilityId: FacilityId,
  star: 1 | 2 | 3,
  col: number,
  row: number,
  dir: Direction = 'N',
): FacilityInstance {
  const def = FACILITIES[facilityId];
  const inst: FacilityInstance = {
    id: world.nextFacilityId,
    facilityId,
    category: def.category,
    star,
    col,
    row,
    dir,
    cookTimer: 0,
    outputBuffer: null,
    heldDish: null,
    rrDirIndex: 0,
    rrOutIndex: 0,
    splitCounter: 0,
    catDishCounter: 0,
    catWaveGoldEarned: 0,
    magazine: [],
    throwCounter: 0,
    aimTargetZombieId: null,
    waveSatietyDealt: 0,
    waveServedCount: 0,
    waveNoEnemySec: 0,
    waveNoDishSec: 0,
  };
  world.nextFacilityId += 1;
  if (facilityId === 'portal') {
    const ins = world.facilities.filter((f) => f.portalRole === 'in').length
      + world.bench.filter((f) => f?.portalRole === 'in').length;
    const outs = world.facilities.filter((f) => f.portalRole === 'out').length
      + world.bench.filter((f) => f?.portalRole === 'out').length;
    inst.portalRole = ins <= outs ? 'in' : 'out';
    inst.portalPairIndex = -1;
  }
  return inst;
}

function allOwned(world: ShopWorld): FacilityInstance[] {
  return [...world.facilities, ...world.bench.filter((b): b is FacilityInstance => b !== null)];
}

export interface ShopBuyWorld {
  gold: number;
  shop: ReadonlyArray<Readonly<ShopSlot>>;
  bench: ReadonlyArray<Readonly<FacilityInstance> | null>;
  facilities: ReadonlyArray<Readonly<FacilityInstance>>;
}

export function countOwned(
  world: Pick<ShopBuyWorld, 'bench' | 'facilities'>,
  facilityId: FacilityId,
  star: 1 | 2 | 3,
): number {
  let n = 0;
  for (const f of world.facilities) if (f.facilityId === facilityId && f.star === star) n += 1;
  for (const b of world.bench) if (b && b.facilityId === facilityId && b.star === star) n += 1;
  return n;
}

function benchEmptyIndex(world: ShopWorld): number {
  return world.bench.findIndex((b) => b === null);
}

function pickMergeKeep(
  world: ShopWorld,
  facilityId: FacilityId,
  star: 1 | 2 | 3,
  preferKeepId?: number,
): FacilityInstance | null {
  if (preferKeepId !== undefined) {
    const preferred =
      world.facilities.find((f) => f.id === preferKeepId && f.facilityId === facilityId && f.star === star) ??
      world.bench.find((b) => b && b.id === preferKeepId && b.facilityId === facilityId && b.star === star);
    if (preferred) return preferred;
  }
  const flow = analyzeKitchenFlow(world.facilities);
  const grid = world.facilities.filter((f) => f.facilityId === facilityId && f.star === star);
  const connected = grid
    .filter((f) => flow[`${f.col},${f.row}`] === 'connected' || flow[`${f.col},${f.row}`] === 'cycle')
    .sort((a, b) => a.row - b.row || a.col - b.col);
  if (connected[0]) return connected[0];
  const otherGrid = grid.slice().sort((a, b) => a.row - b.row || a.col - b.col);
  if (otherGrid[0]) return otherGrid[0];
  const bench = world.bench.find((b) => b && b.facilityId === facilityId && b.star === star);
  return bench ?? null;
}

export function tryMerge(
  world: ShopWorld,
  facilityId: FacilityId,
  star: 1 | 2 | 3,
  preferKeepId?: number,
): 2 | 3 | null {
  if (star >= 3) return null;
  if (countOwned(world, facilityId, star) < 3) return null;
  const keep = pickMergeKeep(world, facilityId, star, preferKeepId);
  if (!keep) return null;
  const victims = allOwned(world).filter((f) => f.facilityId === facilityId && f.star === star && f.id !== keep.id);
  const removeIds = new Set(victims.slice(0, 2).map((v) => v.id));
  world.facilities = world.facilities.filter((f) => !removeIds.has(f.id));
  world.bench = world.bench.map((b) => (b && removeIds.has(b.id) ? null : b));
  keep.star = (star + 1) as 2 | 3;
  pairPortals(world.facilities);
  const next = keep.star;
  if (next < 3) tryMerge(world, facilityId, next, preferKeepId);
  return next;
}

export function canDirectMerge(world: ShopWorld, facilityId: FacilityId): boolean {
  if (facilityId === 'belt_normal') return false;
  return countOwned(world, facilityId, 1) >= 2;
}

function emptyBuyPreview(reason: ShopBuyDisabledReason): ShopBuyPreview {
  return {
    canBuy: false,
    disabledReason: reason,
    price: 0,
    goldShortfall: 0,
    owned1: 0,
    owned2: 0,
    owned3: 0,
    willMergeToStar: null,
    needsDirectMerge: false,
  };
}

function ownedCounts(
  world: Pick<ShopBuyWorld, 'bench' | 'facilities'>,
  facilityId: FacilityId,
): { owned1: number; owned2: number; owned3: number } {
  return {
    owned1: countOwned(world, facilityId, 1),
    owned2: countOwned(world, facilityId, 2),
    owned3: countOwned(world, facilityId, 3),
  };
}

function mergeTargetStar(facilityId: FacilityId, owned1: number, owned2: number): 2 | 3 | null {
  if (facilityId === 'belt_normal' || owned1 < 2) return null;
  return owned2 >= 2 ? 3 : 2;
}

function kitchenEmptyCount(facilities: ReadonlyArray<Readonly<FacilityInstance>>): number {
  let n = 0;
  for (let row = 1; row <= 5; row += 1) {
    for (let col = 0; col <= 6; col += 1) {
      if (!facilities.some((f) => f.col === col && f.row === row)) n += 1;
    }
  }
  return n;
}

function benchEmptyCount(bench: ReadonlyArray<unknown>): number {
  return bench.filter((b) => b === null).length;
}

function shopHasSpace(world: ShopBuyWorld, facilityId: FacilityId): boolean {
  if (facilityId === 'portal') {
    return kitchenEmptyCount(world.facilities) + benchEmptyCount(world.bench) >= 2;
  }
  const placeFree =
    FACILITIES[facilityId].category === 'server' ? !counterFull(world.facilities) : !kitchenFull(world.facilities);
  if (facilityId === 'belt_normal') return placeFree;
  const benchFree = world.bench.some((b) => b === null);
  return placeFree || benchFree;
}

function firstAdjacentEmptyKitchen(
  facilities: readonly FacilityInstance[],
  col: number,
  row: number,
): { col: number; row: number } | null {
  const deltas = [
    { col: col, row: row - 1 },
    { col: col + 1, row },
    { col: col, row: row + 1 },
    { col: col - 1, row },
  ];
  for (const cell of deltas) {
    if (cell.col < 0 || cell.col > 6 || cell.row < 1 || cell.row > 5) continue;
    if (!findAt(facilities, cell.col, cell.row)) return cell;
  }
  return null;
}

function placePortalOut(world: ShopWorld, out: FacilityInstance, preferCol: number, preferRow: number): boolean {
  const adj = firstAdjacentEmptyKitchen(world.facilities, preferCol, preferRow);
  if (adj) {
    out.col = adj.col;
    out.row = adj.row;
    world.facilities.push(out);
    return true;
  }
  const empty = firstEmptyKitchen(world.facilities);
  if (empty) {
    out.col = empty.col;
    out.row = empty.row;
    world.facilities.push(out);
    return true;
  }
  const bi = benchEmptyIndex(world);
  if (bi >= 0) {
    out.col = -1;
    out.row = -1;
    world.bench[bi] = out;
    return true;
  }
  return false;
}

function grantPortalPair(
  world: ShopWorld,
  inCol: number,
  inRow: number,
  inDir: Direction = 'N',
): FacilityInstance | null {
  const inn = makeFacility(world, 'portal', 1, inCol, inRow, inDir);
  inn.portalRole = 'in';
  const out = makeFacility(world, 'portal', 1, -1, -1, 'N');
  out.portalRole = 'out';
  if (inCol >= 0 && inRow >= 1) world.facilities.push(inn);
  else if (!placeNew(world, inn)) return null;
  if (!placePortalOut(world, out, inn.col, inn.row)) return null;
  pairPortals(world.facilities);
  return inn;
}

export function previewShopBuy(
  world: ShopBuyWorld,
  index: number,
  phase: EnginePhase = 'build',
): ShopBuyPreview {
  const slot = index >= 0 && index < world.shop.length ? world.shop[index] : undefined;
  if (phase !== 'build') {
    if (!slot) return emptyBuyPreview('NOT_BUILD_PHASE');
    const owned = ownedCounts(world, slot.facilityId);
    return {
      canBuy: false,
      disabledReason: 'NOT_BUILD_PHASE',
      price: slot.price,
      goldShortfall: 0,
      owned1: owned.owned1,
      owned2: owned.owned2,
      owned3: owned.owned3,
      willMergeToStar: mergeTargetStar(slot.facilityId, owned.owned1, owned.owned2),
      needsDirectMerge: false,
    };
  }
  if (!slot) return emptyBuyPreview('INVALID_SLOT');

  const owned = ownedCounts(world, slot.facilityId);
  const willMergeToStar = mergeTargetStar(slot.facilityId, owned.owned1, owned.owned2);
  const base = {
    price: slot.price,
    goldShortfall: 0,
    owned1: owned.owned1,
    owned2: owned.owned2,
    owned3: owned.owned3,
    willMergeToStar,
    needsDirectMerge: false,
  };

  if (slot.sold) {
    return { ...base, canBuy: false, disabledReason: 'SOLD' };
  }
  if (world.gold < slot.price) {
    return {
      ...base,
      canBuy: false,
      disabledReason: 'INSUFFICIENT_GOLD',
      goldShortfall: slot.price - world.gold,
    };
  }

  const hasSpace = shopHasSpace(world, slot.facilityId);
  if (!hasSpace && willMergeToStar === null) {
    return { ...base, canBuy: false, disabledReason: 'STORAGE_FULL' };
  }
  if (!hasSpace && willMergeToStar !== null) {
    return { ...base, canBuy: true, needsDirectMerge: true };
  }
  return { ...base, canBuy: true, needsDirectMerge: false };
}

function placeNew(world: ShopWorld, inst: FacilityInstance): boolean {
  if (inst.category === 'server') {
    const cell = firstEmptyCounter(world.facilities);
    if (cell) {
      inst.col = cell.col;
      inst.row = 0;
      world.facilities.push(inst);
      return true;
    }
  } else {
    const cell = firstEmptyKitchen(world.facilities);
    if (cell) {
      inst.col = cell.col;
      inst.row = cell.row;
      world.facilities.push(inst);
      pairPortals(world.facilities);
      return true;
    }
  }
  const bi = benchEmptyIndex(world);
  if (bi >= 0) {
    inst.col = -1;
    inst.row = -1;
    world.bench[bi] = inst;
    return true;
  }
  return false;
}

function zoneOk(facilityId: FacilityId, col: number, row: number): boolean {
  if (col < 0 || col > 6) return false;
  if (FACILITIES[facilityId].category === 'server') return row === 0;
  return row >= 1 && row <= 5;
}

function isAisleOverlay(facilityId: FacilityId): boolean {
  return FACILITIES[facilityId].aisle && facilityId !== 'belt_normal';
}

export function buyShopSlot(world: ShopWorld, index: number, phase: EnginePhase = 'build'): ActionResult {
  const preview = previewShopBuy(world, index, phase);
  if (!preview.canBuy) {
    const reason = preview.disabledReason;
    if (reason === 'SOLD' || reason === 'INVALID_SLOT' || reason === undefined) {
      return { ok: false, reason: 'INVALID_SLOT' };
    }
    return { ok: false, reason };
  }
  const slot = world.shop[index];
  if (!slot) return { ok: false, reason: 'INVALID_SLOT' };
  world.gold -= slot.price;
  slot.sold = true;
  if (slot.facilityId === 'portal') {
    const inn = grantPortalPair(world, -1, -1);
    if (!inn) return { ok: false, reason: 'STORAGE_FULL' };
    const merged = tryMerge(world, 'portal', 1, inn.id);
    return merged ? { ok: true, mergedToStar: merged } : { ok: true };
  }
  const inst = makeFacility(world, slot.facilityId, 1, -1, -1);
  if (preview.needsDirectMerge) {
    const empty = world.bench.findIndex((b) => b === null);
    if (empty >= 0) world.bench[empty] = inst;
    else world.bench[0] = inst;
    const merged = tryMerge(world, slot.facilityId, 1);
    return merged ? { ok: true, mergedToStar: merged } : { ok: true };
  }
  placeNew(world, inst);
  const merged = tryMerge(world, slot.facilityId, 1);
  return merged ? { ok: true, mergedToStar: merged } : { ok: true };
}

export function buyShopSlotToCell(
  world: ShopWorld,
  slotIndex: number,
  col: number,
  row: number,
  phase: EnginePhase = 'build',
): ActionResult {
  if (phase !== 'build') return { ok: false, reason: 'NOT_BUILD_PHASE' };
  const slot = slotIndex >= 0 && slotIndex < world.shop.length ? world.shop[slotIndex] : undefined;
  if (!slot || slot.sold) return { ok: false, reason: 'INVALID_SLOT' };
  if (!zoneOk(slot.facilityId, col, row)) return { ok: false, reason: 'INVALID_SLOT' };

  const occupant = findAt(world.facilities, col, row);
  const overlay = Boolean(occupant && occupant.facilityId === 'belt_normal' && isAisleOverlay(slot.facilityId));
  const netCost = overlay ? Math.max(0, slot.price - 2) : slot.price;

  if (slot.facilityId === 'portal') {
    const free = kitchenEmptyCount(world.facilities) + benchEmptyCount(world.bench) + (overlay ? 1 : 0);
    if (free < 2) return { ok: false, reason: 'STORAGE_FULL' };
    if (!occupant) {
      if (world.gold < slot.price) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
      world.gold -= slot.price;
      slot.sold = true;
      const inn = grantPortalPair(world, col, row);
      if (!inn) return { ok: false, reason: 'STORAGE_FULL' };
      autoOrientFacility(world.facilities, inn);
      const merged = tryMerge(world, 'portal', 1, inn.id);
      return merged ? { ok: true, mergedToStar: merged } : { ok: true };
    }
    if (overlay && occupant) {
      if (world.gold < netCost) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
      world.gold -= netCost;
      slot.sold = true;
      const inherited = occupant.dir;
      world.facilities = world.facilities.filter((f) => f.id !== occupant.id);
      const inn = grantPortalPair(world, col, row, inherited);
      if (!inn) return { ok: false, reason: 'STORAGE_FULL' };
      const merged = tryMerge(world, 'portal', 1, inn.id);
      return merged ? { ok: true, mergedToStar: merged } : { ok: true };
    }
    return { ok: false, reason: 'INVALID_SLOT' };
  }

  if (!occupant) {
    if (world.gold < slot.price) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    world.gold -= slot.price;
    slot.sold = true;
    const inst = makeFacility(world, slot.facilityId, 1, col, row);
    world.facilities.push(inst);
    autoOrientFacility(world.facilities, inst);
    pairPortals(world.facilities);
    const merged = tryMerge(world, slot.facilityId, 1, inst.id);
    return merged ? { ok: true, mergedToStar: merged } : { ok: true };
  }

  if (overlay && occupant) {
    if (world.gold < netCost) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    world.gold -= netCost;
    slot.sold = true;
    const inherited = occupant.dir;
    world.facilities = world.facilities.filter((f) => f.id !== occupant.id);
    const inst = makeFacility(world, slot.facilityId, 1, col, row, inherited);
    world.facilities.push(inst);
    pairPortals(world.facilities);
    const merged = tryMerge(world, slot.facilityId, 1, inst.id);
    return merged ? { ok: true, mergedToStar: merged } : { ok: true };
  }

  if (canDirectMerge(world, slot.facilityId)) {
    if (world.gold < slot.price) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
    world.gold -= slot.price;
    slot.sold = true;
    const inst = makeFacility(world, slot.facilityId, 1, -1, -1);
    const empty = world.bench.findIndex((b) => b === null);
    if (empty >= 0) world.bench[empty] = inst;
    else world.bench[0] = inst;
    const merged = tryMerge(world, slot.facilityId, 1, inst.id);
    return merged ? { ok: true, mergedToStar: merged } : { ok: true };
  }

  return { ok: false, reason: 'INVALID_SLOT' };
}

export function buyBelt(world: ShopWorld): ActionResult {
  if (world.gold < 2) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
  if (kitchenFull(world.facilities) && benchEmptyIndex(world) < 0) {
    return { ok: false, reason: 'GRID_FULL' };
  }
  if (kitchenFull(world.facilities)) return { ok: false, reason: 'GRID_FULL' };
  world.gold -= 2;
  const inst = makeFacility(world, 'belt_normal', 1, -1, -1);
  placeNew(world, inst);
  return { ok: true };
}

export function toggleLock(world: ShopWorld, index: number): ActionResult {
  const slot = world.shop[index];
  if (!slot) return { ok: false, reason: 'INVALID_SLOT' };
  slot.locked = !slot.locked;
  return { ok: true };
}

export function sellFacility(world: ShopWorld, facilityUid: number): ActionResult {
  const gridIdx = world.facilities.findIndex((f) => f.id === facilityUid);
  if (gridIdx >= 0) {
    const f = world.facilities[gridIdx]!;
    world.gold += refundValue(f.facilityId, f.star);
    world.facilities.splice(gridIdx, 1);
    pairPortals(world.facilities);
    return { ok: true };
  }
  const bi = world.bench.findIndex((b) => b?.id === facilityUid);
  if (bi >= 0) {
    const f = world.bench[bi]!;
    world.gold += refundValue(f.facilityId, f.star);
    world.bench[bi] = null;
    return { ok: true };
  }
  return { ok: false, reason: 'INVALID_SLOT' };
}

export function placeFromBench(world: ShopWorld, benchIndex: number, col: number, row: number): ActionResult {
  const inst = world.bench[benchIndex];
  if (!inst) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category === 'server' && row !== 0) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category !== 'server' && (row < 1 || row > 5)) return { ok: false, reason: 'INVALID_SLOT' };
  if (col < 0 || col > 6) return { ok: false, reason: 'INVALID_SLOT' };
  const occupant = findAt(world.facilities, col, row);
  if (!occupant) {
    inst.col = col;
    inst.row = row;
    world.bench[benchIndex] = null;
    world.facilities.push(inst);
    autoOrientFacility(world.facilities, inst);
    pairPortals(world.facilities);
    tryMerge(world, inst.facilityId, inst.star, inst.id);
    return { ok: true };
  }
  if (occupant.facilityId === 'belt_normal' && isAisleOverlay(inst.facilityId)) {
    world.gold += 2;
    const inherited = occupant.dir;
    world.facilities = world.facilities.filter((f) => f.id !== occupant.id);
    inst.col = col;
    inst.row = row;
    inst.dir = inherited;
    world.bench[benchIndex] = null;
    world.facilities.push(inst);
    pairPortals(world.facilities);
    tryMerge(world, inst.facilityId, inst.star, inst.id);
    return { ok: true };
  }
  if ((occupant.category === 'server') !== (inst.category === 'server')) {
    return { ok: false, reason: 'INVALID_SLOT' };
  }
  occupant.col = -1;
  occupant.row = -1;
  inst.col = col;
  inst.row = row;
  world.facilities = world.facilities.filter((f) => f.id !== occupant.id);
  world.facilities.push(inst);
  world.bench[benchIndex] = occupant;
  pairPortals(world.facilities);
  tryMerge(world, inst.facilityId, inst.star, inst.id);
  return { ok: true };
}

export function moveGridToBench(world: ShopWorld, uid: number, benchIndex: number): ActionResult {
  const inst = world.facilities.find((f) => f.id === uid);
  if (!inst) return { ok: false, reason: 'INVALID_SLOT' };
  if (benchIndex < 0 || benchIndex >= world.bench.length) return { ok: false, reason: 'INVALID_SLOT' };
  const occupant = world.bench[benchIndex];
  if (!occupant) {
    inst.col = -1;
    inst.row = -1;
    world.facilities = world.facilities.filter((f) => f.id !== uid);
    world.bench[benchIndex] = inst;
    pairPortals(world.facilities);
    return { ok: true };
  }
  if ((occupant.category === 'server') !== (inst.category === 'server')) {
    return { ok: false, reason: 'INVALID_SLOT' };
  }
  const destCol = inst.col;
  const destRow = inst.row;
  inst.col = -1;
  inst.row = -1;
  occupant.col = destCol;
  occupant.row = destRow;
  world.facilities = world.facilities.filter((f) => f.id !== uid);
  world.facilities.push(occupant);
  world.bench[benchIndex] = inst;
  pairPortals(world.facilities);
  return { ok: true };
}

export function moveFacility(world: ShopWorld, uid: number, col: number, row: number): ActionResult {
  const inst = world.facilities.find((f) => f.id === uid);
  if (!inst) return { ok: false, reason: 'INVALID_SLOT' };
  if (findAt(world.facilities, col, row)) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category === 'server' && row !== 0) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category !== 'server' && (row < 1 || row > 5)) return { ok: false, reason: 'INVALID_SLOT' };
  inst.col = col;
  inst.row = row;
  pairPortals(world.facilities);
  return { ok: true };
}

export function buyBeltAt(world: ShopWorld, col: number, row: number, dir: Direction = 'N'): ActionResult {
  if (world.gold < 2) return { ok: false, reason: 'INSUFFICIENT_GOLD' };
  if (row < 1 || row > 5 || col < 0 || col > 6) return { ok: false, reason: 'INVALID_SLOT' };
  if (findAt(world.facilities, col, row)) return { ok: false, reason: 'INVALID_SLOT' };
  world.gold -= 2;
  const inst = makeFacility(world, 'belt_normal', 1, col, row, dir);
  world.facilities.push(inst);
  return { ok: true };
}

export function swapOrMoveFacility(
  world: ShopWorld,
  uid: number,
  col: number,
  row: number,
  opts?: { recycleBelt?: boolean },
): ActionResult {
  const inst = world.facilities.find((f) => f.id === uid);
  if (!inst) return { ok: false, reason: 'INVALID_SLOT' };
  if (col < 0 || col > 6 || row < 0 || row > 5) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category === 'server' && row !== 0) return { ok: false, reason: 'INVALID_SLOT' };
  if (inst.category !== 'server' && row < 1) return { ok: false, reason: 'INVALID_SLOT' };
  const other = findAt(world.facilities, col, row);
  if (!other) {
    inst.col = col;
    inst.row = row;
    pairPortals(world.facilities);
    return { ok: true };
  }
  if (other.id === inst.id) return { ok: true };
  if ((other.category === 'server') !== (inst.category === 'server')) return { ok: false, reason: 'INVALID_SLOT' };
  if (other.facilityId === 'belt_normal' && isAisleOverlay(inst.facilityId)) {
    const inherited = other.dir;
    if (opts?.recycleBelt) {
      world.gold += 2;
      world.facilities = world.facilities.filter((f) => f.id !== other.id);
      inst.col = col;
      inst.row = row;
      inst.dir = inherited;
      pairPortals(world.facilities);
      return { ok: true };
    }
    const oc = inst.col;
    const or = inst.row;
    inst.col = other.col;
    inst.row = other.row;
    inst.dir = inherited;
    other.col = oc;
    other.row = or;
    pairPortals(world.facilities);
    return { ok: true };
  }
  const oc = inst.col;
  const or = inst.row;
  inst.col = other.col;
  inst.row = other.row;
  other.col = oc;
  other.row = or;
  pairPortals(world.facilities);
  return { ok: true };
}

export function applyWave1OpeningGuarantee(slots: ShopSlot[]): void {
  if (!V23_FLAGS.openingGuarantee) return;
  const targets: FacilityId[] = ['proc_cumin', 'proc_flame'];
  const protectedIndices = new Set<number>();
  for (const target of targets) {
    const idx = slots.findIndex((s) => s.facilityId === target);
    if (idx >= 0) protectedIndices.add(idx);
  }
  for (const target of targets) {
    if (slots.some((s) => s.facilityId === target)) continue;
    const counts = new Map<FacilityId, number>();
    for (const slot of slots) {
      counts.set(slot.facilityId, (counts.get(slot.facilityId) ?? 0) + 1);
    }
    let replaceIdx = -1;
    for (let i = slots.length - 1; i >= 0; i -= 1) {
      if (protectedIndices.has(i)) continue;
      const slot = slots[i];
      if (!slot) continue;
      if ((counts.get(slot.facilityId) ?? 0) >= 2) {
        replaceIdx = i;
        break;
      }
    }
    if (replaceIdx < 0) {
      let bestPrice = -1;
      for (let i = 0; i < slots.length; i += 1) {
        if (protectedIndices.has(i)) continue;
        const slot = slots[i];
        if (!slot) continue;
        if (slot.price > bestPrice) {
          bestPrice = slot.price;
          replaceIdx = i;
        }
      }
    }
    if (replaceIdx < 0) continue;
    const def = FACILITIES[target];
    slots[replaceIdx] = {
      index: replaceIdx,
      facilityId: target,
      quality: def.quality,
      price: def.price,
      locked: false,
      sold: false,
    };
    protectedIndices.add(replaceIdx);
  }
}

export function createEmptyShop(prng: Prng, wave: number, opts?: { openingGuarantee?: boolean }): ShopSlot[] {
  const slots = Array.from({ length: SHOP_SLOTS }, (_, i) => rollShopSlot(prng, wave, i, false));
  if (opts?.openingGuarantee && wave === 1) applyWave1OpeningGuarantee(slots);
  return slots;
}

export function createEmptyBench(): Array<FacilityInstance | null> {
  return Array.from({ length: BENCH_SLOTS }, () => null);
}
