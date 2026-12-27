import type { Direction } from './types';

export const VIEW_W = 540;
export const VIEW_H = 960;
export const WORLD_H = 1660;
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const COUNTER_DEFENSE_Y = 740;
export const SPAWN_Y = 86;
export const CAM_COMBAT_Y = 0;
export const CAM_KITCHEN_Y = 640;
export const ACTION_BAR_Y = 1515;
export const ACTION_BAR_H = 48;
export const CAMERA_SLIDE_SEC = 0.45;
export const TILE = 70;
export const GRID_COLS = 7;
export const KITCHEN_ROWS = 5;
export const COL0_X = 60;
export const ROW0_Y = 805;
export const START_GOLD = 25;
export const START_HP = 100;
export const BELT_PRICE = 2;
export const REFRESH_COST = 3;
export const MAX_ACTIVE_DISHES = 120;
export const MAX_PROJECTILES = 160;
export const MAX_ZOMBIES = 60;
export const MAX_PARTICLES = 300;
export const MAX_VISUAL_EVENTS = 128;
export const DISH_EXPIRE_SEC = 18;
export const BASE_BELT_SPEED = 1.6;
export const BITE_INTERVAL = 1.5;
export const WAVE_CLEAR_NORMAL = 0.65;
export const WAVE_CLEAR_BOSS = 1.2;
export const SATISFIED_ANIM_NORMAL = 0.65;
export const SATISFIED_ANIM_BOSS = 1.2;
export const WOK_CD = 22;
export const RAIN_CD = 26;
export const WOK_DURATION = 6;
export const RAIN_BOXES = 12;
export const RAIN_RADIUS = 155;
export const RAIN_HIT_RADIUS = 68;
export const VIP_PICK_RADIUS = 34;
export const MAX_PORTAL_PAIRS = 2;
export const BENCH_SLOTS = 3;
export const SHOP_SLOTS = 4;
export const AWNING_Y0 = 712;
export const AWNING_Y1 = 832;
export const FINAL_OIL_RADIUS_CAP = 260;
export const COMBO_WINDOW_SEC = 2.5;

export interface V23FeatureFlags {
  openingGuarantee: boolean;
  dishEvolutionBonus: boolean;
  comboFeedback: boolean;
  mobileAdaptiveLayout: boolean;
}

export const V23_FLAGS: V23FeatureFlags = {
  openingGuarantee: true,
  dishEvolutionBonus: true,
  comboFeedback: true,
  mobileAdaptiveLayout: true,
};

export const QUALITY_PRICE: Record<string, number> = {
  white: 8,
  green: 12,
  blue: 18,
  purple: 26,
  gold: 36,
};

export function colCenterX(col: number): number {
  return COL0_X + col * TILE;
}

export function cellCenter(col: number, row: number): { x: number; y: number } {
  return { x: colCenterX(col), y: ROW0_Y + row * TILE };
}

export function scaleWave(wave: number): number {
  const n = wave - 1;
  return 1 + 0.2 * n + 0.018 * n * n;
}

export function bonusGold(wave: number): number {
  return 12 + wave;
}

/** Wave 1 stays at +0 so the opening tutorial numbers remain unchanged. */
export function armorBonus(wave: number): number {
  return Math.floor(wave * 0.85);
}

export function scaleZombieSpeed(base: number, wave: number): number {
  return base * (1 + 0.01 * Math.max(0, wave - 2));
}

export function scaleBite(base: number, wave: number): number {
  return base + Math.floor(Math.max(0, wave - 5) / 5);
}

export function scaleBossSatiety(base: number, wave: number): number {
  if (wave <= 10) return base;
  return Math.round(base * (1 + 0.025 * (wave - 10)));
}

export function dirDelta(dir: Direction): { dc: number; dr: number } {
  switch (dir) {
    case 'N':
      return { dc: 0, dr: -1 };
    case 'E':
      return { dc: 1, dr: 0 };
    case 'S':
      return { dc: 0, dr: 1 };
    case 'W':
      return { dc: -1, dr: 0 };
  }
}

export function opposite(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

export function turnLeft(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'W';
    case 'W':
      return 'S';
    case 'S':
      return 'E';
    case 'E':
      return 'N';
  }
}

export function turnRight(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'E';
    case 'E':
      return 'S';
    case 'S':
      return 'W';
    case 'W':
      return 'N';
  }
}

export const DIRS: Direction[] = ['N', 'E', 'S', 'W'];

export function isBossWave(wave: number): boolean {
  return wave === 10 || wave === 20 || wave === 30;
}

export function isRecipeWave(wave: number): boolean {
  return wave === 5 || wave === 10 || wave === 15 || wave === 20 || wave === 25;
}
