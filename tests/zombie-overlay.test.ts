import { describe, expect, it } from 'vitest';
import { VIEW_H, VIEW_W } from '../src/core/constants';
import { Engine } from '../src/core/engine';
import type { ZombieState } from '../src/core/types';
import { AssetManager } from '../src/render/assets';
import { Camera } from '../src/render/camera';
import { Renderer } from '../src/render/renderer';
import { CombatVfxDirector } from '../src/render/vfx-director';
import {
  BOSS_OPAQUE_HEAD_Y,
  NORMAL_OPAQUE_HEAD_Y,
  zombieBarBottom,
  zombieBarY,
  zombieDisplayRatio,
  zombieOpaqueHeadY,
  zombieShadowY,
} from '../src/render/zombie-overlay';

interface RoundRectCall {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface EllipseCall {
  x: number;
  y: number;
  rx: number;
  ry: number;
}

function createRecordingContext(): {
  ctx: CanvasRenderingContext2D;
  roundRects: RoundRectCall[];
  ellipses: EllipseCall[];
} {
  const canvas = { width: VIEW_W, height: VIEW_H };
  const roundRects: RoundRectCall[] = [];
  const ellipses: EllipseCall[] = [];
  const stack: unknown[] = [];
  const ctx = {
    canvas,
    fillStyle: '#000',
    strokeStyle: '#000',
    font: '10px sans-serif',
    textAlign: 'left',
    lineWidth: 1,
    globalAlpha: 1,
    setTransform() {},
    getTransform() {
      return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    },
    save() {
      stack.push(1);
    },
    restore() {
      stack.pop();
    },
    translate() {},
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
    ellipse(x: number, y: number, rx: number, ry: number) {
      ellipses.push({ x, y, rx, ry });
    },
    fill() {},
    stroke() {},
    setLineDash() {},
    drawImage() {},
    roundRect(x: number, y: number, w: number, h: number) {
      roundRects.push({ x, y, w, h });
    },
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    roundRects,
    ellipses,
  };
}

function spawnCombatZombie(wave = 1): { engine: Engine; zombie: ZombieState } {
  const engine = new Engine(1);
  if (wave !== 1) engine.jumpToWave(wave);
  engine.startCombat();
  engine.stepFrames(40);
  const zombie = engine.zombies.find((z) => !z.satisfied);
  if (!zombie) throw new Error('expected a spawned zombie');
  return { engine, zombie };
}

describe('zombie overhead overlay', () => {
  it('shows a full remaining bar at spawn and shrinks as satiety rises', () => {
    expect(zombieDisplayRatio(0, 32)).toBe(1);
    expect(zombieDisplayRatio(16, 32)).toBe(0.5);
    expect(zombieDisplayRatio(32, 32)).toBe(0);
  });

  it('lifts normal and boss bars above the opaque head by about 4-6px', () => {
    const { zombie } = spawnCombatZombie(1);
    zombie.y = 220;
    const time = 0;
    const gap = zombieOpaqueHeadY(zombie, time) - zombieBarBottom(zombie, time);
    expect(zombieBarY(zombie, time)).toBeLessThan(zombie.y - 48);
    expect(gap).toBeGreaterThanOrEqual(4);
    expect(gap).toBeLessThanOrEqual(6);
    expect(NORMAL_OPAQUE_HEAD_Y).toBeCloseTo(-58.78);

    const bossSpawn = spawnCombatZombie(10);
    const boss = bossSpawn.zombie;
    expect(boss.isBoss).toBe(true);
    boss.y = 260;
    const bossGap = zombieOpaqueHeadY(boss, time) - zombieBarBottom(boss, time);
    expect(zombieBarY(boss, time)).toBeLessThan(boss.y - 76);
    expect(bossGap).toBeGreaterThanOrEqual(4);
    expect(bossGap).toBeLessThanOrEqual(6);
    expect(BOSS_OPAQUE_HEAD_Y).toBeCloseTo(-102.08);
  });

  it('places the contact shadow on the feet and follows lift and bob', () => {
    const { zombie } = spawnCombatZombie(1);
    zombie.y = 220;
    const time = 0.2;
    const shadowY = zombieShadowY(zombie, time);
    expect(shadowY).toBeGreaterThan(zombie.y - 2);
    expect(shadowY).toBeLessThan(zombie.y + 3);

    zombie.y = 730;
    const lifted = zombieShadowY(zombie, time);
    expect(lifted).toBeCloseTo(730 - 10 + zombieShadowY({ ...zombie, y: 730 }, time) - (730 - 10), 5);
    expect(lifted).toBeLessThan(730);
    expect(Math.abs(lifted - (730 - 10 + 1))).toBeLessThan(5);
  });

  it('keeps the fixed boss HUD and reveals the overhead bar and armor only after entry', () => {
    const { engine, zombie } = spawnCombatZombie(10);
    const camera = new Camera();
    camera.syncPhase('combat', false);
    const mock = createRecordingContext();
    const renderer = new Renderer(mock.ctx, new AssetManager(), camera, new CombatVfxDirector());
    for (const [y, debug, visible] of [[200, false, false], [240, false, true], [240, true, false], [280, true, true]] as const) {
      zombie.y = y;
      renderer.uiState.showDebug = debug;
      mock.roundRects.length = 0;
      renderer.draw(engine.getSnapshot(), engine.simTime);
      expect(mock.roundRects.some((r) => r.w === 460 && r.h === 24)).toBe(true);
      expect(mock.roundRects.some((r) => r.w === 70 && r.h === 9)).toBe(visible);
      expect(mock.roundRects.some((r) => r.w === 22 && r.h === 12)).toBe(visible);
    }
  });

  it('draws the raised full bar and foot shadow through the renderer', () => {
    const { engine, zombie } = spawnCombatZombie(1);
    zombie.y = 240;
    zombie.satiety = 0;
    const camera = new Camera();
    camera.syncPhase('combat', false);
    const mock = createRecordingContext();
    const renderer = new Renderer(mock.ctx, new AssetManager(), camera, new CombatVfxDirector());
    const time = engine.simTime;
    renderer.draw(engine.getSnapshot(), time);

    const barY = zombieBarY(zombie, time);
    const outline = mock.roundRects.find(
      (r) => Math.abs(r.x - (zombie.x - 21)) < 0.01 && Math.abs(r.w - 42) < 0.01 && Math.abs(r.h - 9) < 0.01,
    );
    expect(outline).toBeDefined();
    expect(outline?.y).toBeCloseTo(barY - 1);
    expect((outline?.y ?? 0) + 9).toBeLessThan(zombie.y + NORMAL_OPAQUE_HEAD_Y - 3);

    const fill = mock.roundRects.find(
      (r) => Math.abs(r.x - (zombie.x - 20)) < 0.01 && Math.abs(r.h - 7) < 0.01 && r.w > 30,
    );
    expect(fill).toBeDefined();
    expect(fill?.w).toBeCloseTo(40);

    const shadow = mock.ellipses.find((e) => Math.abs(e.x - zombie.x) < 0.01 && Math.abs(e.rx - 16) < 0.01);
    expect(shadow).toBeDefined();
    expect(shadow?.y).toBeCloseTo(zombieShadowY(zombie, time));
    expect(shadow?.y ?? 0).toBeLessThan(zombie.y + 8);
  });
});
