import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine';
import { buyShopSlot, canDirectMerge, previewShopBuy, type ShopWorld } from '../src/core/shop';
import { mulberry32 } from '../src/core/prng';
import {
  beltSpeed,
  catCap,
  catNeed,
  FACILITY_DETAILS,
  FACILITY_IDS,
  getFacilityDetail,
  refundValue,
  serverFireRate,
  serverMag,
  serverRange,
  serverTasteMult,
  spotlightLen,
  stoveInterval,
  stoveTaste,
} from '../src/data/facilities';
import type { FacilityId } from '../src/core/types';

function fillStorage(engine: Engine): void {
  engine.addGold(500);
  for (let row = 1; row <= 5; row += 1) {
    for (let col = 0; col <= 6; col += 1) {
      if (!engine.facilities.some((f) => f.col === col && f.row === row)) {
        engine.debugPlace('belt_normal', 1, col, row, 'N');
      }
    }
  }
  for (let col = 0; col <= 6; col += 1) {
    if (!engine.facilities.some((f) => f.col === col && f.row === 0)) {
      engine.debugPlace('srv_runner', 1, col, 0, 'N');
    }
  }
  engine.bench = [
    engine.debugPlace('proc_flame', 1, -1, -1, 'N'),
    engine.debugPlace('proc_ice', 1, -1, -1, 'N'),
    engine.debugPlace('proc_fryer', 1, -1, -1, 'N'),
  ];
  engine.facilities = engine.facilities.filter((f) => f.row >= 0);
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

function shopWorldOf(engine: Engine): ShopWorld {
  return {
    wave: engine.wave,
    gold: engine.gold,
    shop: engine.shop,
    bench: engine.bench,
    facilities: engine.facilities,
    nextFacilityId: engine.nextFacilityId,
    freeRefreshLeft: engine.freeRefreshLeft,
    prng: engine.prng ?? mulberry32(1),
  };
}

describe('shop merge and refund', () => {
  it('refunds 100 percent by star and belt price', () => {
    expect(refundValue('stove_baozi', 1)).toBe(8);
    expect(refundValue('stove_baozi', 2)).toBe(24);
    expect(refundValue('stove_baozi', 3)).toBe(72);
    expect(refundValue('belt_normal', 1)).toBe(2);
    const engine = new Engine(1);
    const before = engine.gold;
    const belt = engine.facilities.find((f) => f.facilityId === 'belt_normal')!;
    engine.sell(belt.id);
    expect(engine.gold).toBe(before + 2);
  });

  it('blocks buys when storage is full unless a direct 3-merge is possible', () => {
    const engine = new Engine(2);
    engine.addGold(500);
    for (let row = 1; row <= 5; row += 1) {
      for (let col = 0; col <= 6; col += 1) {
        if (!engine.facilities.some((f) => f.col === col && f.row === row)) {
          engine.debugPlace('belt_normal', 1, col, row, 'N');
        }
      }
    }
    for (let col = 0; col <= 6; col += 1) {
      if (!engine.facilities.some((f) => f.col === col && f.row === 0)) {
        engine.debugPlace('srv_runner', 1, col, 0, 'N');
      }
    }
    engine.bench = [
      engine.debugPlace('proc_flame', 1, -1, -1, 'N'),
      engine.debugPlace('proc_ice', 1, -1, -1, 'N'),
      engine.debugPlace('proc_fryer', 1, -1, -1, 'N'),
    ];
    engine.facilities = engine.facilities.filter((f) => f.row >= 0);
    engine.shop[0] = {
      index: 0,
      facilityId: 'proc_cumin',
      quality: 'white',
      price: 8,
      locked: false,
      sold: false,
    };
    const blocked = engine.buySlot(0);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('STORAGE_FULL');

    engine.debugPlace('proc_cumin', 1, 0, 1, 'N');
    engine.debugPlace('proc_cumin', 1, 1, 1, 'N');
    engine.shop[1] = {
      index: 1,
      facilityId: 'proc_cumin',
      quality: 'white',
      price: 8,
      locked: false,
      sold: false,
    };
    const merged = engine.buySlot(1);
    expect(merged.ok).toBe(true);
    expect(engine.facilities.some((f) => f.facilityId === 'proc_cumin' && f.star >= 2)).toBe(true);
  });

  it('rejects belt buys when the kitchen grid is full', () => {
    const engine = new Engine(4);
    engine.addGold(20);
    for (let row = 1; row <= 5; row += 1) {
      for (let col = 0; col <= 6; col += 1) {
        if (!engine.facilities.some((f) => f.col === col && f.row === row)) {
          engine.debugPlace('belt_normal', 1, col, row, 'N');
        }
      }
    }
    const result = engine.buyBelt();
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('GRID_FULL');
  });

  it('locks shop slots across refresh and keeps leftover gold honest', () => {
    const engine = new Engine(8);
    const kept = engine.shop[0]!.facilityId;
    engine.toggleLock(0);
    engine.refreshShopPaid();
    expect(engine.shop[0]!.locked).toBe(true);
    expect(engine.shop[0]!.facilityId).toBe(kept);
    expect(engine.freeRefreshLeft).toBe(0);
  });

  it('previewBuySlot reports gold shortfall, sold slots, and non-build phase', () => {
    const engine = new Engine(21);
    forceShopSlot(engine, 0, 'stove_baozi', 8);
    engine.gold = 3;
    const poor = engine.previewBuySlot(0);
    expect(poor.canBuy).toBe(false);
    expect(poor.disabledReason).toBe('INSUFFICIENT_GOLD');
    expect(poor.goldShortfall).toBe(5);
    expect(poor.price).toBe(8);

    engine.gold = 25;
    engine.shop[0]!.sold = true;
    const sold = engine.previewBuySlot(0);
    expect(sold.canBuy).toBe(false);
    expect(sold.disabledReason).toBe('SOLD');

    forceShopSlot(engine, 1, 'stove_baozi', 8);
    engine.startCombat();
    const combat = engine.previewBuySlot(1);
    expect(combat.canBuy).toBe(false);
    expect(combat.disabledReason).toBe('NOT_BUILD_PHASE');
    expect(combat.price).toBe(8);
    const buy = engine.buySlot(1);
    expect(buy.ok).toBe(false);
    expect(buy.reason).toBe('NOT_BUILD_PHASE');
  });

  it('forbids full-storage direct merge for 0x1star + 2x2star and allows 2x1star merge', () => {
    const engine = new Engine(22);
    fillStorage(engine);
    engine.debugPlace('proc_cumin', 2, 0, 1, 'N');
    engine.debugPlace('proc_cumin', 2, 1, 1, 'N');
    forceShopSlot(engine, 0, 'proc_cumin', 8);
    expect(canDirectMerge(shopWorldOf(engine), 'proc_cumin')).toBe(false);
    const blocked = engine.previewBuySlot(0);
    expect(blocked.canBuy).toBe(false);
    expect(blocked.disabledReason).toBe('STORAGE_FULL');
    expect(blocked.owned1).toBe(0);
    expect(blocked.owned2).toBe(2);
    expect(blocked.willMergeToStar).toBeNull();
    const buyBlocked = engine.buySlot(0);
    expect(buyBlocked.ok).toBe(false);
    expect(buyBlocked.reason).toBe('STORAGE_FULL');

    const mergeEngine = new Engine(26);
    fillStorage(mergeEngine);
    mergeEngine.debugPlace('proc_cumin', 1, 2, 1, 'N');
    mergeEngine.debugPlace('proc_cumin', 1, 3, 1, 'N');
    forceShopSlot(mergeEngine, 1, 'proc_cumin', 8);
    const merge2 = mergeEngine.previewBuySlot(1);
    expect(merge2.canBuy).toBe(true);
    expect(merge2.needsDirectMerge).toBe(true);
    expect(merge2.willMergeToStar).toBe(2);
    const bought = mergeEngine.buySlot(1);
    expect(bought.ok).toBe(true);
    expect(mergeEngine.facilities.some((f) => f.facilityId === 'proc_cumin' && f.star >= 2)).toBe(true);
  });

  it('allows cascade 3-star direct merge when storage is full', () => {
    const engine = new Engine(23);
    fillStorage(engine);
    engine.debugPlace('proc_cumin', 1, 0, 1, 'N');
    engine.debugPlace('proc_cumin', 1, 1, 1, 'N');
    engine.debugPlace('proc_cumin', 2, 2, 1, 'N');
    engine.debugPlace('proc_cumin', 2, 3, 1, 'N');
    forceShopSlot(engine, 0, 'proc_cumin', 8);
    const preview = engine.previewBuySlot(0);
    expect(preview.canBuy).toBe(true);
    expect(preview.needsDirectMerge).toBe(true);
    expect(preview.willMergeToStar).toBe(3);
    const bought = engine.buySlot(0);
    expect(bought.ok).toBe(true);
    expect(engine.facilities.some((f) => f.facilityId === 'proc_cumin' && f.star === 3)).toBe(true);
  });

  it('keeps buyShopSlot results aligned with previewShopBuy', () => {
    const engine = new Engine(24);
    forceShopSlot(engine, 0, 'stove_xiaolong', 12);
    const okPreview = previewShopBuy(shopWorldOf(engine), 0, engine.phase);
    expect(okPreview.canBuy).toBe(true);
    const world = shopWorldOf(engine);
    const goldBefore = world.gold;
    const bought = buyShopSlot(world, 0, engine.phase);
    expect(bought.ok).toBe(okPreview.canBuy);
    expect(world.gold).toBe(goldBefore - 12);

    const engine2 = new Engine(25);
    forceShopSlot(engine2, 0, 'stove_xiaolong', 12);
    engine2.gold = 1;
    const preview = engine2.previewBuySlot(0);
    const result = engine2.buySlot(0);
    expect(preview.canBuy).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(preview.disabledReason);
  });

  it('covers all 21 facility details and matches live numeric helpers', () => {
    expect(FACILITY_IDS).toHaveLength(21);
    for (const id of FACILITY_IDS) {
      const detail = getFacilityDetail(id);
      expect(detail.id).toBe(id);
      expect(FACILITY_DETAILS[id]).toBe(detail);
      expect(detail.starLines).toHaveLength(3);
      expect(detail.summary.length).toBeGreaterThan(0);
      expect(detail.placementLabel.length).toBeGreaterThan(0);
    }

    for (const id of ['stove_baozi', 'stove_xiaolong', 'stove_bone', 'stove_hotpot'] as const) {
      ([1, 2, 3] as const).forEach((star, i) => {
        expect(getFacilityDetail(id).starLines[i]).toContain(String(stoveInterval(id, star)));
        expect(getFacilityDetail(id).starLines[i]).toContain(String(stoveTaste(id, star)));
      });
    }
    ([1, 2, 3] as const).forEach((star, i) => {
      expect(getFacilityDetail('belt_turbo').starLines[i]).toContain(String(beltSpeed('belt_turbo', star)));
      expect(getFacilityDetail('splitter').starLines[i]).toContain(String(beltSpeed('splitter', star)));
      expect(getFacilityDetail('proc_cat').starLines[i]).toContain(String(catNeed(star)));
      expect(getFacilityDetail('proc_cat').starLines[i]).toContain(String(catCap(star)));
    });
    expect(getFacilityDetail('belt_normal').starLines[0]).toContain(String(beltSpeed('belt_normal', 1)));
    expect(getFacilityDetail('proc_spotlight').starLines[0]).toContain(String(spotlightLen(1)));
    expect(getFacilityDetail('proc_spotlight').starLines[1]).toContain(String(spotlightLen(2)));
    expect(getFacilityDetail('proc_spotlight').starLines[2]).toContain('各照 3 格');

    for (const id of ['srv_runner', 'srv_frisbee', 'srv_catapult', 'srv_sniper', 'srv_ramen'] as const) {
      const detail = getFacilityDetail(id);
      expect(detail.placementLabel).toBe('第 0 行出餐柜台');
      ([1, 2, 3] as const).forEach((star, i) => {
        expect(detail.starLines[i]).toContain(String(serverRange(id)));
        expect(detail.starLines[i]).toContain(String(serverMag(id)));
        expect(detail.starLines[i]).toContain(String(serverFireRate(id, star)));
        expect(detail.starLines[i]).toContain(String(serverTasteMult(id, star)));
      });
    }
  });
});
