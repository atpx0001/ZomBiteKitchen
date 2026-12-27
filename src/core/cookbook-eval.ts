import {
  cloneDishEvalState,
  createBaseDishState,
  dishVisitKey,
  evaluateCellStep,
  evaluatePortalTransfer,
  type DishEvalState,
} from './dish-eval';
import {
  canAcceptFrom,
  findAt,
  inCounter,
  isReceiver,
  neighbor,
  pairPortals,
  pairedOut,
  splitterExits,
} from './grid';
import { opposite } from './constants';
import {
  PREVIEW_NODE_BUDGET,
  PREVIEW_PATH_BUDGET,
  PREVIEW_STEP_BUDGET,
  layoutSignature,
} from './preview-routes';
import type { Direction, DishEvolutionId, EngineSnapshot, FacilityId, FacilityInstance } from './types';
import { DISH_EVOLUTIONS, type DishEvolutionRecipe } from '../data/evolutions';
import { FACILITIES } from '../data/facilities';

export type CookbookRecipeStatus =
  | 'discovered'
  | 'craftable'
  | 'missing_one'
  | 'wrong_order'
  | 'unprepared';

export interface CookbookEntryView {
  id: DishEvolutionId;
  name: string;
  originDishId: FacilityId;
  originName: string;
  mode: 'unordered' | 'ordered';
  required: FacilityId[];
  status: CookbookRecipeStatus;
  effectText: string;
  badgeChar: string;
  badgeColor: string;
  lockedByOtherName?: string;
  suggestion: string;
  isRecommended: boolean;
}

export interface CookbookAnalysis {
  signature: string;
  discoveredCount: number;
  totalCount: number;
  entries: CookbookEntryView[];
}

interface SearchNode {
  col: number;
  row: number;
  dish: DishEvalState;
  steps: number;
}

interface LineTrace {
  stoveId: number;
  originDishId: FacilityId;
  lineIndex: number;
  processedTypes: FacilityId[];
  lockedEvolutionId?: DishEvolutionId;
  reachedServer: boolean;
}

const STATUS_RANK: Record<CookbookRecipeStatus, number> = {
  discovered: 5,
  craftable: 4,
  missing_one: 3,
  wrong_order: 2,
  unprepared: 1,
};

const ORIGIN_SHORT: Record<string, string> = {
  stove_baozi: '包子',
  stove_xiaolong: '小笼',
  stove_bone: '大骨',
  stove_hotpot: '火锅',
};

let cacheSignature = '';
let cacheAnalysis: CookbookAnalysis | null = null;
let computeCount = 0;

export function cookbookSignature(snap: EngineSnapshot): string {
  return `${layoutSignature(snap)}|${snap.discoveredEvolutions.join(',')}`;
}

export function cookbookComputeCount(): number {
  return computeCount;
}

export function resetCookbookCache(): void {
  cacheSignature = '';
  cacheAnalysis = null;
  computeCount = 0;
}

function cloneFacilities(snap: EngineSnapshot): FacilityInstance[] {
  const facilities = snap.facilities.map((f) => ({ ...f })) as FacilityInstance[];
  pairPortals(facilities);
  return facilities;
}

function outgoingTargets(
  facilities: readonly FacilityInstance[],
  f: FacilityInstance,
): Array<{ col: number; row: number; fromDir: Direction | 'TELEPORT' }> {
  if (f.facilityId === 'proc_spotlight' || f.category === 'server') return [];
  if (f.facilityId === 'splitter') {
    return splitterExits(f.dir).map((dir) => {
      const n = neighbor(f.col, f.row, dir);
      return { col: n.col, row: n.row, fromDir: opposite(dir) };
    });
  }
  if (f.facilityId === 'portal' && f.portalRole === 'in') {
    const out = pairedOut(facilities, f);
    return out ? [{ col: out.col, row: out.row, fromDir: 'TELEPORT' }] : [];
  }
  const n = neighbor(f.col, f.row, f.dir);
  return [{ col: n.col, row: n.row, fromDir: opposite(f.dir) }];
}

function occupy(
  dish: DishEvalState,
  facility: FacilityInstance,
  snap: EngineSnapshot,
  facilities: FacilityInstance[],
): DishEvalState {
  return evaluateCellStep({
    dish,
    facility,
    allFacilities: facilities,
    specialTiles: snap.specialTiles,
    recipes: snap.recipes,
    wokFrenzyActive: snap.wokFrenzyTimer > 0,
  }).nextDish;
}

function snapshotLine(
  stove: FacilityInstance,
  lineIndex: number,
  dish: DishEvalState,
  reachedServer: boolean,
): LineTrace {
  return {
    stoveId: stove.id,
    originDishId: stove.facilityId,
    lineIndex,
    processedTypes: dish.processedTypes.slice(),
    lockedEvolutionId: dish.evolutionId,
    reachedServer,
  };
}

function searchStoveLines(
  snap: EngineSnapshot,
  facilities: FacilityInstance[],
  stove: FacilityInstance,
  lineIndex: number,
): LineTrace[] {
  const traces: LineTrace[] = [];
  const startDish = createBaseDishState({
    stove,
    recipes: snap.recipes,
    wokFrenzyActive: snap.wokFrenzyTimer > 0,
    applyDoubleYolk: false,
  });
  const queue: SearchNode[] = [];
  for (const out of outgoingTargets(facilities, stove)) {
    queue.push({ col: out.col, row: out.row, dish: cloneDishEvalState(startDish), steps: 1 });
  }
  if (queue.length === 0) traces.push(snapshotLine(stove, lineIndex, startDish, false));

  const seen = new Set<string>();
  let nodes = 0;
  let paths = 0;

  while (queue.length > 0) {
    const node = queue.shift();
    if (!node) break;
    nodes += 1;
    if (nodes > PREVIEW_NODE_BUDGET) break;
    if (node.steps > PREVIEW_STEP_BUDGET) continue;
    const visit = dishVisitKey(node.col, node.row, node.dish);
    if (seen.has(visit)) continue;
    seen.add(visit);

    if (inCounter(node.col, node.row)) {
      const srv = findAt(facilities, node.col, 0);
      if (srv && srv.category === 'server' && canAcceptFrom(srv, 'S')) {
        traces.push(snapshotLine(stove, lineIndex, node.dish, true));
        paths += 1;
        if (paths >= PREVIEW_PATH_BUDGET) break;
      } else {
        traces.push(snapshotLine(stove, lineIndex, node.dish, false));
      }
      continue;
    }

    const here = findAt(facilities, node.col, node.row);
    if (!here || !isReceiver(here)) {
      traces.push(snapshotLine(stove, lineIndex, node.dish, false));
      continue;
    }

    let dish = cloneDishEvalState(node.dish);
    dish.col = node.col;
    dish.row = node.row;
    if (here.facilityId === 'portal' && here.portalRole === 'out') {
      const inn = facilities.find(
        (f) => f.facilityId === 'portal' && f.portalRole === 'in' && f.portalPairIndex === here.portalPairIndex,
      );
      if (inn) dish = evaluatePortalTransfer(dish, inn, here);
    }
    dish = occupy(dish, here, snap, facilities);

    let advanced = false;
    for (const out of outgoingTargets(facilities, here)) {
      const nextFac = findAt(facilities, out.col, out.row);
      if (inCounter(out.col, out.row)) {
        queue.push({
          col: out.col,
          row: out.row,
          dish: cloneDishEvalState(dish),
          steps: node.steps + 1,
        });
        advanced = true;
        continue;
      }
      if (nextFac && isReceiver(nextFac) && canAcceptFrom(nextFac, out.fromDir)) {
        queue.push({
          col: out.col,
          row: out.row,
          dish: cloneDishEvalState(dish),
          steps: node.steps + 1,
        });
        advanced = true;
      }
    }
    if (!advanced) traces.push(snapshotLine(stove, lineIndex, dish, false));
  }

  return traces;
}

function collectLines(snap: EngineSnapshot): LineTrace[] {
  const facilities = cloneFacilities(snap);
  const stoves = facilities.filter((f) => f.category === 'stove');
  const originCount = new Map<FacilityId, number>();
  const lines: LineTrace[] = [];
  for (const stove of stoves) {
    const next = (originCount.get(stove.facilityId) ?? 0) + 1;
    originCount.set(stove.facilityId, next);
    lines.push(...searchStoveLines(snap, facilities, stove, next));
  }
  return lines;
}

function containsAll(processed: readonly FacilityId[], required: readonly FacilityId[]): boolean {
  return required.every((id) => processed.includes(id));
}

function requiredPresentCount(processed: readonly FacilityId[], required: readonly FacilityId[]): number {
  return required.filter((id) => processed.includes(id)).length;
}

function isReverseOrder(processed: readonly FacilityId[], required: readonly FacilityId[]): boolean {
  if (required.length < 2) return false;
  if (!containsAll(processed, required)) return false;
  const first = processed.indexOf(required[0]!);
  const last = processed.indexOf(required[required.length - 1]!);
  return first >= 0 && last >= 0 && last < first;
}

function orderedPartialInsertable(processed: readonly FacilityId[], recipe: DishEvolutionRecipe): boolean {
  return requiredPresentCount(processed, recipe.required) === 1;
}

function procName(id: FacilityId): string {
  return FACILITIES[id]?.name ?? id;
}

function originShort(id: FacilityId): string {
  return ORIGIN_SHORT[id] ?? FACILITIES[id]?.name ?? id;
}

function lineLabel(line: LineTrace, originDishId: FacilityId): string {
  const short = originShort(originDishId);
  return line.lineIndex > 1 ? `第${line.lineIndex}条${short}线` : `${short}线`;
}

function connectNote(line: LineTrace): string {
  return line.reachedServer ? '' : '，请先接通派餐员';
}

function lockSuggestion(line: LineTrace, recipe: DishEvolutionRecipe): string {
  const lockedName = line.lockedEvolutionId ? DISH_EVOLUTIONS.find((r) => r.id === line.lockedEvolutionId)?.name : undefined;
  const origin = originShort(recipe.originDishId);
  if (lockedName) {
    return `现有${lineLabel(line, recipe.originDishId)}已锁定「${lockedName}」，请另起${origin}线或先拆改`;
  }
  return `请另起${origin}线制作「${recipe.name}」`;
}

function missingOneSuggestion(line: LineTrace, recipe: DishEvolutionRecipe): string {
  const have = recipe.required.find((id) => line.processedTypes.includes(id));
  const missing = recipe.required.find((id) => !line.processedTypes.includes(id));
  const where = lineLabel(line, recipe.originDishId);
  if (recipe.mode === 'ordered' && have && missing) {
    if (have === recipe.required[0]) {
      return `在${where}的${procName(have)}后接${procName(missing)}${connectNote(line)}`;
    }
    return `在${where}的${procName(have)}前接${procName(missing)}${connectNote(line)}`;
  }
  if (missing) return `在${where}补上${procName(missing)}${connectNote(line)}`;
  return `在${where}补齐剩余工序${connectNote(line)}`;
}

function wrongOrderSuggestion(line: LineTrace, recipe: DishEvolutionRecipe): string {
  const names = recipe.required.map((id) => procName(id));
  const lockedName = line.lockedEvolutionId
    ? DISH_EVOLUTIONS.find((r) => r.id === line.lockedEvolutionId)?.name
    : undefined;
  const swap = `互换${names[1] ?? ''}与${names[0] ?? ''}顺序（先${names[0] ?? ''}再${names[1] ?? ''}）`;
  if (lockedName && lockedName !== recipe.name) {
    return `顺序不符，该线已锁定「${lockedName}」，${swap}可改做此菜`;
  }
  return `${swap}`;
}

function unpreparedSuggestion(recipe: DishEvolutionRecipe, lockedLine?: LineTrace): string {
  if (lockedLine?.lockedEvolutionId && lockedLine.lockedEvolutionId !== recipe.id) {
    return lockSuggestion(lockedLine, recipe);
  }
  const origin = FACILITIES[recipe.originDishId]?.name ?? recipe.originDishId;
  const steps = recipe.required.map((id) => procName(id)).join(' + ');
  return `需「${origin}」+ ${steps}`;
}

interface LineJudgement {
  status: CookbookRecipeStatus;
  line: LineTrace;
  suggestion: string;
  lockedByOtherName?: string;
}

function judgeLine(line: LineTrace, recipe: DishEvolutionRecipe): LineJudgement | null {
  if (line.originDishId !== recipe.originDishId) return null;

  if (line.lockedEvolutionId === recipe.id && line.reachedServer) {
    return {
      status: 'craftable',
      line,
      suggestion: `当前${lineLabel(line, recipe.originDishId)}已能做出「${recipe.name}」`,
    };
  }

  const lockedOther = Boolean(line.lockedEvolutionId && line.lockedEvolutionId !== recipe.id);
  const lockedName = lockedOther
    ? DISH_EVOLUTIONS.find((r) => r.id === line.lockedEvolutionId)?.name
    : undefined;

  if (recipe.mode === 'ordered' && isReverseOrder(line.processedTypes, recipe.required)) {
    return {
      status: 'wrong_order',
      line,
      suggestion: wrongOrderSuggestion(line, recipe),
      lockedByOtherName: lockedName,
    };
  }

  if (
    !lockedOther &&
    line.lockedEvolutionId === undefined &&
    orderedPartialInsertable(line.processedTypes, recipe) &&
    requiredPresentCount(line.processedTypes, recipe.required) === 1
  ) {
    return {
      status: 'missing_one',
      line,
      suggestion: missingOneSuggestion(line, recipe),
    };
  }

  if (lockedOther) {
    return {
      status: 'unprepared',
      line,
      suggestion: lockSuggestion(line, recipe),
      lockedByOtherName: lockedName,
    };
  }

  return {
    status: 'unprepared',
    line,
    suggestion: unpreparedSuggestion(recipe),
  };
}

function better(a: LineJudgement, b: LineJudgement): LineJudgement {
  if (STATUS_RANK[a.status] !== STATUS_RANK[b.status]) {
    return STATUS_RANK[a.status] > STATUS_RANK[b.status] ? a : b;
  }
  if (a.line.reachedServer !== b.line.reachedServer) return a.line.reachedServer ? a : b;
  return a;
}

function analyzeRecipe(
  recipe: DishEvolutionRecipe,
  lines: LineTrace[],
  discovered: ReadonlyArray<DishEvolutionId>,
): CookbookEntryView {
  const originName = FACILITIES[recipe.originDishId]?.name ?? recipe.originDishId;
  if (discovered.includes(recipe.id)) {
    return {
      id: recipe.id,
      name: recipe.name,
      originDishId: recipe.originDishId,
      originName,
      mode: recipe.mode,
      required: recipe.required.slice(),
      status: 'discovered',
      effectText: recipe.effectText,
      badgeChar: recipe.badgeChar,
      badgeColor: recipe.badgeColor,
      suggestion: `本局已出餐发现「${recipe.name}」`,
      isRecommended: false,
    };
  }

  const judgements = lines
    .map((line) => judgeLine(line, recipe))
    .filter((j): j is LineJudgement => j !== null);

  let best: LineJudgement | null = null;
  for (const judgement of judgements) {
    best = best ? better(best, judgement) : judgement;
  }

  const lockedFallback = judgements.find((j) => j.lockedByOtherName);
  const status = best?.status ?? 'unprepared';
  const suggestion =
    best?.suggestion ??
    unpreparedSuggestion(recipe, lockedFallback?.line);

  return {
    id: recipe.id,
    name: recipe.name,
    originDishId: recipe.originDishId,
    originName,
    mode: recipe.mode,
    required: recipe.required.slice(),
    status,
    effectText: recipe.effectText,
    badgeChar: recipe.badgeChar,
    badgeColor: recipe.badgeColor,
    lockedByOtherName: best?.lockedByOtherName ?? lockedFallback?.lockedByOtherName,
    suggestion,
    isRecommended: false,
  };
}

function pickRecommended(entries: CookbookEntryView[]): void {
  const order: CookbookRecipeStatus[] = ['craftable', 'missing_one', 'wrong_order', 'unprepared'];
  for (const status of order) {
    const hit = entries.find((e) => e.status === status);
    if (hit) {
      hit.isRecommended = true;
      return;
    }
  }
}

function computeAnalysis(snap: EngineSnapshot): CookbookAnalysis {
  const lines = collectLines(snap);
  const entries = DISH_EVOLUTIONS.filter((r) => r.enabled).map((recipe) =>
    analyzeRecipe(recipe, lines, snap.discoveredEvolutions),
  );
  pickRecommended(entries);
  return {
    signature: cookbookSignature(snap),
    discoveredCount: snap.discoveredEvolutions.length,
    totalCount: entries.length,
    entries,
  };
}

export function analyzeCookbook(snap: EngineSnapshot): CookbookAnalysis {
  const signature = cookbookSignature(snap);
  if (cacheAnalysis && cacheSignature === signature) return cacheAnalysis;
  computeCount += 1;
  cacheSignature = signature;
  cacheAnalysis = computeAnalysis(snap);
  return cacheAnalysis;
}
