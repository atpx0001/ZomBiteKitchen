import type { ZombieState } from '../core/types';

/** Outline bottom sits 8px below barY (`roundRect(..., barY - 1, ..., 9)`). */
export const ZOMBIE_BAR_OUTLINE_BOTTOM = 8;
export const ZOMBIE_BAR_MIN_Y = 8;

/** Opaque sprite head, relative to the foot origin, measured from current PNGs. */
export const NORMAL_OPAQUE_HEAD_Y = -58.78;
export const BOSS_OPAQUE_HEAD_Y = -102.08;

export const NORMAL_BAR_LIFT = 72;
export const BOSS_BAR_LIFT = 115;

export const NORMAL_VIP_LIFT = 82;
export const BOSS_VIP_LIFT = 126;

export function zombieDisplayRatio(satiety: number, maxSatiety: number): number {
  if (maxSatiety <= 0) return 0;
  return Math.max(0, Math.min(1, 1 - satiety / maxSatiety));
}

export function zombieLift(y: number): number {
  return y >= 725 ? 10 : 0;
}

export function zombieIsMoving(z: ZombieState): boolean {
  return !z.satisfied && z.freezeTimer <= 0 && z.slipTimer <= 0 && z.y < 738;
}

export function zombieBob(z: ZombieState, time: number): number {
  if (!zombieIsMoving(z)) return 0;
  return Math.abs(Math.sin(time * (z.type === 'scooter' ? 14 : 9) + z.id)) * -4.5;
}

export function zombieSpriteYOff(z: ZombieState, time: number): number {
  if (!z.satisfied) return zombieBob(z, time);
  const duration = z.isBoss ? 1.2 : 0.65;
  const satProgress = Math.min(1, 1 - z.satisfiedAnimTimer / duration);
  return -satProgress * 36;
}

export function zombieBarLift(isBoss: boolean): number {
  return isBoss ? BOSS_BAR_LIFT : NORMAL_BAR_LIFT;
}

export function zombieBarY(z: ZombieState, time: number): number {
  const raw = z.y - zombieLift(z.y) - zombieBarLift(z.isBoss) + zombieBob(z, time);
  return Math.max(ZOMBIE_BAR_MIN_Y, raw);
}

export function zombieBarBottom(z: ZombieState, time: number): number {
  return zombieBarY(z, time) + ZOMBIE_BAR_OUTLINE_BOTTOM;
}

export function zombieOpaqueHeadY(z: ZombieState, time: number): number {
  const head = z.isBoss ? BOSS_OPAQUE_HEAD_Y : NORMAL_OPAQUE_HEAD_Y;
  return z.y - zombieLift(z.y) + zombieBob(z, time) + head;
}

export function zombieFootOffset(z: Pick<ZombieState, 'isBoss' | 'type' | 'armor' | 'maxArmor'>): number {
  if (!z.isBoss) return 1;
  const brokenWok = z.type === 'boss_woktank' && z.armor <= z.maxArmor * 0.5;
  if (z.type === 'boss_emperor' || brokenWok) return 6.5;
  return 2.5;
}

export function zombieShadowY(z: ZombieState, time: number): number {
  return z.y - zombieLift(z.y) + zombieSpriteYOff(z, time) + zombieFootOffset(z);
}

export function zombieVipY(z: ZombieState, time: number): number {
  const lift = zombieLift(z.y);
  const preferred = z.y - lift - (z.isBoss ? BOSS_VIP_LIFT : NORMAL_VIP_LIFT);
  return Math.max(12, Math.min(preferred, zombieBarY(z, time) - 10));
}
