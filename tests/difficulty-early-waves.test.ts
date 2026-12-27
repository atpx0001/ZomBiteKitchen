import { describe, expect, it } from 'vitest';
import { Engine } from '../src/core/engine';

function clearWave(engine: Engine, maxFrames = 60 * 70): void {
  engine.startCombat({ prewarmSec: 2.2 });
  for (let i = 0; i < maxFrames && engine.phase === 'combat'; i += 1) engine.step();
}

describe('early wave feel after difficulty pass', () => {
  it('lets the default wave-1 line still finish, and wave 3 still be playable with the opening buys', () => {
    const engine = new Engine(20261226);
    clearWave(engine);
    expect(engine.phase).not.toBe('defeat');
    expect(engine.wave).toBe(2);
    expect(engine.signboardHp).toBeGreaterThan(0);

    const cumin = engine.shop.findIndex((s) => s.facilityId === 'proc_cumin');
    const flame = engine.shop.findIndex((s) => s.facilityId === 'proc_flame');
    if (cumin >= 0) engine.buySlotToCell(cumin, 3, 2);
    if (flame >= 0) engine.buySlotToCell(flame, 3, 1);
    clearWave(engine);
    expect(engine.phase).not.toBe('defeat');
    expect(engine.wave).toBeGreaterThanOrEqual(3);

    clearWave(engine);
    expect(engine.phase).not.toBe('defeat');
    expect(engine.signboardHp).toBeGreaterThan(0);
  });
});
