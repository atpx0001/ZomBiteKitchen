import type { Engine } from '../core/engine';
import type { RecipeId } from '../core/types';

export interface PerfStats {
  fps: number;
  frameMs: number;
  simTime: number;
  dishes: number;
  projectiles: number;
  zombies: number;
}

export interface DebugBridge {
  getSnapshot: () => ReturnType<Engine['getSnapshot']>;
  setSeed: (seed: number) => void;
  stepFrames: (n: number) => void;
  addGold: (n: number) => void;
  setHp: (hp: number) => void;
  jumpToWave: (wave: number) => void;
  grantRecipe: (id: RecipeId) => void;
  startCombat: () => void;
  setSpeed: (speed: 1 | 2) => void;
  getPerfStats: () => PerfStats;
}

export function installDebugBridge(engine: Engine, getPerf: () => PerfStats): DebugBridge {
  const api: DebugBridge = {
    getSnapshot: () => engine.getSnapshot(),
    setSeed: (seed) => engine.setSeed(seed),
    stepFrames: (n) => engine.stepFrames(n),
    addGold: (n) => engine.addGold(n),
    setHp: (hp) => engine.setHp(hp),
    jumpToWave: (wave) => engine.jumpToWave(wave),
    grantRecipe: (id) => engine.grantRecipe(id),
    startCombat: () => {
      engine.startCombat();
    },
    setSpeed: (speed) => engine.setSpeed(speed),
    getPerfStats: () => getPerf(),
  };
  window.__ZOMBITE_DEBUG__ = api;
  return api;
}

declare global {
  interface Window {
    __ZOMBITE_DEBUG__?: DebugBridge;
  }
}
