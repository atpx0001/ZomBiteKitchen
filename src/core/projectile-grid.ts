import { VIEW_W, WORLD_H } from './constants';
import type { ProjectileState, ZombieState } from './types';

// World-space footprints, independent of street perspective and sprite animation.
export const PROJECTILE_RADIUS = 12;
export const ZOMBIE_RADIUS = 16;
export const BOSS_RADIUS = 28;
const CELL_SIZE = 64;
const COLS = Math.ceil(VIEW_W / CELL_SIZE);
const ROWS = Math.ceil(WORLD_H / CELL_SIZE);

interface Sweep {
  projectile: ProjectileState;
  fromX: number;
  fromY: number;
  candidates: ZombieState[];
}

interface Bucket {
  zombies: ZombieState[];
  projectiles: Sweep[];
}

function cell(value: number, count: number): number {
  return Math.max(0, Math.min(count - 1, Math.floor(value / CELL_SIZE)));
}

function contactRadius(z: ZombieState): number {
  return PROJECTILE_RADIUS + (z.isBoss ? BOSS_RADIUS : ZOMBIE_RADIUS);
}

// First t in [0, 1] where |from + t * delta - center|² <= (r1 + r2)².
// Zombies are stationary during the projectile phase of the fixed step.
function contactTime(sweep: Sweep, z: ZombieState): number {
  const dx = sweep.projectile.x - sweep.fromX;
  const dy = sweep.projectile.y - sweep.fromY;
  const x = z.x - sweep.fromX;
  const y = z.y - sweep.fromY;
  const radius = contactRadius(z);
  const gap = x * x + y * y - radius * radius;
  if (gap <= 0) return 0;
  const approach = x * dx + y * dy;
  if (approach <= 0) return Infinity;
  const discriminant = approach * approach - (dx * dx + dy * dy) * gap;
  if (discriminant < 0) return Infinity;
  const t = gap / (approach + Math.sqrt(discriminant));
  return t <= 1 ? t : Infinity;
}

/** Reusable per-engine scratch space. Each zombie owns exactly one center cell. */
export class ProjectileGrid {
  private readonly buckets: Bucket[] = Array.from({ length: COLS * ROWS }, () => ({
    zombies: [],
    projectiles: [],
  }));
  private readonly occupied: Bucket[] = [];
  private readonly sweeps: Sweep[] = [];
  private count = 0;
  private padding = 0;
  private readonly targets = new Map<number, ZombieState>();

  reset(zombies: readonly ZombieState[]): ReadonlyMap<number, ZombieState> {
    for (const bucket of this.occupied) {
      bucket.zombies.length = 0;
      bucket.projectiles.length = 0;
    }
    this.occupied.length = 0;
    this.count = 0;
    this.padding = 0;
    this.targets.clear();
    for (const z of zombies) {
      if (z.satisfied) continue;
      this.targets.set(z.id, z);
      this.padding = Math.max(this.padding, contactRadius(z));
      const bucket = this.buckets[cell(z.y, ROWS) * COLS + cell(z.x, COLS)]!;
      if (!bucket.zombies.length) this.occupied.push(bucket);
      bucket.zombies.push(z);
    }
    return this.targets;
  }

  addProjectile(p: ProjectileState, fromX: number, fromY: number): void {
    const sweep = (this.sweeps[this.count] ??= { projectile: p, fromX, fromY, candidates: [] });
    this.count += 1;
    sweep.projectile = p;
    sweep.fromX = fromX;
    sweep.fromY = fromY;
    sweep.candidates.length = 0;

    // Expand the whole segment by the largest contact distance. A pair can
    // share only the zombie's cell, even for cross-cell shots and tangencies.
    const pad = this.padding;
    const left = cell(Math.min(fromX, p.x) - pad, COLS);
    const right = cell(Math.max(fromX, p.x) + pad, COLS);
    const top = cell(Math.min(fromY, p.y) - pad, ROWS);
    const bottom = cell(Math.max(fromY, p.y) + pad, ROWS);
    for (let row = top; row <= bottom; row += 1) {
      for (let col = left; col <= right; col += 1) {
        const bucket = this.buckets[row * COLS + col]!;
        if (bucket.zombies.length) bucket.projectiles.push(sweep);
      }
    }
  }

  resolveHits(onHit: (p: ProjectileState, z: ZombieState) => void): void {
    for (const bucket of this.occupied) {
      for (const sweep of bucket.projectiles) sweep.candidates.push(...bucket.zombies);
    }
    // Preserve firing order for crit rolls and recheck enemies fed by earlier hits.
    for (let i = 0; i < this.count; i += 1) {
      const sweep = this.sweeps[i]!;
      const p = sweep.projectile;
      let hit: ZombieState | undefined;
      let first = Infinity;
      for (const z of sweep.candidates) {
        if (z.satisfied || p.hitIds.includes(z.id)) continue;
        const t = contactTime(sweep, z);
        if (t > 1) continue;
        // Coincident enemies at the counter: prefer the intended target, then ID.
        const winsTie = hit && hit.id !== p.targetZombieId && (z.id === p.targetZombieId || z.id < hit.id);
        if (t < first || (t === first && winsTie)) {
          first = t;
          hit = z;
        }
      }
      if (!hit) continue;
      // A piercing shot starts its next leg at contact, not beyond the enemy.
      p.x = sweep.fromX + (p.x - sweep.fromX) * first;
      p.y = sweep.fromY + (p.y - sweep.fromY) * first;
      onHit(p, hit);
    }
  }
}
