import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CAM_KITCHEN_Y, VIEW_H, VIEW_W } from '../src/core/constants';
import {
  analyzeCookbook,
  cookbookComputeCount,
  resetCookbookCache,
} from '../src/core/cookbook-eval';
import { Engine } from '../src/core/engine';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';
import {
  computeCookbookLayout,
  computeUiLayout,
  computeViewportMetrics,
  COOKBOOK_BTN,
  GOLD_PILL,
  SERVER_LABEL_Y,
  setViewportMetrics,
} from '../src/render/viewport';
import { UiController } from '../src/ui/ui-controller';
import type { Synth } from '../src/audio/synth';
import type { DishEvolutionId } from '../src/core/types';

type Handler = (ev: Event) => void;

class FakeCanvas {
  width = VIEW_W;
  height = VIEW_H;
  private listeners = new Map<string, Handler[]>();

  addEventListener(type: string, fn: Handler): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: VIEW_W, height: VIEW_H };
  }

  dispatch(type: string, ev: Record<string, unknown>): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev as unknown as Event);
  }
}

class FakeWindow {
  private listeners = new Map<string, Handler[]>();
  addEventListener(type: string, fn: Handler): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  dispatch(type: string, ev: Record<string, unknown>): void {
    for (const fn of this.listeners.get(type) ?? []) fn(ev as unknown as Event);
  }
}

function pointer(x: number, y: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clientX: x,
    clientY: y,
    button: 0,
    preventDefault() {},
    ...extra,
  };
}

function overlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function createHarness(seed = 41): {
  engine: Engine;
  ui: UiController;
  canvas: FakeCanvas;
  win: FakeWindow;
  camera: Camera;
} {
  const canvas = new FakeCanvas();
  const win = new FakeWindow();
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  const engine = new Engine(seed);
  engine.addGold(80);
  const camera = new Camera();
  camera.y = CAM_KITCHEN_Y;
  camera.target = CAM_KITCHEN_Y;
  const ctx = {
    canvas: { width: VIEW_W, height: VIEW_H },
    measureText: (text: string) => ({ width: text.length * 8 }),
  } as unknown as CanvasRenderingContext2D;
  const renderer = new Renderer(ctx, new AssetManager(), camera, new CombatVfxDirector());
  const synth = { unlock() {}, play() {}, setMuted() {} } as unknown as Synth;
  const ui = new UiController(canvas as unknown as HTMLCanvasElement, engine, camera, synth, renderer);
  return { engine, ui, canvas, win, camera };
}

function entry(engine: Engine, id: DishEvolutionId) {
  return analyzeCookbook(engine.getSnapshot()).entries.find((e) => e.id === id)!;
}

function placeCuminFireLine(engine: Engine): void {
  engine.debugPlace('proc_cumin', 1, 3, 2, 'N');
  engine.debugPlace('proc_flame', 1, 3, 1, 'N');
}

describe('cookbook eval C1', () => {
  beforeEach(() => {
    resetCookbookCache();
    setViewportMetrics(computeViewportMetrics(540, 960, 1));
  });

  it('does not merge disconnected stoves into one craftable line', () => {
    const engine = new Engine(51);
    engine.debugPlace('proc_cumin', 1, 3, 2, 'N');
    engine.debugPlace('stove_xiaolong', 1, 1, 3, 'N');
    engine.debugPlace('belt_normal', 1, 1, 2, 'N');
    engine.debugPlace('proc_flame', 1, 1, 1, 'N');
    engine.debugPlace('srv_runner', 1, 1, 0, 'N');
    const cumin = entry(engine, 'evo_cumin_fire_bao');
    expect(cumin.status).toBe('missing_one');
    expect(cumin.status).not.toBe('craftable');
    expect(cumin.suggestion.includes('油炸')).toBe(false);
  });

  it('does not suggest adding fryer after a line already locked cumin-fire bao', () => {
    const engine = new Engine(52);
    placeCuminFireLine(engine);
    const volcano = entry(engine, 'evo_volcano_bao');
    expect(entry(engine, 'evo_cumin_fire_bao').status).toBe('craftable');
    expect(volcano.status).not.toBe('missing_one');
    expect(volcano.status).not.toBe('craftable');
    expect(volcano.suggestion).toContain('孜然火烤包');
    expect(volcano.suggestion.includes('再接油炸')).toBe(false);
    expect(volcano.suggestion.includes('接油炸即可')).toBe(false);
    expect(volcano.lockedByOtherName).toBe('孜然火烤包');
  });

  it('marks reverse fryer-then-flame as wrong_order for volcano bao', () => {
    const engine = new Engine(53);
    engine.debugPlace('proc_fryer', 1, 3, 2, 'N');
    engine.debugPlace('proc_flame', 1, 3, 1, 'N');
    expect(entry(engine, 'evo_crispy_flame_bao').status).toBe('craftable');
    const volcano = entry(engine, 'evo_volcano_bao');
    expect(volcano.status).toBe('wrong_order');
    expect(volcano.suggestion).toContain('互换');
    expect(volcano.lockedByOtherName).toBe('脆皮火焰包');
  });

  it('aggregates the best status across same-origin lines', () => {
    const engine = new Engine(54);
    placeCuminFireLine(engine);
    engine.debugPlace('stove_baozi', 1, 5, 3, 'N');
    engine.debugPlace('belt_normal', 1, 5, 2, 'N');
    engine.debugPlace('proc_flame', 1, 5, 1, 'N');
    const volcano = entry(engine, 'evo_volcano_bao');
    expect(volcano.status).toBe('missing_one');
    expect(volcano.suggestion).toContain('喷火');
    expect(volcano.suggestion).toContain('油炸');
    expect(volcano.suggestion.includes('已锁定「孜然火烤包」')).toBe(false);
  });

  it('keeps discoveredEvolutions, prng, nextDishId and gold unchanged', () => {
    const h = createHarness(55);
    placeCuminFireLine(h.engine);
    h.engine.startCombat({ prewarmSec: 2.2 });
    h.engine.stepFrames(240);
    const before = {
      discovered: h.engine.discoveredEvolutions.slice(),
      prng: h.engine.prng.seed,
      nextDishId: h.engine.nextDishId,
      gold: h.engine.gold,
    };
    analyzeCookbook(h.engine.getSnapshot());
    analyzeCookbook(h.engine.getSnapshot());
    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 8, COOKBOOK_BTN.y + 8));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 8, COOKBOOK_BTN.y + 8));
    expect(h.ui.cookbookOpen).toBe(true);
    h.canvas.dispatch('pointerdown', pointer(8, 8));
    h.canvas.dispatch('pointerup', pointer(8, 8));
    expect(h.engine.discoveredEvolutions).toEqual(before.discovered);
    expect(h.engine.prng.seed).toBe(before.prng);
    expect(h.engine.nextDishId).toBe(before.nextDishId);
    expect(h.engine.gold).toBe(before.gold);
  });

  it('recomputes BFS only once for the same layout signature', () => {
    const engine = new Engine(56);
    placeCuminFireLine(engine);
    resetCookbookCache();
    analyzeCookbook(engine.getSnapshot());
    analyzeCookbook(engine.getSnapshot());
    analyzeCookbook(engine.getSnapshot());
    expect(cookbookComputeCount()).toBe(1);
    engine.debugPlace('proc_fryer', 1, 4, 2, 'N');
    analyzeCookbook(engine.getSnapshot());
    expect(cookbookComputeCount()).toBe(2);
  });
});

describe('cookbook layout and pointer C1', () => {
  beforeEach(() => {
    resetCookbookCache();
    setViewportMetrics(computeViewportMetrics(540, 960, 1));
  });

  afterEach(() => {
    setViewportMetrics(computeViewportMetrics(540, 960, 1));
  });

  it('keeps five extreme HUD states pairwise disjoint', () => {
    const cases = [
      { w: 360, h: 800 },
      { w: 390, h: 844 },
      { w: 540, h: 960 },
    ];
    for (const c of cases) {
      const metrics = computeViewportMetrics(c.w, c.h, 1);
      const layout = computeUiLayout(metrics);
      const goldPulse = {
        x: GOLD_PILL.x + GOLD_PILL.w / 2 - (GOLD_PILL.w / 2) * 1.14,
        y: GOLD_PILL.y,
        w: GOLD_PILL.w * 1.14,
        h: GOLD_PILL.h,
      };
      expect(overlap(layout.cookbookBtn, goldPulse)).toBe(0);
      expect(overlap(layout.cookbookBtn, layout.recipeBtn)).toBe(0);
      expect(overlap(layout.recipeBtn, layout.receiptBtn)).toBe(0);
      expect(overlap(layout.recipeBtn, layout.tutorialBanner)).toBe(0);
      expect(overlap(layout.recipeBtn, layout.skipBtn)).toBe(0);
      expect(overlap(layout.receiptBtn, layout.tutorialBanner)).toBe(0);
      expect(overlap(layout.receiptBtn, layout.skipBtn)).toBe(0);
      expect(overlap(layout.cookbookBtn, { x: 258, y: 14, w: 38, h: 36 })).toBe(0);

      const serverLabelScreenY = SERVER_LABEL_Y - metrics.camKitchenY;
      const serverBand = { x: 20, y: serverLabelScreenY, w: 500, h: 21 };
      if (layout.shopMode === 'row4') {
        expect(overlap(layout.recipeBtn, serverBand)).toBe(0);
        expect(overlap(layout.receiptBtn, serverBand)).toBe(0);
        expect(layout.recipeBtn.y + layout.recipeBtn.h).toBeLessThanOrEqual(94);
      } else {
        expect(layout.recipeBtn.y).toBeGreaterThanOrEqual(100);
        expect(layout.recipeBtn.y + layout.recipeBtn.h).toBeLessThanOrEqual(128);
        expect(overlap(layout.recipeBtn, layout.tutorialBanner)).toBe(0);
      }

      const bossBar = { x: 40, y: 74, w: 460, h: 24 };
      expect(overlap(layout.cookbookBtn, bossBar)).toBe(0);
      const debugBossBar = { x: 40, y: 120, w: 460, h: 24 };
      expect(overlap(layout.cookbookBtn, debugBossBar)).toBe(0);
      expect(overlap(layout.cookbookBtn, { x: 14, y: 72, w: 512, h: 40 })).toBe(0);
    }
  });

  it('covers the full dynamic viewH with the cookbook mask', () => {
    for (const c of [
      { w: 360, h: 800 },
      { w: 390, h: 844 },
      { w: 540, h: 960 },
    ]) {
      const metrics = computeViewportMetrics(c.w, c.h, 1);
      const layout = computeCookbookLayout(metrics);
      expect(layout.mask).toEqual({ x: 0, y: 0, w: VIEW_W, h: metrics.viewH });
      expect(layout.mask.h).toBe(metrics.viewH);
      expect(layout.card.y).toBeGreaterThan(0);
      expect(layout.card.y + layout.card.h).toBeLessThan(metrics.viewH);
      expect(layout.card.w).toBe(484);
    }
    const desktop = computeCookbookLayout(computeViewportMetrics(540, 960, 1));
    expect(desktop.card.y).toBe(120);
    expect(desktop.card.h).toBe(720);
  });

  it('locks pointers so closing the cookbook does not pierce the kitchen', () => {
    const h = createHarness(57);
    const gold = h.engine.gold;
    const stove = h.engine.facilities.find((f) => f.facilityId === 'stove_baozi')!;
    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    expect(h.ui.cookbookOpen).toBe(true);
    const layout = computeCookbookLayout(computeViewportMetrics(540, 960, 1));
    h.canvas.dispatch('pointerdown', pointer(8, 8));
    h.canvas.dispatch('pointerup', pointer(270, 805 - h.camera.y));
    expect(h.ui.cookbookOpen).toBe(false);
    expect(h.engine.gold).toBe(gold);
    expect(h.engine.selectedFacilityId).not.toBe(stove.id);

    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerdown', pointer(layout.closeBtn.x + 8, layout.closeBtn.y + 8));
    h.canvas.dispatch('pointerup', pointer(layout.closeBtn.x + 8, layout.closeBtn.y + 8));
    expect(h.ui.cookbookOpen).toBe(false);

    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.win.dispatch('keydown', { key: 'Escape' });
    expect(h.ui.cookbookOpen).toBe(false);
  });

  it('soft-pauses combat while the cookbook is open and restores only that pause', () => {
    const h = createHarness(58);
    h.engine.startCombat({ prewarmSec: 0 });
    expect(h.engine.paused).toBe(false);
    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    expect(h.ui.cookbookOpen).toBe(true);
    expect(h.engine.paused).toBe(true);
    expect(h.ui.autoPausedByCookbook).toBe(true);
    h.win.dispatch('keydown', { key: 'Escape' });
    expect(h.ui.cookbookOpen).toBe(false);
    expect(h.engine.paused).toBe(false);

    h.engine.setPaused(true);
    h.canvas.dispatch('pointerdown', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    h.canvas.dispatch('pointerup', pointer(COOKBOOK_BTN.x + 10, COOKBOOK_BTN.y + 10));
    expect(h.ui.autoPausedByCookbook).toBe(false);
    h.win.dispatch('keydown', { key: 'Escape' });
    expect(h.engine.paused).toBe(true);
  });
});
