import './style.css';
import { Synth } from './audio/synth';
import { VIEW_W } from './core/constants';
import { Engine } from './core/engine';
import { installDebugBridge } from './debug/debug-bridge';
import { AssetManager } from './render/assets';
import { Camera } from './render/camera';
import { Renderer } from './render/renderer';
import { CombatVfxDirector } from './render/vfx-director';
import { computeViewportMetrics, getViewportMetrics, setViewportMetrics } from './render/viewport';
import { UiController } from './ui/ui-controller';

const canvasEl = document.querySelector('#game');
if (!(canvasEl instanceof HTMLCanvasElement)) {
  throw new Error('missing canvas');
}
const canvas: HTMLCanvasElement = canvasEl;
const context = canvas.getContext('2d');
if (!context) throw new Error('missing 2d context');
const ctx: CanvasRenderingContext2D = context;

const engine = new Engine(20261226);
const assets = new AssetManager();
const camera = new Camera();
const vfx = new CombatVfxDirector();
const renderer = new Renderer(ctx, assets, camera, vfx);
const synth = new Synth();
const ui = new UiController(canvas, engine, camera, synth, renderer);

let fps = 60;
let frameMs = 16;
let last = performance.now();
let hitchUntil = 0;
let lastHitch = 0;
let accTime = 0;
let frames = 0;

installDebugBridge(engine, () => ({
  fps,
  frameMs,
  simTime: engine.simTime,
  dishes: engine.getSnapshot().activeDishCount,
  projectiles: engine.projectiles.length,
  zombies: engine.zombies.length,
}));

function resize(): void {
  const metrics = computeViewportMetrics(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  setViewportMetrics(metrics);
  canvas.style.width = `${metrics.cssW}px`;
  canvas.style.height = `${metrics.cssH}px`;
  canvas.width = metrics.canvasW;
  canvas.height = metrics.canvasH;
  ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);
  camera.syncView();
  ui.cancelActiveDrag();
}

function loop(now: number): void {
  const raw = (now - last) / 1000;
  last = now;
  frameMs = raw * 1000;
  accTime += raw;
  frames += 1;
  if (accTime >= 0.5) {
    fps = frames / accTime;
    frames = 0;
    accTime = 0;
  }
  const visualDt = Math.min(0.05, Math.max(0, raw));
  camera.update(visualDt);
  ui.syncPresentation(visualDt);
  vfx.reducedMotion = ui.reducedMotion;
  vfx.shakeEnabled = !ui.reducedMotion;
  renderer.uiState.comboStamp = vfx.comboStamp;
  renderer.uiState.lanternLit = engine.comboCount >= 5 || engine.waveMaxCombo >= 5;
  if (engine.phase === 'combat' && !camera.sliding) {
    camera.syncPhase(engine.phase, ui.peekKitchen);
  } else if (engine.phase === 'build' && !camera.sliding) {
    camera.syncPhase('build', ui.peekStreet);
  }
  let dt = raw;
  if (now < hitchUntil) dt = 0;
  const prevPhase = engine.phase;
  engine.tickReal(dt);
  if (prevPhase !== engine.phase) {
    if (engine.phase === 'victory') synth.play('win');
    else if (engine.phase === 'defeat') synth.play('lose');
    else if (engine.phase === 'build' || engine.phase === 'recipe_draft') synth.play('bell');
  }
  const events = engine.drainVisualEvents();
  synth.consume(events);
  const { hitchMs } = vfx.consume(events);
  if (hitchMs > 0 && now - lastHitch >= 1000) {
    hitchUntil = now + hitchMs;
    lastHitch = now;
  }
  vfx.update(visualDt);
  synth.setPhase(engine.phase === 'combat' ? 'combat' : 'build');
  synth.tick(raw);
  const metrics = getViewportMetrics();
  ctx.setTransform(canvas.width / VIEW_W, 0, 0, canvas.height / metrics.viewH, 0, 0);
  renderer.draw(engine.getSnapshot(), engine.simTime, ui.getShopModal(), {
    visualDt: engine.paused ? 0 : visualDt,
    paused: engine.paused,
  });
  requestAnimationFrame(loop);
}

window.addEventListener('resize', resize);
resize();
requestAnimationFrame(loop);
void assets.preloadAll(3000);
