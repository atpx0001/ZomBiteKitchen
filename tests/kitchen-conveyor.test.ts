import { describe, expect, it } from 'vitest';
import { cellCenter, dirDelta, opposite, TILE } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { drawConveyor, trackPosition } from '../src/render/conveyor';

describe('kitchen conveyor geometry', () => {
  for (const dir of ['N', 'E', 'S', 'W'] as const) {
    it(`anchors the ${dir} seasoning station outlet inside its own tile`, () => {
      const station = new Engine(1).debugPlace('proc_cumin', 1, 3, 1, dir);
      const c = cellCenter(station.col, station.row);
      const { dc, dr } = dirDelta(dir);
      let x = 0;
      let y = 0;
      const points: number[] = [];
      const noop = () => {};
      const ctx: Partial<CanvasRenderingContext2D> = {
        translate(tx: number, ty: number) { x = tx; y = ty; },
        beginPath() { points.length = 0; },
        lineTo(_px: number, py: number) { points.push(py); },
        save: noop, restore: noop, moveTo: noop,
        closePath: noop, rotate: noop, stroke: noop, fill: noop, setLineDash: noop,
      };
      drawConveyor(ctx as CanvasRenderingContext2D, station, [opposite(dir)], 0);

      const along = (x - c.x) * dc + (y - c.y) * dr;
      expect((x - c.x) * dr - (y - c.y) * dc).toBe(0);
      expect(along).toBeGreaterThan(20);
      const tipY = Math.min(...points);
      expect(tipY).toBeLessThan(0);
      expect(along - tipY + ctx.lineWidth! / 2).toBeLessThan(TILE / 2);
    });
  }

  it('joins stove, elbow, straight belt and counter without jumps or cutting the corner', () => {
    const start = trackPosition(2, 2, null, 'E', 0);
    expect(start).toEqual(cellCenter(2, 2));
    expect(trackPosition(2, 2, null, 'E', 1)).toEqual(trackPosition(3, 2, 'W', 'N', 0));
    const c = cellCenter(3, 2);
    expect(trackPosition(3, 2, 'W', 'N', 0.5)).toEqual({ x: c.x - TILE / 8, y: c.y - TILE / 8 });
    expect(trackPosition(3, 2, 'W', 'N', 1)).toEqual(trackPosition(3, 1, 'S', 'N', 0));
    expect(trackPosition(3, 1, 'S', 'N', 1).y).toBe(cellCenter(3, 0).y + TILE / 2);
  });
});
