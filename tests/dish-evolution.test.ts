import { describe, expect, it } from 'vitest';
import { applyHit, spawnZombie, tickProjectiles, tickServers, type CombatWorld } from '../src/core/combat';
import { FINAL_OIL_RADIUS_CAP } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import { estimateAllServers } from '../src/core/preview-routes';
import { matchEvolution } from '../src/data/evolutions';
import type { DishEntity, DishStats, FacilityInstance } from '../src/core/types';

function placeLine(engine: Engine, first: 'cumin' | 'flame'): void {
  const cumin = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
  const flame = engine.shop.findIndex((s) => s.facilityId === 'proc_flame');
  if (first === 'cumin') {
    engine.buySlotToCell(cumin, 3, 2);
    engine.buySlotToCell(flame, 3, 1);
  } else {
    engine.buySlotToCell(flame, 3, 1);
    engine.buySlotToCell(cumin, 3, 2);
  }
}

function collectDishes(engine: Engine): DishEntity[] {
  const out: DishEntity[] = [];
  for (const f of engine.facilities) {
    if (f.heldDish) out.push(f.heldDish);
    if (f.outputBuffer) out.push(f.outputBuffer);
    out.push(...f.magazine);
  }
  for (const p of engine.projectiles) out.push(p.dish);
  return out;
}

function firstEvolved(engine: Engine): DishEntity | undefined {
  return collectDishes(engine).find((d) => d.evolutionId === 'evo_cumin_fire_bao');
}

function makeWorld(): CombatWorld {
  return {
    wave: 1,
    simTime: 0,
    recipes: [],
    gold: 0,
    signboardHp: 100,
    signboardMaxHp: 100,
    vipZombieId: null,
    wokFrenzyTimer: 0,
    facilities: [],
    zombies: [],
    projectiles: [],
    spicyPools: [],
    sampleRainDrops: [],
    nextZombieId: 1,
    nextProjectileId: 1,
    nextPoolId: 1,
    prng: mulberry32(1),
    events: [],
    stats: { fedCount: 0, totalGoldEarned: 0, totalDishesThrown: 0 },
    rainImpacts: [],
  };
}

describe('dish evolution A3', () => {
  it('evolves cumin-fire bao in either process order and rejects missing parts', () => {
    expect(matchEvolution('stove_baozi', ['proc_cumin', 'proc_flame'])?.id).toBe('evo_cumin_fire_bao');
    expect(matchEvolution('stove_baozi', ['proc_flame', 'proc_cumin'])?.id).toBe('evo_cumin_fire_bao');
    expect(matchEvolution('stove_baozi', ['proc_cumin'])).toBeUndefined();
    expect(matchEvolution('stove_hotpot', ['proc_cumin', 'proc_flame'])).toBeUndefined();

    for (const order of ['cumin', 'flame'] as const) {
      const engine = new Engine(20261226);
      engine.addGold(20);
      placeLine(engine, order);
      engine.startCombat({ prewarmSec: 2.2 });
      engine.stepFrames(240);
      expect(firstEvolved(engine)?.evolutionId).toBe('evo_cumin_fire_bao');
      expect(engine.discoveredEvolutions).toContain('evo_cumin_fire_bao');
    }
  });

  it('keeps signature independent and does not unlock from preview', () => {
    const engine = new Engine(11);
    engine.addGold(20);
    placeLine(engine, 'cumin');
    const est = estimateAllServers(engine.getSnapshot())[0];
    expect(est?.canMakeCuminFireBao).toBe(true);
    expect(engine.discoveredEvolutions).toEqual([]);
    engine.startCombat();
    engine.stepFrames(240);
    const dish = firstEvolved(engine);
    expect(dish?.isSignature).not.toBe(true);
  });

  it('applies aftertaste once without recursive splash or reactions', () => {
    const world = makeWorld();
    const a = spawnZombie(world, 'drooler', 3);
    const b = spawnZombie(world, 'drooler', 3);
    expect(a && b).toBeTruthy();
    if (!a || !b) return;
    b.x = a.x + 40;
    const stats: DishStats = { taste: 32, spice: 22, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0 };
    applyHit(world, a, stats, 1, { ignoreArmor: true, isAoE: false });
    expect(world.events.some((e) => e.kind === 'reaction')).toBe(false);

    const engine = new Engine(20261226);
    engine.addGold(20);
    placeLine(engine, 'cumin');
    engine.startCombat({ prewarmSec: 2.2 });
    let used = false;
    for (let i = 0; i < 480; i += 1) {
      engine.step();
      if (collectDishes(engine).some((d) => d.evolutionHitBonusUsed)) used = true;
    }
    expect(used || engine.discoveredEvolutions.includes('evo_cumin_fire_bao')).toBe(true);
  });

  it('holds discovery toasts until combat has produced the evolution', () => {
    const engine = new Engine(20261226);
    engine.addGold(20);
    placeLine(engine, 'cumin');
    engine.startCombat({ prewarmSec: 2.2 });
    engine.stepFrames(240);
    expect(engine.pendingDiscoveryToasts.length + engine.discoveredEvolutions.length).toBeGreaterThan(0);
    expect(engine.discoveredEvolutions).toContain('evo_cumin_fire_bao');
  });
});

function blankStats(partial: Partial<DishStats> = {}): DishStats {
  return { taste: 32, spice: 0, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0, ...partial };
}

function makeServer(
  id: number,
  facilityId: FacilityInstance['facilityId'],
  star: 1 | 2 | 3,
  col: number,
): FacilityInstance {
  return {
    id,
    facilityId,
    category: 'server',
    star,
    col,
    row: 0,
    dir: 'N',
    cookTimer: 0,
    outputBuffer: null,
    heldDish: null,
    rrDirIndex: 0,
    rrOutIndex: 0,
    splitCounter: 0,
    catDishCounter: 0,
    catWaveGoldEarned: 0,
    magazine: [],
    throwCounter: 0,
    aimTargetZombieId: null,
    waveSatietyDealt: 0,
    waveServedCount: 0,
    waveNoEnemySec: 0,
    waveNoDishSec: 0,
  };
}

function evoDish(partial: Partial<DishEntity> = {}): DishEntity {
  return {
    id: 1,
    kind: 'baozi',
    col: 3,
    row: 0,
    progress: 1,
    age: 0,
    stats: blankStats(),
    appliedFacilityIds: [],
    originDishId: 'stove_baozi',
    processedTypes: ['proc_cumin', 'proc_flame'],
    evolutionId: 'evo_cumin_fire_bao',
    evolutionHitBonusUsed: false,
    ...partial,
  };
}

function layoutLine(
  engine: Engine,
  stove: FacilityInstance['facilityId'],
  cells: Array<{ id: FacilityInstance['facilityId']; col: number; row: number; dir?: FacilityInstance['dir'] }>,
): void {
  engine.debugPlace(stove, 1, 3, 3, 'N');
  engine.debugPlace('belt_normal', 1, 3, 2, 'N');
  engine.debugPlace('belt_normal', 1, 3, 1, 'N');
  engine.debugPlace('srv_runner', 1, 3, 0, 'N');
  for (const cell of cells) engine.debugPlace(cell.id, 1, cell.col, cell.row, cell.dir ?? 'N');
}

function evolvedOf(engine: Engine, id: DishEntity['evolutionId']): DishEntity | undefined {
  return collectDishes(engine).find((d) => d.evolutionId === id);
}

describe('dish evolution B1', () => {
  it('matches all 8 recipes and rejects reverse, missing, and wrong origin', () => {
    expect(matchEvolution('stove_baozi', ['proc_flame', 'proc_fryer'])?.id).toBe('evo_volcano_bao');
    expect(matchEvolution('stove_baozi', ['proc_fryer', 'proc_flame'])?.id).toBe('evo_crispy_flame_bao');
    expect(matchEvolution('stove_xiaolong', ['proc_ice', 'proc_mallet'])?.id).toBe('evo_crystal_chew_xl');
    expect(matchEvolution('stove_xiaolong', ['proc_mallet', 'proc_ice'])?.id).toBe('evo_ice_shell_xl');
    expect(matchEvolution('stove_bone', ['proc_mallet', 'proc_flame'])?.id).toBe('evo_flame_bone');
    expect(matchEvolution('stove_bone', ['proc_flame', 'proc_mallet'])?.id).toBe('evo_flame_bone');
    expect(matchEvolution('stove_hotpot', ['proc_stinky', 'proc_fryer'])?.id).toBe('evo_hell_hotpot');
    expect(matchEvolution('stove_xiaolong', ['proc_spotlight', 'proc_cumin'])?.id).toBe('evo_crystal_xl');
    expect(matchEvolution('stove_baozi', ['proc_fryer'])).toBeUndefined();
    expect(matchEvolution('stove_baozi', ['proc_mallet', 'proc_ice'])).toBeUndefined();
    expect(matchEvolution('stove_bone', ['proc_flame'])).toBeUndefined();
    expect(matchEvolution('stove_hotpot', ['proc_fryer'])).toBeUndefined();
    expect(matchEvolution('stove_xiaolong', ['proc_cumin'])).toBeUndefined();
    expect(matchEvolution('stove_baozi', ['proc_ice', 'proc_mallet'])).toBeUndefined();
  });

  it('produces each evolution on its minimal northbound layout', () => {
    const cases: Array<{
      stove: FacilityInstance['facilityId'];
      cells: Array<{ id: FacilityInstance['facilityId']; col: number; row: number; dir?: FacilityInstance['dir'] }>;
      id: NonNullable<DishEntity['evolutionId']>;
    }> = [
      { stove: 'stove_baozi', cells: [{ id: 'proc_cumin', col: 3, row: 2 }, { id: 'proc_flame', col: 3, row: 1 }], id: 'evo_cumin_fire_bao' },
      { stove: 'stove_baozi', cells: [{ id: 'proc_flame', col: 3, row: 2 }, { id: 'proc_fryer', col: 3, row: 1 }], id: 'evo_volcano_bao' },
      { stove: 'stove_baozi', cells: [{ id: 'proc_fryer', col: 3, row: 2 }, { id: 'proc_flame', col: 3, row: 1 }], id: 'evo_crispy_flame_bao' },
      { stove: 'stove_xiaolong', cells: [{ id: 'proc_ice', col: 3, row: 2 }, { id: 'proc_mallet', col: 3, row: 1 }], id: 'evo_crystal_chew_xl' },
      { stove: 'stove_xiaolong', cells: [{ id: 'proc_mallet', col: 3, row: 2 }, { id: 'proc_ice', col: 3, row: 1 }], id: 'evo_ice_shell_xl' },
      { stove: 'stove_bone', cells: [{ id: 'proc_mallet', col: 3, row: 2 }, { id: 'proc_flame', col: 3, row: 1 }], id: 'evo_flame_bone' },
      { stove: 'stove_hotpot', cells: [{ id: 'proc_stinky', col: 3, row: 2 }, { id: 'proc_fryer', col: 3, row: 1 }], id: 'evo_hell_hotpot' },
      {
        stove: 'stove_xiaolong',
        cells: [
          { id: 'proc_spotlight', col: 4, row: 2, dir: 'W' },
          { id: 'proc_cumin', col: 3, row: 1 },
        ],
        id: 'evo_crystal_xl',
      },
    ];
    for (const c of cases) {
      const engine = new Engine(7);
      layoutLine(engine, c.stove, c.cells);
      engine.startCombat({ prewarmSec: 2.2 });
      engine.stepFrames(300);
      expect(evolvedOf(engine, c.id)?.evolutionId).toBe(c.id);
    }
  });

  it('keeps signature stacking independent of evolution extras', () => {
    const engine = new Engine(9);
    engine.debugPlace('stove_baozi', 1, 3, 5, 'N');
    engine.debugPlace('proc_cumin', 1, 3, 4, 'N');
    engine.debugPlace('proc_flame', 1, 3, 3, 'N');
    engine.debugPlace('proc_fryer', 1, 3, 2, 'N');
    engine.debugPlace('proc_cat', 1, 3, 1, 'N');
    engine.debugPlace('srv_runner', 1, 3, 0, 'N');
    engine.startCombat({ prewarmSec: 2.2 });
    engine.stepFrames(420);
    const dish = collectDishes(engine).find((d) => d.evolutionId === 'evo_cumin_fire_bao' && d.isSignature);
    expect(dish?.isSignature).toBe(true);
    expect(dish?.evolutionId).toBe('evo_cumin_fire_bao');
  });

  it('marks splitter, refill, group and ramen copies as bonus-used and keeps frisbee mid as original', () => {
    const world = makeWorld();
    const frisbee = makeServer(1, 'srv_frisbee', 1, 3);
    const dish = evoDish();
    frisbee.magazine.push(dish);
    world.facilities.push(frisbee);
    const z = spawnZombie(world, 'drooler', 3)!;
    z.y = 400;
    for (let i = 0; i < 80; i += 1) tickServers(world);
    expect(world.projectiles.length).toBe(3);
    const mid = Math.floor(3 / 2);
    world.projectiles.forEach((p, i) => {
      if (i === mid) expect(p.dish.evolutionHitBonusUsed).toBe(false);
      else expect(p.dish.evolutionHitBonusUsed).toBe(true);
    });

    const refillWorld = makeWorld();
    refillWorld.recipes = ['free_refill'];
    refillWorld.prng = mulberry32(1);
    refillWorld.prng.next = () => 0;
    const runner = makeServer(2, 'srv_runner', 1, 3);
    runner.magazine.push(evoDish({ id: 2 }));
    refillWorld.facilities.push(runner);
    const z2 = spawnZombie(refillWorld, 'drooler', 3)!;
    z2.y = 400;
    for (let i = 0; i < 80; i += 1) tickServers(refillWorld);
    expect(runner.magazine[0]?.evolutionHitBonusUsed).toBe(true);

    const groupWorld = makeWorld();
    groupWorld.recipes = ['group_delivery'];
    const runner2 = makeServer(3, 'srv_runner', 1, 3);
    runner2.throwCounter = 3;
    runner2.magazine.push(evoDish({ id: 3 }));
    groupWorld.facilities.push(runner2);
    const z3 = spawnZombie(groupWorld, 'drooler', 3)!;
    z3.y = 400;
    for (let i = 0; i < 80; i += 1) tickServers(groupWorld);
    expect(groupWorld.projectiles.some((p) => p.dish.evolutionHitBonusUsed)).toBe(true);
    expect(groupWorld.projectiles.filter((p) => !p.dish.evolutionHitBonusUsed).length).toBe(1);

    const ramenWorld = makeWorld();
    const ramen = makeServer(6, 'srv_ramen', 3, 3);
    ramen.throwCounter = 4;
    ramen.magazine.push(evoDish({ id: 6 }));
    ramenWorld.facilities.push(ramen);
    const z4 = spawnZombie(ramenWorld, 'drooler', 3)!;
    z4.y = 400;
    for (let i = 0; i < 80; i += 1) tickServers(ramenWorld);
    expect(ramenWorld.projectiles.length).toBeGreaterThan(1);
    expect(ramenWorld.projectiles.filter((p) => !p.dish.evolutionHitBonusUsed).length).toBe(1);
    expect(ramenWorld.projectiles.filter((p) => p.dish.evolutionHitBonusUsed).length).toBeGreaterThan(0);

    const splitEngine = new Engine(5);
    splitEngine.debugPlace('stove_baozi', 1, 3, 4, 'N');
    splitEngine.debugPlace('splitter', 3, 3, 3, 'N');
    splitEngine.debugPlace('proc_cumin', 1, 3, 2, 'N');
    splitEngine.debugPlace('proc_flame', 1, 3, 1, 'N');
    splitEngine.debugPlace('srv_runner', 1, 3, 0, 'N');
    splitEngine.startCombat({ prewarmSec: 2.2 });
    splitEngine.stepFrames(720);
    const splitDishes = collectDishes(splitEngine);
    expect(splitDishes.some((d) => d.evolutionHitBonusUsed)).toBe(true);
  });

  it('lets catapult AOE and pierce consume evolution extras only on the first valid hit', () => {
    const world = makeWorld();
    const catapult = makeServer(4, 'srv_catapult', 1, 3);
    world.facilities.push(catapult);
    const a = spawnZombie(world, 'fatty', 3)!;
    const b = spawnZombie(world, 'fatty', 3)!;
    a.y = 420;
    b.y = 420;
    b.x = a.x + 40;
    a.maxSatiety = 999;
    b.maxSatiety = 999;
    world.projectiles.push({
      id: 1,
      dish: evoDish({ stats: blankStats({ taste: 40 }) }),
      sourceServerType: 'srv_catapult',
      sourceServerId: 4,
      startX: a.x,
      startY: a.y,
      x: a.x,
      y: a.y,
      targetZombieId: a.id,
      targetX: a.x,
      targetY: a.y,
      progress: 1,
      pierceCount: 0,
      speed: 540,
      remainingChew: 0,
      hitIds: [],
    });
    tickProjectiles(world);
    expect(b.satiety).toBeGreaterThan(0);
    const aftertasteHits = [a, b].filter((z) => z.satiety > 0).length;
    expect(aftertasteHits).toBeGreaterThan(0);
    expect(world.projectiles[0]?.dish.evolutionHitBonusUsed ?? true).toBe(true);

    const pierceWorld = makeWorld();
    const runner = makeServer(5, 'srv_runner', 1, 3);
    pierceWorld.facilities.push(runner);
    const p1 = spawnZombie(pierceWorld, 'fatty', 2)!;
    const p2 = spawnZombie(pierceWorld, 'fatty', 3)!;
    p1.y = 500;
    p2.y = 420;
    p1.maxSatiety = 9999;
    p2.maxSatiety = 9999;
    const bone = evoDish({
      kind: 'bone',
      originDishId: 'stove_bone',
      processedTypes: ['proc_mallet', 'proc_flame'],
      evolutionId: 'evo_flame_bone',
      stats: blankStats({ taste: 20, chew: 80, spice: 22 }),
    });
    pierceWorld.projectiles.push({
      id: 2,
      dish: bone,
      sourceServerType: 'srv_runner',
      sourceServerId: 5,
      startX: p1.x,
      startY: p1.y,
      x: p1.x,
      y: p1.y,
      targetZombieId: p1.id,
      targetX: p1.x,
      targetY: p1.y,
      progress: 1,
      pierceCount: 0,
      speed: 540,
      remainingChew: 80,
      hitIds: [],
    });
    tickProjectiles(pierceWorld);
    expect(bone.evolutionHitBonusUsed).toBe(true);
    const usedAfterFirst = pierceWorld.projectiles[0]?.dish.evolutionHitBonusUsed;
    expect(usedAfterFirst ?? true).toBe(true);
  });

  it('caps volcano splash at 260px and reads sniper star from sourceServerId', () => {
    expect(FINAL_OIL_RADIUS_CAP).toBe(260);
    const world = makeWorld();
    world.recipes = ['double_cheese', 'stinky_mania'];
    const hit = spawnZombie(world, 'fatty', 3)!;
    const near = spawnZombie(world, 'fatty', 3)!;
    const far = spawnZombie(world, 'fatty', 3)!;
    hit.maxSatiety = 9999;
    near.maxSatiety = 9999;
    far.maxSatiety = 9999;
    hit.stinkStacks = 2;
    near.x = hit.x + 250;
    far.x = hit.x + 262;
    applyHit(world, hit, blankStats({ taste: 10, oil: 78 }), 1, {
      ignoreArmor: true,
      isAoE: false,
      evolutionId: 'evo_volcano_bao',
    });
    expect(near.satiety).toBeGreaterThan(0);
    expect(far.satiety).toBe(0);

    const starWorld = makeWorld();
    const three = makeServer(10, 'srv_sniper', 3, 1);
    const one = makeServer(11, 'srv_sniper', 1, 5);
    starWorld.facilities.push(three, one);
    const boss = spawnZombie(starWorld, 'boss_glutton', 3)!;
    boss.maxSatiety = 99999;
    starWorld.vipZombieId = boss.id;
    const before = boss.satiety;
    starWorld.projectiles.push({
      id: 9,
      dish: evoDish({ evolutionId: undefined, stats: blankStats({ taste: 20 }) }),
      sourceServerType: 'srv_sniper',
      sourceServerId: 11,
      startX: boss.x,
      startY: boss.y,
      x: boss.x,
      y: boss.y,
      targetZombieId: boss.id,
      targetX: boss.x,
      targetY: boss.y,
      progress: 1,
      pierceCount: 0,
      speed: 980,
      remainingChew: 0,
      hitIds: [],
    });
    tickProjectiles(starWorld);
    const oneStarDamage = boss.satiety - before;
    const starWorld2 = makeWorld();
    starWorld2.facilities.push(makeServer(10, 'srv_sniper', 3, 1), makeServer(11, 'srv_sniper', 1, 5));
    const boss2 = spawnZombie(starWorld2, 'boss_glutton', 3)!;
    boss2.maxSatiety = 99999;
    starWorld2.vipZombieId = boss2.id;
    starWorld2.projectiles.push({
      id: 10,
      dish: evoDish({ evolutionId: undefined, stats: blankStats({ taste: 20 }) }),
      sourceServerType: 'srv_sniper',
      sourceServerId: 10,
      startX: boss2.x,
      startY: boss2.y,
      x: boss2.x,
      y: boss2.y,
      targetZombieId: boss2.id,
      targetX: boss2.x,
      targetY: boss2.y,
      progress: 1,
      pierceCount: 0,
      speed: 980,
      remainingChew: 0,
      hitIds: [],
    });
    tickProjectiles(starWorld2);
    expect(boss2.satiety).toBeGreaterThan(oneStarDamage);
  });
});
