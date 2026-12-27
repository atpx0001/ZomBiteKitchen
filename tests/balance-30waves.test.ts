import { describe, expect, it } from 'vitest';
import { bonusGold, scaleWave } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { WAVE_SPAWNS } from '../src/data/waves';

function runUntilWaveEnds(engine: Engine, maxFrames: number): void {
  for (let i = 0; i < maxFrames; i += 1) {
    if (engine.phase !== 'combat') return;
    engine.step();
  }
}

function autoBuild(engine: Engine): void {
  engine.addGold(80);
  if (!engine.facilities.some((f) => f.category === 'server' && f.col === 3 && f.row === 0)) {
    engine.debugPlace('srv_runner', 1, 3, 0, 'N');
  }
  if (!engine.facilities.some((f) => f.col === 3 && f.row === 3 && f.category === 'stove')) {
    engine.debugPlace('stove_baozi', 1, 3, 3, 'N');
  }
  engine.debugPlace('belt_normal', 1, 3, 2, 'N');
  engine.debugPlace('belt_normal', 1, 3, 1, 'N');
  if (engine.wave % 5 === 0 && engine.phase === 'recipe_draft' && engine.recipeDraftChoices[0]) {
    engine.pickRecipe(engine.recipeDraftChoices[0]);
  }
}

describe('30-wave balance', () => {
  it('locks scale and bonus formulas and a 30-wave spawn table', () => {
    expect(scaleWave(1)).toBe(1);
    expect(scaleWave(2)).toBeCloseTo(1.2 + 0.018);
    expect(bonusGold(1)).toBe(13);
    expect(bonusGold(30)).toBe(42);
    expect(WAVE_SPAWNS).toHaveLength(30);
    expect(WAVE_SPAWNS[0]!.length).toBe(6);
    expect(WAVE_SPAWNS[9]!.some((s) => s.type === 'boss_glutton')).toBe(true);
    expect(WAVE_SPAWNS[19]!.some((s) => s.type === 'boss_woktank')).toBe(true);
    expect(WAVE_SPAWNS[29]!.some((s) => s.type === 'boss_emperor')).toBe(true);
  });

  it('lets the wave 1 default layout clear without extra purchases', () => {
    const engine = new Engine(42);
    expect(engine.facilities.some((f) => f.facilityId === 'stove_baozi' && f.col === 3 && f.row === 3)).toBe(true);
    expect(engine.facilities.some((f) => f.facilityId === 'srv_runner' && f.col === 3 && f.row === 0)).toBe(true);
    engine.startCombat();
    runUntilWaveEnds(engine, 60 * 50);
    expect(engine.phase === 'defeat').toBe(false);
    expect(engine.wave).toBeGreaterThanOrEqual(2);
    expect(engine.stats.fedCount).toBeGreaterThanOrEqual(6);
  });

  it('runs a 30-wave headless simulation without crashing', () => {
    const engine = new Engine(99);
    engine.addGold(200);
    engine.setHp(400);
    engine.signboardMaxHp = 400;
    for (let wave = 1; wave <= 30; wave += 1) {
      if (engine.phase === 'recipe_draft' && engine.recipeDraftChoices[0]) {
        engine.pickRecipe(engine.recipeDraftChoices[0]);
      }
      if (engine.phase === 'defeat' || engine.phase === 'victory') break;
      if (engine.phase === 'build') {
        autoBuild(engine);
        engine.setHp(Math.max(engine.signboardHp, 200));
        engine.startCombat();
      }
      engine.castWok();
      runUntilWaveEnds(engine, 60 * 80);
      if (engine.phase === 'combat') {
        engine.zombies = [];
        engine.spawnQueue = [];
        engine.step();
        engine.stepFrames(80);
      }
      if (engine.phase === 'recipe_draft' && engine.recipeDraftChoices[0]) {
        engine.pickRecipe(engine.recipeDraftChoices[0]);
      }
    }
    expect(['victory', 'defeat', 'build', 'recipe_draft']).toContain(engine.phase);
    expect(engine.wave).toBeGreaterThan(1);
  });
});
