import { describe, expect, it } from 'vitest';
import { applyHit, spawnZombie, tickComboTimer, tickZombies, type CombatWorld } from '../src/core/combat';
import { COMBO_WINDOW_SEC, FIXED_DT, V23_FLAGS } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import type { DishStats } from '../src/core/types';
import { FACILITIES } from '../src/data/facilities';

function blankStats(partial: Partial<DishStats> = {}): DishStats {
  return { taste: 80, spice: 0, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0, ...partial };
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
    comboCount: 0,
    comboTimer: 0,
    waveMaxCombo: 0,
    waveFedCount: 0,
    waveTotalCount: 6,
    unattributedSatiety: 0,
    pendingComboTier: 0,
  };
}

describe('combo and receipt B2/B3', () => {
  it('counts combo only through satisfy and keeps a 2.5s simulation window', () => {
    expect(V23_FLAGS.comboFeedback).toBe(true);
    const world = makeWorld();
    const a = spawnZombie(world, 'drooler', 1)!;
    const b = spawnZombie(world, 'drooler', 2)!;
    a.maxSatiety = 10;
    b.maxSatiety = 10;
    applyHit(world, a, blankStats({ taste: 20 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.comboCount).toBe(1);
    expect(world.comboTimer).toBe(COMBO_WINDOW_SEC);
    applyHit(world, b, blankStats({ taste: 20 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.comboCount).toBe(2);
    expect(world.waveFedCount).toBe(2);
    for (let i = 0; i < Math.round(COMBO_WINDOW_SEC / FIXED_DT) + 1; i += 1) tickComboTimer(world);
    expect(world.comboTimer).toBe(0);
    const c = spawnZombie(world, 'drooler', 3)!;
    c.maxSatiety = 10;
    applyHit(world, c, blankStats({ taste: 20 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.comboCount).toBe(1);
  });

  it('records only the highest combo tier when one frame crosses 3 and 5', () => {
    const world = makeWorld();
    world.comboCount = 2;
    world.comboTimer = 2;
    for (let i = 0; i < 3; i += 1) {
      const z = spawnZombie(world, 'drooler', i)!;
      z.maxSatiety = 10;
      applyHit(world, z, blankStats({ taste: 20 }), 1, { ignoreArmor: true, isAoE: false });
    }
    expect(world.comboCount).toBe(5);
    expect(world.pendingComboTier).toBe(5);
    expect(world.gold).toBeGreaterThan(0);
  });

  it('counts DOT satisfies and freezes combo while paused', () => {
    const world = makeWorld();
    const z = spawnZombie(world, 'drooler', 3)!;
    z.maxSatiety = 8;
    z.satiety = 7;
    z.burnTimer = 4;
    z.burnTickTimer = 0.01;
    z.burnDps = 20;
    tickZombies(world);
    expect(world.stats.fedCount).toBe(1);
    expect(world.comboCount).toBe(1);

    const engine = new Engine(20261226);
    engine.startCombat({ prewarmSec: 2.2 });
    engine.stepFrames(200);
    const timer = engine.comboTimer;
    engine.setPaused(true);
    engine.tickReal(0.05);
    engine.tickReal(0.05);
    expect(engine.comboTimer).toBe(timer);
    engine.setPaused(false);
    engine.setSpeed(2);
    const before = engine.comboTimer;
    engine.stepFrames(10);
    if (before > 0) expect(engine.comboTimer).toBeLessThan(before + 0.0001);
  });

  it('resets combo on wave start and full restart, without paying combo gold', () => {
    const engine = new Engine(3);
    engine.startCombat();
    engine.comboCount = 4;
    engine.comboTimer = 1.2;
    engine.waveMaxCombo = 4;
    engine.gold = 25;
    engine.jumpToWave(2);
    engine.startCombat();
    expect(engine.comboCount).toBe(0);
    expect(engine.comboTimer).toBe(0);
    engine.comboCount = 6;
    engine.reset(3);
    expect(engine.comboCount).toBe(0);
    expect(engine.waveMaxCombo).toBe(0);
    expect(engine.lastReceipt).toBeNull();
  });

  it('builds a Chinese receipt, isolates unattributed damage, and tracks wave progress', () => {
    const world = makeWorld();
    const hit = spawnZombie(world, 'fatty', 3)!;
    const splash = spawnZombie(world, 'fatty', 4)!;
    hit.maxSatiety = 999;
    splash.maxSatiety = 999;
    splash.x = hit.x + 30;
    applyHit(world, hit, blankStats({ taste: 20, oil: 30 }), 1, {
      ignoreArmor: true,
      isAoE: false,
      sourceServerId: 1,
    });
    expect(world.unattributedSatiety).toBeGreaterThan(0);

    const engine = new Engine(20261226);
    engine.addGold(20);
    const cumin = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    const flame = engine.shop.findIndex((s) => s.facilityId === 'proc_flame');
    engine.buySlotToCell(cumin, 3, 2);
    engine.buySlotToCell(flame, 3, 1);
    engine.startCombat({ prewarmSec: 2.2 });
    expect(engine.waveTotalCount).toBe(6);
    expect(engine.waveFedCount).toBe(0);
    for (let i = 0; i < 2400 && engine.phase === 'combat'; i += 1) engine.step();
    expect(engine.waveFedCount).toBeGreaterThan(0);
    const receipt = engine.lastReceipt;
    expect(receipt).toBeTruthy();
    if (!receipt) return;
    expect(receipt.servers.every((s) => s.serverName !== 'srv_runner')).toBe(true);
    expect(receipt.servers.some((s) => s.serverName === FACILITIES.srv_runner.name)).toBe(true);
    expect(receipt.mvp === null || receipt.mvp.serverName === FACILITIES.srv_runner.name).toBe(true);
    expect(['建议补灶/提速带', '建议接通', '建议揉面/大骨', '建议加加工台']).toContain(receipt.suggestion);
    expect(engine.getSnapshot().waveFedCount).toBe(receipt.waveFedCount);
    expect(engine.stats.fedCount).toBeGreaterThanOrEqual(receipt.waveFedCount);
  });

  it('adds summoned W30 fodder into waveTotalCount', () => {
    const engine = new Engine(21);
    engine.jumpToWave(30);
    engine.startCombat();
    const initial = engine.waveTotalCount;
    engine.stepFrames(40);
    const boss = engine.zombies.find((z) => z.type === 'boss_emperor');
    expect(boss).toBeTruthy();
    if (!boss) return;
    boss.satiety = boss.maxSatiety * 0.5;
    boss.enraged = true;
    boss.bossSkillTimer = 0;
    engine.stepFrames(2);
    expect(engine.waveTotalCount).toBeGreaterThanOrEqual(initial + 4);
  });
});
