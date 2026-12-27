import { describe, expect, it } from 'vitest';
import {
  armorBonus,
  bonusGold,
  scaleBite,
  scaleBossSatiety,
  scaleWave,
  scaleZombieSpeed,
} from '../src/core/constants';
import { spawnZombie, type CombatWorld } from '../src/core/combat';
import { mulberry32 } from '../src/core/prng';
import { WAVE_SPAWNS } from '../src/data/waves';
import { ZOMBIES } from '../src/data/zombies';

function makeWorld(wave: number): CombatWorld {
  return {
    wave,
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

describe('difficulty curve', () => {
  it('keeps wave 1 opening numbers and raises mid/late pressure', () => {
    expect(scaleWave(1)).toBe(1);
    expect(Math.round(ZOMBIES.drooler.baseSatiety * scaleWave(1))).toBe(32);
    expect(armorBonus(1)).toBe(0);
    expect(scaleZombieSpeed(46, 1)).toBe(46);
    expect(scaleBite(4, 1)).toBe(4);
    expect(scaleBossSatiety(950, 10)).toBe(950);
    expect(WAVE_SPAWNS[0]).toHaveLength(6);

    expect(scaleWave(10)).toBeGreaterThan(1 + 0.16 * 9 + 0.012 * 81);
    expect(scaleWave(30)).toBeGreaterThan(1 + 0.16 * 29 + 0.012 * 29 * 29);
    expect(armorBonus(30)).toBeGreaterThan(Math.floor(30 * 0.6));
    expect(scaleZombieSpeed(46, 30)).toBeGreaterThan(46);
    expect(scaleBite(4, 30)).toBeGreaterThan(4);
    expect(scaleBossSatiety(11500, 30)).toBeGreaterThan(11500);
    expect(bonusGold(30)).toBeLessThan(74);
    expect(WAVE_SPAWNS[8]!.length).toBeGreaterThan(21);
    expect(WAVE_SPAWNS[28]!.length).toBeGreaterThan(42);
  });

  it('spawns tougher late-wave droolers without changing the wave 1 dummy', () => {
    const early = spawnZombie(makeWorld(1), 'drooler', 3)!;
    expect(early.maxSatiety).toBe(32);
    expect(early.armor).toBe(0);
    expect(early.speed).toBe(46);
    expect(early.biteDamage).toBe(4);

    const late = spawnZombie(makeWorld(30), 'drooler', 3)!;
    expect(late.maxSatiety).toBe(Math.round(32 * scaleWave(30)));
    expect(late.armor).toBe(armorBonus(30));
    expect(late.speed).toBeCloseTo(scaleZombieSpeed(46, 30));
    expect(late.biteDamage).toBe(scaleBite(4, 30));
  });
});
