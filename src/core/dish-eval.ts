import { opposite } from './constants';
import { inGrid, neighbor, pairedOut } from './grid';
import type {
  Direction,
  DishEvolutionId,
  DishStats,
  FacilityId,
  FacilityInstance,
  RecipeId,
  SpecialTileKind,
} from './types';
import { matchEvolution } from '../data/evolutions';
import { catCap, catNeed, spotlightLen, stoveTaste } from '../data/facilities';

export interface DishEvalState {
  kind: 'baozi' | 'xiaolong' | 'bone' | 'hotpot' | 'sample_box';
  col: number;
  row: number;
  stats: DishStats;
  appliedFacilityIds: number[];
  originDishId: FacilityId;
  processedTypes: FacilityId[];
  evolutionId?: DishEvolutionId;
  evolutionHitBonusUsed?: boolean;
  isSignature?: boolean;
  slideBonusApplied?: boolean;
}

export interface SpecialTileRef {
  col: number;
  row: number;
  kind: SpecialTileKind;
}

export interface DishEvalStepInput {
  dish: DishEvalState;
  facility: Readonly<FacilityInstance>;
  allFacilities: ReadonlyArray<Readonly<FacilityInstance>>;
  specialTiles: ReadonlyArray<SpecialTileRef>;
  recipes: ReadonlyArray<RecipeId>;
  wokFrenzyActive: boolean;
}

export interface DishEvalStepResult {
  nextDish: DishEvalState;
  appliedThisStep: boolean;
  promotedSignature: boolean;
  triggeredEvolutionId?: DishEvolutionId;
  wouldGrantCatCoin: boolean;
  wouldGrantTipTileCoin: boolean;
  hasRandomBonusNote?: 'double_yolk';
  processEvents: Array<{ facilityId: FacilityId; label: string; color: string; col: number; row: number }>;
}

export interface CreateBaseDishInput {
  stove: Readonly<FacilityInstance>;
  recipes: ReadonlyArray<RecipeId>;
  wokFrenzyActive: boolean;
  applyDoubleYolk: boolean;
}

function cloneStats(stats: DishStats): DishStats {
  return { ...stats };
}

export function cloneDishEvalState(dish: DishEvalState): DishEvalState {
  return {
    kind: dish.kind,
    col: dish.col,
    row: dish.row,
    stats: cloneStats(dish.stats),
    appliedFacilityIds: dish.appliedFacilityIds.slice(),
    originDishId: dish.originDishId,
    processedTypes: dish.processedTypes.slice(),
    evolutionId: dish.evolutionId,
    evolutionHitBonusUsed: dish.evolutionHitBonusUsed,
    isSignature: dish.isSignature,
    slideBonusApplied: dish.slideBonusApplied,
  };
}

export function dishVisitKey(col: number, row: number, dish: DishEvalState): string {
  return `${col},${row}|${[...dish.appliedFacilityIds].sort((a, b) => a - b).join(',')}|${dish.processedTypes.join(',')}`;
}

function emptyStats(): DishStats {
  return { taste: 0, spice: 0, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0 };
}

function hasRecipe(recipes: ReadonlyArray<RecipeId>, id: RecipeId): boolean {
  return recipes.includes(id);
}

function alreadyApplied(dish: DishEvalState, facilityId: number): boolean {
  return dish.appliedFacilityIds.includes(facilityId);
}

function markApplied(dish: DishEvalState, facilityId: number): void {
  if (!alreadyApplied(dish, facilityId)) dish.appliedFacilityIds.push(facilityId);
}

function recordProcessed(dish: DishEvalState, facilityId: FacilityId): void {
  if (!dish.processedTypes.includes(facilityId)) dish.processedTypes.push(facilityId);
}

function tileAt(tiles: ReadonlyArray<SpecialTileRef>, col: number, row: number): SpecialTileKind | null {
  return tiles.find((t) => t.col === col && t.row === row)?.kind ?? null;
}

function processorBonusMult(tiles: ReadonlyArray<SpecialTileRef>, f: Readonly<FacilityInstance>): number {
  return tileAt(tiles, f.col, f.row) === 'fire' && f.category === 'processor' && f.facilityId !== 'proc_spotlight'
    ? 1.35
    : 1;
}

export function stoveKind(id: FacilityId): DishEvalState['kind'] {
  if (id === 'stove_xiaolong') return 'xiaolong';
  if (id === 'stove_bone') return 'bone';
  if (id === 'stove_hotpot') return 'hotpot';
  return 'baozi';
}

export function createBaseDishStats(input: CreateBaseDishInput): {
  stats: DishStats;
  hasRandomBonusNote?: 'double_yolk';
} {
  const f = input.stove;
  const stats = emptyStats();
  stats.taste = stoveTaste(f.facilityId, f.star);
  if (f.facilityId === 'stove_xiaolong' && f.star === 3) stats.glamour += 10;
  if (f.facilityId === 'stove_bone') {
    stats.chew = [30, 48, 72][f.star - 1]!;
    if (f.star === 3) stats.firstPierceNoDecay = true;
  }
  if (f.facilityId === 'stove_hotpot') {
    stats.spice = [28, 42, 60][f.star - 1]!;
    stats.oil = [20, 32, 48][f.star - 1]!;
  }
  if (hasRecipe(input.recipes, 'stale_baguette')) stats.chew += 22;
  if (input.wokFrenzyActive) {
    stats.spice += 18;
    stats.taste *= 1.25;
  }
  let hasRandomBonusNote: 'double_yolk' | undefined;
  if (f.facilityId === 'stove_baozi' && f.star === 3) {
    hasRandomBonusNote = 'double_yolk';
    if (input.applyDoubleYolk) stats.taste *= 1.5;
  }
  return { stats, hasRandomBonusNote };
}

export function createBaseDishState(input: CreateBaseDishInput): DishEvalState {
  const created = createBaseDishStats(input);
  return {
    kind: stoveKind(input.stove.facilityId),
    col: input.stove.col,
    row: input.stove.row,
    stats: created.stats,
    appliedFacilityIds: [],
    originDishId: input.stove.facilityId,
    processedTypes: [],
    evolutionHitBonusUsed: false,
  };
}

function spotlightCells(f: Readonly<FacilityInstance>): Array<{ col: number; row: number }> {
  const cells: Array<{ col: number; row: number }> = [];
  const len = f.star === 3 ? 3 : spotlightLen(f.star);
  const dirs: Direction[] = f.star === 3 ? [f.dir, opposite(f.dir)] : [f.dir];
  for (const dir of dirs) {
    let col = f.col;
    let row = f.row;
    for (let i = 0; i < len; i += 1) {
      const n = neighbor(col, row, dir);
      col = n.col;
      row = n.row;
      if (!inGrid(col, row)) break;
      cells.push({ col, row });
    }
  }
  return cells;
}

function applyAislePure(
  dish: DishEvalState,
  f: Readonly<FacilityInstance>,
  tiles: ReadonlyArray<SpecialTileRef>,
  events: DishEvalStepResult['processEvents'],
): { applied: boolean; wouldGrantCatCoin: boolean } {
  if (alreadyApplied(dish, f.id)) return { applied: false, wouldGrantCatCoin: false };
  const s = dish.stats;
  const i = f.star - 1;
  const bonus = processorBonusMult(tiles, f);
  if (f.facilityId === 'proc_cumin') {
    const add = Math.round([10, 22, 42][i]! * bonus);
    s.taste += add;
    if (f.star === 3) s.taste *= 1.15;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `美味+${add}`, color: '#ffd166', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_flame') {
    const add = Math.round([22, 38, 60][i]! * bonus);
    s.spice += add;
    s.taste += Math.round([4, 10, 18][i]! * bonus);
    if (f.star === 3) s.igniteThresholdOverride = 10;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `辣+${add}`, color: '#ff6b4a', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_ice') {
    const add = Math.round([24, 42, 65][i]! * bonus);
    s.chill += add;
    if (f.star === 3) s.chillAuraOnHit = true;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `冰+${add}`, color: '#8ae3ff', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_fryer') {
    const mult = [1.25, 1.45, 1.75][i]! * (bonus > 1 ? 1.35 : 1);
    s.oil += Math.round([22, 38, 58][i]! * bonus);
    s.taste *= mult;
    if (f.star === 3) s.extraSplashRatio = 0.15;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `炸×${mult}`, color: '#ffbe3d', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_mallet') {
    const add = Math.round([26, 45, 75][i]! * bonus);
    s.chew += add;
    s.taste += Math.round([8, 16, 28][i]! * bonus);
    if (f.star === 3) s.maxPiercesOverride = 6;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `劲道+${add}`, color: '#e8eef5', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_stinky') {
    const add = Math.round([20, 38, 60][i]! * bonus);
    s.stink += add;
    s.taste += Math.round([6, 14, 24][i]! * bonus);
    if (f.star === 3) s.doubleStinkOnHit = true;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `臭+${add}`, color: '#9ef066', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'belt_turbo' && f.star === 3) {
    s.taste *= 1.12;
    markApplied(dish, f.id);
    events.push({ facilityId: f.facilityId, label: '加速×1.12', color: '#7cf0ff', col: f.col, row: f.row });
    return { applied: true, wouldGrantCatCoin: false };
  }
  if (f.facilityId === 'proc_cat') {
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    const need = catNeed(f.star);
    const cap = catCap(f.star);
    const wouldGrantCatCoin = f.catDishCounter + 1 >= need && f.catWaveGoldEarned < cap;
    if (f.star === 3) {
      s.taste *= 1.2;
      events.push({ facilityId: f.facilityId, label: '招财×1.2', color: '#ffe066', col: f.col, row: f.row });
    }
    return { applied: true, wouldGrantCatCoin };
  }
  return { applied: false, wouldGrantCatCoin: false };
}

function applySpotlightsPure(
  dish: DishEvalState,
  allFacilities: ReadonlyArray<Readonly<FacilityInstance>>,
  events: DishEvalStepResult['processEvents'],
): boolean {
  let applied = false;
  for (const f of allFacilities) {
    if (f.facilityId !== 'proc_spotlight') continue;
    if (alreadyApplied(dish, f.id)) continue;
    const cells = spotlightCells(f);
    if (!cells.some((c) => c.col === dish.col && c.row === dish.row)) continue;
    const i = f.star - 1;
    const add = [18, 32, 52][i]!;
    dish.stats.glamour += add;
    dish.stats.taste *= [1.18, 1.32, 1.55][i]!;
    markApplied(dish, f.id);
    recordProcessed(dish, f.facilityId);
    events.push({ facilityId: f.facilityId, label: `颜值+${add}`, color: '#e6b8ff', col: dish.col, row: dish.row });
    applied = true;
  }
  return applied;
}

function maybePromoteSignaturePure(
  dish: DishEvalState,
  allFacilities: ReadonlyArray<Readonly<FacilityInstance>>,
): boolean {
  if (dish.isSignature) return false;
  let n = 0;
  for (const id of dish.appliedFacilityIds) {
    const fac = allFacilities.find((f) => f.id === id);
    if (fac && (fac.category === 'processor' || fac.facilityId === 'portal')) n += 1;
  }
  if (n < 4) return false;
  dish.isSignature = true;
  dish.stats.taste *= 1.3;
  return true;
}

function maybeMatchEvolution(dish: DishEvalState): DishEvolutionId | undefined {
  if (dish.evolutionId) return undefined;
  const matched = matchEvolution(dish.originDishId, dish.processedTypes);
  if (!matched) return undefined;
  dish.evolutionId = matched.id;
  return matched.id;
}

export function evaluateCellStep(input: DishEvalStepInput): DishEvalStepResult {
  const dish = cloneDishEvalState(input.dish);
  const f = input.facility;
  dish.col = f.col;
  dish.row = f.row;
  const events: DishEvalStepResult['processEvents'] = [];
  let appliedThisStep = false;
  let wouldGrantCatCoin = false;

  if (isAisleProcessor(f)) {
    const r = applyAislePure(dish, f, input.specialTiles, events);
    appliedThisStep = appliedThisStep || r.applied;
    wouldGrantCatCoin = r.wouldGrantCatCoin;
  }
  if (f.facilityId === 'belt_turbo' || f.facilityId === 'proc_cat') {
    const r = applyAislePure(dish, f, input.specialTiles, events);
    appliedThisStep = appliedThisStep || r.applied;
    wouldGrantCatCoin = wouldGrantCatCoin || r.wouldGrantCatCoin;
  }
  appliedThisStep = applySpotlightsPure(dish, input.allFacilities, events) || appliedThisStep;

  const kind = tileAt(input.specialTiles, f.col, f.row);
  let wouldGrantTipTileCoin = false;
  if (kind === 'slide' && !dish.slideBonusApplied) {
    dish.slideBonusApplied = true;
    dish.stats.glamour += 12;
    appliedThisStep = true;
  }
  if (kind === 'tip') {
    wouldGrantTipTileCoin = true;
  }

  const promotedSignature = maybePromoteSignaturePure(dish, input.allFacilities);
  if (promotedSignature) {
    events.push({
      facilityId: 'proc_cumin',
      label: '🌟满汉招牌×1.3!',
      color: '#ffd24a',
      col: dish.col,
      row: dish.row,
    });
  }
  const triggeredEvolutionId = maybeMatchEvolution(dish);

  return {
    nextDish: dish,
    appliedThisStep,
    promotedSignature,
    triggeredEvolutionId,
    wouldGrantCatCoin,
    wouldGrantTipTileCoin,
    processEvents: events,
  };
}

function isAisleProcessor(f: Readonly<FacilityInstance>): boolean {
  return f.category === 'processor' && f.facilityId !== 'proc_spotlight';
}

export function evaluatePortalTransfer(
  dish: DishEvalState,
  inn: Readonly<FacilityInstance>,
  out: Readonly<FacilityInstance>,
): DishEvalState {
  const next = cloneDishEvalState(dish);
  const star = Math.max(inn.star, out.star) as 1 | 2 | 3;
  const mult = [1.0, 1.15, 1.35][star - 1]!;
  next.stats.taste *= mult;
  if (star === 3) next.stats.glamour += 15;
  markApplied(next, inn.id);
  markApplied(next, out.id);
  return next;
}

export function igniteThresholdForPreview(recipes: ReadonlyArray<RecipeId>, stats: DishStats): number {
  if (stats.igniteThresholdOverride !== undefined) return stats.igniteThresholdOverride;
  if (recipes.includes('laoganma')) return 12;
  return 20;
}

export function flavorTagsForPreview(stats: DishStats, recipes: ReadonlyArray<RecipeId>): string[] {
  const tags: string[] = [];
  if (stats.spice >= igniteThresholdForPreview(recipes, stats)) tags.push('辣');
  if (stats.chill >= 20) tags.push('冰');
  if (stats.oil > 0) tags.push('油');
  if (stats.chew > 0) tags.push('劲道');
  if (stats.stink > 0) tags.push('臭');
  if (stats.glamour >= 18) tags.push('颜值');
  return tags;
}

export function pairedPortalOut(
  facilities: ReadonlyArray<Readonly<FacilityInstance>>,
  inn: Readonly<FacilityInstance>,
): FacilityInstance | undefined {
  return pairedOut(facilities as FacilityInstance[], inn as FacilityInstance);
}

export function cloneDishFields(dish: {
  stats: DishStats;
  appliedFacilityIds: number[];
  originDishId?: FacilityId;
  processedTypes?: FacilityId[];
  evolutionId?: DishEvolutionId;
  evolutionHitBonusUsed?: boolean;
  isSignature?: boolean;
  slideBonusApplied?: boolean;
}): {
  stats: DishStats;
  appliedFacilityIds: number[];
  originDishId: FacilityId;
  processedTypes: FacilityId[];
  evolutionId?: DishEvolutionId;
  evolutionHitBonusUsed?: boolean;
  isSignature?: boolean;
  slideBonusApplied?: boolean;
} {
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
