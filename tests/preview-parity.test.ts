import { describe, expect, it } from 'vitest';
import { createBaseDishState, dishVisitKey, evaluateCellStep } from '../src/core/dish-eval';
import { Engine } from '../src/core/engine';
import { analyzeKitchenFlow, pairPortals } from '../src/core/grid';
import { estimateAllServers } from '../src/core/preview-routes';
import { GhostPreview } from '../src/render/ghost-preview';

function clearKitchen(engine: Engine): void {
  engine.facilities = engine.facilities.filter((f) => f.row === 0);
}

function tasteOf(engine: Engine, col?: number): number {
  const estimates = estimateAllServers(engine.getSnapshot());
  const est = col === undefined ? estimates[0] : estimates.find((s) => s.col === col);
  return est?.minTaste ?? -1;
}

describe('preview parity A1', () => {
  it('matches the eight locked taste examples and keeps processedTypes order', () => {
    const engine = new Engine(1);
    clearKitchen(engine);
    engine.debugPlace('stove_baozi', 1, 3, 4, 'N');
    engine.debugPlace('proc_cumin', 1, 3, 3, 'N');
    engine.debugPlace('proc_fryer', 1, 3, 2, 'N');
    engine.debugPlace('belt_normal', 1, 3, 1, 'N');
    const server = engine.facilities.find((f) => f.category === 'server');
    if (server) server.col = 3;
    expect(tasteOf(engine)).toBe(35);

    const reverse = new Engine(2);
    clearKitchen(reverse);
    reverse.debugPlace('stove_baozi', 1, 3, 4, 'N');
    reverse.debugPlace('proc_fryer', 1, 3, 3, 'N');
    reverse.debugPlace('proc_cumin', 1, 3, 2, 'N');
    reverse.debugPlace('belt_normal', 1, 3, 1, 'N');
    expect(tasteOf(reverse)).toBe(33);

    const lamp = new Engine(3);
    clearKitchen(lamp);
    lamp.debugPlace('stove_baozi', 1, 3, 3, 'N');
    lamp.debugPlace('belt_normal', 1, 3, 2, 'N');
    lamp.debugPlace('belt_normal', 1, 3, 1, 'N');
    lamp.debugPlace('proc_spotlight', 1, 2, 2, 'E');
    expect(tasteOf(lamp)).toBe(21);

    const split = new Engine(4);
    clearKitchen(split);
    split.debugPlace('stove_baozi', 1, 3, 4, 'N');
    split.debugPlace('splitter', 1, 3, 3, 'N');
    split.debugPlace('proc_cumin', 1, 2, 3, 'N');
    split.debugPlace('belt_normal', 1, 2, 2, 'N');
    split.debugPlace('belt_normal', 1, 2, 1, 'N');
    split.debugPlace('proc_cumin', 1, 4, 3, 'N');
    split.debugPlace('proc_fryer', 1, 4, 2, 'N');
    split.debugPlace('belt_normal', 1, 4, 1, 'N');
    split.debugPlace('srv_runner', 1, 2, 0, 'N');
    split.debugPlace('srv_runner', 1, 4, 0, 'N');
    expect(tasteOf(split, 2)).toBe(28);
    expect(tasteOf(split, 4)).toBe(35);

    const cycle = new Engine(5);
    clearKitchen(cycle);
    cycle.debugPlace('belt_normal', 1, 1, 2, 'E');
    cycle.debugPlace('belt_normal', 1, 2, 2, 'S');
    cycle.debugPlace('belt_normal', 1, 2, 3, 'W');
    cycle.debugPlace('belt_normal', 1, 1, 3, 'N');
    const flow = analyzeKitchenFlow(cycle.facilities);
    expect(flow['1,2']).toBe('cycle');
    expect(estimateAllServers(cycle.getSnapshot())[0]?.label).toBe('循环无出口');

    const twoLamps = new Engine(6);
    clearKitchen(twoLamps);
    twoLamps.debugPlace('stove_baozi', 1, 3, 4, 'N');
    twoLamps.debugPlace('belt_normal', 1, 3, 3, 'N');
    twoLamps.debugPlace('belt_normal', 1, 3, 2, 'N');
    twoLamps.debugPlace('belt_normal', 1, 3, 1, 'N');
    twoLamps.debugPlace('proc_spotlight', 1, 2, 3, 'E');
    twoLamps.debugPlace('proc_spotlight', 1, 4, 3, 'W');
    expect(tasteOf(twoLamps)).toBe(25);

    const loop = new Engine(7);
    clearKitchen(loop);
    loop.debugPlace('stove_baozi', 1, 1, 5, 'N');
    loop.debugPlace('proc_cumin', 1, 1, 4, 'N');
    loop.debugPlace('splitter', 1, 1, 3, 'N');
    loop.debugPlace('belt_normal', 1, 1, 2, 'N');
    loop.debugPlace('belt_normal', 1, 1, 1, 'N');
    const inn = loop.debugPlace('portal', 1, 2, 3, 'N');
    inn.portalRole = 'in';
    const out = loop.debugPlace('portal', 1, 5, 3, 'S');
    out.portalRole = 'out';
    loop.debugPlace('belt_normal', 1, 5, 4, 'W');
    loop.debugPlace('belt_normal', 1, 4, 4, 'W');
    loop.debugPlace('belt_normal', 1, 3, 4, 'W');
    loop.debugPlace('belt_normal', 1, 2, 4, 'W');
    const loopServer = loop.facilities.find((f) => f.category === 'server');
    if (loopServer) loopServer.col = 1;
    pairPortals(loop.facilities);
    expect(tasteOf(loop, 1)).toBe(28);

    const yolk = new Engine(8);
    clearKitchen(yolk);
    yolk.debugPlace('stove_baozi', 3, 3, 3, 'N');
    yolk.debugPlace('belt_normal', 1, 3, 2, 'N');
    yolk.debugPlace('belt_normal', 1, 3, 1, 'N');
    const yolkEst = estimateAllServers(yolk.getSnapshot())[0];
    expect(yolkEst?.minTaste).toBe(48);
    expect(yolkEst?.label.includes('含25%双黄')).toBe(true);

    const stove = yolk.facilities.find((f) => f.facilityId === 'stove_baozi');
    expect(stove).toBeTruthy();
    if (!stove) return;
    const dish = createBaseDishState({ stove, recipes: [], wokFrenzyActive: false, applyDoubleYolk: false });
    const key = dishVisitKey(3, 3, {
      ...dish,
      appliedFacilityIds: [9, 2, 5],
      processedTypes: ['proc_flame', 'proc_cumin'],
    });
    expect(key).toBe('3,3|2,5,9|proc_flame,proc_cumin');
    expect(dish.appliedFacilityIds).toEqual([]);
  });

  it('spawns ghosts from visualDt on waves 1/2/6, freezes when paused, and clears off build', () => {
    const engine = new Engine(20261226);
    const ghosts = new GhostPreview();
    ghosts.update(engine.getSnapshot(), 0.16);
    expect(ghosts.dishCount()).toBeGreaterThan(0);

    engine.jumpToWave(2);
    engine.phase = 'build';
    ghosts.update(engine.getSnapshot(), 0.16);
    expect(ghosts.dishCount()).toBeGreaterThan(0);

    engine.jumpToWave(6);
    engine.phase = 'build';
    ghosts.update(engine.getSnapshot(), 0.16);
    expect(ghosts.dishCount()).toBeGreaterThan(0);

    const before = ghosts.dishCount();
    engine.paused = true;
    ghosts.update(engine.getSnapshot(), 0.5);
    expect(ghosts.dishCount()).toBe(before);

    engine.paused = false;
    engine.phase = 'combat';
    ghosts.update(engine.getSnapshot(), 0.16);
    expect(ghosts.dishCount()).toBe(0);
  });

  it('reuses routes across visual frames but recalculates after a purchase and undo', () => {
    const engine = new Engine(20261226);
    const ghosts = new GhostPreview();
    ghosts.update(engine.getSnapshot(), 0.02);
    const initial = ghosts.routes;
    ghosts.update(engine.getSnapshot(), 0.04);
    expect(ghosts.routes).toBe(initial);
    expect(ghosts.estimates[0]?.taste).toBe(18);
    const slot = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    expect(engine.buySlotToCell(slot, 3, 2).ok).toBe(true);
    ghosts.update(engine.getSnapshot(), 0.02);
    expect(ghosts.routes).not.toBe(initial);
    expect(ghosts.estimates[0]?.taste).toBe(28);
    expect(engine.undo().ok).toBe(true);
    ghosts.update(engine.getSnapshot(), 0.02);
    expect(ghosts.estimates[0]?.taste).toBe(18);
  });

  it('does not mutate prng, dish ids, gold, or visual events during preview', () => {
    const engine = new Engine(20261226);
    const before = {
      prng: engine.prng.seed,
      nextDishId: engine.nextDishId,
      gold: engine.gold,
      events: engine.pendingVisualEvents.length,
    };
    const ghosts = new GhostPreview();
    ghosts.update(engine.getSnapshot(), 0.2);
    estimateAllServers(engine.getSnapshot());
    expect(engine.prng.seed).toBe(before.prng);
    expect(engine.nextDishId).toBe(before.nextDishId);
    expect(engine.gold).toBe(before.gold);
    expect(engine.pendingVisualEvents.length).toBe(before.events);
  });

  it('matches live stove_baozi pipeline taste with the pure evaluator', () => {
    const engine = new Engine(9);
    const cumin = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    expect(engine.buySlotToCell(cumin, 3, 2).ok).toBe(true);
    engine.startCombat();
    let liveTaste = 0;
    for (let i = 0; i < 240; i += 1) {
      engine.step();
      for (const f of engine.facilities) {
        const dish = f.heldDish ?? f.magazine[0];
        if (dish) liveTaste = Math.max(liveTaste, dish.stats.taste);
      }
    }
    expect(liveTaste).toBe(28);

    const stove = engine.facilities.find((f) => f.facilityId === 'stove_baozi');
    const cuminFac = engine.facilities.find((f) => f.facilityId === 'proc_cumin');
    expect(stove && cuminFac).toBeTruthy();
    if (!stove || !cuminFac) return;
    const base = createBaseDishState({ stove, recipes: [], wokFrenzyActive: false, applyDoubleYolk: false });
    const after = evaluateCellStep({
      dish: base,
      facility: cuminFac,
      allFacilities: engine.facilities,
      specialTiles: engine.specialTiles,
      recipes: [],
      wokFrenzyActive: false,
    });
    expect(after.nextDish.stats.taste).toBe(28);
  });
});
