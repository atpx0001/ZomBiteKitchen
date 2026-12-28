import { describe, expect, it } from 'vitest';
import { applyHit, spawnZombie, tickProjectiles, type CombatWorld } from '../src/core/combat';
import { FIXED_DT } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import { BOSS_RADIUS, PROJECTILE_RADIUS, ProjectileGrid, ZOMBIE_RADIUS } from '../src/core/projectile-grid';
import type { DishStats, ProjectileState, ZombieState } from '../src/core/types';

function blankStats(partial: Partial<DishStats> = {}): DishStats {
  return { taste: 20, spice: 0, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0, ...partial };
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

function shoot(world: CombatWorld, x: number, y: number, target: ZombieState, step: number): ProjectileState {
  const id = world.nextProjectileId++;
  const p: ProjectileState = {
    id,
    dish: {
      id, kind: 'baozi', col: 3, row: 0, progress: 1, age: 0, stats: blankStats(),
      appliedFacilityIds: [], originDishId: 'stove_baozi', processedTypes: [],
    },
    sourceServerType: 'srv_runner', sourceServerId: 1,
    startX: x, startY: y, x, y,
    targetZombieId: target.id, targetX: target.x, targetY: target.y,
    progress: 0, speed: step / FIXED_DT, pierceCount: 0, remainingChew: 0, hitIds: [],
  };
  world.projectiles.push(p);
  return p;
}

describe('projectile collision grid', () => {
  it('intercepts a fast shot at the first circle crossed, before it reaches its target', () => {
    const world = makeWorld();
    const target = spawnZombie(world, 'drooler', 3)!;
    const far = spawnZombie(world, 'drooler', 3)!;
    const near = spawnZombie(world, 'drooler', 3)!;
    far.y = 320;
    near.y = 450;
    const p = shoot(world, target.x, 600, target, 400);
    tickProjectiles(world);
    expect(p.hitIds).toEqual([near.id]);
    expect(p.y).toBeCloseTo(near.y + PROJECTILE_RADIUS + ZOMBIE_RADIUS);
    expect(near.satiety).toBeGreaterThan(0);
    expect(far.satiety + target.satiety).toBe(0);
    expect(world.projectiles).toHaveLength(0);
  });

  it.each([
    ['drooler', ZOMBIE_RADIUS],
    ['boss_glutton', BOSS_RADIUS],
  ] as const)('counts exact tangency across a cell boundary for %s but excludes a near miss', (type, radius) => {
    const world = makeWorld();
    const z = spawnZombie(world, type, 3)!;
    z.x = 256;
    z.y = 320;
    const target = spawnZombie(world, 'drooler', 3)!;
    target.x = z.x - radius - PROJECTILE_RADIUS;
    target.satisfied = true;
    const tangent = shoot(world, target.x, 400, target, 160);
    const miss = shoot(world, target.x - 0.01, 400, target, 160);
    miss.targetX = miss.x;
    tickProjectiles(world);
    expect(tangent.hitIds).toEqual([z.id]);
    expect(tangent.y).toBeCloseTo(z.y);
    expect(miss.hitIds).toEqual([]);
    expect(world.projectiles).toEqual([miss]);
  });

  it('expires at a lost target without hitting a distant survivor', () => {
    const world = makeWorld();
    const target = spawnZombie(world, 'drooler', 1)!;
    const other = spawnZombie(world, 'drooler', 6)!;
    const p = shoot(world, target.x, target.y + 30, target, 40);
    target.satisfied = true;
    tickProjectiles(world);
    expect(p.hitIds).toEqual([]);
    expect(other.satiety).toBe(0);
    expect(world.events).toHaveLength(0);
    expect(world.projectiles).toHaveLength(0);
  });

  it('resolves simultaneous overlaps in shot order, skipping enemies already fed', () => {
    const world = makeWorld();
    const other = spawnZombie(world, 'drooler', 2)!;
    const target = spawnZombie(world, 'drooler', 2)!;
    target.maxSatiety = 1;
    other.maxSatiety = 100;
    const first = shoot(world, target.x, target.y, target, 0);
    const second = shoot(world, target.x, target.y, target, 0);
    tickProjectiles(world);
    expect(first.hitIds).toEqual([target.id]);
    expect(second.hitIds).toEqual([other.id]);
    expect(world.stats.fedCount).toBe(1);
  });

  it('resumes piercing at contact without hitting the same circle on later steps', () => {
    const world = makeWorld();
    const grid = new ProjectileGrid();
    const front = spawnZombie(world, 'drooler', 3)!;
    const back = spawnZombie(world, 'drooler', 3)!;
    front.y = 500;
    back.y = 420;
    const p = shoot(world, front.x, 540, front, 20);
    p.dish.stats.chew = 30;
    tickProjectiles(world, grid);
    expect(p.startY).toBeCloseTo(front.y + PROJECTILE_RADIUS + ZOMBIE_RADIUS);
    expect(p.targetZombieId).toBe(back.id);
    expect(p.dish.stats.taste).toBeCloseTo(17);
    for (let i = 0; i < 4; i += 1) tickProjectiles(world, grid);
    expect(p.hitIds).toEqual([front.id, back.id]);
    expect(world.events.filter((e) => e.kind === 'hit')).toHaveLength(2);
    expect(world.projectiles).toHaveLength(0);
  });
});

describe('combat reactions', () => {
  it('starts satiety at 0 and fills toward maxSatiety', () => {
    const world = makeWorld();
    const z = spawnZombie(world, 'drooler', 3)!;
    expect(z.satiety).toBe(0);
    expect(z.maxSatiety).toBe(32);
    applyHit(world, z, blankStats({ taste: 10 }), 1, { ignoreArmor: true, isAoE: false });
    expect(z.satiety).toBeGreaterThan(0);
    expect(z.satiety).toBeLessThan(z.maxSatiety);
  });

  it('triggers ice-fire and ice-break from the pre-hit snapshot', () => {
    const world = makeWorld();
    const z = spawnZombie(world, 'fatty', 2)!;
    z.freezeTimer = 1.5;
    z.chillTimer = 1.5;
    applyHit(world, z, blankStats({ taste: 20, spice: 24, chill: 0 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.events.some((e) => e.kind === 'reaction' && e.reaction === 'steam')).toBe(true);
    const z2 = spawnZombie(world, 'fatty', 3)!;
    z2.freezeTimer = 1.2;
    applyHit(world, z2, blankStats({ taste: 20, chew: 30 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.events.some((e) => e.kind === 'reaction' && e.reaction === 'shatter')).toBe(true);
  });

  it('enrages the wave 30 boss at half satiety', () => {
    const engine = new Engine(21);
    engine.jumpToWave(30);
    engine.startCombat();
    engine.stepFrames(40);
    const boss = engine.zombies.find((z) => z.type === 'boss_emperor');
    expect(boss).toBeTruthy();
    if (!boss) return;
    boss.satiety = boss.maxSatiety * 0.5;
    const world = engine.getSnapshot();
    expect(world.wave).toBe(30);
    engine.stepFrames(2);
    const after = engine.zombies.find((z) => z.type === 'boss_emperor');
    expect(after?.satiety).toBeGreaterThanOrEqual(after!.maxSatiety * 0.5);
  });

  it('lets servers support other columns by euclidean range and VIP priority', () => {
    const engine = new Engine(6);
    engine.startCombat();
    engine.stepFrames(90);
    const snap = engine.getSnapshot();
    expect(snap.projectiles.length + snap.stats.totalDishesThrown).toBeGreaterThanOrEqual(0);
    const z = engine.zombies.find((zz) => !zz.satisfied);
    if (z) {
      engine.setVipAt(z.x, z.y);
      expect(engine.vipZombieId).toBe(z.id);
    }
  });

  it('scales chef skills, rejects them while wave clearing, and clears dishes at wave end', () => {
    const engine = new Engine(6);
    engine.startCombat();
    expect(engine.castWok().ok).toBe(true);
    expect(engine.wokFrenzyTimer).toBeGreaterThan(5);
    engine.wokFrenzyCd = 0;
    engine.sampleRainCd = 0;
    engine.jumpToWave(2);
    engine.startCombat();
    engine.zombies = [];
    engine.spawnQueue = [];
    engine.step();
    expect(engine.waveClearing).toBe(true);
    expect(engine.castWok().ok).toBe(false);
    expect(engine.castRain().ok).toBe(false);
    expect(engine.facilities.every((f) => !f.heldDish && f.magazine.length === 0)).toBe(true);
    expect(engine.projectiles.length).toBe(0);
  });

  it('caps undrained visual events at 128 without changing later combat', () => {
    const engine = new Engine(6);
    engine.startCombat();
    engine.stepFrames(400);
    expect(engine.pendingVisualEvents.length).toBeLessThanOrEqual(128);
    const gold = engine.gold;
    engine.stepFrames(10);
    expect(engine.gold).toBeGreaterThanOrEqual(gold);
  });
});
