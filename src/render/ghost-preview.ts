import { BASE_BELT_SPEED, cellCenter, GRID_COLS, opposite, TILE } from '../core/constants';
import {
  cloneDishEvalState,
  createBaseDishState,
  evaluateCellStep,
  evaluatePortalTransfer,
  type DishEvalState,
} from '../core/dish-eval';
import { canAcceptFrom, findAt, inCounter, isReceiver, neighbor, pairedOut, splitterExits } from '../core/grid';
import { estimateAllServers, layoutSignature, type ServerRouteEstimate } from '../core/preview-routes';
import type { Direction, EngineSnapshot, FacilityInstance } from '../core/types';
import { beltSpeed, FACILITIES } from '../data/facilities';
import type { AssetManager } from './assets';
import { trackPosition } from './conveyor';
import { SERVER_LABEL_Y } from './viewport';

export interface GhostDish {
  id: number;
  col: number;
  row: number;
  progress: number;
  entry: Direction | null;
  dir: Direction;
  taste: number;
  spice: number;
  chill: number;
  oil: number;
  chew: number;
  stink: number;
  glamour: number;
  hopLabel: string | null;
  hopTimer: number;
  eval: DishEvalState;
}

export interface ServerEstimate {
  serverId: number;
  col: number;
  taste: number;
  flavors: string[];
  fed: boolean;
  label: string;
  minTaste: number;
  maxTaste: number;
  cycleNoExit: boolean;
  overBudget: boolean;
}

export function estimateServerShots(snap: EngineSnapshot): ServerEstimate[] {
  return estimateAllServers(snap).map(toServerEstimate);
}

function toServerEstimate(est: ServerRouteEstimate): ServerEstimate {
  return {
    serverId: est.serverId,
    col: est.col,
    taste: est.minTaste,
    flavors: est.flavors,
    fed: est.fed,
    label: est.label,
    minTaste: est.minTaste,
    maxTaste: est.maxTaste,
    cycleNoExit: est.cycleNoExit,
    overBudget: est.overBudget,
  };
}

function tileSpeed(snap: EngineSnapshot, f: FacilityInstance): number {
  let spd = f.category === 'processor' && f.facilityId !== 'proc_spotlight' ? BASE_BELT_SPEED : beltSpeed(f.facilityId, f.star);
  const slide = snap.specialTiles.some((t) => t.col === f.col && t.row === f.row && t.kind === 'slide');
  if (slide && (f.facilityId === 'belt_normal' || f.facilityId === 'belt_turbo' || FACILITIES[f.facilityId].aisle)) {
    spd *= 1.75;
  }
  return spd;
}

function occupyGhost(snap: EngineSnapshot, dish: GhostDish, target: FacilityInstance): void {
  const next = evaluateCellStep({
    dish: dish.eval,
    facility: target,
    allFacilities: snap.facilities,
    specialTiles: snap.specialTiles,
    recipes: snap.recipes,
    wokFrenzyActive: snap.wokFrenzyTimer > 0,
  }).nextDish;
  dish.hopLabel = next.evolutionId && !dish.eval.evolutionId ? '进化' : null;
  dish.eval = next;
  dish.taste = next.stats.taste;
  dish.spice = next.stats.spice;
  dish.chill = next.stats.chill;
  dish.oil = next.stats.oil;
  dish.chew = next.stats.chew;
  dish.stink = next.stats.stink;
  dish.glamour = next.stats.glamour;
  dish.hopTimer = 0.45;
}

function previewExit(snap: EngineSnapshot, target: FacilityInstance): Direction | undefined {
  if (target.facilityId !== 'splitter') return target.dir;
  return splitterExits(target.dir).find((dir) => {
    const n = neighbor(target.col, target.row, dir);
    const next = findAt(snap.facilities, n.col, n.row);
    if (inCounter(n.col, n.row)) return next?.category === 'server';
    return next && isReceiver(next) && canAcceptFrom(next, opposite(dir));
  });
}

export class GhostPreview {
  private dishes: GhostDish[] = [];
  private spawnAcc = 0;
  private nextId = 1;
  private lastSignature = '';
  estimates: ServerEstimate[] = [];
  routes: ServerRouteEstimate[] = [];

  reset(): void {
    this.dishes = [];
    this.spawnAcc = 0;
    this.lastSignature = '';
    this.estimates = [];
    this.routes = [];
  }

  dishCount(): number {
    return this.dishes.length;
  }

  update(snap: EngineSnapshot, dt: number): void {
    if (snap.phase !== 'build') {
      if (this.lastSignature) this.reset();
      return;
    }
    const pausedDt = snap.paused ? 0 : dt;
    const signature = `${layoutSignature(snap)}|${snap.wokFrenzyTimer > 0}`;
    if (signature !== this.lastSignature) {
      this.lastSignature = signature;
      this.dishes = [];
      this.spawnAcc = 2.05;
      this.routes = estimateAllServers(snap);
      this.estimates = this.routes.map(toServerEstimate);
    }
    this.spawnAcc += pausedDt;
    if (this.spawnAcc >= 2.2) {
      this.spawnAcc = 0;
      for (const stove of snap.facilities) {
        if (stove.category !== 'stove') continue;
        const flow = snap.flowMap[`${stove.col},${stove.row}`];
        if (flow !== 'connected' && flow !== 'cycle') continue;
        const evalDish = createBaseDishState({
          stove,
          recipes: snap.recipes,
          wokFrenzyActive: snap.wokFrenzyTimer > 0,
          applyDoubleYolk: false,
        });
        this.dishes.push({
          id: this.nextId,
          col: stove.col,
          row: stove.row,
          progress: 0,
          entry: null,
          dir: stove.dir,
          taste: evalDish.stats.taste,
          spice: evalDish.stats.spice,
          chill: evalDish.stats.chill,
          oil: evalDish.stats.oil,
          chew: evalDish.stats.chew,
          stink: evalDish.stats.stink,
          glamour: evalDish.stats.glamour,
          hopLabel: null,
          hopTimer: 0,
          eval: evalDish,
        });
        this.nextId += 1;
      }
    }

    const next: GhostDish[] = [];
    for (const dish of this.dishes) {
      const here = findAt(snap.facilities, dish.col, dish.row);
      const speed = here ? tileSpeed(snap, here as FacilityInstance) : 1.6;
      dish.progress += speed * pausedDt;
      if (dish.hopTimer > 0) dish.hopTimer = Math.max(0, dish.hopTimer - pausedDt);
      if (dish.progress < 1) {
        next.push(dish);
        continue;
      }
      if (!here) continue;
      if (here.facilityId === 'portal' && here.portalRole === 'in') {
        const out = pairedOut(snap.facilities as FacilityInstance[], here as FacilityInstance);
        if (!out) continue;
        dish.eval = evaluatePortalTransfer(dish.eval, here, out);
        dish.col = out.col;
        dish.row = out.row;
        dish.progress = 0;
        dish.entry = null;
        dish.dir = out.dir;
        occupyGhost(snap, dish, out as FacilityInstance);
        next.push(dish);
        continue;
      }
      const chosenDir = dish.dir;
      const n = neighbor(dish.col, dish.row, chosenDir);
      if (inCounter(n.col, n.row) && here.row === 1 && chosenDir === 'N') {
        continue;
      }
      const target = findAt(snap.facilities, n.col, n.row);
      if (!target || !isReceiver(target) || !canAcceptFrom(target, opposite(chosenDir))) continue;
      const exit = previewExit(snap, target);
      if (!exit) continue;
      dish.col = target.col;
      dish.row = target.row;
      dish.progress = 0;
      dish.entry = opposite(chosenDir);
      dish.dir = exit;
      dish.eval = cloneDishEvalState(dish.eval);
      occupyGhost(snap, dish, target as FacilityInstance);
      next.push(dish);
    }
    this.dishes = next;
  }

  drawDishes(ctx: CanvasRenderingContext2D, snap: EngineSnapshot, assets: AssetManager): void {
    if (snap.phase !== 'build') return;
    ctx.save();
    for (const dish of this.dishes) {
      const progress = Math.min(1, dish.progress);
      const { x, y } = trackPosition(dish.col, dish.row, dish.entry, dish.dir, progress);
      // Fade out at the counter lip, before reaching the inventory label.
      const serving = dish.row === 1 && dish.dir === 'N';
      ctx.globalAlpha = serving ? 0.88 * (1 - progress ** 6) : 0.88;
      const fried = dish.oil >= 20 && dish.eval.kind !== 'hotpot' && dish.eval.kind !== 'sample_box';
      const kind = fried ? 'fried_combo' : dish.eval.kind;
      const sprite = assets.get(`dish_${kind}`);
      ctx.fillStyle = '#34231c';
      ctx.beginPath();
      ctx.ellipse(x, y + 4, 14, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = dish.eval.evolutionId ? '#ffcf56' : '#fff6de';
      ctx.beginPath();
      ctx.ellipse(x, y + 2, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      if (sprite) ctx.drawImage(sprite, x - 13, y - 16, 26, 26);
      if (dish.eval.processedTypes.includes('proc_cumin')) {
        ctx.fillStyle = '#b06b17';
        ctx.fillRect(x - 2, y - 2, 2, 2);
        ctx.fillRect(x + 3, y + 1, 2, 2);
      }
    }
    ctx.restore();
  }

  drawEstimates(ctx: CanvasRenderingContext2D, snap: EngineSnapshot): void {
    if (snap.phase !== 'build') return;
    for (const dish of this.dishes) {
      if (!dish.hopLabel || dish.hopTimer <= 0) continue;
      const { x, y } = cellCenter(dish.col, dish.row);
      const side = [1, -1].find((d) => {
        const col = dish.col + d;
        return col >= 0 && col < GRID_COLS && !findAt(snap.facilities, col, dish.row)
          && !snap.specialTiles.some((tile) => tile.col === col && tile.row === dish.row);
      });
      ctx.save();
      ctx.translate(x + (side ? side * TILE * 0.78 : 0), y + (side ? -8 : 0));
      ctx.globalAlpha = Math.min(1, dish.hopTimer * 6);
      ctx.fillStyle = '#773416';
      ctx.beginPath();
      ctx.roundRect(-18, -9, 36, 18, 6);
      ctx.fill();
      ctx.fillStyle = '#ffe08a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(dish.hopLabel, 0, 4);
      ctx.restore();
    }
    for (const est of this.estimates) {
      const c = cellCenter(est.col, 0);
      const compact = this.estimates.some((other) => Math.abs(other.col - est.col) === 1);
      const width = compact ? 66 : 110;
      const taste = est.minTaste === est.maxTaste ? `${est.minTaste}` : `${est.minTaste}~${est.maxTaste}`;
      const label = est.overBudget ? '多路，点选查看'
        : est.cycleNoExit ? '循环无出口'
        : !est.fed ? '未供餐'
        : compact ? `美味 ${taste}` : `单份美味 ${taste} ${est.flavors.join('')}`.trim();
      ctx.save();
      ctx.fillStyle = 'rgba(55,26,12,0.92)';
      ctx.beginPath();
      ctx.roundRect(c.x - width / 2, SERVER_LABEL_Y, width, 21, 7);
      ctx.fill();
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = est.fed ? '#ffe6a8' : '#ffb69a';
      ctx.fillText(label, c.x, SERVER_LABEL_Y + 15, width - 6);
      ctx.restore();
    }
  }
}
