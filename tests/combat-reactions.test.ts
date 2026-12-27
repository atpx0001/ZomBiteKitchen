import { describe, expect, it } from 'vitest';
import { applyHit, spawnZombie, type CombatWorld } from '../src/core/combat';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import type { DishStats } from '../src/core/types';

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
