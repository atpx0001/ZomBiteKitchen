import { CAM_KITCHEN_Y, ROW0_Y, VIEW_H, VIEW_W, V23_FLAGS, WORLD_H } from '../core/constants';

export const SERVER_LABEL_Y = ROW0_Y - 57;

export interface ViewportMetrics {
  innerW: number;
  innerH: number;
  dpr: number;
  viewW: number;
  viewH: number;
  scale: number;
  cssW: number;
  cssH: number;
  canvasW: number;
  canvasH: number;
  camKitchenY: number;
  shopMode: 'row4' | 'grid2';
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShopCardLayout {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
  lock: Rect;
  price: Rect;
}

export interface UiLayout {
  viewH: number;
  shopMode: 'row4' | 'grid2';
  infoY: number;
  infoH: number;
  benchY: number;
  benchH: number;
  benchX: (i: number) => number;
  benchW: number;
  rotBtn: Rect;
  undoBtn: Rect;
  sellBtn: Rect;
  beltBtn: Rect;
  shopY: number;
  shopH: number;
  shopW: number;
  shopX: (i: number) => number;
  shopCards: ShopCardLayout[];
  refreshBtn: Rect;
  startBtn: Rect;
  portalBtn: Rect;
  restartBtn: Rect;
  recipeBtn: Rect;
  receiptBtn: Rect;
  cookbookBtn: Rect;
  tutorialBanner: Rect;
  skipBtn: Rect;
  colorblindBtn: Rect;
}

export interface CookbookLayout {
  mask: Rect;
  card: Rect;
  closeBtn: Rect;
  headerH: number;
  entryH: number;
  entryGap: number;
  legendH: number;
}

export const COOKBOOK_BTN: Rect = { x: 218, y: 14, w: 36, h: 36 };
export const GOLD_PILL: Rect = { x: 120, y: 10, w: 90, h: 26 };

export function camKitchenY(viewH: number): number {
  return Math.min(CAM_KITCHEN_Y, Math.max(0, WORLD_H - viewH));
}

export function computeViewH(innerW: number, innerH: number, adaptive = V23_FLAGS.mobileAdaptiveLayout): number {
  if (!adaptive) return VIEW_H;
  const w = Math.max(1, innerW);
  const h = Math.max(1, innerH);
  return Math.max(960, Math.min(1280, Math.round(540 * (h / w))));
}

export function computeViewportMetrics(innerW: number, innerH: number, dprRaw: number): ViewportMetrics {
  const dpr = Math.min(dprRaw || 1, 2);
  const viewH = computeViewH(innerW, innerH);
  const scale = Math.min(innerW / VIEW_W, innerH / viewH);
  return {
    innerW,
    innerH,
    dpr,
    viewW: VIEW_W,
    viewH,
    scale,
    cssW: Math.floor(VIEW_W * scale),
    cssH: Math.floor(viewH * scale),
    canvasW: Math.floor(VIEW_W * dpr),
    canvasH: Math.floor(viewH * dpr),
    camKitchenY: camKitchenY(viewH),
    shopMode: viewH >= 1080 ? 'grid2' : 'row4',
  };
}

function card(index: number, x: number, y: number, w: number, h: number): ShopCardLayout {
  return {
    index,
    x,
    y,
    w,
    h,
    lock: { x: x + w - 28, y, w: 28, h: 26 },
    price: { x, y: y + h - 28, w, h: 28 },
  };
}

export function computeUiLayout(metrics: ViewportMetrics): UiLayout {
  if (metrics.shopMode === 'grid2') {
    const hintY = 134;
    const hintHeight = Math.min(48, SERVER_LABEL_Y - metrics.camKitchenY - hintY - 4);
    const shopCards = [
      card(0, 16, 1286, 194, 92),
      card(1, 222, 1286, 194, 92),
      card(2, 16, 1386, 194, 92),
      card(3, 222, 1386, 194, 92),
    ];
    return {
      viewH: metrics.viewH,
      shopMode: 'grid2',
      infoY: 1486,
      infoH: 50,
      benchY: 1208,
      benchH: 68,
      benchX: (i: number) => 16 + i * 78,
      benchW: 72,
      rotBtn: { x: 250, y: 1208, w: 52, h: 68 },
      undoBtn: { x: 306, y: 1208, w: 52, h: 68 },
      sellBtn: { x: 362, y: 1208, w: 52, h: 68 },
      beltBtn: { x: 418, y: 1208, w: 106, h: 68 },
      shopY: 1286,
      shopH: 92,
      shopW: 194,
      shopX: (i: number) => shopCards[i]?.x ?? 16,
      shopCards,
      refreshBtn: { x: 16, y: 1546, w: 168, h: 66 },
      startBtn: { x: 196, y: 1546, w: 328, h: 66 },
      portalBtn: { x: 334, y: 1494, w: 120, h: 32 },
      restartBtn: { x: 160, y: 556, w: 220, h: 50 },
      recipeBtn: { x: 10, y: 100, w: 106, h: 28 },
      receiptBtn: { x: 122, y: 100, w: 44, h: 28 },
      cookbookBtn: { ...COOKBOOK_BTN },
      tutorialBanner: { x: 16, y: hintY, w: 432, h: hintHeight },
      skipBtn: { x: 456, y: hintY, w: 68, h: hintHeight },
      colorblindBtn: { x: 300, y: 14, w: 40, h: 36 },
    };
  }

  const shopCards = [0, 1, 2, 3].map((i) => card(i, 112 + i * 104, 1322, 96, 112));
  return {
    viewH: metrics.viewH,
    shopMode: 'row4',
    infoY: 1208,
    infoH: 38,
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
    shopW: 96,
    shopX: (i: number) => 112 + i * 104,
    shopCards,
    refreshBtn: { x: 16, y: 1446, w: 168, h: 52 },
    startBtn: { x: 196, y: 1446, w: 328, h: 52 },
    portalBtn: { x: 334, y: 1212, w: 120, h: 32 },
    restartBtn: { x: 160, y: 556, w: 220, h: 50 },
    recipeBtn: { x: 330, y: 72, w: 64, h: 22 },
    receiptBtn: { x: 398, y: 72, w: 36, h: 22 },
    cookbookBtn: { ...COOKBOOK_BTN },
    // Short screens have no free space between the wave preview and the counter.
    tutorialBanner: { x: 16, y: 1514 - metrics.camKitchenY, w: 432, h: 46 },
    skipBtn: { x: 456, y: 1514 - metrics.camKitchenY, w: 68, h: 46 },
    colorblindBtn: { x: 300, y: 14, w: 40, h: 36 },
  };
}

export function computeCookbookLayout(metrics: ViewportMetrics): CookbookLayout {
  const h = Math.min(720, metrics.viewH - 140);
  const y = Math.round((metrics.viewH - h) / 2);
  const card = { x: 28, y, w: 484, h };
  return {
    mask: { x: 0, y: 0, w: VIEW_W, h: metrics.viewH },
    card,
    closeBtn: { x: card.x + card.w - 50, y: card.y + 8, w: 42, h: 42 },
    headerH: 86,
    entryH: 66,
    entryGap: 6,
    legendH: 50,
  };
}

const DEFAULT_METRICS = computeViewportMetrics(VIEW_W, VIEW_H, 1);

let currentMetrics: ViewportMetrics = DEFAULT_METRICS;
let currentLayout: UiLayout = computeUiLayout(DEFAULT_METRICS);

export function setViewportMetrics(metrics: ViewportMetrics): void {
  currentMetrics = metrics;
  currentLayout = computeUiLayout(metrics);
}

export function getViewportMetrics(): ViewportMetrics {
  return currentMetrics;
}

export function getUiLayout(): UiLayout {
  return currentLayout;
}

export function screenToLogical(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  const m = currentMetrics;
  return {
    x: ((clientX - rect.left) / rect.width) * m.viewW,
    y: ((clientY - rect.top) / rect.height) * m.viewH,
  };
}

export function logicalToScreen(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  const m = currentMetrics;
  return {
    x: rect.left + (x / m.viewW) * rect.width,
    y: rect.top + (y / m.viewH) * rect.height,
  };
}

export function debugHudEnabled(): boolean {
  const dev = Boolean(import.meta.env.DEV);
  const searchDebug =
    typeof window !== 'undefined' &&
    typeof window.location !== 'undefined' &&
    new URLSearchParams(window.location.search).get('debug') === '1';
  return dev || searchDebug;
}

