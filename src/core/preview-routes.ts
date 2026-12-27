import { opposite } from './constants';
import {
  cloneDishEvalState,
  createBaseDishState,
  dishVisitKey,
  evaluateCellStep,
  evaluatePortalTransfer,
  flavorTagsForPreview,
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
import type { Direction, EngineSnapshot, FacilityInstance } from './types';
import { serverTasteMult } from '../data/facilities';

export const PREVIEW_NODE_BUDGET = 256;
export const PREVIEW_STEP_BUDGET = 24;
export const PREVIEW_PATH_BUDGET = 16;

export interface ServerRouteEstimate {
  serverId: number;
  col: number;
  tastes: number[];
  minTaste: number;
  maxTaste: number;
  flavors: string[];
  fed: boolean;
  cycleNoExit: boolean;
  overBudget: boolean;
  canMakeCuminFireBao: boolean;
  doubleYolkNote: boolean;
  label: string;
}

interface SearchNode {
  col: number;
  row: number;
  dish: DishEvalState;
  steps: number;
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

function occupyPreview(
  dish: DishEvalState,
  facility: FacilityInstance,
  snap: EngineSnapshot,
): DishEvalState {
  return evaluateCellStep({
    dish,
    facility,
    allFacilities: snap.facilities,
    specialTiles: snap.specialTiles,
    recipes: snap.recipes,
    wokFrenzyActive: snap.wokFrenzyTimer > 0,
  }).nextDish;
}

function reverseReachHasCycle(snap: EngineSnapshot, server: FacilityInstance): boolean {
  const seen = new Set<string>();
  const stack: FacilityInstance[] = [];
  const below = findAt(snap.facilities as FacilityInstance[], server.col, 1);
  if (below && canAcceptFrom(server, 'S')) stack.push(below);
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur) break;
    const key = `${cur.col},${cur.row}`;
    if (seen.has(key)) return true;
    seen.add(key);
    for (const src of snap.facilities) {
      if (src.row < 1) continue;
      const outs = outgoingTargets(snap.facilities as FacilityInstance[], src as FacilityInstance);
      if (outs.some((o) => o.col === cur.col && o.row === cur.row && canAcceptFrom(cur, o.fromDir))) {
        stack.push(src as FacilityInstance);
      }
    }
  }
  return false;
}

export function estimateServerRoutes(snap: EngineSnapshot, server: FacilityInstance): ServerRouteEstimate {
  const facilities = snap.facilities.map((f) => ({ ...f })) as FacilityInstance[];
  pairPortals(facilities);
  const tastes: number[] = [];
  const flavorSet = new Set<string>();
  let canMakeCuminFireBao = false;
  let doubleYolkNote = false;
  let overBudget = false;
  let nodes = 0;
  const seen = new Set<string>();

  const stoves = facilities.filter((f) => f.category === 'stove');
  for (const stove of stoves) {
    const startDish = createBaseDishState({
      stove,
      recipes: snap.recipes,
      wokFrenzyActive: snap.wokFrenzyTimer > 0,
      applyDoubleYolk: false,
    });
    if (stove.facilityId === 'stove_baozi' && stove.star === 3) doubleYolkNote = true;
    const queue: SearchNode[] = [];
    const startOuts = outgoingTargets(facilities, stove);
    for (const out of startOuts) {
      queue.push({ col: out.col, row: out.row, dish: cloneDishEvalState(startDish), steps: 1 });
    }
    while (queue.length > 0) {
      const node = queue.shift();
      if (!node) break;
      nodes += 1;
      if (nodes > PREVIEW_NODE_BUDGET) {
        overBudget = true;
        break;
      }
      if (node.steps > PREVIEW_STEP_BUDGET) continue;
      const visit = dishVisitKey(node.col, node.row, node.dish);
      if (seen.has(visit)) continue;
      seen.add(visit);

      if (inCounter(node.col, node.row)) {
        const srv = findAt(facilities, node.col, 0);
        if (srv && srv.id === server.id && canAcceptFrom(srv, 'S')) {
          const taste = Math.round(node.dish.stats.taste * serverTasteMult(server.facilityId, server.star));
          tastes.push(taste);
          for (const tag of flavorTagsForPreview(node.dish.stats, snap.recipes)) flavorSet.add(tag);
          if (node.dish.evolutionId === 'evo_cumin_fire_bao') canMakeCuminFireBao = true;
          if (tastes.length >= PREVIEW_PATH_BUDGET) {
            overBudget = true;
            break;
          }
        }
        continue;
      }

      const here = findAt(facilities, node.col, node.row);
      if (!here || !isReceiver(here)) continue;
      let dish = cloneDishEvalState(node.dish);
      dish.col = node.col;
      dish.row = node.row;
      if (here.facilityId === 'portal' && here.portalRole === 'out') {
        const inn = facilities.find(
          (f) => f.facilityId === 'portal' && f.portalRole === 'in' && f.portalPairIndex === here.portalPairIndex,
        );
        if (inn) dish = evaluatePortalTransfer(dish, inn, here);
      }
      dish = occupyPreview(dish, here, { ...snap, facilities });
      if (dish.evolutionId === 'evo_cumin_fire_bao') canMakeCuminFireBao = true;
      for (const out of outgoingTargets(facilities, here)) {
        const nextFac = findAt(facilities, out.col, out.row);
        if (inCounter(out.col, out.row)) {
          queue.push({
            col: out.col,
            row: out.row,
            dish: cloneDishEvalState(dish),
            steps: node.steps + 1,
          });
          continue;
        }
        if (nextFac && isReceiver(nextFac) && canAcceptFrom(nextFac, out.fromDir)) {
          queue.push({
            col: out.col,
            row: out.row,
            dish: cloneDishEvalState(dish),
            steps: node.steps + 1,
          });
        }
      }
    }
    if (overBudget) break;
  }

  const unique = [...new Set(tastes)].sort((a, b) => a - b);
  const fed = unique.length > 0;
  const cycleNoExit =
    !fed && (reverseReachHasCycle(snap, server) || Object.values(snap.flowMap).includes('cycle'));
  let label = '未供餐';
  if (overBudget && unique.length === 0) label = '多路，点选查看';
  else if (overBudget && unique.length > 0) label = '多路，点选查看';
  else if (cycleNoExit) label = '循环无出口';
  else if (!fed) label = '未供餐';
  else if (unique.length === 1) label = `单份美味 ${unique[0]}`;
  else label = `单份美味 ${unique[0]}~${unique[unique.length - 1]}`;
  if (canMakeCuminFireBao && fed && !overBudget) label = `${label} · 可制作：孜然火烤包`;
  if (doubleYolkNote && fed && !overBudget) label = `${label} · 含25%双黄`;

  return {
    serverId: server.id,
    col: server.col,
    tastes: unique,
    minTaste: unique[0] ?? 0,
    maxTaste: unique[unique.length - 1] ?? 0,
    flavors: [...flavorSet],
    fed,
    cycleNoExit,
    overBudget,
    canMakeCuminFireBao,
    doubleYolkNote,
    label,
  };
}

export function estimateAllServers(snap: EngineSnapshot): ServerRouteEstimate[] {
  return snap.facilities.filter((f) => f.category === 'server').map((srv) => estimateServerRoutes(snap, srv as FacilityInstance));
}

export function layoutSignature(snap: EngineSnapshot): string {
  const fac = snap.facilities
    .map((f) => `${f.id}:${f.facilityId}:${f.star}:${f.col}:${f.row}:${f.dir}:${f.portalRole ?? ''}`)
    .join(';');
  const tiles = snap.specialTiles.map((t) => `${t.col},${t.row},${t.kind}`).join(';');
  return `${snap.wave}|${fac}|${tiles}|${snap.recipes.join(',')}`;
}
