import { describe, expect, it } from 'vitest';
import { VIEW_H, VIEW_W } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';

interface TransformState {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

function createHighDprContext(width: number, height: number): {
  ctx: CanvasRenderingContext2D;
  transforms: TransformState[];
  identityResets: number;
} {
  const canvas = { width, height };
  const transforms: TransformState[] = [];
  let identityResets = 0;
  let current: TransformState = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const stack: TransformState[] = [];

  const ctx = {
    canvas,
    fillStyle: '#000',
    strokeStyle: '#000',
    font: '10px sans-serif',
    textAlign: 'left',
    lineWidth: 1,
    globalAlpha: 1,
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
      current = { a, b, c, d, e, f };
      transforms.push({ ...current });
      if (a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0) identityResets += 1;
    },
    getTransform() {
      return { ...current };
    },
    save() {
      stack.push({ ...current });
    },
    restore() {
      const prev = stack.pop();
      if (prev) current = prev;
    },
    translate(x: number, y: number) {
      current = {
        ...current,
        e: current.e + current.a * x + current.c * y,
        f: current.f + current.b * x + current.d * y,
      };
    },
    rotate() {},
    scale() {},
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    setLineDash() {},
    drawImage() {},
    roundRect() {},
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    transforms,
    get identityResets() {
      return identityResets;
    },
  };
}

describe('renderer DPR scale', () => {
  it('keeps the physical/logical scale matrix under high DPR and does not reset to 1x', () => {
    const dpr = 1.5;
    const backingW = Math.floor(VIEW_W * dpr);
    const backingH = Math.floor(VIEW_H * dpr);
    const mock = createHighDprContext(backingW, backingH);
    const renderer = new Renderer(mock.ctx, new AssetManager(), new Camera(), new CombatVfxDirector());
    const snap = new Engine(1).getSnapshot();

    renderer.draw(snap, 0);

    const expectedA = backingW / VIEW_W;
    const expectedD = backingH / VIEW_H;
    expect(expectedA).toBeGreaterThan(1);
    expect(expectedD).toBeGreaterThan(1);
    expect(mock.transforms.length).toBeGreaterThan(0);
    expect(mock.transforms[0]).toEqual({ a: expectedA, b: 0, c: 0, d: expectedD, e: 0, f: 0 });
    expect(mock.identityResets).toBe(0);
    const after = mock.ctx.getTransform();
    expect(after.a).toBeCloseTo(expectedA);
    expect(after.d).toBeCloseTo(expectedD);
    expect(after.a).not.toBe(1);
    expect(after.d).not.toBe(1);
  });
});
