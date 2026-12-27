import { describe, expect, it } from 'vitest';
import { CAM_KITCHEN_Y, VIEW_H, VIEW_W } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { autoOrientFacility } from '../src/core/grid';
import { countActiveDishes } from '../src/core/pipeline';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer, UI_LAYOUT } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';
import { UiController } from '../src/ui/ui-controller';
import type { Synth } from '../src/audio/synth';
import type { FacilityId } from '../src/core/types';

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

function forceShopSlot(engine: Engine, index: number, facilityId: FacilityId, price: number): void {
  engine.shop[index] = {
    index,
    facilityId,
    quality: 'white',
    price,
    locked: false,
    sold: false,
  };
}

function createHarness(seed = 41): { engine: Engine; ui: UiController; canvas: FakeCanvas; camera: Camera } {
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
  return { engine, ui, canvas, camera };
}

describe('smooth controls M1', () => {
  it('buys onto an empty cell and auto-orients toward an adjacent server', () => {
    const engine = new Engine(51);
    engine.addGold(40);
    forceShopSlot(engine, 0, 'belt_turbo', 12);
    const gold = engine.gold;
    const blocked = engine.buySlotToCell(0, 3, 3);
    expect(blocked.ok).toBe(false);

    forceShopSlot(engine, 1, 'proc_cumin', 8);
    const placed = engine.buySlotToCell(1, 0, 1);
    expect(placed.ok).toBe(true);
    expect(engine.gold).toBe(gold - 8);
    const cumin = engine.facilities.find((f) => f.facilityId === 'proc_cumin' && f.col === 0 && f.row === 1);
    expect(cumin).toBeTruthy();

    engine.debugPlace('srv_runner', 1, 0, 0, 'N');
    autoOrientFacility(engine.facilities, cumin!);
    expect(cumin!.dir).toBe('N');
  });

  it('overlays belt_normal for aisle facilities, charges price-2, and inherits dir', () => {
    const engine = new Engine(52);
    engine.addGold(40);
    engine.debugPlace('belt_normal', 1, 1, 2, 'E');
    forceShopSlot(engine, 0, 'proc_flame', 12);
    const gold = engine.gold;
    const result = engine.buySlotToCell(0, 1, 2);
    expect(result.ok).toBe(true);
    expect(engine.gold).toBe(gold - 10);
    const flame = engine.facilities.find((f) => f.col === 1 && f.row === 2);
    expect(flame?.facilityId).toBe('proc_flame');
    expect(flame?.dir).toBe('E');
    expect(engine.facilities.some((f) => f.facilityId === 'belt_normal' && f.col === 1 && f.row === 2)).toBe(false);
  });

  it('auto-orients a newly placed belt toward a unique downstream receiver', () => {
    const engine = new Engine(53);
    engine.facilities = engine.facilities.filter((f) => f.row === 0 || f.facilityId === 'srv_runner');
    engine.debugPlace('belt_normal', 1, 4, 2, 'N');
    engine.debugPlace('belt_normal', 1, 4, 1, 'N');
    const incoming = engine.debugPlace('belt_normal', 1, 5, 2, 'W');
    autoOrientFacility(engine.facilities, incoming);
    expect(incoming.dir).toBe('W');
  });

  it('swaps grid and bench facilities in the same zone both ways', () => {
    const engine = new Engine(54);
    const stove = engine.facilities.find((f) => f.facilityId === 'stove_baozi')!;
    const stoveCol = stove.col;
    const stoveRow = stove.row;
    engine.bench[0] = engine.debugPlace('proc_ice', 1, -1, -1, 'E');
    engine.facilities = engine.facilities.filter((f) => f.row >= 0);
    const iceId = engine.bench[0]!.id;
    const placed = engine.placeBench(0, stoveCol, stoveRow);
    expect(placed.ok).toBe(true);
    expect(engine.facilities.some((f) => f.id === iceId && f.col === stoveCol && f.row === stoveRow)).toBe(true);
    expect(engine.bench[0]?.id).toBe(stove.id);

    const moved = engine.moveToBench(iceId, 1);
    expect(moved.ok).toBe(true);
    expect(engine.bench[1]?.id).toBe(iceId);
    expect(engine.facilities.some((f) => f.col === stoveCol && f.row === stoveRow)).toBe(false);

    engine.bench[2] = engine.debugPlace('srv_frisbee', 1, -1, -1, 'N');
    engine.facilities = engine.facilities.filter((f) => f.row >= 0);
    const cross = engine.placeBench(2, 1, 2);
    expect(cross.ok).toBe(false);
    expect(cross.reason).toBe('INVALID_SLOT');
  });

  it('undoes buy/sell/move and clears the stack after refresh or combat start', () => {
    const engine = new Engine(55);
    engine.addGold(40);
    forceShopSlot(engine, 0, 'stove_baozi', 8);
    const gold = engine.gold;
    expect(engine.buySlot(0).ok).toBe(true);
    expect(engine.gold).toBe(gold - 8);
    expect(engine.canUndo()).toBe(true);
    expect(engine.undo().ok).toBe(true);
    expect(engine.gold).toBe(gold);
    expect(engine.shop[0]!.sold).toBe(false);

    const belt = engine.facilities.find((f) => f.facilityId === 'belt_normal')!;
    const beforeMove = { col: belt.col, row: belt.row };
    expect(engine.swapOrMove(belt.id, 0, 2).ok).toBe(true);
    expect(engine.undo().ok).toBe(true);
    const restored = engine.facilities.find((f) => f.id === belt.id)!;
    expect(restored.col).toBe(beforeMove.col);
    expect(restored.row).toBe(beforeMove.row);

    expect(engine.sell(belt.id).ok).toBe(true);
    expect(engine.undo().ok).toBe(true);
    expect(engine.facilities.some((f) => f.id === belt.id)).toBe(true);

    engine.buySlot(0);
    engine.refreshShopPaid();
    expect(engine.canUndo()).toBe(false);

    engine.addGold(20);
    forceShopSlot(engine, 1, 'stove_xiaolong', 12);
    engine.buySlot(1);
    engine.startCombat();
    expect(engine.canUndo()).toBe(false);
  });

  it('prewarms dishes only when startCombat is given prewarmSec', () => {
    const cold = new Engine(56);
    cold.startCombat();
    expect(countActiveDishes(cold.facilities)).toBe(0);

    const hot = new Engine(56);
    hot.startCombat({ prewarmSec: 2.2 });
    expect(countActiveDishes(hot.facilities)).toBeGreaterThan(0);
    expect(hot.combatTime).toBe(0);
    expect(hot.zombies).toHaveLength(0);
  });

  it('opens the shop modal from the card body and quick-buys from the price bar', () => {
    const h = createHarness(57);
    h.engine.shop[0] = {
      index: 0,
      facilityId: 'stove_baozi',
      quality: 'white',
      price: 8,
      locked: false,
      sold: false,
    };
    const body = { x: UI_LAYOUT.shopX(0) + 40, y: UI_LAYOUT.shopY + 50 - h.camera.y };
    h.canvas.dispatch('pointerdown', pointer(body.x, body.y));
    h.canvas.dispatch('pointerup', pointer(body.x, body.y));
    expect(h.ui.getShopModal()?.mode).toBe('shop_slot');
    expect(h.engine.shop[0]!.sold).toBe(false);

    h.canvas.dispatch('pointerdown', pointer(8, 8));
    h.canvas.dispatch('pointerup', pointer(8, 8));
    expect(h.ui.getShopModal()).toBeNull();
    const gold = h.engine.gold;
    const price = { x: UI_LAYOUT.shopX(0) + 40, y: UI_LAYOUT.shopY + 96 - h.camera.y };
    h.canvas.dispatch('pointerdown', pointer(price.x, price.y));
    expect(h.ui.getShopModal()).toBeNull();
    h.canvas.dispatch('pointerup', pointer(price.x, price.y));
    expect(h.engine.gold).toBe(gold - 8);
    expect(h.engine.shop[0]!.sold).toBe(true);
  });
});
