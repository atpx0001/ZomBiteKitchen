import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CAM_KITCHEN_Y, VIEW_H, VIEW_W } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import { estimateAllServers } from '../src/core/preview-routes';
import { applyWave1OpeningGuarantee, createEmptyShop, rollShopSlot } from '../src/core/shop';
import { V23_FLAGS } from '../src/core/constants';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';
import { computeViewportMetrics, getUiLayout, setViewportMetrics } from '../src/render/viewport';
import { UiController } from '../src/ui/ui-controller';
import type { Synth } from '../src/audio/synth';

const SEEDS = [20261226, 1, 42, 99, 2026];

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
}

function pointer(x: number, y: number): Record<string, unknown> {
  return {
    clientX: x,
    clientY: y,
    button: 0,
    shiftKey: false,
    preventDefault() {},
  };
}

function createHarness(seed = 20261226): {
  engine: Engine;
  ui: UiController;
  canvas: FakeCanvas;
  renderer: Renderer;
  restore: () => void;
} {
  const canvas = new FakeCanvas();
  const win = new FakeWindow();
  const prevWindow = globalThis.window;
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  const engine = new Engine(seed);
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
  return {
    engine,
    ui,
    canvas,
    renderer,
    restore() {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
    },
  };
}

function shopIds(engine: Engine): string[] {
  return engine.shop.map((s) => s.facilityId);
}

function runPath(seed: number, path: 'none' | 'cumin' | 'both') {
  const engine = new Engine(seed);
  if (path !== 'none') {
    const cumin = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    expect(engine.buySlotToCell(cumin, 3, 2).ok).toBe(true);
  }
  if (path === 'both') {
    const flame = engine.shop.findIndex((s) => s.facilityId === 'proc_flame');
    expect(engine.buySlotToCell(flame, 3, 1).ok).toBe(true);
  }
  engine.startCombat({ prewarmSec: 2.2 });
  let frames = 0;
  while (engine.phase === 'combat' && frames < 60 * 60) {
    engine.step();
    frames += 1;
  }
  return {
    phase: engine.phase,
    wave: engine.wave,
    sec: engine.simTime,
    throws: engine.stats.totalDishesThrown,
    fed: engine.stats.fedCount,
    hp: engine.signboardHp,
    gold: engine.gold,
  };
}

describe('opening flow A2', () => {
  it('guarantees cumin and flame on a new wave-1 shop without extra prng', () => {
    expect(V23_FLAGS.openingGuarantee).toBe(true);
    const engine = new Engine(20261226);
    expect(shopIds(engine)).toEqual(['proc_flame', 'stove_baozi', 'stove_xiaolong', 'proc_cumin']);
    expect(engine.shop.every((s) => s.locked === false && s.sold === false)).toBe(true);

    const raw = mulberry32(20261226);
    const rolled = [0, 1, 2, 3].map((i) => rollShopSlot(raw, 1, i, false));
    expect(rolled.map((s) => s.facilityId)).toEqual(['splitter', 'stove_baozi', 'stove_xiaolong', 'stove_baozi']);
    applyWave1OpeningGuarantee(rolled);
    expect(rolled.map((s) => s.facilityId)).toEqual(['proc_flame', 'stove_baozi', 'stove_xiaolong', 'proc_cumin']);

    const plain = mulberry32(20261226);
    createEmptyShop(plain, 1);
    const guaranteed = mulberry32(20261226);
    createEmptyShop(guaranteed, 1, { openingGuarantee: true });
    expect(guaranteed.seed).toBe(plain.seed);

    for (const seed of SEEDS) {
      const e = new Engine(seed);
      const ids = shopIds(e);
      expect(ids).toContain('proc_cumin');
      expect(ids).toContain('proc_flame');
      expect(ids).toHaveLength(4);
    }
  });

  it('does not re-issue the guarantee on refresh and keeps lock/sold/undo rules', () => {
    const engine = new Engine(20261226);
    engine.toggleLock(1);
    engine.refreshShopPaid();
    expect(engine.shop[1]?.locked).toBe(true);
    expect(engine.shop[1]?.facilityId).toBe('stove_baozi');

    const buy = new Engine(20261226);
    const cumin = buy.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    const flame = buy.shop.findIndex((s) => s.facilityId === 'proc_flame');
    expect(buy.gold).toBe(25);
    expect(buy.buySlotToCell(cumin, 3, 2).ok).toBe(true);
    expect(buy.gold).toBe(19);
    expect(buy.facilities.find((f) => f.col === 3 && f.row === 2)?.dir).toBe('N');
    expect(estimateAllServers(buy.getSnapshot())[0]?.minTaste).toBe(28);
    expect(buy.buySlotToCell(flame, 3, 1).ok).toBe(true);
    expect(buy.gold).toBe(9);
    expect(estimateAllServers(buy.getSnapshot())[0]?.minTaste).toBe(32);
    expect(buy.undo().ok).toBe(true);
    expect(buy.gold).toBe(19);
    expect(buy.facilities.find((f) => f.col === 3 && f.row === 1)?.facilityId).toBe('belt_normal');
    expect(buy.shop[flame]?.sold).toBe(false);
    expect(estimateAllServers(buy.getSnapshot())[0]?.minTaste).toBe(28);
  });
});

describe('opening tutorial A2', () => {
  let restoreWindow: (() => void) | undefined;

  beforeEach(() => {
    restoreWindow = undefined;
    setViewportMetrics(computeViewportMetrics(540, 960, 1));
  });

  afterEach(() => {
    restoreWindow?.();
  });

  it('highlights the next belt, then removes the guide when the starting line changes', () => {
    const harness = createHarness();
    restoreWindow = harness.restore;
    const { ui, engine, renderer } = harness;
    ui.syncPresentation(0);
    expect(renderer.uiState.tutorialCell).toEqual({ col: 3, row: 2 });
    const cumin = engine.shop.findIndex((slot) => slot.facilityId === 'proc_cumin');
    expect(engine.buySlotToCell(cumin, 3, 2).ok).toBe(true);
    ui.syncPresentation(0);
    expect(renderer.uiState.tutorialCell).toEqual({ col: 3, row: 1 });
    expect(renderer.uiState.tutorialText).toContain('孜然火烤包');
    const stove = engine.facilities.find((f) => f.category === 'stove')!;
    expect(engine.setFacilityDir(stove.id, 'E').ok).toBe(true);
    ui.syncPresentation(0);
    expect(renderer.uiState.tutorialCell).toBeNull();
    expect(renderer.uiState.tutorialText).toBeNull();
  });

  it('switches tutorial after buying flame first, skip hides it, and disconnect warning wins', () => {
    const harness = createHarness();
    restoreWindow = harness.restore;
    harness.ui.syncPresentation(0);
    expect(harness.renderer.uiState.tutorialText).toContain('孜然撒料台');

    const flame = harness.engine.shop.findIndex((s) => s.facilityId === 'proc_flame');
    expect(harness.engine.buySlotToCell(flame, 3, 1).ok).toBe(true);
    harness.ui.syncPresentation(0);
    expect(harness.renderer.uiState.tutorialText).toContain('孜然撒料台');
    expect(harness.renderer.uiState.tutorialText).toContain('孜然火烤包');

    const skip = getUiLayout().skipBtn;
    harness.canvas.dispatch('pointerdown', pointer(skip.x + 8, skip.y + 8));
    harness.ui.syncPresentation(0);
    expect(harness.renderer.uiState.tutorialText).toBeNull();

    const broken = createHarness(20261226);
    broken.engine.debugPlace('stove_baozi', 1, 3, 3, 'S');
    broken.ui.syncPresentation(0);
    const start = getUiLayout().startBtn;
    broken.canvas.dispatch('pointerdown', pointer(start.x + 20, start.y + 20 - CAM_KITCHEN_Y));
    broken.ui.syncPresentation(0.016);
    expect(broken.renderer.uiState.disconnectWarning).toContain('产线断路');
    expect(broken.renderer.uiState.tutorialText).toBeNull();
    broken.restore();
  });
});

describe('opening experiment A5', () => {
  it('clears wave 1 on all five seeds for no-buy and dual-process paths', () => {
    const noneThrows: number[] = [];
    const bothThrows: number[] = [];
    const bothSecs: number[] = [];
    for (const seed of SEEDS) {
      const none = runPath(seed, 'none');
      expect(none.wave).toBeGreaterThanOrEqual(2);
      expect(none.phase).not.toBe('defeat');
      noneThrows.push(none.throws);

      const both = runPath(seed, 'both');
      expect(both.wave).toBeGreaterThanOrEqual(2);
      expect(both.hp).toBe(100);
      bothThrows.push(both.throws);
      bothSecs.push(both.sec);

      const cumin = runPath(seed, 'cumin');
      expect(cumin.wave).toBeGreaterThanOrEqual(2);
    }
    const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
    expect(median(bothThrows)).toBeLessThanOrEqual(median(noneThrows) * 0.75);
    expect(median(bothSecs)).toBeGreaterThan(0);
  });

  it('keeps no-arg startCombat at prewarm 0 and repeats deterministically', () => {
    const cold = new Engine(20261226);
    cold.startCombat();
    expect(cold.getSnapshot().activeDishCount).toBe(0);

    const a = runPath(20261226, 'both');
    const b = runPath(20261226, 'both');
    expect(a).toEqual(b);
  });
});
