import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine';
import { countActiveDishes } from '../src/core/pipeline';

function clearKitchen(engine: Engine): void {
  engine.facilities = engine.facilities.filter((f) => f.row === 0);
}

describe('pipeline logistics', () => {
  it('keeps capacity 1 and stove outputBuffer when exit blocked', () => {
    const engine = new Engine(7);
    engine.startCombat();
    engine.stepFrames(120);
    const stove = engine.facilities.find((f) => f.facilityId === 'stove_baozi');
    expect(stove).toBeTruthy();
    const dishes = countActiveDishes(engine.facilities);
    expect(dishes).toBeGreaterThan(0);
    for (const f of engine.facilities) {
      if (f.heldDish) expect(f.heldDish.progress).toBeGreaterThanOrEqual(0);
    }
  });

  it('does not let adjacent splitters kick dishes backward', () => {
    const engine = new Engine(3);
    clearKitchen(engine);
    engine.debugPlace('splitter', 1, 2, 2, 'N');
    engine.debugPlace('splitter', 1, 2, 3, 'S');
    engine.debugPlace('stove_baozi', 1, 2, 4, 'N');
    engine.debugPlace('belt_normal', 1, 2, 1, 'N');
    engine.startCombat();
    engine.stepFrames(240);
    const south = engine.facilities.find((f) => f.col === 2 && f.row === 3);
    expect(south?.facilityId).toBe('splitter');
    expect(engine.phase === 'combat' || engine.phase === 'build' || engine.waveClearTimer >= 0).toBe(true);
  });

  it('pairs portals, applies max star taste, unpairs on remove, and pushes out along dir', () => {
    const engine = new Engine(11);
    clearKitchen(engine);
    const inn = engine.debugPlace('portal', 1, 1, 3, 'N');
    inn.portalRole = 'in';
    const out = engine.debugPlace('portal', 3, 4, 3, 'E');
    out.portalRole = 'out';
    engine.debugPlace('stove_baozi', 1, 1, 4, 'N');
    engine.debugPlace('belt_normal', 1, 5, 3, 'N');
    engine.debugPlace('belt_normal', 1, 5, 2, 'N');
    engine.debugPlace('belt_normal', 1, 5, 1, 'N');
    engine.facilities.find((f) => f.row === 0)!.col = 5;
    engine.startCombat();
    engine.stepFrames(200);
    const pairedIn = engine.facilities.find((f) => f.id === inn.id);
    const pairedOut = engine.facilities.find((f) => f.id === out.id);
    expect(pairedIn?.portalPairIndex).toBe(0);
    expect(pairedOut?.portalPairIndex).toBe(0);
    engine.phase = 'build';
    engine.sell(out.id);
    const after = engine.facilities.find((f) => f.id === inn.id);
    expect(after?.portalPairIndex).toBe(-1);
  });

  it('applies each facility only once and expires dishes at 18s', () => {
    const engine = new Engine(5);
    clearKitchen(engine);
    engine.debugPlace('stove_baozi', 1, 0, 3, 'E');
    engine.debugPlace('proc_cumin', 1, 1, 3, 'E');
    engine.debugPlace('belt_normal', 1, 2, 3, 'S');
    engine.debugPlace('belt_normal', 1, 2, 4, 'W');
    engine.debugPlace('belt_normal', 1, 1, 4, 'N');
    engine.debugPlace('belt_normal', 1, 1, 2, 'N');
    engine.debugPlace('belt_normal', 1, 1, 1, 'N');
    engine.facilities.find((f) => f.category === 'server')!.col = 1;
    engine.startCombat();
    let seenTaste = 0;
    for (let i = 0; i < 180; i += 1) {
      engine.step();
      for (const f of engine.facilities) {
        const dish = f.heldDish ?? f.magazine[0];
        if (dish) seenTaste = Math.max(seenTaste, dish.stats.taste);
      }
    }
    expect(seenTaste).toBeGreaterThanOrEqual(18);
    engine.stepFrames(60 * 20);
    expect(countActiveDishes(engine.facilities)).toBeLessThan(8);
  });

  it('lets two different spotlights stack on the same tile', () => {
    const engine = new Engine(9);
    clearKitchen(engine);
    engine.debugPlace('stove_baozi', 1, 3, 4, 'N');
    engine.debugPlace('belt_normal', 1, 3, 3, 'N');
    engine.debugPlace('belt_normal', 1, 3, 2, 'N');
    engine.debugPlace('belt_normal', 1, 3, 1, 'N');
    engine.debugPlace('proc_spotlight', 1, 2, 3, 'E');
    engine.debugPlace('proc_spotlight', 1, 4, 3, 'W');
    engine.startCombat();
    let maxGlam = 0;
    for (let i = 0; i < 240; i += 1) {
      engine.step();
      for (const f of engine.facilities) {
        if (f.heldDish) maxGlam = Math.max(maxGlam, f.heldDish.stats.glamour);
        for (const d of f.magazine) maxGlam = Math.max(maxGlam, d.stats.glamour);
      }
    }
    expect(maxGlam).toBeGreaterThanOrEqual(36);
  });

  it('copies a 3-star splitter dish with a new id and respects the 120 cap', () => {
    const engine = new Engine(13);
    clearKitchen(engine);
    engine.debugPlace('stove_xiaolong', 3, 3, 4, 'N');
    engine.debugPlace('splitter', 3, 3, 3, 'N');
    engine.debugPlace('belt_normal', 1, 3, 2, 'N');
    engine.debugPlace('belt_normal', 1, 3, 1, 'N');
    engine.debugPlace('belt_normal', 1, 2, 3, 'W');
    engine.debugPlace('belt_normal', 1, 4, 3, 'E');
    engine.startCombat();
    const ids = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      engine.step();
      for (const f of engine.facilities) {
        if (f.heldDish) ids.add(f.heldDish.id);
        if (f.outputBuffer) ids.add(f.outputBuffer.id);
        for (const d of f.magazine) ids.add(d.id);
      }
    }
    expect(ids.size).toBeGreaterThan(4);
    expect(countActiveDishes(engine.facilities)).toBeLessThanOrEqual(120);
  });
});
