import { COUNTER_DEFENSE_Y, SPAWN_Y, TILE, VIEW_W } from '../core/constants';

// Measured in the 540 × 740 street painting. Keep combat distances in world
// units and pin the near end of the projection to the service counter.
const CENTER = VIEW_W / 2;
const ENTRY_Y = 176;
export const GATE_Y = 260;
const FAR_SCALE = 2 / 3;
const WORLD_DEPTH = COUNTER_DEFENSE_Y - SPAWN_Y;
const STREET_DEPTH = COUNTER_DEFENSE_Y - ENTRY_Y;

// Five lanes pass between the inner pillars (x = 188..352). The two outside
// lanes enter through the side doors. Fan out only after clearing the plinths.
function innerSpan(y: number, scale: number): number {
  const t = Math.max(0, Math.min(1, (y - GATE_Y) / 150));
  return 64 + (2 * TILE * scale - 64) * t * t * (3 - 2 * t);
}

function mapAcross(x: number, from: number, to: number, scale: number): number {
  const d = Math.abs(x - CENTER);
  const offset = d <= from
    ? d * to / from
    : to + (d - from) * scale;
  return CENTER + Math.sign(x - CENTER) * offset;
}

export function projectStreet(x: number, y: number) {
  if (y >= COUNTER_DEFENSE_Y) return { x, y, scale: 1 };
  const t = (y - SPAWN_Y) / WORLD_DEPTH;
  const scale = FAR_SCALE / (1 - (1 - FAR_SCALE) * t);
  const groundY = ENTRY_Y + STREET_DEPTH * t * scale;
  const inner = innerSpan(groundY, scale);
  const outerScale = (3 * TILE * scale - inner) / TILE;
  return { x: mapAcross(x, 2 * TILE, inner, outerScale), y: groundY, scale };
}

export function unprojectStreet(x: number, y: number) {
  if (y >= COUNTER_DEFENSE_Y) return { x, y };
  const depth = (y - ENTRY_Y) / STREET_DEPTH;
  const scale = FAR_SCALE + (1 - FAR_SCALE) * depth;
  const inner = innerSpan(y, scale);
  const outerScale = (3 * TILE * scale - inner) / TILE;
  return { x: mapAcross(x, inner, 2 * TILE, 1 / outerScale), y: SPAWN_Y + WORLD_DEPTH * depth / scale };
}

// Apply the same local transform to the sprite, shadow, and overhead UI.
export function placeOnStreet(ctx: CanvasRenderingContext2D, x: number, y: number, gate?: Path2D) {
  const p = projectStreet(x, y);
  // The gate is fixed in the painting. Clip before applying the sprite transform.
  if (gate && p.y < GATE_Y) ctx.clip(gate, 'evenodd');
  ctx.translate(p.x, p.y);
  ctx.scale(p.scale, p.scale);
  ctx.translate(-x, -y);
  return p;
}

// Ground ranges cross multiple depths, so project the perimeter, not just the center.
export function streetArc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, start = 0): void {
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const angle = start + (2 * Math.PI - start) * i / steps;
    const p = projectStreet(x + r * Math.cos(angle), y + r * Math.sin(angle));
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
}
