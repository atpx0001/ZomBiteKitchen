import { describe, expect, it } from 'vitest';
import { colCenterX, SPAWN_Y } from '../src/core/constants';
import { GATE_Y, placeOnStreet, projectStreet, unprojectStreet } from '../src/render/street';
import { gateBarAlpha } from '../src/render/street-gate';
import { BOSS_BAR_LIFT, NORMAL_BAR_LIFT } from '../src/render/zombie-overlay';

describe('street gate depth', () => {
  it('clips in painting coordinates only while the feet are behind the stone bases', () => {
    const gate = {} as Path2D;
    const calls: string[] = [];
    const ctx = {
      clip(path: Path2D, rule: CanvasFillRule) {
        expect(path).toBe(gate);
        calls.push(rule);
      },
      translate() { calls.push('translate'); },
      scale() { calls.push('scale'); },
    } as unknown as CanvasRenderingContext2D;
    const x = colCenterX(6);
    const behind = unprojectStreet(x, GATE_Y - 1).y;
    const inFront = unprojectStreet(x, GATE_Y + 1).y;
    // Both world Y values are below 260. Only projected depth separates them.
    placeOnStreet(ctx, x, behind, gate);
    expect(calls).toEqual(['evenodd', 'translate', 'scale', 'translate']);
    calls.length = 0;
    placeOnStreet(ctx, x, inFront, gate);
    expect(calls).not.toContain('evenodd');
    placeOnStreet(ctx, x, SPAWN_Y); // fallback art has no painted gate
    expect(calls).not.toContain('evenodd');
  });

  it('reveals complete overhead bars as each lane clears the lanterns', () => {
    for (const col of [0, 1, 2, 3, 4, 5, 6]) {
      const x = colCenterX(col);
      const atDepth = (y: number) => projectStreet(x, unprojectStreet(x, y).y);
      expect(gateBarAlpha(projectStreet(x, SPAWN_Y), NORMAL_BAR_LIFT)).toBe(0);
      const fading = gateBarAlpha(atDepth(255), NORMAL_BAR_LIFT);
      if (col === 0 || col === 6) expect(fading).toBe(0);
      else expect(fading).toBeGreaterThan(0);
      expect(gateBarAlpha(atDepth(255), BOSS_BAR_LIFT)).toBe(0);
      expect(gateBarAlpha(atDepth(270), NORMAL_BAR_LIFT)).toBe(1);
      expect(gateBarAlpha(atDepth(270), BOSS_BAR_LIFT)).toBe(1);
    }
  });
});
