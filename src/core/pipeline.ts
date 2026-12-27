import {
  BASE_BELT_SPEED,
  DISH_EXPIRE_SEC,
  DIRS,
  FIXED_DT,
  MAX_ACTIVE_DISHES,
  opposite,
} from './constants';
import {
  createBaseDishStats,
  evaluateCellStep,
  evaluatePortalTransfer,
  stoveKind,
  type DishEvalState,
} from './dish-eval';
import {
  canAcceptFrom,
  cellKey,
  findAt,
  inCounter,
  isReceiver,
  neighbor,
  pairPortals,
  pairedOut,
  splitterExits,
} from './grid';
import type { Prng } from './prng';
import type {
  CombatVisualEvent,
  Direction,
  DishEntity,
  DishEvolutionId,
  DishStats,
  FacilityId,
  FacilityInstance,
  RecipeId,
  SpecialTileKind,
} from './types';
import { evolutionName } from '../data/evolutions';
import { beltSpeed, catCap, catNeed, FACILITIES, serverMag, stoveInterval } from '../data/facilities';

export interface PipelineWorld {
  facilities: FacilityInstance[];
  recipes: RecipeId[];
  gold: number;
  wokFrenzyTimer: number;
  nextDishId: number;
  prng: Prng;
  events: CombatVisualEvent[];
  catGoldGranted: number;
  specialTiles?: ReadonlyArray<{ col: number; row: number; kind: SpecialTileKind }>;
  tipDishCount?: number;
  tipWaveGold?: number;
  discoveredEvolutions?: DishEvolutionId[];
  pendingDiscoveryToasts?: Array<{ evolutionId: DishEvolutionId; dishName: string }>;
}

export function cloneStats(stats: DishStats): DishStats {
  return { ...stats };
}

function copyDishMeta(dish: DishEntity): Pick<
  DishEntity,
  | 'stats'
  | 'appliedFacilityIds'
  | 'originDishId'
  | 'processedTypes'
  | 'evolutionId'
  | 'evolutionHitBonusUsed'
  | 'isSignature'
  | 'slideBonusApplied'
> {
  return {
    stats: cloneStats(dish.stats),
    appliedFacilityIds: dish.appliedFacilityIds.slice(),
    originDishId: dish.originDishId ?? 'stove_baozi',
    processedTypes: (dish.processedTypes ?? []).slice(),
    evolutionId: dish.evolutionId,
    evolutionHitBonusUsed: dish.evolutionHitBonusUsed,
    isSignature: dish.isSignature,
    slideBonusApplied: dish.slideBonusApplied,
  };
}

export function cloneDish(dish: DishEntity, newId: number): DishEntity {
  return {
    id: newId,
    kind: dish.kind,
    col: dish.col,
    row: dish.row,
    progress: dish.progress,
    age: dish.age,
    ...copyDishMeta(dish),
  };
}

export function countActiveDishes(facilities: readonly FacilityInstance[]): number {
  let n = 0;
  for (const f of facilities) {
    if (f.heldDish) n += 1;
    if (f.outputBuffer) n += 1;
    n += f.magazine.length;
  }
  return n;
}

function hasRecipe(world: PipelineWorld, id: RecipeId): boolean {
  return world.recipes.includes(id);
}

function hustleMult(world: PipelineWorld): number {
  return hasRecipe(world, 'kitchen_hustle') ? 1.25 : 1;
}

function wokMult(world: PipelineWorld): number {
  return world.wokFrenzyTimer > 0 ? 2 : 1;
}

function toEval(dish: DishEntity): DishEvalState {
  return {
    kind: dish.kind,
    col: dish.col,
    row: dish.row,
    stats: cloneStats(dish.stats),
    appliedFacilityIds: dish.appliedFacilityIds.slice(),
    originDishId: dish.originDishId ?? 'stove_baozi',
    processedTypes: (dish.processedTypes ?? []).slice(),
    evolutionId: dish.evolutionId,
    evolutionHitBonusUsed: dish.evolutionHitBonusUsed ?? false,
    isSignature: dish.isSignature,
    slideBonusApplied: dish.slideBonusApplied,
  };
}

function applyEval(dish: DishEntity, next: DishEvalState): void {
  dish.col = next.col;
  dish.row = next.row;
  dish.stats = cloneStats(next.stats);
  dish.appliedFacilityIds = next.appliedFacilityIds.slice();
  dish.originDishId = next.originDishId;
  dish.processedTypes = next.processedTypes.slice();
  dish.evolutionId = next.evolutionId;
  dish.evolutionHitBonusUsed = next.evolutionHitBonusUsed;
  dish.isSignature = next.isSignature;
  dish.slideBonusApplied = next.slideBonusApplied;
}

export function makeDish(
  world: PipelineWorld,
  kind: DishEntity['kind'],
  col: number,
  row: number,
  stats: DishStats,
  originDishId: FacilityId = 'stove_baozi',
): DishEntity {
  const dish: DishEntity = {
    id: world.nextDishId,
    kind,
    col,
    row,
    progress: 0,
    age: 0,
    stats,
    appliedFacilityIds: [],
    originDishId,
    processedTypes: [],
    evolutionHitBonusUsed: false,
  };
  world.nextDishId += 1;
  return dish;
}

function stoveStats(f: FacilityInstance, world: PipelineWorld): DishStats {
  const doubleYolk = f.facilityId === 'stove_baozi' && f.star === 3 && world.prng.next() < 0.25;
  return createBaseDishStats({
    stove: f,
    recipes: world.recipes,
    wokFrenzyActive: world.wokFrenzyTimer > 0,
    applyDoubleYolk: doubleYolk,
  }).stats;
}

function tileAt(world: PipelineWorld, col: number, row: number): SpecialTileKind | null {
  return world.specialTiles?.find((t) => t.col === col && t.row === row)?.kind ?? null;
}

function commitEvolution(world: PipelineWorld, dish: DishEntity, triggered?: DishEvolutionId): void {
  if (!triggered) return;
  const name = evolutionName(triggered);
  world.events.push({
    kind: 'dish_evolved',
    evolutionId: triggered,
    dishName: name,
    col: dish.col,
    row: dish.row,
  });
  if (!world.discoveredEvolutions) world.discoveredEvolutions = [];
  if (!world.discoveredEvolutions.includes(triggered)) {
    world.discoveredEvolutions.push(triggered);
    if (!world.pendingDiscoveryToasts) world.pendingDiscoveryToasts = [];
    world.pendingDiscoveryToasts.push({ evolutionId: triggered, dishName: name });
  }
}

function occupy(f: FacilityInstance, dish: DishEntity, world: PipelineWorld, entryDir?: Direction): void {
  dish.col = f.col;
  dish.row = f.row;
  dish.progress = 0;
  dish.entryDir = entryDir;
  dish.popTimer = 0.2;
  f.heldDish = dish;
  const catAlready = dish.appliedFacilityIds.includes(f.id);
  const result = evaluateCellStep({
    dish: toEval(dish),
    facility: f,
    allFacilities: world.facilities,
    specialTiles: world.specialTiles ?? [],
    recipes: world.recipes,
    wokFrenzyActive: world.wokFrenzyTimer > 0,
  });
  applyEval(dish, result.nextDish);
  for (const ev of result.processEvents) {
    world.events.push({
      kind: 'dish_process',
      col: ev.col,
      row: ev.row,
      facilityId: ev.facilityId,
      label: ev.label,
      color: ev.color,
    });
  }
  if (f.facilityId === 'proc_cat' && !catAlready && dish.appliedFacilityIds.includes(f.id)) {
    f.catDishCounter += 1;
    const need = catNeed(f.star);
    const cap = catCap(f.star);
    if (f.catDishCounter >= need && f.catWaveGoldEarned < cap) {
      f.catDishCounter = 0;
      world.gold += 1;
      world.catGoldGranted += 1;
      f.catWaveGoldEarned += 1;
      world.events.push({ kind: 'cat_coin', col: f.col, row: f.row, amount: 1 });
    }
  }
  if (result.wouldGrantTipTileCoin) {
    world.tipDishCount = (world.tipDishCount ?? 0) + 1;
    if (world.tipDishCount >= 5 && (world.tipWaveGold ?? 0) < 10) {
      world.tipDishCount = 0;
      world.gold += 1;
      world.tipWaveGold = (world.tipWaveGold ?? 0) + 1;
    }
  }
  commitEvolution(world, dish, result.triggeredEvolutionId);
}

function tileSpeed(world: PipelineWorld, f: FacilityInstance): number {
  let spd = f.category === 'processor' && f.facilityId !== 'proc_spotlight' ? BASE_BELT_SPEED : beltSpeed(f.facilityId, f.star);
  if (tileAt(world, f.col, f.row) === 'slide' && (f.facilityId === 'belt_normal' || f.facilityId === 'belt_turbo' || FACILITIES[f.facilityId].aisle)) {
    spd *= 1.75;
  }
  return spd;
}

function canHold(f: FacilityInstance): boolean {
  if (f.category === 'server') return false;
  if (f.category === 'stove') return false;
  if (f.facilityId === 'proc_spotlight') return false;
  return true;
}

interface Transfer {
  from: FacilityInstance;
  dish: DishEntity;
  toCol: number;
  toRow: number;
  fromDir: Direction | 'TELEPORT';
}

function collectReady(world: PipelineWorld): Transfer[] {
  const ready: Transfer[] = [];
  const sorted = world.facilities.slice().sort((a, b) => a.row - b.row || a.col - b.col || a.id - b.id);
  for (const f of sorted) {
    const dish = f.heldDish;
    if (!dish || dish.progress < 1) continue;
    if (f.facilityId === 'portal' && f.portalRole === 'in') {
      const out = pairedOut(world.facilities, f);
      if (!out || out.heldDish) continue;
      ready.push({ from: f, dish, toCol: out.col, toRow: out.row, fromDir: 'TELEPORT' });
      continue;
    }
    if (f.facilityId === 'splitter') {
      const exits = splitterExits(f.dir);
      let chosen: Direction | null = null;
      for (let k = 0; k < 3; k += 1) {
        const dir = exits[(f.rrOutIndex + k) % 3]!;
        const n = neighbor(f.col, f.row, dir);
        const target = findAt(world.facilities, n.col, n.row);
        if (inCounter(n.col, n.row) && dir === 'N' && f.row === 1) {
          const srv = findAt(world.facilities, n.col, 0);
          if (srv && srv.category === 'server' && srv.magazine.length < serverMag(srv.facilityId)) {
            chosen = dir;
            f.rrOutIndex = (f.rrOutIndex + k + 1) % 3;
            break;
          }
        }
        if (target && isReceiver(target) && canAcceptFrom(target, opposite(dir)) && !target.heldDish) {
          chosen = dir;
          f.rrOutIndex = (f.rrOutIndex + k + 1) % 3;
          break;
        }
      }
      if (!chosen) continue;
      const n = neighbor(f.col, f.row, chosen);
      ready.push({ from: f, dish, toCol: n.col, toRow: n.row, fromDir: opposite(chosen) });
      continue;
    }
    const n = neighbor(f.col, f.row, f.dir);
    ready.push({ from: f, dish, toCol: n.col, toRow: n.row, fromDir: opposite(f.dir) });
  }
  return ready;
}

function feedServer(world: PipelineWorld, col: number, dish: DishEntity): boolean {
  const srv = findAt(world.facilities, col, 0);
  if (!srv || srv.category !== 'server') return false;
  if (srv.magazine.length >= serverMag(srv.facilityId)) return false;
  dish.col = col;
  dish.row = 0;
  dish.progress = 1;
  srv.magazine.push(dish);
  world.events.push({ kind: 'dish_loaded', col, row: 0 });
  return true;
}

function resolveTransfers(world: PipelineWorld, transfers: Transfer[]): void {
  const byTarget = new Map<string, Transfer[]>();
  for (const t of transfers) {
    const key = cellKey(t.toCol, t.toRow);
    const list = byTarget.get(key) ?? [];
    list.push(t);
    byTarget.set(key, list);
  }
  for (const [, list] of byTarget) {
    const first = list[0];
    if (!first) continue;
    if (inCounter(first.toCol, first.toRow)) {
      const winner = list[0];
      if (!winner) continue;
      if (winner.from.row === 1 && winner.fromDir === 'S') {
        if (feedServer(world, winner.toCol, winner.dish)) {
          winner.from.heldDish = null;
          maybeSplitCopy(world, winner.from, winner.dish);
        }
      }
      continue;
    }
    const target = findAt(world.facilities, first.toCol, first.toRow);
    if (!target || !canHold(target) || target.heldDish) continue;
    const incoming = list.filter((t) => canAcceptFrom(target, t.fromDir) && t.from.heldDish === t.dish);
    if (incoming.length === 0) continue;
    let picked: Transfer | undefined;
    const teleport = incoming.find((t) => t.fromDir === 'TELEPORT');
    if (teleport) picked = teleport;
    else {
      for (let k = 0; k < 4; k += 1) {
        const dir = DIRS[(target.rrDirIndex + k) % 4]!;
        picked = incoming.find((t) => t.fromDir === dir);
        if (picked) {
          target.rrDirIndex = (target.rrDirIndex + k + 1) % 4;
          break;
        }
      }
    }
    if (!picked) picked = incoming[0];
    if (!picked) continue;
    picked.from.heldDish = null;
    if (picked.from.facilityId === 'portal' && picked.from.portalRole === 'in') {
      const out = target;
      const transferred = evaluatePortalTransfer(toEval(picked.dish), picked.from, out);
      applyEval(picked.dish, transferred);
      world.events.push({ kind: 'dish_portal', fromCol: picked.from.col, fromRow: picked.from.row, toCol: out.col, toRow: out.row });
    }
    occupy(target, picked.dish, world, picked.fromDir === 'TELEPORT' ? undefined : picked.fromDir);
    maybeSplitCopy(world, picked.from, picked.dish);
  }
}

function maybeSplitCopy(world: PipelineWorld, from: FacilityInstance, dish: DishEntity): void {
  if (from.facilityId !== 'splitter' || from.star !== 3) return;
  from.splitCounter += 1;
  if (from.splitCounter < 4) return;
  from.splitCounter = 0;
  if (countActiveDishes(world.facilities) >= MAX_ACTIVE_DISHES) return;
  if (from.heldDish) return;
  const copy = cloneDish(dish, world.nextDishId);
  world.nextDishId += 1;
  copy.evolutionHitBonusUsed = true;
  copy.col = from.col;
  copy.row = from.row;
  copy.progress = 0.15;
  from.heldDish = copy;
}

function tryEmitStove(world: PipelineWorld, stove: FacilityInstance): void {
  const dish = stove.outputBuffer;
  if (!dish) return;
  const n = neighbor(stove.col, stove.row, stove.dir);
  if (inCounter(n.col, n.row) && stove.dir === 'N' && stove.row === 1) {
    if (feedServer(world, n.col, dish)) stove.outputBuffer = null;
    return;
  }
  const target = findAt(world.facilities, n.col, n.row);
  if (!target || !canHold(target) || target.heldDish) return;
  if (!canAcceptFrom(target, opposite(stove.dir))) return;
  stove.outputBuffer = null;
  occupy(target, dish, world, opposite(stove.dir));
}

export function tickPipeline(world: PipelineWorld): void {
  pairPortals(world.facilities);
  const speedScale = hustleMult(world) * wokMult(world);

  for (const f of world.facilities) {
    if (f.heldDish) {
      f.heldDish.age += FIXED_DT;
      if (f.heldDish.popTimer && f.heldDish.popTimer > 0) f.heldDish.popTimer = Math.max(0, f.heldDish.popTimer - FIXED_DT);
      if (f.heldDish.age >= DISH_EXPIRE_SEC) f.heldDish = null;
    }
    if (f.outputBuffer) {
      f.outputBuffer.age += FIXED_DT;
      if (f.outputBuffer.age >= DISH_EXPIRE_SEC) f.outputBuffer = null;
    }
    f.magazine = f.magazine.filter((d) => {
      d.age += FIXED_DT;
      return d.age < DISH_EXPIRE_SEC;
    });
  }

  const stoves = world.facilities
    .filter((f) => f.category === 'stove')
    .sort((a, b) => a.row - b.row || a.col - b.col);
  for (const stove of stoves) {
    tryEmitStove(world, stove);
    if (stove.outputBuffer) continue;
    if (countActiveDishes(world.facilities) >= MAX_ACTIVE_DISHES) continue;
    const fire = tileAt(world, stove.col, stove.row) === 'fire' ? 0.8 : 1;
    const interval = (stoveInterval(stove.facilityId, stove.star) * fire) / (hustleMult(world) * wokMult(world));
    stove.cookTimer += FIXED_DT;
    if (stove.cookTimer >= interval) {
      stove.cookTimer = 0;
      const dish = makeDish(world, stoveKind(stove.facilityId), stove.col, stove.row, stoveStats(stove, world), stove.facilityId);
      dish.popTimer = 0.25;
      stove.outputBuffer = dish;
      world.events.push({ kind: 'dish_cook', col: stove.col, row: stove.row, facilityId: stove.facilityId });
      tryEmitStove(world, stove);
    }
  }

  const movers = world.facilities
    .filter((f) => f.heldDish && canHold(f))
    .sort((a, b) => a.row - b.row || a.col - b.col);
  for (const f of movers) {
    const dish = f.heldDish;
    if (!dish) continue;
    dish.progress += tileSpeed(world, f) * speedScale * FIXED_DT;
    if (dish.progress > 1) dish.progress = 1;
  }

  resolveTransfers(world, collectReady(world));
}

export function clearKitchenDishes(facilities: FacilityInstance[]): void {
  for (const f of facilities) {
    f.heldDish = null;
    f.outputBuffer = null;
    f.magazine = [];
    f.cookTimer = 0;
  }
}

export function resetWaveProcessors(facilities: FacilityInstance[]): void {
  for (const f of facilities) {
    f.catDishCounter = 0;
    f.catWaveGoldEarned = 0;
    f.splitCounter = 0;
    f.throwCounter = 0;
  }
}
