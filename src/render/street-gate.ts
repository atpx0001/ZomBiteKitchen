import { VIEW_W } from '../core/constants';
import { GATE_Y, type projectStreet } from './street';

const ART_SCALE = VIEW_W / 810;

// Trace the three openings in the original 810 × 1110 bg_street artwork.
// The top edges follow the carved brackets, the lower steps the stone bases.
// The street below the gate stays open for shadows, trails and splash effects.
export function createGateOpenings(): Path2D {
  const openings = new Path2D([
    'M0 390 H139 L148 369 V330 H139 V266 H150 L166 248 H218 L234 266 H244 V330 H239 L236 354 V391',
    'H277 L283 372 V328 H273 V230 H286 L312 206 H493 L522 230 H537 V328 H529 L526 372 L532 391',
    'H573 L571 354 L567 330 H566 V266 H577 L593 248 H644 L661 266 H672 V330 H662 L660 369 L667 390',
    'H810 V1110 H0 Z',
  ].join(' '));

  // Each lantern, including its string and tassel, is one hole in the clip.
  const round = new Path2D(
    'M-1 0 H1 V5 L7 8 V10 C26 15 24 36 7 41 V51 H2 L3 66 H-3 L-2 51 H-7 V41 C-24 36 -26 15 -7 10 V8 L-1 5 Z',
  );
  const long = new Path2D(
    'M-1 21 H1 V25 L6 29 V32 Q12 34 12 43 V58 Q12 66 5 68 V72 H1 L2 86 H-2 L-1 72 H-5 V68 Q-12 66 -12 58 V43 Q-12 34 -6 32 V29 L-1 25 Z',
  );
  for (const x of [192, 617]) openings.addPath(round, { e: x, f: 248 });
  for (const x of [292, 517]) openings.addPath(long, { e: x, f: 206 });
  for (const x of [330, 479]) openings.addPath(round, { a: 1.08, d: 1.14, e: x, f: 206 });
  for (const x of [374, 435]) openings.addPath(round, { a: 0.74, d: 0.77, e: x, f: 206 });

  const logical = new Path2D();
  logical.addPath(openings, { a: ART_SCALE, d: ART_SCALE });
  return logical;
}

// Fade the entire bar in once it clears the tassels or the actor passes the
// plinths. Reserve 7px for bob and outline so a walking cycle can't flicker it.
export function gateBarAlpha(ground: ReturnType<typeof projectStreet>, lift: number): number {
  const sideDoor = Math.abs(ground.x - VIEW_W / 2) > 100;
  const tasselY = (sideDoor ? 314 : 292) * ART_SCALE;
  const top = ground.y - (lift + 7) * ground.scale;
  const clearance = Math.max(top - tasselY, ground.y - GATE_Y);
  return Math.max(0, Math.min(1, clearance / 8));
}
