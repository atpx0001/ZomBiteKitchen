import {
  AWNING_Y0,
  cellCenter,
  colCenterX,
  opposite,
  RAIN_RADIUS,
  REFRESH_COST,
  SPAWN_Y,
  VIEW_H,
  VIEW_W,
} from '../core/constants';
import { computeCookbookLayout, debugHudEnabled, getUiLayout, getViewportMetrics } from './viewport';
import { analyzeCookbook, type CookbookAnalysis, type CookbookRecipeStatus } from '../core/cookbook-eval';
import { evolutionRecipe } from '../data/evolutions';
import { canAcceptFrom, inGrid, neighbor, pairedOut, splitterExits } from '../core/grid';
import { previewShopBuy, type ShopBuyPreview } from '../core/shop';
import type { Direction, DishEntity, EngineSnapshot, FacilityInstance, Quality } from '../core/types';
import {
  beltSpeed,
  FACILITIES,
  facilityDesc,
  getFacilityDetail,
  refundValue,
  serverMag,
  serverRange,
  spotlightLen,
} from '../data/facilities';
import type { ShopModalState } from '../ui/ui-controller';
import { RECIPES } from '../data/recipes';
import { WAVE_SPAWNS } from '../data/waves';
import { ZOMBIES } from '../data/zombies';
import { AssetManager } from './assets';
import { GhostPreview } from './ghost-preview';
import { drawKitchenFloor, drawOccupiedInlays, drawServiceCounter } from './kitchen-art';
import { drawConveyor, drawProcessor, trackPosition } from './conveyor';
import { ASSET_MANIFEST } from './asset-manifest';
import { Camera } from './camera';
import { GATE_Y, placeOnStreet, projectStreet, streetArc } from './street';
import { createGateOpenings, gateBarAlpha } from './street-gate';
import {
  drawAwning,
  drawDish,
  drawFacility,
  drawKitchenFallback,
  drawRounded,
  drawStreetFallback,
  drawZombie,
} from './cartoon-sprites';
import { CombatVfxDirector } from './vfx-director';
import {
  zombieBarLift,
  zombieBarY,
  zombieDisplayRatio,
  zombieLift,
  zombieShadowY,
  zombieSpriteYOff,
  zombieVipY,
} from './zombie-overlay';

export interface UiRenderOverlay {
  beltPaintMode: boolean;
  beltEraseMode: boolean;
  muted: boolean;
  showDebug: boolean;
  dragGhost: { facilityId: FacilityInstance['facilityId']; star: 1 | 2 | 3; dir: Direction; screenX: number; screenY: number; hoverCell: { col: number; row: number } | null; valid: boolean } | null;
  sellHover: boolean;
  peekStreet: boolean;
  recipeCardOpen: boolean;
  cookbookOpen: boolean;
  tutorialText: string | null;
  tutorialTarget: { x: number; y: number } | null;
  tutorialCell: { col: number; row: number } | null;
  disconnectWarning: string | null;
  skipTutorialVisible: boolean;
  colorblind: boolean;
  reducedMotion: boolean;
  discoveryToast: { text: string; life: number } | null;
  receiptOpen: boolean;
  comboStamp: { tier: 3 | 5 | 10; life: number } | null;
  lanternLit: boolean;
  wave2RecommendSlot: number | null;
  warnCells: Array<{ col: number; row: number }>;
  biteFlash: number;
  spotlightHover: { col: number; row: number; star: 1 | 2 | 3; dir: Direction } | null;
  supplyState: Record<number, 'ok' | 'starve' | 'full'>;
}

const QUALITY_COLOR: Record<Quality, string> = {
  white: '#d9d2c5',
  green: '#52c47d',
  blue: '#4da6ff',
  purple: '#b97aff',
  gold: '#ffd24a',
};

const QUALITY_BG: Record<Quality, string> = {
  white: '#5b4331',
  green: '#2b5940',
  blue: '#27476e',
  purple: '#4a3168',
  gold: '#6e5218',
};

// Build panel layout constants shared with UiController
export const UI_LAYOUT = {
  infoY: 1208,
  benchY: 1258,
  benchH: 54,
  benchX: (i: number) => 16 + i * 108,
  benchW: 98,
  rotBtn: { x: 344, y: 1258, w: 58, h: 54 },
  undoBtn: { x: 406, y: 1258, w: 58, h: 54 },
  sellBtn: { x: 468, y: 1258, w: 56, h: 54 },
  beltBtn: { x: 16, y: 1322, w: 86, h: 112 },
  shopY: 1322,
  shopH: 112,
  shopX: (i: number) => 112 + i * 104,
  shopW: 96,
  refreshBtn: { x: 16, y: 1446, w: 168, h: 52 },
  startBtn: { x: 196, y: 1446, w: 328, h: 52 },
  portalBtn: { x: 334, y: 1212, w: 120, h: 32 },
  restartBtn: { x: 160, y: 556, w: 220, h: 50 },
};

export const SHOP_MODAL_LAYOUT = {
  card: { x: 36, y: 150, w: 468, h: 610 },
  closeBtn: { x: 454, y: 158, w: 42, h: 42 },
  lockBtn: { x: 56, y: 682, w: 132, h: 52 },
  buyBtn: { x: 202, y: 682, w: 282, h: 52 },
  placedCloseBtn: { x: 294, y: 682, w: 190, h: 52 },
  selectedDetailBtnW: 56,
  selectedDetailBtnH: 28,
} as const;

export function selectedDetailBtnRect(): { x: number; y: number; w: number; h: number } {
  const layout = getUiLayout();
  return {
    x: 16 + 508 - 8 - SHOP_MODAL_LAYOUT.selectedDetailBtnW,
    y: layout.infoY + 5,
    w: SHOP_MODAL_LAYOUT.selectedDetailBtnW,
    h: SHOP_MODAL_LAYOUT.selectedDetailBtnH,
  };
}

function ctxMeasure(ctx: CanvasRenderingContext2D, text: string): number {
  if (typeof ctx.measureText === 'function') return ctx.measureText(text).width;
  return text.length * 8;
}

export function wrapCjkText(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  if (!text || maxWidth <= 0 || maxLines <= 0) return [];
  const lines: string[] = [];
  let current = '';
  const chars = Array.from(text);
  let i = 0;
  while (i < chars.length && lines.length < maxLines) {
    const ch = chars[i]!;
    const next = current + ch;
    if (current && measureWidth(next) > maxWidth) {
      lines.push(current);
      current = '';
      continue;
    }
    current = next;
    i += 1;
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
    current = '';
  }
  const overflow = i < chars.length || current.length > 0;
  if (overflow && lines.length > 0) {
    let last = lines[lines.length - 1]!;
    while (last.length > 0 && measureWidth(`${last}…`) > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

export function ellipsizeCjk(measureWidth: (text: string) => number, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  if (measureWidth(text) <= maxWidth) return text;
  let out = text;
  while (out.length > 0 && measureWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.length === 0 ? '…' : `${out}…`;
}

function isTrackLike(f: FacilityInstance): boolean {
  return (
    f.facilityId === 'belt_normal' ||
    f.facilityId === 'belt_turbo' ||
    f.facilityId === 'splitter' ||
    (f.category === 'processor' && f.facilityId !== 'proc_spotlight')
  );
}

function incomingDirsFor(facilities: readonly FacilityInstance[], target: FacilityInstance): Direction[] {
  const dirs: Direction[] = [];
  for (const src of facilities) {
    if (src.row < 1 || src.id === target.id) continue;
    if (src.facilityId === 'proc_spotlight') continue;
    if (src.facilityId === 'portal' && src.portalRole !== 'out') continue;
    if (src.facilityId === 'splitter') {
      for (const exit of splitterExits(src.dir)) {
        const n = neighbor(src.col, src.row, exit);
        if (n.col === target.col && n.row === target.row && canAcceptFrom(target, opposite(exit))) {
          dirs.push(opposite(exit));
        }
      }
      continue;
    }
    const n = neighbor(src.col, src.row, src.dir);
    if (n.col === target.col && n.row === target.row && canAcceptFrom(target, opposite(src.dir))) {
      const from = opposite(src.dir);
      if (!dirs.includes(from)) dirs.push(from);
    }
  }
  return dirs;
}

function dishAssetKey(dish: DishEntity): string {
  if (dish.stats.oil >= 20 && dish.kind !== 'hotpot' && dish.kind !== 'sample_box') return 'dish_fried_combo';
  if (dish.kind === 'baozi') return 'dish_baozi';
  if (dish.kind === 'xiaolong') return 'dish_xiaolong';
  if (dish.kind === 'bone') return 'dish_bone';
  if (dish.kind === 'hotpot') return 'dish_hotpot';
  return 'dish_sample_box';
}

function spotlightBeamCells(f: FacilityInstance): Array<{ col: number; row: number; dir: Direction }> {
  const cells: Array<{ col: number; row: number; dir: Direction }> = [];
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
      cells.push({ col, row, dir });
    }
  }
  return cells;
}

const QUALITY_LABEL: Record<Quality, string> = {
  white: '普通',
  green: '优秀',
  blue: '稀有',
  purple: '史诗',
  gold: '传说',
};

function inScreenRect(px: number, py: number, r: { x: number; y: number; w: number; h: number }): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

function previewOwned(snap: EngineSnapshot, facilityId: FacilityInstance['facilityId']): ShopBuyPreview {
  return previewShopBuy(
    {
      gold: snap.gold,
      shop: [{ index: 0, facilityId, quality: FACILITIES[facilityId].quality, price: FACILITIES[facilityId].price, locked: false, sold: false }],
      bench: snap.bench,
      facilities: snap.facilities,
    },
    0,
    snap.phase,
  );
}

function shopBuyLabel(preview: ShopBuyPreview): string {
  if (preview.willMergeToStar === 3) return `购买并升 3★（${preview.price}g）`;
  if (preview.willMergeToStar === 2) return `购买并升 2★（${preview.price}g）`;
  return `购买（${preview.price}g）`;
}

function shopModalHint(preview: ShopBuyPreview, facilityId?: string): string {
  if (preview.disabledReason === 'INSUFFICIENT_GOLD') return `金币不足，还差 ${preview.goldShortfall} 金`;
  if (preview.disabledReason === 'STORAGE_FULL' && facilityId === 'portal') return '需预留 2 个空位放置进/出口';
  if (preview.disabledReason === 'STORAGE_FULL') return '放置区与备菜栏已满，无法购买';
  if (preview.disabledReason === 'SOLD') return '该商品已售出';
  if (preview.disabledReason === 'NOT_BUILD_PHASE') return '仅建造阶段可购买';
  if (preview.disabledReason === 'INVALID_SLOT') return '商店槽位无效';
  if (preview.needsDirectMerge && preview.willMergeToStar) return `满格直合，购入后升至 ${preview.willMergeToStar}★`;
  if (preview.willMergeToStar) return `购入后可合成 ${preview.willMergeToStar}★`;
  return '可购买并放入空位或备菜栏';
}

export function hitShopModal(px: number, py: number, mode: ShopModalState['mode']): 'mask' | 'close' | 'lock' | 'buy' | 'placedClose' | 'card' {
  if (inScreenRect(px, py, SHOP_MODAL_LAYOUT.closeBtn)) return 'close';
  if (mode === 'shop_slot') {
    if (inScreenRect(px, py, SHOP_MODAL_LAYOUT.lockBtn)) return 'lock';
    if (inScreenRect(px, py, SHOP_MODAL_LAYOUT.buyBtn)) return 'buy';
  } else if (inScreenRect(px, py, SHOP_MODAL_LAYOUT.placedCloseBtn)) {
    return 'placedClose';
  }
  if (inScreenRect(px, py, SHOP_MODAL_LAYOUT.card)) return 'card';
  return 'mask';
}

export function hitCookbook(px: number, py: number): 'mask' | 'close' | 'card' {
  const layout = computeCookbookLayout(getViewportMetrics());
  if (inScreenRect(px, py, layout.closeBtn)) return 'close';
  if (inScreenRect(px, py, layout.card)) return 'card';
  return 'mask';
}

const COOKBOOK_STATUS_LABEL: Record<CookbookRecipeStatus, string> = {
  discovered: '已出餐发现',
  craftable: '当前可制作',
  missing_one: '缺一道工序',
  wrong_order: '顺序不符',
  unprepared: '未配齐',
};

const COOKBOOK_STATUS_COLOR: Record<CookbookRecipeStatus, string> = {
  discovered: '#58c96c',
  craftable: '#ffd24a',
  missing_one: '#7ad7ff',
  wrong_order: '#ff8c78',
  unprepared: '#cbb89a',
};

export class Renderer {
  uiState: UiRenderOverlay = {
    beltPaintMode: false,
    beltEraseMode: false,
    muted: false,
    showDebug: false,
    dragGhost: null,
    sellHover: false,
    peekStreet: false,
    recipeCardOpen: false,
    cookbookOpen: false,
    tutorialText: null,
    tutorialTarget: null,
    tutorialCell: null,
    disconnectWarning: null,
    skipTutorialVisible: false,
    colorblind: false,
    reducedMotion: false,
    discoveryToast: null,
    receiptOpen: false,
    comboStamp: null,
    lanternLit: false,
    wave2RecommendSlot: null,
    warnCells: [],
    biteFlash: 0,
    spotlightHover: null,
    supplyState: {},
  };

  readonly ghosts = new GhostPreview();
  private gateOpenings?: Path2D;
  private lastDrawTime = 0;
  private visualTime = 0;

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly assets: AssetManager,
    private readonly camera: Camera,
    private readonly vfx: CombatVfxDirector,
  ) {}

  draw(
    snap: EngineSnapshot,
    time: number,
    shopModal: ShopModalState | null = null,
    opts?: { visualDt?: number; paused?: boolean },
  ): void {
    const ctx = this.ctx;
    const camY = this.camera.y;
    const shake = this.vfx.shakeOffset();
    const viewH = getViewportMetrics().viewH;
    const fallbackDt = this.lastDrawTime > 0 ? Math.min(0.05, Math.max(0, time - this.lastDrawTime)) : 0.016;
    const visualDt = opts?.visualDt ?? fallbackDt;
    const paused = opts?.paused ?? snap.paused;
    this.lastDrawTime = time;
    if (!paused) this.visualTime += visualDt;
    this.ghosts.update({ ...snap, paused }, paused ? 0 : visualDt);
    ctx.setTransform(ctx.canvas.width / VIEW_W, 0, 0, ctx.canvas.height / viewH, 0, 0);
    ctx.clearRect(0, 0, VIEW_W, viewH);
    ctx.save();
    ctx.translate(shake.x, shake.y - camY);

    this.drawL0(snap);
    this.drawL1(snap, time);
    this.drawL2(snap, time);
    this.drawL3(snap, time);
    this.drawL4(snap, time);
    this.drawKitchen(snap, time);
    this.ghosts.drawEstimates(ctx, snap);
    this.drawL5(snap, time);
    this.vfx.drawOverlay(ctx, 0, snap, this.assets);
    ctx.restore();

    this.vfx.drawScreenFx(ctx);
    this.drawBuildUi(snap, time);
    this.drawHud(snap);
    this.drawDragGhost(snap);
    this.drawModals(snap, shopModal);
  }

  private blit(key: string, x: number, y: number, w: number, h: number): boolean {
    const img = this.assets.get(key);
    if (!img) return false;
    this.ctx.drawImage(img, x, y, w, h);
    return true;
  }

  private drawL0(_snap: EngineSnapshot): void {
    if (this.blit('bg_street', 0, 0, 540, 740)) {
      this.gateOpenings ??= createGateOpenings();
    } else {
      drawStreetFallback(this.ctx);
    }
    if (!this.blit('bg_kitchen', 0, 740, 540, 920)) drawKitchenFallback(this.ctx);
  }

  private drawL1(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    for (const pool of snap.spicyPools) {
      ctx.save();
      placeOnStreet(ctx, pool.x, pool.y, this.gateOpenings);
      const pulse = 1 + Math.sin(time * 5 + pool.id) * 0.05;
      const sz = pool.radius * 2 * pulse;
      if (!this.blit('fx_spicy_pool', pool.x - sz / 2, pool.y - sz / 2, sz, sz)) {
        ctx.fillStyle = 'rgba(210,50,30,0.45)';
        ctx.beginPath();
        ctx.arc(pool.x, pool.y, pool.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    for (const z of snap.zombies) {
      ctx.save();
      placeOnStreet(ctx, z.x, z.y, this.gateOpenings);
      const r = z.isBoss ? 28 : 16;
      ctx.fillStyle = 'rgba(38,22,12,0.28)';
      ctx.beginPath();
      ctx.ellipse(z.x, zombieShadowY(z, time), r, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawL2(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    if (snap.rainAim) {
      ctx.strokeStyle = 'rgba(255,248,200,0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      streetArc(ctx, snap.rainAim.x, snap.rainAim.y, RAIN_RADIUS);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const drop of snap.sampleRainDrops) {
      ctx.save();
      placeOnStreet(ctx, drop.x, drop.y, this.gateOpenings);
      const shadow = 46 - drop.fallProgress * 30;
      ctx.fillStyle = 'rgba(40,22,10,0.18)';
      ctx.beginPath();
      ctx.ellipse(drop.x, drop.y + 8, shadow, shadow * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle =
        snap.rainFlavor === 'spice'
          ? 'rgba(255,96,46,0.9)'
          : snap.rainFlavor === 'oil'
            ? 'rgba(255,198,52,0.9)'
            : snap.rainFlavor === 'stink'
              ? 'rgba(158,240,102,0.9)'
              : snap.rainFlavor === 'chew'
                ? 'rgba(220,235,250,0.9)'
                : snap.rainFlavor === 'glamour'
                  ? 'rgba(230,184,255,0.9)'
                  : 'rgba(138,227,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(drop.x, drop.y, shadow, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const vip = snap.zombies.find((z) => z.id === snap.vipZombieId);
    if (vip) {
      ctx.save();
      placeOnStreet(ctx, vip.x, vip.y, this.gateOpenings);
      ctx.save();
      ctx.translate(vip.x, vip.y + 4);
      ctx.rotate(time * 2.2);
      ctx.strokeStyle = '#ff3355';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, 26 + Math.sin(time * 8) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      ctx.fillStyle = '#ff3355';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('VIP', vip.x, zombieVipY(vip, time));
      ctx.restore();
    }
    for (const f of snap.facilities) {
      if (f.facilityId === 'srv_sniper' && f.aimTargetZombieId && f.cookTimer > 0.25) {
        const z = snap.zombies.find((zz) => zz.id === f.aimTargetZombieId);
        if (!z) continue;
        const origin = cellCenter(f.col, f.row);
        ctx.strokeStyle = 'rgba(255,48,48,0.78)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y - 16);
        const target = projectStreet(z.x, z.y);
        ctx.lineTo(target.x, target.y - 8 * target.scale);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  private get bossHudY(): number {
    return this.uiState.showDebug ? 120 : 74;
  }

  private drawL3(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    const sorted = snap.zombies.slice().sort((a, b) => a.y - b.y);
    for (const z of sorted) {
      ctx.save();
      const ground = placeOnStreet(ctx, z.x, z.y, this.gateOpenings);
      const lift = zombieLift(z.y);
      const key =
        z.type === 'boss_woktank' && z.armor <= z.maxArmor * 0.5
          ? 'boss_woktank_broken'
          : z.type === 'boss_emperor' && z.enraged
            ? 'boss_emperor_enraged'
            : z.isBoss
              ? z.type
              : `zombie_${z.type}`;
      const spec = ASSET_MANIFEST[key];
      const img = spec ? this.assets.get(key) : null;
      const hitT = this.vfx.zombieHitFlash.get(z.id) ?? 0;
      const moving = !z.satisfied && z.freezeTimer <= 0 && z.slipTimer <= 0 && z.y < 738;
      const bob = zombieSpriteYOff(z, time);
      const sway = moving ? Math.sin(time * 7 + z.id) * 0.08 : 0;
      const satProgress = z.satisfied ? Math.min(1, 1 - z.satisfiedAnimTimer / (z.isBoss ? 1.2 : 0.65)) : 0;
      let sx = 1;
      let sy = 1;
      let rot = sway;
      let alpha = 1;
      let yOff = bob;
      if (hitT > 0) {
        const k = hitT / 0.14;
        sx = 1 + k * 0.18;
        sy = 1 - k * 0.15;
      }
      if (z.satisfied) {
        sx = 1 + satProgress * 0.35;
        sy = 1 + satProgress * 0.18;
        rot = satProgress * Math.PI * 1.6;
        yOff = -satProgress * 36;
        alpha = Math.max(0, 1 - satProgress * satProgress);
      }

      if (img && spec) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(z.x, z.y - lift + yOff);
        ctx.rotate(rot);
        ctx.scale(sx, sy);
        ctx.drawImage(img, -spec.logicalW * spec.anchorX, -spec.logicalH * spec.anchorY, spec.logicalW, spec.logicalH);
        if (hitT > 0) {
          ctx.globalAlpha = alpha * 0.42;
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(0, -spec.logicalH * 0.42, spec.logicalW * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        drawZombie(ctx, z, z.x, z.y - lift + yOff, time);
      }

      if (z.satisfied && z.type === 'fatty') {
        this.drawDinerComedy(z, time, lift, z.y - lift - 40);
      }

      if (!z.satisfied) {
        const bw = z.isBoss ? 68 : 40;
        const barY = zombieBarY(z, time);
        if (z.freezeTimer > 0) {
          ctx.fillStyle = 'rgba(130,224,255,0.42)';
          ctx.strokeStyle = '#d6f6ff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.roundRect(z.x - (z.isBoss ? 40 : 22), z.y - lift - (z.isBoss ? 70 : 44), z.isBoss ? 80 : 44, z.isBoss ? 78 : 48, 10);
          ctx.fill();
          ctx.stroke();
        } else if (z.chillTimer > 0) {
          ctx.strokeStyle = 'rgba(130,224,255,0.75)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(z.x, z.y - lift - 18, z.isBoss ? 36 : 20, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (z.burnTimer > 0) {
          const fh = 9 + Math.sin(time * 22 + z.id) * 3;
          ctx.fillStyle = '#ff6b2a';
          ctx.beginPath();
          ctx.moveTo(z.x - 10, barY + 14);
          ctx.quadraticCurveTo(z.x - 4, barY - fh, z.x + 2, barY + 12);
          ctx.quadraticCurveTo(z.x + 8, barY - fh + 2, z.x + 12, barY + 14);
          ctx.fill();
        }
        if (z.stinkStacks > 0) {
          ctx.fillStyle = 'rgba(148,238,88,0.45)';
          ctx.beginPath();
          ctx.arc(z.x + 16 + Math.sin(time * 5 + z.id) * 3, z.y - lift - 26, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#d9ff9e';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`臭${z.stinkStacks}`, z.x + 18, z.y - lift - 22);
        }
        // The fixed HUD already shows the boss's satiety and armor during entry.
        if (z.isBoss && this.camera.worldToScreen(barY) < this.bossHudY + 24 + 8) {
          ctx.restore();
          continue;
        }
        if (this.gateOpenings) ctx.globalAlpha *= gateBarAlpha(ground, zombieBarLift(z.isBoss));
        // Crisp rounded satiety bar
        const ratio = zombieDisplayRatio(z.satiety, z.maxSatiety);
        ctx.fillStyle = '#3a2012';
        ctx.beginPath();
        ctx.roundRect(z.x - bw / 2 - 1, barY - 1, bw + 2, 9, 4);
        ctx.fill();
        ctx.fillStyle = ratio > 0.7 ? '#ff8b3d' : '#ffd24a';
        if (ratio > 0) {
          ctx.beginPath();
          ctx.roundRect(z.x - bw / 2, barY, Math.max(4, bw * ratio), 7, 3);
          ctx.fill();
        }
        if (z.armor >= 10) {
          ctx.fillStyle = '#5c7288';
          ctx.strokeStyle = '#3a2012';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(z.x + bw / 2 + 2, barY - 2, 22, 12, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 9px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${Math.round(z.armor)}`, z.x + bw / 2 + 13, barY + 7);
        }
        this.drawDinerComedy(z, time, lift, barY);
        if (z.influencerTimer && z.influencerTimer > 0) {
          ctx.fillStyle = '#ffd24a';
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('👑', z.x, barY - 10);
          ctx.strokeStyle = `rgba(255,210,74,${0.55 + Math.sin(time * 8) * 0.35})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(z.x, z.y - lift - 8, z.isBoss ? 34 : 22, 0, Math.PI * 2);
          ctx.stroke();
          drawRounded(ctx, z.x - 28, barY - 24, 56, 10, 4, '#3a2012');
          ctx.fillStyle = '#ffd24a';
          ctx.fillRect(z.x - 27, barY - 23, Math.max(2, 54 * (z.influencerTimer / 14)), 8);
          ctx.fillStyle = '#fff8e8';
          ctx.font = 'bold 8px sans-serif';
          ctx.fillText(`探店悬赏 ${Math.ceil(z.influencerTimer)}s`, z.x, barY - 16);
        }
      }
      ctx.restore();
    }
  }

  private drawL4(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    const hpRatio = snap.signboardHp / snap.signboardMaxHp;
    const damaged = hpRatio < 0.35;
    if (!this.blit(damaged ? 'bg_awning_damaged' : 'bg_awning', 0, AWNING_Y0, 540, 120)) {
      drawAwning(ctx, damaged);
    }
    if (this.uiState.lanternLit) {
      for (let i = 0; i < 5; i += 1) {
        const lx = 70 + i * 100;
        ctx.fillStyle = '#ffb347';
        ctx.beginPath();
        ctx.ellipse(lx, AWNING_Y0 + 18, 8, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffe08a';
        ctx.fillRect(lx - 1, AWNING_Y0 + 6, 2, 8);
      }
    }
    const drag = this.uiState.dragGhost;
    drawServiceCounter(ctx, snap, !!drag && FACILITIES[drag.facilityId].category === 'server');
    for (const f of snap.facilities.filter((x) => x.category === 'server')) {
      const c = cellCenter(f.col, f.row);
      const recoil = this.vfx.serverRecoil.get(f.id) ?? 0;
      const sc = recoil > 0 ? 1 + (recoil / 0.18) * 0.14 : 1;
      const img = this.assets.get(f.facilityId);
      ctx.save();
      ctx.translate(c.x, c.y + (recoil > 0 ? (recoil / 0.18) * 5 : 0));
      ctx.scale(sc, 2 - sc);
      if (img) ctx.drawImage(img, -31, -32, 62, 62);
      else drawFacility(ctx, f, 0, 0);
      ctx.restore();
      this.drawStarBadge(c.x - 28, c.y - 28, f.star);
      // Magazine count pill + mini stacked plates
      const magCap = serverMag(f.facilityId);
      const count = f.magazine.length;
      const plates = Math.min(4, count);
      for (let i = 0; i < plates; i += 1) {
        ctx.fillStyle = '#fff9ee';
        ctx.strokeStyle = '#3a2012';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(c.x + 22, c.y + 10 - i * 4.5, 8, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = count === 0 ? 'rgba(90,32,22,0.85)' : 'rgba(42,24,12,0.85)';
      ctx.beginPath();
      ctx.roundRect(c.x - 19, c.y + 13, 38, 16, 6);
      ctx.fill();
      ctx.fillStyle = count >= magCap ? '#ffd24a' : '#fff8e8';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${count}/${magCap}`, c.x, c.y + 25);
      if (snap.phase === 'combat') {
        const state = this.uiState.supplyState[f.id] ?? 'ok';
        ctx.fillStyle = state === 'starve' ? '#ff4d4d' : state === 'full' ? '#ffd24a' : '#52c47d';
        ctx.beginPath();
        ctx.arc(c.x - 24, c.y + 22, 5, 0, Math.PI * 2);
        ctx.fill();
        if (state !== 'ok') {
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 8px sans-serif';
          ctx.fillText(state === 'starve' ? '断粮' : '满仓', c.x - 24, c.y + 34);
        }
      }

      if (f.id === snap.selectedFacilityId) {
        ctx.strokeStyle = '#ffe08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(c.x - 33, c.y - 33, 66, 66, 12);
        ctx.stroke();
        // Range preview arc when inspecting server in build phase
        if (snap.phase === 'build') {
          ctx.strokeStyle = 'rgba(255,224,120,0.45)';
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          streetArc(ctx, c.x, c.y, serverRange(f.facilityId), Math.PI);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
    void time;
  }

  private drawKitchen(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    const kitchenFacs = snap.facilities.filter((x) => x.row >= 1);
    drawKitchenFloor(ctx, this.assets.get('bg_kitchen'), snap, this.uiState.colorblind);
    for (const f of kitchenFacs) {
      const status = snap.flowMap[`${f.col},${f.row}`];
      if (status !== 'dead_end' && status !== 'unpaired') continue;
      const c = cellCenter(f.col, f.row);
      ctx.fillStyle = status === 'dead_end' ? '#d938284d' : '#efb42855';
      ctx.beginPath();
      ctx.roundRect(c.x - 33, c.y - 33, 66, 66, 7);
      ctx.fill();
    }

    // Spotlight beams beneath the production line.
    const hoverSpot = this.uiState.spotlightHover;
    if (hoverSpot) {
      const fake = {
        facilityId: 'proc_spotlight',
        star: hoverSpot.star,
        dir: hoverSpot.dir,
        col: hoverSpot.col,
        row: hoverSpot.row,
      } as FacilityInstance;
      for (const bc of spotlightBeamCells(fake)) {
        const c = cellCenter(bc.col, bc.row);
        ctx.fillStyle = 'rgba(255,214,74,0.34)';
        ctx.beginPath();
        ctx.roundRect(c.x - 28, c.y - 28, 56, 56, 10);
        ctx.fill();
      }
    }
    for (const f of kitchenFacs) {
      if (f.facilityId !== 'proc_spotlight') continue;
      for (const bc of spotlightBeamCells(f)) {
        const c = cellCenter(bc.col, bc.row);
        const pulse = 0.24 + Math.sin(time * 5 + bc.col + bc.row) * 0.08;
        ctx.fillStyle = `rgba(255,224,96,${pulse})`;
        ctx.beginPath();
        ctx.roundRect(c.x - 28, c.y - 28, 56, 56, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,245,175,0.65)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Lay down the entire track before drawing food across cell boundaries.
    const vt = this.uiState.reducedMotion ? 0 : this.visualTime;
    const clock = snap.phase === 'combat' ? time * (snap.wokFrenzyTimer > 0 ? 2 : 1) : vt * 0.3;
    for (const f of kitchenFacs) {
      if (!isTrackLike(f) && f.category !== 'stove') continue;
      const inc = f.category === 'stove' ? [] : incomingDirsFor(snap.facilities, f);
      const speed = beltSpeed(f.facilityId, f.star);
      drawConveyor(ctx, f, inc, this.uiState.reducedMotion ? 0 : clock * speed);
    }
    this.ghosts.drawDishes(ctx, snap, this.assets);
    for (const f of kitchenFacs) {
      const dish = f.heldDish;
      if (!dish) continue;
      const t = dish.progress >= 0.99 ? 0.88 + Math.sin(time * 9 + dish.id) * 0.03 : dish.progress;
      const pos = trackPosition(f.col, f.row, dish.entryDir ?? opposite(f.dir), f.dir, t);
      this.drawDishEnhanced(dish, pos.x, pos.y, time, 0.85);
    }

    // Machine bodies stay upright; their ports follow the output direction.
    for (const f of kitchenFacs) {
      const c = cellCenter(f.col, f.row);
      const pulse = this.vfx.procPulse.get(`${f.col},${f.row}`);
      const intensity = pulse && !this.uiState.reducedMotion ? Math.min(1, pulse.t / 0.26) : 0;
      const sc = 1 + intensity * 0.14;
      const key = `fac_${f.facilityId}`;
      const img = this.assets.get(key);

      if (f.facilityId === 'belt_normal' || f.facilityId === 'belt_turbo') {
        if (f.star > 1) this.drawStarBadge(c.x - 28, c.y - 28, f.star);
      } else if (f.category === 'processor' && f.facilityId !== 'proc_spotlight') {
        drawProcessor(ctx, f, img, intensity, vt);
        this.drawStarBadge(c.x - 28, c.y - 28, f.star);
      } else if (f.facilityId === 'proc_spotlight') {
        ctx.fillStyle = '#8d8a84';
        ctx.strokeStyle = '#3a2012';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(c.x - 26, c.y - 18, 52, 40, 8);
        ctx.fill();
        ctx.stroke();
        ctx.save();
        ctx.translate(c.x, c.y - 4);
        ctx.scale(sc, sc);
        const rot = f.dir === 'E' ? Math.PI / 2 : f.dir === 'S' ? Math.PI : f.dir === 'W' ? -Math.PI / 2 : 0;
        ctx.rotate(rot);
        if (img) ctx.drawImage(img, -24, -24, 48, 48);
        else drawFacility(ctx, { ...f, dir: 'N' }, 0, 0);
        ctx.restore();
        ctx.fillStyle = '#ffe08a';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('光束', c.x, c.y + 26);
        this.drawStarBadge(c.x - 28, c.y - 28, f.star);
      } else {
        ctx.fillStyle = '#5d2c174d';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 19, 26, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.scale(sc, sc);
        const rotateBody = f.facilityId === 'splitter';
        if (rotateBody) {
          const rot = f.dir === 'E' ? Math.PI / 2 : f.dir === 'S' ? Math.PI : f.dir === 'W' ? -Math.PI / 2 : 0;
          ctx.rotate(rot);
        }
        if (f.facilityId === 'portal') {
          ctx.rotate(vt * (f.portalRole === 'out' ? -1.8 : 1.8));
        }
        if (img) ctx.drawImage(img, -30, -30, 60, 60);
        else drawFacility(ctx, { ...f, dir: rotateBody ? 'N' : f.dir }, 0, 0);
        ctx.restore();

        if (f.facilityId === 'portal') {
          const isOut = f.portalRole === 'out';
          ctx.fillStyle = isOut ? '#c77dff' : '#4cc9f0';
          ctx.strokeStyle = '#3a2012';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(c.x - 16, c.y + 12, 32, 16, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(isOut ? '出' : '进', c.x, c.y + 24);
        }
        this.drawStarBadge(c.x - 28, c.y - 28, f.star);
      }

      // Flow status micro-dot
      const st = snap.flowMap[`${f.col},${f.row}`];
      if (snap.phase === 'build' && (st === 'dead_end' || st === 'unpaired' || st === 'cycle')) {
        ctx.fillStyle = st === 'cycle' ? '#ffb703' : '#ff5a5a';
        ctx.strokeStyle = '#3a2012';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(c.x + 24, c.y + 24, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(st === 'cycle' ? '↺' : '!', c.x + 24, c.y + 27);
      }

      const warned = this.uiState.warnCells.some((w) => w.col === f.col && w.row === f.row);
      if (warned || f.id === snap.selectedFacilityId) {
        ctx.strokeStyle = warned ? '#ec4729' : '#fff39f';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.roundRect(c.x - 34, c.y - 34, 68, 68, 12);
        ctx.stroke();
      }

      const motion = this.uiState.reducedMotion ? 0.25 : 1;
      if (f.facilityId === 'stove_xiaolong') {
        const lid = Math.sin(vt * 3.2) * 4 * motion;
        ctx.fillStyle = 'rgba(255,248,232,0.55)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y - 22 - lid, 16, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(c.x - 6, c.y - 30 - lid - Math.abs(Math.sin(vt * 2)) * 8 * motion, 3, 0, Math.PI * 2);
        ctx.arc(c.x + 5, c.y - 34 - lid - Math.abs(Math.cos(vt * 2.4)) * 7 * motion, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Paired portal energy arc connectors
    for (const f of kitchenFacs) {
      if (f.facilityId === 'portal' && f.portalRole === 'in') {
        const out = pairedOut(snap.facilities, f);
        if (!out) continue;
        const a = cellCenter(f.col, f.row);
        const b = cellCenter(out.col, out.row);
        ctx.save();
        ctx.strokeStyle = 'rgba(108,242,255,0.75)';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        if (typeof ctx.quadraticCurveTo === 'function') {
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo((a.x + b.x) / 2, Math.min(a.y, b.y) - 42, b.x, b.y);
        } else {
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // A backed-up stove needs a visible dish even when the track is full.
    for (const f of kitchenFacs) {
      if (f.outputBuffer) {
        const c = cellCenter(f.col, f.row);
        this.drawDishEnhanced(f.outputBuffer, c.x, c.y - 10, time);
      }
    }

    drawOccupiedInlays(ctx, snap, this.uiState.colorblind);

    // Drag hover cell highlight
    const ghost = this.uiState.dragGhost;
    const target = this.uiState.tutorialCell;
    if (target && snap.phase === 'build' && !ghost?.hoverCell) {
      const c = cellCenter(target.col, target.row);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(c.x - 31, c.y - 31, 62, 62, 9);
      ctx.strokeStyle = '#9a561c';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = '#ffe371';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,211,83,0.16)';
      ctx.fill();
      ctx.restore();
    }
    if (ghost?.hoverCell && snap.phase === 'build') {
      const c = cellCenter(ghost.hoverCell.col, ghost.hoverCell.row);
      ctx.fillStyle = ghost.valid ? 'rgba(82,220,125,0.3)' : 'rgba(235,78,68,0.35)';
      ctx.strokeStyle = ghost.valid ? '#52dc7d' : '#eb4e44';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(c.x - 33, c.y - 33, 66, 66, 10);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawStarBadge(x: number, y: number, star: 1 | 2 | 3): void {
    if (star <= 1) return;
    const ctx = this.ctx;
    ctx.fillStyle = star === 3 ? '#ffd24a' : '#dce6f2';
    ctx.strokeStyle = '#3a2012';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 3, y - 3, 22, 13, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3a2012';
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${star}★`, x + 8, y + 7);
  }

  private drawDishEnhanced(dish: DishEntity, x: number, y: number, time: number, extraScale = 1): void {
    const ctx = this.ctx;
    const pop = dish.popTimer && dish.popTimer > 0 ? 1 + (dish.popTimer / 0.25) * 0.26 : 1;
    const tasteScale = Math.min(1.22, 0.96 + dish.stats.taste / 180);
    const sc = tasteScale * pop * extraScale;
    const key = dishAssetKey(dish);
    const img = this.assets.get(key);

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);

    // Subtle ceramic mini plate + contact shadow
    ctx.fillStyle = 'rgba(40,22,10,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 15, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = dish.isSignature ? '#c42828' : '#fff9ee';
    ctx.strokeStyle = dish.isSignature ? '#ffd24a' : '#3a2012';
    ctx.lineWidth = dish.isSignature ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 4, 13, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (dish.isSignature) {
      ctx.fillStyle = '#ffd24a';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('👑', 0, -12);
      ctx.fillStyle = '#ffe58a';
      ctx.beginPath();
      ctx.arc(10, -8, 1.6, 0, Math.PI * 2);
      ctx.arc(-11, -6, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Oil crispy golden aura underneath (does NOT obscure food!)
    if (dish.stats.oil > 0) {
      ctx.strokeStyle = 'rgba(255,196,52,0.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 15 + Math.sin(time * 8 + dish.id) * 1.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Chew metallic toughness ring
    if (dish.stats.chew >= 25) {
      ctx.strokeStyle = 'rgba(220,235,250,0.82)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, 17, time * 2, time * 2 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (img) ctx.drawImage(img, -16, -18, 32, 32);
    else drawDish(ctx, dish, 0, 0);
    if (dish.processedTypes?.includes('proc_cumin')) {
      ctx.fillStyle = '#ffd24a';
      ctx.fillRect(-6, -2, 2, 2);
      ctx.fillRect(2, 3, 2, 2);
      ctx.fillRect(6, -4, 2, 2);
    }
    if (dish.evolutionId === 'evo_cumin_fire_bao' || dish.processedTypes?.includes('proc_flame')) {
      ctx.strokeStyle = '#8a3a18';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 1, 13, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(210,40,30,0.85)';
      ctx.beginPath();
      ctx.arc(0, -2, 8, 0.2, 2.4);
      ctx.stroke();
    }
    this.drawEvolutionBadge(ctx, dish);
    if (this.uiState.colorblind) {
      ctx.fillStyle = '#fff8e8';
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      if (dish.stats.spice >= 20) ctx.fillText('辣', -12, -14);
      if (dish.stats.chill >= 20) ctx.fillText('冰', 12, -14);
    }

    // Spicy animated flicker flame on top-left
    if (dish.stats.spice >= 20) {
      const fh = 6 + Math.sin(time * 24 + dish.id) * 2.5;
      ctx.fillStyle = '#ff5a22';
      ctx.beginPath();
      ctx.moveTo(-10, -8);
      ctx.quadraticCurveTo(-8, -14 - fh, -3, -8);
      ctx.fill();
    }
    // Chill orbiting crystal dot
    if (dish.stats.chill >= 20) {
      const ca = time * 4 + dish.id;
      ctx.fillStyle = '#8ae3ff';
      ctx.strokeStyle = '#3a2012';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(Math.cos(ca) * 14, Math.sin(ca) * 10 - 2, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Stink curling green aroma dot
    if (dish.stats.stink > 0) {
      ctx.fillStyle = 'rgba(158,240,102,0.8)';
      ctx.beginPath();
      ctx.arc(10, -10 + Math.sin(time * 6 + dish.id) * 3, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Glamour star sparkle
    if (dish.stats.glamour >= 15) {
      ctx.fillStyle = '#fff3a0';
      ctx.beginPath();
      ctx.arc(12, -12, 2.2 + Math.abs(Math.sin(time * 10 + dish.id)) * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawEvolutionBadge(ctx: CanvasRenderingContext2D, dish: DishEntity): void {
    const id = dish.evolutionId;
    if (!id) return;
    const recipe = evolutionRecipe(id);
    if (!recipe) return;
    ctx.strokeStyle = recipe.badgeColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = recipe.badgeColor;
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(recipe.badgeChar, 12, 14);
  }

  private drawDinerComedy(
    z: EngineSnapshot['zombies'][number],
    time: number,
    lift: number,
    barY: number,
  ): void {
    const ctx = this.ctx;
    if (z.type === 'scooter' && (z.freezeTimer > 0 || z.slipTimer > 0 || z.chillTimer > 0)) {
      ctx.strokeStyle = 'rgba(230,245,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(z.x + 18, z.y - lift + 10, 7, 0.2, 2.6);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.arc(z.x - 16, z.y - lift + 16, 4 + Math.sin(time * 9 + z.id), 0, Math.PI * 2);
      ctx.fill();
    }
    if (z.type === 'critic' && (z.impressedByGlamour || z.satiety > z.maxSatiety * 0.45)) {
      drawRounded(ctx, z.x + 16, z.y - lift - 8, 28, 14, 3, '#fff4c8');
      ctx.fillStyle = '#8a3a18';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('好评', z.x + 30, z.y - lift + 3);
    }
    if (z.type === 'fatty' && z.satisfied) {
      ctx.strokeStyle = 'rgba(255,220,160,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(z.x, z.y - lift + 8, 16 + Math.sin(time * 10) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    void barY;
  }

  private drawL5(snap: EngineSnapshot, time: number): void {
    const ctx = this.ctx;
    for (const p of snap.projectiles) {
      const ground = projectStreet(p.x, p.y);
      const gate = ground.y < GATE_Y && this.gateOpenings;
      if (gate) {
        ctx.save();
        ctx.clip(gate, 'evenodd');
      }
      const { x, scale } = ground;
      let y = ground.y;
      let shadowAlpha = 0;
      if (p.sourceServerType === 'srv_catapult') {
        const arc = 4 * 96 * p.progress * (1 - p.progress);
        y -= arc * scale;
        shadowAlpha = 0.28 * (1 - arc / 130);
      } else if (p.sourceServerType === 'srv_ramen') {
        y += Math.sin(p.progress * 18) * 8 * scale;
      }
      // Ground shadow for catapult arc
      if (shadowAlpha > 0) {
        ctx.fillStyle = `rgba(38,20,10,${shadowAlpha})`;
        ctx.beginPath();
        ctx.ellipse(x, ground.y + 8 * scale, 12 * scale, 5 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Flavor streak trail
      const trailCol =
        p.dish.stats.spice >= 20
          ? 'rgba(255,96,46,0.45)'
          : p.dish.stats.chill >= 20
            ? 'rgba(138,227,255,0.45)'
            : p.dish.stats.oil > 0
              ? 'rgba(255,198,52,0.45)'
              : 'rgba(255,244,216,0.35)';
      ctx.strokeStyle = trailCol;
      ctx.lineWidth = 7 * scale;
      ctx.beginPath();
      const tail = projectStreet(p.x - (p.targetX - p.startX) * 0.08, p.y - (p.targetY - p.startY) * 0.08);
      ctx.moveTo(tail.x, tail.y + y - ground.y);
      ctx.lineTo(x, y);
      ctx.stroke();

      if (p.sourceServerType === 'srv_frisbee') {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(time * 14);
        this.drawDishEnhanced(p.dish, 0, 0, time, 0.95 * scale);
        ctx.restore();
      } else {
        this.drawDishEnhanced(p.dish, x, y, time, scale * (p.sourceServerType === 'srv_catapult' ? 1.15 : 1));
      }
      if (gate) ctx.restore();
    }
    for (const drop of snap.sampleRainDrops) {
      ctx.save();
      placeOnStreet(ctx, drop.x, drop.y, this.gateOpenings);
      const y = drop.y - (1 - drop.fallProgress) * 120;
      if (!this.blit('dish_sample_box', drop.x - 24, y - 24, 48, 48)) {
        drawRounded(ctx, drop.x - 16, y - 12, 32, 24, 4, '#f0c14a');
      }
      ctx.restore();
    }
  }

  private drawHud(snap: EngineSnapshot): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(34,18,10,0.88)';
    ctx.fillRect(0, 0, VIEW_W, 66);
    ctx.strokeStyle = '#ffd24a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 66);
    ctx.lineTo(VIEW_W, 66);
    ctx.stroke();

    // Wave pill
    drawRounded(ctx, 10, 10, 106, 26, 8, '#6b3e24');
    ctx.fillStyle = '#ffe6a8';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`第 ${snap.wave}/30 波`, 63, 27);

    // Gold pill (pulses on tip!)
    const gp = this.vfx.goldPulse > 0 ? 1 + (this.vfx.goldPulse / 0.25) * 0.14 : 1;
    ctx.save();
    ctx.translate(165, 23);
    ctx.scale(gp, gp);
    drawRounded(ctx, -45, -13, 90, 26, 8, '#8a5d1c');
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(`金 ${snap.gold}`, 0, 4);
    ctx.restore();

    // Signboard HP bar
    const hpRatio = Math.max(0, Math.min(1, snap.signboardHp / snap.signboardMaxHp));
    drawRounded(ctx, 10, 42, 204, 16, 6, '#3a2012');
    if (hpRatio > 0) {
      ctx.fillStyle = hpRatio < 0.35 ? '#e8483c' : '#58c96c';
      ctx.beginPath();
      ctx.roundRect(12, 44, Math.max(8, 200 * hpRatio), 12, 5);
      ctx.fill();
    }
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`招牌耐久 ${Math.ceil(snap.signboardHp)}/${snap.signboardMaxHp}`, 112, 54);

    const cookbookBtn = getUiLayout().cookbookBtn;
    const cookbook = analyzeCookbook(snap);
    drawRounded(
      ctx,
      cookbookBtn.x,
      cookbookBtn.y,
      cookbookBtn.w,
      cookbookBtn.h,
      9,
      this.uiState.cookbookOpen ? '#8a5d1c' : '#5d3a24',
    );
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('册', cookbookBtn.x + cookbookBtn.w / 2, cookbookBtn.y + 18);
    ctx.font = 'bold 8px sans-serif';
    ctx.fillStyle = '#ffe6a8';
    ctx.fillText(`${cookbook.discoveredCount}/${cookbook.totalCount}`, cookbookBtn.x + cookbookBtn.w / 2, cookbookBtn.y + 31);

    // Speed, Mute, Pause, Debug buttons
    drawRounded(ctx, 258, 14, 38, 36, 9, this.uiState.reducedMotion ? '#3a7ca5' : '#5d3a24');
    drawRounded(ctx, 300, 14, 40, 36, 9, this.uiState.colorblind ? '#3a7ca5' : '#5d3a24');
    drawRounded(ctx, 344, 14, 46, 36, 9, snap.speedMult === 2 ? '#e07a2c' : '#5d3a24');
    drawRounded(ctx, 396, 14, 40, 36, 9, this.uiState.muted ? '#7a3333' : '#5d3a24');
    drawRounded(ctx, 442, 14, 46, 36, 9, snap.paused ? '#e09f2c' : '#5d3a24');
    if (debugHudEnabled()) {
      drawRounded(ctx, 494, 14, 38, 36, 9, this.uiState.showDebug ? '#3a7ca5' : '#5d3a24');
    }
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(this.uiState.reducedMotion ? '静' : '动', 277, 36);
    ctx.fillText(this.uiState.colorblind ? '形' : '色', 320, 36);
    ctx.fillText(`${snap.speedMult}×`, 367, 36);
    ctx.fillText(this.uiState.muted ? '🔇' : '🔊', 416, 36);
    ctx.fillText(snap.paused ? '▶' : '⏸', 465, 36);
    if (debugHudEnabled()) ctx.fillText('调', 513, 36);

    // Collapsible debug strip
    if (this.uiState.showDebug) {
      drawRounded(ctx, 14, 72, 512, 40, 10, 'rgba(28,38,52,0.92)');
      const labels = ['+100金', '回满血', '跳+1波', '跳第10波', '跳第20波', '跳第30波'];
      labels.forEach((lbl, i) => {
        drawRounded(ctx, 22 + i * 83, 78, 77, 28, 6, '#3d6c8e');
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(lbl, 60 + i * 83, 96);
      });
    }

    // Boss HP bar
    const boss = snap.zombies.find((z) => z.isBoss && !z.satisfied);
    if (boss) {
      const y = this.bossHudY;
      drawRounded(ctx, 40, y, 460, 24, 10, '#3a2012');
      const r = zombieDisplayRatio(boss.satiety, boss.maxSatiety);
      if (r > 0) {
        ctx.fillStyle = '#ff9f43';
        ctx.beginPath();
        ctx.roundRect(42, y + 2, Math.max(10, 456 * r), 20, 8);
        ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${ZOMBIES[boss.type].name}  饱腹 ${Math.round(boss.satiety)}/${boss.maxSatiety}  牙口 ${Math.round(boss.armor)}`, 270, y + 16);
    }

    // Combat skills & pull handle
    if (snap.phase === 'combat' && this.camera.y < 200) {
      this.skillBtn(24, 838, 'ui_skill_wok', '猛火颠勺', snap.wokFrenzyCd, snap.wokFrenzyTimer);
      this.skillBtn(438, 838, 'ui_skill_rain', '试吃雨', snap.sampleRainCd, 0);
      drawRounded(ctx, 168, 892, 204, 42, 20, 'rgba(42,20,10,0.88)');
      ctx.fillStyle = '#ffe6b0';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('▼ 下拉偷看后厨', 270, 918);
    }
    if (snap.phase === 'combat' && this.camera.y > 200) {
      const flash = this.uiState.biteFlash > 0;
      drawRounded(ctx, 148, 70, 244, 50, 18, flash ? '#8a2420' : 'rgba(42,20,10,0.9)');
      ctx.fillStyle = '#ffe6b0';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('▲ 返回上方战场', 270, 90);
      const total = Math.max(1, snap.waveTotalCount);
      const fed = snap.waveFedCount;
      drawRounded(ctx, 168, 98, 204, 12, 6, '#3a2012');
      ctx.fillStyle = '#58c96c';
      ctx.fillRect(170, 100, Math.max(4, 200 * Math.min(1, fed / total)), 8);
    }

    if (snap.phase === 'build') {
      this.drawWavePreview(snap);
      this.drawRecipeBar(snap);
      if (this.uiState.peekStreet) {
        drawRounded(ctx, 168, 886, 204, 42, 20, 'rgba(42,20,10,0.88)');
        ctx.fillStyle = '#ffe6b0';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('▼ 返回后厨', 270, 912);
        const spawns = WAVE_SPAWNS[snap.wave - 1] ?? [];
        const cols = new Set(spawns.map((s) => s.col));
        for (const col of cols) {
          const { x, y } = projectStreet(colCenterX(col), SPAWN_Y);
          ctx.fillStyle = 'rgba(255,90,70,0.55)';
          ctx.beginPath();
          ctx.moveTo(x, y + 60);
          ctx.lineTo(x - 9, y + 42);
          ctx.lineTo(x + 9, y + 42);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    const { tutorialBanner, skipBtn, shopMode } = getUiLayout();
    const { tutorialText, tutorialTarget, skipTutorialVisible, disconnectWarning } = this.uiState;
    const hint = disconnectWarning ?? tutorialText;
    if (hint && !this.camera.sliding && !this.uiState.peekStreet) {
      const y = snap.phase === 'combat' ? 136 : tutorialBanner.y;
      const w = skipTutorialVisible ? tutorialBanner.w : VIEW_W - 2 * tutorialBanner.x;
      const baseline = y + tutorialBanner.h / 2 + 6;
      if (tutorialTarget && !disconnectWarning) {
        const { x, y: tip } = tutorialTarget;
        ctx.fillStyle = '#ffef7a';
        ctx.beginPath();
        ctx.moveTo(x, tip);
        ctx.lineTo(x - 8, tip - 14);
        ctx.lineTo(x + 8, tip - 14);
        ctx.closePath();
        ctx.fill();
      }
      drawRounded(ctx, tutorialBanner.x, y, w, tutorialBanner.h, 10, disconnectWarning ? '#782018' : '#492815');
      ctx.fillStyle = '#fff4d0';
      ctx.font = shopMode === 'grid2' ? 'bold 18px sans-serif' : 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(hint, tutorialBanner.x + w / 2, baseline, w - 18);
      if (skipTutorialVisible) {
        drawRounded(ctx, skipBtn.x, skipBtn.y, skipBtn.w, skipBtn.h, 8, '#734626');
        ctx.fillStyle = '#ffe6ae';
        ctx.fillText('跳过', skipBtn.x + skipBtn.w / 2, baseline);
      }
    }
    if (this.uiState.discoveryToast && this.camera.y <= 120) {
      drawRounded(ctx, 128, 100, 400, 30, 8, 'rgba(90,48,16,0.92)');
      ctx.fillStyle = '#ffe6a8';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(this.uiState.discoveryToast.text, 328, 120);
    }
    if (snap.waveClearTimer > 0) {
      drawRounded(ctx, 70, 430, 400, 54, 12, 'rgba(42,20,10,0.9)');
      ctx.fillStyle = '#ffd966';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      const mvpText = snap.waveMvp
        ? `金牌派餐员 ${snap.waveMvp.serverName} · ${Math.round(snap.waveMvp.share * 100)}% · ${snap.waveMvp.flavor}`
        : 'MVP：暂无有效样本';
      ctx.fillText(mvpText, 270, 462);
    }
    if (snap.phase === 'combat' && snap.comboCount >= 3) {
      // Keep the stamp with the counter, clear of the three doorways.
      const stamp = this.uiState.comboStamp;
      const y = this.uiState.showDebug ? 148 : 102;
      drawRounded(ctx, 10, y, stamp ? 106 : 62, 28, 8, stamp ? '#a8201c' : '#492815');
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe08a';
      ctx.fillText(`连击 ${snap.comboCount}`, 41, y + 19);
      if (stamp) {
        ctx.fillStyle = '#fff4d0';
        ctx.fillText(stamp.tier >= 10 ? '爆单!!' : '爆单!', 91, y + 19);
      }
    }
    if (snap.phase === 'build' && snap.lastReceipt) {
      const receipt = getUiLayout().receiptBtn;
      drawRounded(ctx, receipt.x, receipt.y, receipt.w, receipt.h, 8, this.uiState.receiptOpen ? '#8a5d1c' : '#5d3a24');
      ctx.fillStyle = '#ffe6b0';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('票', receipt.x + receipt.w / 2, receipt.y + receipt.h / 2 + 4);
      if (this.uiState.receiptOpen) this.drawReceiptPanel(snap);
    }
  }

  private drawReceiptPanel(snap: EngineSnapshot): void {
    const rec = snap.lastReceipt;
    if (!rec) return;
    const ctx = this.ctx;
      drawRounded(ctx, 128, 180, 400, 168, 10, 'rgba(42,20,10,0.94)');
    ctx.fillStyle = '#ffe6b0';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`本波小票 第${rec.wave}波  喂饱 ${rec.waveFedCount}/${rec.waveTotalCount}  连击 ${rec.waveMaxCombo}`, 140, 200);
    ctx.fillText(`整局 喂饱 ${rec.runFedCount}  金币 ${rec.runGoldEarned}`, 140, 218);
    const mvp = rec.mvp ? `MVP ${rec.mvp.serverName} · ${rec.mvp.flavor}` : 'MVP：暂无有效样本';
    ctx.fillText(mvp, 140, 236);
    ctx.fillText(`归因 ${Math.round(rec.attributedSatiety)}  未归因 ${Math.round(rec.unattributedSatiety)}`, 140, 254);
    const names = rec.servers.map((s) => s.serverName).join('、') || '无';
    ctx.fillText(`员工 ${names}`, 140, 272);
    ctx.fillText(rec.suggestion, 140, 290);
    if (rec.waveMaxCombo >= 3) {
      ctx.fillStyle = '#ff6b5a';
      ctx.fillText('爆单!', 470, 200);
    }
  }

  private drawWavePreview(snap: EngineSnapshot): void {
    const ctx = this.ctx;
    const spawns = WAVE_SPAWNS[snap.wave - 1] ?? [];
    const counts = new Map<string, number>();
    let maxArmor = 0;
    for (const s of spawns) {
      counts.set(s.type, (counts.get(s.type) ?? 0) + 1);
      const armor = ZOMBIES[s.type].baseArmor + Math.floor(snap.wave * 0.6);
      maxArmor = Math.max(maxArmor, armor);
    }
    drawRounded(ctx, 10, 68, 520, 30, 8, 'rgba(42,20,10,0.82)');
    ctx.fillStyle = '#ffe6b0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    let x = 18;
    for (const [type, n] of counts) {
      const img = this.assets.get(ZOMBIES[type as keyof typeof ZOMBIES].isBoss ? type : `zombie_${type}`);
      if (img) ctx.drawImage(img, x, 72, 22, 22);
      ctx.fillStyle = '#fff8e8';
      ctx.fillText(`×${n}`, x + 24, 88);
      x += 52;
    }
    let hint = `牙口${maxArmor}`;
    if (spawns.some((s) => s.type === 'critic')) hint = `⚠️ 评委牙口${maxArmor}：宜劲道/狙击`;
    else if (snap.wave === 3 || spawns.some((s) => s.type === 'scooter')) hint = '⚡ 平衡车来袭！建议搭配冰爽减速';
    else if (spawns.some((s) => s.type === 'group_buyer')) hint = '👥 团购潮：宜油炸/飞盘';
    if (spawns.some((s) => ZOMBIES[s.type].isBoss)) hint = '👑 Boss战';
    ctx.fillStyle = '#ffd24a';
    ctx.textAlign = 'right';
    const hintMaxX = getUiLayout().shopMode === 'row4' ? 324 : 430;
    ctx.fillText(hint, hintMaxX, 88);
    drawRounded(ctx, 438, 72, 84, 22, 8, '#3d6c8e');
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(this.uiState.peekStreet ? '回后厨 ▼' : '看街况 ▲', 480, 87);
  }

  private drawRecipeBar(snap: EngineSnapshot): void {
    const ctx = this.ctx;
    const recipe = getUiLayout().recipeBtn;
    drawRounded(ctx, recipe.x, recipe.y, recipe.w, recipe.h, 8, '#5d3a24');
    ctx.fillStyle = '#ffe6b0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    const label = snap.recipes.length === 0 ? '? 秘方/反应' : `秘方(${snap.recipes.length})`;
    ctx.fillText(label, recipe.x + recipe.w / 2, recipe.y + recipe.h / 2 + 4);
  }

  private skillBtn(x: number, y: number, key: string, label: string, cd: number, active: number): void {
    const ctx = this.ctx;
    drawRounded(ctx, x, y, 78, 78, 16, active > 0 ? '#ff7a3a' : cd > 0 ? '#5c4234' : '#b84e24');
    const img = this.assets.get(key);
    if (img) ctx.drawImage(img, x + 11, y + 4, 56, 56);
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(active > 0 ? `生效 ${active.toFixed(1)}` : cd > 0 ? `冷却 ${cd.toFixed(1)}` : label, x + 39, y + 70);
  }

  private serverDiagnosisText(selected: FacilityInstance): string {
    const est = this.ghosts.routes.find((e) => e.serverId === selected.id);
    const taste = est?.label ?? '未供餐';
    const served = selected.waveServedCount ?? 0;
    const sample = served < 3 ? '样本不足，未测' : `上波供餐 ${served}`;
    const noDish = (selected.waveNoDishSec ?? 0).toFixed(1);
    const noEnemy = (selected.waveNoEnemySec ?? 0).toFixed(1);
    return `${taste} · ${sample} · 有敌无菜 ${noDish}s · 射程无敌 ${noEnemy}s`;
  }

  private drawBuildUi(snap: EngineSnapshot, time: number): void {
    if (this.camera.y < 360 && snap.phase !== 'build') return;
    const ctx = this.ctx;
    const cy = this.camera.y;
    const L = getUiLayout();

    ctx.fillStyle = 'rgba(44,24,14,0.94)';
    ctx.fillRect(0, 1200 - cy, 540, 460);
    ctx.strokeStyle = '#d49a4c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 1200 - cy);
    ctx.lineTo(VIEW_W, 1200 - cy);
    ctx.stroke();

    // Selected facility info tooltip bar
    const selected =
      snap.facilities.find((f) => f.id === snap.selectedFacilityId) ??
      snap.bench.find((b) => b?.id === snap.selectedFacilityId) ??
      undefined;
    drawRounded(ctx, 16, L.infoY - cy, 508, L.infoH, 10, '#5a3620');
    const detailBtn = selectedDetailBtnRect();
    ctx.textAlign = 'left';
    if (selected) {
      const def = FACILITIES[selected.facilityId];
      ctx.fillStyle = QUALITY_COLOR[def.quality];
      ctx.font = 'bold 13px sans-serif';
      const nameText = `${def.name} ${selected.star}★`;
      ctx.fillText(nameText, 28, L.infoY + 23 - cy);
      const nameW = ctxMeasure(ctx, nameText);
      const descX = Math.max(152, 28 + nameW + 10);
      const rightLimit = selected.facilityId === 'portal' ? L.portalBtn.x - 8 : detailBtn.x - 8;
      const descMaxW = Math.max(24, rightLimit - descX);
      ctx.fillStyle = '#f8e6c8';
      ctx.font = '11px sans-serif';
      const desc =
        selected.category === 'server'
          ? this.serverDiagnosisText(selected)
          : facilityDesc(selected.facilityId);
      ctx.fillText(ellipsizeCjk((t) => ctxMeasure(ctx, t), desc, descMaxW), descX, L.infoY + 23 - cy);
      if (selected.facilityId === 'portal') {
        drawRounded(ctx, L.portalBtn.x, L.portalBtn.y - cy, L.portalBtn.w, L.portalBtn.h, 8, selected.portalRole === 'out' ? '#a055e8' : '#35a9d6');
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(selected.portalRole === 'out' ? '当前: 出口(点切换)' : '当前: 入口(点切换)', L.portalBtn.x + 60, L.portalBtn.y + 20 - cy);
      }
      drawRounded(ctx, detailBtn.x, detailBtn.y - cy, detailBtn.w, detailBtn.h, 8, '#8a5d1c');
      ctx.fillStyle = '#ffe68a';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('详情', detailBtn.x + detailBtn.w / 2, detailBtn.y + 19 - cy);
    } else {
      ctx.fillStyle = '#e8cfab';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      const idle = this.uiState.beltEraseMode
        ? '连拆带子中：滑动经过普通传送带即可连续拆除并退 2 金'
        : this.uiState.beltPaintMode
          ? '传送带（2 金/格）：拖拽划线铺带，自动连接相邻格'
          : '点选设施看详情 · 拖拽可移动/互换 · 双击旋转 · 3同名自动升星';
      ctx.fillText(ellipsizeCjk((t) => ctxMeasure(ctx, t), idle, 480), 270, L.infoY + 23 - cy);
    }

    // Bench slots (3) + Rotate & Sell buttons
    for (let i = 0; i < 3; i += 1) {
      const x = L.benchX(i);
      const y = L.benchY - cy;
      const b = snap.bench[i];
      drawRounded(ctx, x, y, L.benchW, L.benchH, 10, b ? QUALITY_BG[FACILITIES[b.facilityId].quality] : '#5c3a24');
      ctx.textAlign = 'center';
      if (b) {
        const key = b.category === 'server' ? b.facilityId : `fac_${b.facilityId}`;
        const img = this.assets.get(key);
        if (img) ctx.drawImage(img, x + 6, y + 7, 40, 40);
        ctx.fillStyle = '#fff8e8';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(FACILITIES[b.facilityId].name.slice(0, 4), x + 70, y + 25);
        ctx.fillStyle = '#ffd24a';
        ctx.font = '10px sans-serif';
        ctx.fillText(`${b.star}★ 备菜`, x + 70, y + 42);
      } else {
        ctx.fillStyle = 'rgba(255,232,196,0.45)';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`备菜 ${i + 1}`, x + L.benchW / 2, y + 32);
      }
    }

    const rBtn = L.rotBtn;
    const uBtn = L.undoBtn;
    const sBtn = L.sellBtn;
    drawRounded(ctx, rBtn.x, rBtn.y - cy, rBtn.w, rBtn.h, 10, '#6e4729');
    drawRounded(ctx, uBtn.x, uBtn.y - cy, uBtn.w, uBtn.h, 10, snap.canUndo ? '#3d6c8e' : '#4a3a30');
    drawRounded(
      ctx,
      sBtn.x,
      sBtn.y - cy,
      sBtn.w,
      sBtn.h,
      10,
      this.uiState.sellHover || this.uiState.beltEraseMode ? '#e04838' : '#7a352c',
    );
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('旋转 R', rBtn.x + rBtn.w / 2, rBtn.y + 31 - cy);
    ctx.fillStyle = snap.canUndo ? '#fff8e8' : 'rgba(255,248,232,0.4)';
    ctx.fillText('撤回', uBtn.x + uBtn.w / 2, uBtn.y + 31 - cy);
    ctx.fillStyle = '#fff8e8';
    const sellAmt = selected ? refundValue(selected.facilityId, selected.star) : 0;
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(
      selected ? `拆+${sellAmt}` : this.uiState.beltEraseMode ? '连拆中' : '拆除',
      sBtn.x + sBtn.w / 2,
      sBtn.y + 31 - cy,
    );

    // Permanent belt button
    const bb = L.beltBtn;
    const gridShop = L.shopMode === 'grid2';
    const beltActive = this.uiState.beltPaintMode;
    drawRounded(ctx, bb.x, bb.y - cy, bb.w, bb.h, 12, beltActive ? '#3a90c2' : '#7a5230');
    if (beltActive) {
      ctx.strokeStyle = '#7ef6ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(bb.x, bb.y - cy, bb.w, bb.h, 12);
      ctx.stroke();
    }
    const beltImg = this.assets.get('fac_belt_normal');
    if (beltImg && !gridShop) ctx.drawImage(beltImg, bb.x + 17, bb.y + 10 - cy, 52, 52);
    ctx.fillStyle = '#fff8e8';
    ctx.font = gridShop ? 'bold 18px sans-serif' : 'bold 12px sans-serif';
    ctx.fillText(beltActive ? '铺带中' : '传送带', bb.x + bb.w / 2, bb.y + (gridShop ? 28 : 80) - cy);
    ctx.fillStyle = '#ffd24a';
    ctx.fillText('2 金/格', bb.x + bb.w / 2, bb.y + (gridShop ? 52 : 98) - cy);

    // 4 Quality-framed Shop Cards with icons, lock toggle & merge hint!
    for (const slot of snap.shop) {
      const card = L.shopCards[slot.index] ?? { x: L.shopX(slot.index), y: L.shopY, w: L.shopW, h: L.shopH };
      const x = card.x;
      const y = card.y - cy;
      const w = card.w;
      const h = card.h;
      const preview = previewShopBuy(snap, slot.index, snap.phase);
      const mergeStar = !slot.sold ? preview.willMergeToStar : null;
      const canMerge = mergeStar !== null;
      drawRounded(ctx, x, y, w, h, 12, slot.sold ? '#3b2c24' : QUALITY_BG[slot.quality]);
      if (!slot.sold) {
        ctx.strokeStyle = canMerge && Math.sin(time * 8) > 0 ? '#ffd24a' : QUALITY_COLOR[slot.quality];
        ctx.lineWidth = canMerge ? 3.5 : 2.5;
        ctx.beginPath();
        ctx.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, 11);
        ctx.stroke();

        const def = FACILITIES[slot.facilityId];
        const key = def.category === 'server' ? slot.facilityId : `fac_${slot.facilityId}`;
        const img = this.assets.get(key);
        if (img) ctx.drawImage(img, gridShop ? x + 8 : x + (w - 50) / 2, y + 10, 50, 50);

        // Lock mini button (top-right corner)
        ctx.fillStyle = slot.locked ? '#ffd24a' : 'rgba(30,18,10,0.6)';
        ctx.beginPath();
        ctx.roundRect(x + w - 28, y + 4, 24, 19, 6);
        ctx.fill();
        ctx.fillStyle = slot.locked ? '#3a2012' : 'rgba(255,244,220,0.72)';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(slot.locked ? '已锁' : '锁', x + w - 16, y + 17);

        if (mergeStar === 2 || mergeStar === 3) {
          drawRounded(ctx, x + 4, y + 4, 52, 17, 6, '#ffd24a');
          ctx.fillStyle = '#3a2012';
          ctx.font = 'bold 9px sans-serif';
          ctx.fillText(mergeStar === 3 ? '直升3★' : '可升2★', x + 30, y + 16);
        }

        ctx.fillStyle = '#fff8e8';
        ctx.font = gridShop ? 'bold 18px sans-serif' : 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(def.name, x + (gridShop ? 124 : w / 2), y + (gridShop ? 46 : 78), gridShop ? 122 : w - 8);
        if (this.uiState.wave2RecommendSlot === slot.index) {
          const badgeY = y + (gridShop ? 5 : h - 48);
          const badgeX = x + (gridShop ? 66 : 4);
          drawRounded(ctx, badgeX, badgeY, 36, 16, 6, '#3a7ca5');
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 10px sans-serif';
          ctx.fillText('荐', badgeX + 18, badgeY + 12);
        }

        const affordable = snap.gold >= slot.price;
        const priceY = L.shopMode === 'grid2' ? y + h - 26 : y + 85;
        drawRounded(ctx, x + 12, priceY, w - 24, 20, 7, affordable ? '#8a5d1c' : '#553228');
        ctx.fillStyle = affordable ? '#ffe68a' : '#ff8c7a';
        ctx.font = L.shopMode === 'grid2' ? 'bold 16px sans-serif' : 'bold 11px sans-serif';
        ctx.fillText(`${slot.price} 金`, x + w / 2, priceY + 14);
      } else {
        ctx.fillStyle = 'rgba(255,232,196,0.35)';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('已售罄', x + w / 2, y + h / 2 + 4);
      }
    }

    // Refresh & Start Combat buttons
    const rf = L.refreshBtn;
    const st = L.startBtn;
    drawRounded(ctx, rf.x, rf.y - cy, rf.w, rf.h, 12, '#6b472c');
    drawRounded(ctx, st.x, st.y - cy, st.w, st.h, 12, snap.phase === 'build' ? '#d94538' : '#5a4438');
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(snap.freeRefreshLeft > 0 ? `免费刷新 (${snap.freeRefreshLeft})` : `刷新 ${REFRESH_COST}金`, rf.x + rf.w / 2, rf.y + rf.h / 2 + 6 - cy);
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(snap.phase === 'build' ? '🔥 开张迎客！（开始战斗）' : '🔒 战斗进行中（建造锁定）', st.x + st.w / 2, st.y + st.h / 2 + 6 - cy);
  }

  private drawDragGhost(_snap: EngineSnapshot): void {
    const g = this.uiState.dragGhost;
    if (!g) return;
    const ctx = this.ctx;
    const key = FACILITIES[g.facilityId].category === 'server' ? g.facilityId : `fac_${g.facilityId}`;
    const img = this.assets.get(key);
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.translate(g.screenX, g.screenY);
    if (img) ctx.drawImage(img, -32, -32, 64, 64);
    ctx.restore();
  }

  private drawShopModal(snap: EngineSnapshot, modal: ShopModalState): void {
    const ctx = this.ctx;
    const detail = getFacilityDetail(modal.facilityId);
    const def = FACILITIES[modal.facilityId];
    const card = SHOP_MODAL_LAYOUT.card;
    ctx.fillStyle = 'rgba(18,10,6,0.70)';
    ctx.fillRect(0, 0, VIEW_W, getViewportMetrics().viewH);
    drawRounded(ctx, card.x, card.y, card.w, card.h, 18, '#5a321e');
    ctx.strokeStyle = QUALITY_COLOR[def.quality];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(card.x + 2, card.y + 2, card.w - 4, card.h - 4, 16);
    ctx.stroke();

    const close = SHOP_MODAL_LAYOUT.closeBtn;
    drawRounded(ctx, close.x, close.y, close.w, close.h, 10, '#7a352c');
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('×', close.x + close.w / 2, close.y + 29);

    const iconKey = def.category === 'server' ? modal.facilityId : `fac_${modal.facilityId}`;
    const icon = this.assets.get(iconKey);
    if (icon) ctx.drawImage(icon, card.x + 18, card.y + 16, 56, 56);
    ctx.textAlign = 'left';
    ctx.fillStyle = QUALITY_COLOR[def.quality];
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(def.name, card.x + 86, card.y + 40);
    ctx.fillStyle = '#f8e6c8';
    ctx.font = '13px sans-serif';
    ctx.fillText(`${QUALITY_LABEL[def.quality]} · ${detail.placementLabel}`, card.x + 86, card.y + 62);

    const textX = card.x + 22;
    const textW = card.w - 44;
    let y = card.y + 92;
    ctx.fillStyle = '#fff5e0';
    ctx.font = '14px sans-serif';
    for (const line of wrapCjkText((t) => ctxMeasure(ctx, t), detail.summary, textW, 2)) {
      ctx.fillText(line, textX, y);
      y += 20;
    }
    ctx.fillStyle = '#e8cfab';
    ctx.font = '13px sans-serif';
    for (const line of wrapCjkText((t) => ctxMeasure(ctx, t), detail.directionHint, textW, 2)) {
      ctx.fillText(line, textX, y);
      y += 18;
    }

    y += 8;
    const placedStar =
      modal.mode === 'placed_facility'
        ? snap.facilities.find((f) => f.id === modal.facilityInstanceId)?.star
          ?? snap.bench.find((b) => b?.id === modal.facilityInstanceId)?.star
          ?? null
        : null;
    detail.starLines.forEach((line, i) => {
      const star = (i + 1) as 1 | 2 | 3;
      const active = placedStar === star;
      drawRounded(ctx, textX, y - 14, textW, 28, 8, active ? '#8a5d1c' : '#4a2e1c');
      ctx.fillStyle = active ? '#ffe68a' : '#fff8e8';
      ctx.font = active ? 'bold 13px sans-serif' : '13px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(ellipsizeCjk((t) => ctxMeasure(ctx, t), line, textW - 16), textX + 10, y + 5);
      y += 34;
    });

    y += 6;
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('★3 质变', textX, y);
    y += 20;
    ctx.fillStyle = '#fff5e0';
    ctx.font = '13px sans-serif';
    const bonus = modal.facilityId === 'belt_normal' ? '常驻基础带，不参与升星' : detail.star3Bonus;
    for (const line of wrapCjkText((t) => ctxMeasure(ctx, t), bonus, textW, 2)) {
      ctx.fillText(line, textX, y);
      y += 18;
    }

    y += 10;
    const preview =
      modal.mode === 'shop_slot' ? previewShopBuy(snap, modal.slotIndex, snap.phase) : previewOwned(snap, modal.facilityId);
    ctx.fillStyle = '#f8e6c8';
    ctx.font = '13px sans-serif';
    ctx.fillText(`当前持有  1★×${preview.owned1}  2★×${preview.owned2}  3★×${preview.owned3}`, textX, y);
    y += 20;
    if (modal.mode === 'shop_slot') {
      ctx.fillStyle = preview.canBuy ? '#9ef0b0' : '#ff8c7a';
      ctx.fillText(shopModalHint(preview, modal.facilityId), textX, y);
    }

    if (modal.mode === 'shop_slot') {
      const slot = snap.shop[modal.slotIndex];
      const locked = Boolean(slot?.locked);
      const lock = SHOP_MODAL_LAYOUT.lockBtn;
      const buy = SHOP_MODAL_LAYOUT.buyBtn;
      drawRounded(ctx, lock.x, lock.y, lock.w, lock.h, 12, locked ? '#c9a227' : '#6e4729');
      ctx.fillStyle = locked ? '#3a2012' : '#fff8e8';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(locked ? '已锁定' : '锁定', lock.x + lock.w / 2, lock.y + 33);
      const canBuy = preview.canBuy;
      drawRounded(ctx, buy.x, buy.y, buy.w, buy.h, 12, canBuy ? '#d94538' : '#5a4438');
      ctx.fillStyle = canBuy ? '#fff8e8' : 'rgba(255,232,196,0.55)';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(shopBuyLabel(preview), buy.x + buy.w / 2, buy.y + 33);
    } else {
      const inst =
        snap.facilities.find((f) => f.id === modal.facilityInstanceId) ??
        snap.bench.find((b) => b?.id === modal.facilityInstanceId) ??
        null;
      const refund = inst ? refundValue(inst.facilityId, inst.star) : 0;
      ctx.fillStyle = '#ffe68a';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`拆除全额退 ${refund} 金`, 56, SHOP_MODAL_LAYOUT.placedCloseBtn.y + 33);
      const closeBtn = SHOP_MODAL_LAYOUT.placedCloseBtn;
      drawRounded(ctx, closeBtn.x, closeBtn.y, closeBtn.w, closeBtn.h, 12, '#6e4729');
      ctx.fillStyle = '#fff8e8';
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('关闭', closeBtn.x + closeBtn.w / 2, closeBtn.y + 33);
    }
  }

  private drawModals(snap: EngineSnapshot, shopModal: ShopModalState | null): void {
    const ctx = this.ctx;
    if (snap.phase === 'recipe_draft') {
      ctx.fillStyle = 'rgba(20,10,6,0.82)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.fillStyle = '#ffd966';
      ctx.font = 'bold 26px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✨ 祖传秘方 三选一 ✨', 270, 210);
      snap.recipeDraftChoices.forEach((id, i) => {
        drawRounded(ctx, 56, 266 + i * 144, 428, 118, 16, '#6e4226');
        ctx.strokeStyle = '#ffd24a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(58, 268 + i * 144, 424, 114, 14);
        ctx.stroke();
        ctx.fillStyle = '#ffe8a3';
        ctx.font = 'bold 21px sans-serif';
        ctx.fillText(`《${RECIPES[id].name}》`, 270, 314 + i * 144);
        ctx.fillStyle = '#fff5e0';
        ctx.font = '14px sans-serif';
        ctx.fillText(RECIPES[id].desc, 270, 350 + i * 144);
      });
    }
    if (snap.phase === 'victory' || snap.phase === 'defeat') {
      ctx.fillStyle = 'rgba(20,10,6,0.82)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      drawRounded(ctx, 40, 250, 460, 390, 20, '#5a321e');
      ctx.fillStyle = snap.phase === 'victory' ? '#ffd966' : '#ff8c78';
      ctx.font = 'bold 30px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(snap.phase === 'victory' ? '🏆 通关大吉！' : '😭 招牌失守', 270, 322);
      if (snap.phase === 'victory') this.blit('ui_michelin_plaque', 130, 344, 280, 140);
      else {
        ctx.fillStyle = '#f8e6c8';
        ctx.font = '16px sans-serif';
        ctx.fillText(`止步第 ${snap.wave}/30 波 · 吃货们太能吃了！`, 270, 412);
      }
      ctx.fillStyle = '#fff5e0';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`喂饱 ${snap.stats.fedCount}  ·  总金币 ${snap.stats.totalGoldEarned}  ·  投掷 ${snap.stats.totalDishesThrown}`, 270, 500);
      if (snap.waveMvp) {
        ctx.fillText(
          `本局金牌 ${snap.waveMvp.serverName} · 占比 ${Math.round(snap.waveMvp.share * 100)}% · 风味 ${snap.waveMvp.flavor}`,
          270,
          524,
        );
      }
      const rb = UI_LAYOUT.restartBtn;
      drawRounded(ctx, rb.x, rb.y, rb.w, rb.h, 14, '#d94538');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('再来一局', rb.x + rb.w / 2, rb.y + 32);
      return;
    }
    if (shopModal && snap.phase === 'build') {
      this.drawShopModal(snap, shopModal);
      return;
    }
    if (this.uiState.cookbookOpen && snap.phase !== 'recipe_draft') {
      this.drawCookbook(snap);
      return;
    }
    if (this.uiState.recipeCardOpen && snap.phase === 'build') {
      this.drawRecipeCard(snap);
    }
  }

  private drawRecipeCard(snap: EngineSnapshot): void {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(18,10,6,0.70)';
    ctx.fillRect(0, 0, VIEW_W, getViewportMetrics().viewH);
    drawRounded(ctx, 36, 140, 468, 620, 18, '#5a321e');
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('秘方 / 反应速查', 270, 176);
    ctx.textAlign = 'left';
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#fff5e0';
    if (snap.recipes.length === 0) ctx.fillText('尚未获得秘方', 60, 210);
    snap.recipes.forEach((id, i) => {
      ctx.fillText(`《${RECIPES[id].name}》 ${RECIPES[id].desc}`, 60, 210 + i * 22);
    });
    const y0 = 430;
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('四大元素反应', 60, y0);
    ctx.fillStyle = '#fff5e0';
    ctx.font = '13px sans-serif';
    const lines = [
      '冰冻/冰爽 + 辣≥20 → 2.2× 冰火两重天',
      '结冰 + 劲道≥25 → 破冰暴击',
      '臭香叠层 + 油炸 → 焦香扩圈',
      '冰爽 + 颜值≥20 → 网红暴击+25%',
    ];
    lines.forEach((line, i) => ctx.fillText(line, 60, y0 + 28 + i * 24));
    ctx.fillStyle = '#ffe6b0';
    ctx.textAlign = 'center';
    ctx.fillText('点击空白处关闭', 270, 730);
  }

  private drawCookbookBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    index: number,
    color: string,
    label: string,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const shape = index % 4;
    if (shape === 0) ctx.arc(0, 0, 14, 0, Math.PI * 2);
    else if (shape === 1) {
      ctx.moveTo(0, -14);
      ctx.lineTo(14, 0);
      ctx.lineTo(0, 14);
      ctx.lineTo(-14, 0);
      ctx.closePath();
    } else if (shape === 2) {
      ctx.rect(-12, -12, 24, 24);
    } else {
      ctx.moveTo(0, -14);
      ctx.lineTo(13, 12);
      ctx.lineTo(-13, 12);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, 4);
    ctx.restore();
  }

  private drawCookbook(snap: EngineSnapshot): void {
    const ctx = this.ctx;
    const metrics = getViewportMetrics();
    const layout = computeCookbookLayout(metrics);
    const analysis: CookbookAnalysis = analyzeCookbook(snap);
    ctx.fillStyle = 'rgba(18,10,6,0.72)';
    ctx.fillRect(layout.mask.x, layout.mask.y, layout.mask.w, layout.mask.h);
    drawRounded(ctx, layout.card.x, layout.card.y, layout.card.w, layout.card.h, 18, '#5a321e');
    ctx.fillStyle = '#ffd966';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('本局料理册', layout.card.x + layout.card.w / 2, layout.card.y + 36);
    ctx.fillStyle = '#ffe6b0';
    ctx.font = '13px sans-serif';
    ctx.fillText(`已发现 ${analysis.discoveredCount}/${analysis.totalCount}`, layout.card.x + layout.card.w / 2, layout.card.y + 60);
    drawRounded(ctx, layout.closeBtn.x, layout.closeBtn.y, layout.closeBtn.w, layout.closeBtn.h, 10, '#7a352c');
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('×', layout.closeBtn.x + layout.closeBtn.w / 2, layout.closeBtn.y + 29);

    analysis.entries.forEach((entry, i) => {
      const y = layout.card.y + layout.headerH + i * (layout.entryH + layout.entryGap);
      drawRounded(ctx, layout.card.x + 12, y, layout.card.w - 24, layout.entryH, 10, entry.isRecommended ? '#6e4a22' : '#4a2c1a');
      this.drawCookbookBadge(ctx, layout.card.x + 36, y + 33, i, entry.badgeColor, entry.badgeChar);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff5e0';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(entry.name, layout.card.x + 58, y + 20);
      if (entry.isRecommended) {
        ctx.fillStyle = '#ffd966';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText('推荐目标', layout.card.x + 168, y + 20);
      }
      const status = COOKBOOK_STATUS_LABEL[entry.status];
      ctx.fillStyle = COOKBOOK_STATUS_COLOR[entry.status];
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(status, layout.card.x + layout.card.w - 24, y + 20);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e8cfab';
      ctx.font = '11px sans-serif';
      const chain = `${entry.originName} → ${entry.required.map((id) => FACILITIES[id].name).join(entry.mode === 'ordered' ? ' → ' : ' + ')}`;
      ctx.fillText(chain, layout.card.x + 58, y + 38, layout.card.w - 90);
      ctx.fillStyle = '#ffe6b0';
      ctx.fillText(entry.suggestion, layout.card.x + 58, y + 54, layout.card.w - 90);
    });

    const legendY = layout.card.y + layout.card.h - 28;
    ctx.fillStyle = '#cbb89a';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('已出餐发现 · 当前可制作 · 缺一道工序 · 顺序不符 · 未配齐', layout.card.x + layout.card.w / 2, legendY);
  }
}
