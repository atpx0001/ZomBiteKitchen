import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CAM_KITCHEN_Y, VIEW_H, VIEW_W } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer, SHOP_MODAL_LAYOUT, UI_LAYOUT, wrapCjkText, selectedDetailBtnRect } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';
import { UiController } from '../src/ui/ui-controller';
import type { Synth } from '../src/audio/synth';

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
    shiftKey: false,
    preventDefault() {},
    ...extra,
  };
}

function createHarness(seed = 31): {
  engine: Engine;
  ui: UiController;
  canvas: FakeCanvas;
  win: FakeWindow;
  camera: Camera;
} {
  const canvas = new FakeCanvas();
  const win = new FakeWindow();
  const prevWindow = globalThis.window;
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
  return {
    engine,
    ui,
    canvas,
    win,
    camera,
    restore() {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true, writable: true });
    },
  } as {
    engine: Engine;
    ui: UiController;
    canvas: FakeCanvas;
    win: FakeWindow;
    camera: Camera;
  };
}

function shopCardPoint(index: number, cameraY: number): { x: number; y: number } {
  return {
    x: UI_LAYOUT.shopX(index) + 40,
    y: UI_LAYOUT.shopY + 50 - cameraY,
  };
}

function shopLockPoint(index: number, cameraY: number): { x: number; y: number } {
  return {
    x: UI_LAYOUT.shopX(index) + UI_LAYOUT.shopW - 10,
    y: UI_LAYOUT.shopY + 10 - cameraY,
  };
}

describe('shop modal interactions', () => {
  let restoreWindow: (() => void) | undefined;

  beforeEach(() => {
    restoreWindow = undefined;
  });

  afterEach(() => {
    restoreWindow?.();
  });

  it('opens the shop modal on card click without spending gold', () => {
    const h = createHarness(31);
    restoreWindow = () => {
      Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true, writable: true });
    };
    const gold = h.engine.gold;
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    expect(h.engine.gold).toBe(gold);
    expect(h.ui.getShopModal()).toEqual({
      mode: 'shop_slot',
      slotIndex: 0,
      facilityId: h.engine.shop[0]!.facilityId,
    });
  });

  it('keeps lock badge clicks as direct lock without opening the modal', () => {
    const h = createHarness(32);
    const p = shopLockPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    expect(h.engine.shop[0]!.locked).toBe(true);
    expect(h.ui.getShopModal()).toBeNull();
  });

  it('toggles lock inside the modal and keeps it open', () => {
    const h = createHarness(33);
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    const lock = SHOP_MODAL_LAYOUT.lockBtn;
    h.canvas.dispatch('pointerdown', pointer(lock.x + 10, lock.y + 10));
    h.canvas.dispatch('pointerup', pointer(lock.x + 10, lock.y + 10));
    expect(h.engine.shop[0]!.locked).toBe(true);
    expect(h.ui.getShopModal()?.mode).toBe('shop_slot');
  });

  it('buys from the modal, spends gold, and closes; disabled buy does neither', () => {
    const h = createHarness(34);
    h.engine.shop[0] = {
      index: 0,
      facilityId: 'stove_baozi',
      quality: 'white',
      price: 8,
      locked: false,
      sold: false,
    };
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    const gold = h.engine.gold;
    const buy = SHOP_MODAL_LAYOUT.buyBtn;
    h.canvas.dispatch('pointerdown', pointer(buy.x + 20, buy.y + 20));
    h.canvas.dispatch('pointerup', pointer(buy.x + 20, buy.y + 20));
    expect(h.engine.gold).toBe(gold - 8);
    expect(h.engine.shop[0]!.sold).toBe(true);
    expect(h.ui.getShopModal()).toBeNull();

    h.engine.shop[1] = {
      index: 1,
      facilityId: 'srv_ramen',
      quality: 'gold',
      price: 36,
      locked: false,
      sold: false,
    };
    h.engine.gold = 4;
    const p1 = shopCardPoint(1, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p1.x, p1.y));
    h.canvas.dispatch('pointerup', pointer(p1.x, p1.y));
    h.canvas.dispatch('pointerdown', pointer(buy.x + 20, buy.y + 20));
    h.canvas.dispatch('pointerup', pointer(buy.x + 20, buy.y + 20));
    expect(h.engine.gold).toBe(4);
    expect(h.engine.shop[1]!.sold).toBe(false);
    expect(h.ui.getShopModal()?.mode).toBe('shop_slot');
  });

  it('closes on mask, close button, and Escape without piercing through', () => {
    const h = createHarness(35);
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    const gold = h.engine.gold;
    h.canvas.dispatch('pointerdown', pointer(8, 8));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    expect(h.ui.getShopModal()).toBeNull();
    expect(h.engine.gold).toBe(gold);
    expect(h.engine.shop[0]!.sold).toBe(false);

    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    const close = SHOP_MODAL_LAYOUT.closeBtn;
    h.canvas.dispatch('pointerdown', pointer(close.x + 8, close.y + 8));
    h.canvas.dispatch('pointerup', pointer(close.x + 8, close.y + 8));
    expect(h.ui.getShopModal()).toBeNull();

    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    h.win.dispatch('keydown', { key: 'Escape' });
    expect(h.ui.getShopModal()).toBeNull();
  });

  it('does not buy when the opening pointerup lands on the buy button', () => {
    const h = createHarness(36);
    h.engine.shop[0] = {
      index: 0,
      facilityId: 'stove_baozi',
      quality: 'white',
      price: 8,
      locked: false,
      sold: false,
    };
    const gold = h.engine.gold;
    const overlapX = UI_LAYOUT.shopX(0) + UI_LAYOUT.shopW - 4;
    const overlapY = UI_LAYOUT.shopY + 40 - h.camera.y;
    h.canvas.dispatch('pointerdown', pointer(overlapX, overlapY));
    expect(h.ui.getShopModal()?.mode).toBe('shop_slot');
    h.canvas.dispatch('pointerup', pointer(SHOP_MODAL_LAYOUT.buyBtn.x + 20, SHOP_MODAL_LAYOUT.buyBtn.y + 20));
    expect(h.engine.gold).toBe(gold);
    expect(h.engine.shop[0]!.sold).toBe(false);
    expect(h.ui.getShopModal()?.mode).toBe('shop_slot');
  });

  it('swallows R and Space while the modal is open', () => {
    const h = createHarness(37);
    const stove = h.engine.facilities.find((f) => f.facilityId === 'stove_baozi')!;
    h.engine.selectFacility(stove.id);
    const dir = stove.dir;
    const paused = h.engine.paused;
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    h.win.dispatch('keydown', { key: 'r' });
    h.win.dispatch('keydown', { key: ' ' });
    expect(h.engine.facilities.find((f) => f.id === stove.id)!.dir).toBe(dir);
    expect(h.engine.paused).toBe(paused);
    expect(h.ui.getShopModal()).not.toBeNull();
  });

  it('auto-closes when leaving build or when the slot/instance disappears', () => {
    const h = createHarness(38);
    const p = shopCardPoint(0, h.camera.y);
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    h.engine.startCombat();
    expect(h.ui.getShopModal()).toBeNull();

    h.engine.phase = 'build';
    h.canvas.dispatch('pointerdown', pointer(p.x, p.y));
    h.canvas.dispatch('pointerup', pointer(p.x, p.y));
    h.engine.shop[0]!.sold = true;
    expect(h.ui.getShopModal()).toBeNull();

    const stove = h.engine.facilities.find((f) => f.facilityId === 'stove_baozi')!;
    h.engine.selectFacility(stove.id);
    const detail = selectedDetailBtnRect();
    h.canvas.dispatch('pointerdown', pointer(detail.x + 8, detail.y + 8 - h.camera.y));
    h.canvas.dispatch('pointerup', pointer(detail.x + 8, detail.y + 8 - h.camera.y));
    expect(h.ui.getShopModal()).toEqual({
      mode: 'placed_facility',
      facilityInstanceId: stove.id,
      facilityId: 'stove_baozi',
    });
    h.engine.sell(stove.id);
    expect(h.ui.getShopModal()).toBeNull();
  });
});

describe('wrapCjkText', () => {
  const measure = (text: string) => text.length * 10;

  it('wraps by character width and ellipsizes overflow lines', () => {
    expect(wrapCjkText(measure, '一二三四五六七八', 30, 3)).toEqual(['一二三', '四五六', '七八']);
    const clipped = wrapCjkText(measure, '一二三四五六七八九十', 30, 2);
    expect(clipped).toHaveLength(2);
    expect(clipped[1]!.endsWith('…')).toBe(true);
    expect(measure(clipped[1]!)).toBeLessThanOrEqual(30);
  });
});
