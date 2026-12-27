import { cellCenter, dirDelta, opposite, TILE } from '../core/constants';
import { splitterExits } from '../core/grid';
import type { Direction, FacilityInstance } from '../core/types';
import { drawFacility } from './cartoon-sprites';

const ROTATION = { N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 };
const HALF = TILE / 2;
const ACCENT: Partial<Record<FacilityInstance['facilityId'], string>> = {
  proc_cumin: '#ffd45e',
  proc_flame: '#ff7643',
  proc_ice: '#7de6fb',
  proc_fryer: '#ffb339',
  proc_mallet: '#efc598',
  proc_stinky: '#a8d87a',
  proc_cat: '#ffe570',
};

/** Same edge-to-edge quadratic as the rails. A stove starts at the centre. */
export function trackPosition(
  col: number, row: number, entry: Direction | null, exit: Direction, progress: number,
) {
  const c = cellCenter(col, row);
  const a = entry && dirDelta(entry);
  const b = dirDelta(exit);
  const t = Math.max(0, Math.min(1, progress));
  const start = HALF * (1 - t) ** 2;
  const end = HALF * (a ? t * t : t);
  return {
    x: c.x + (a?.dc ?? 0) * start + b.dc * end,
    y: c.y + (a?.dr ?? 0) * start + b.dr * end,
  };
}

/** The tip and its outline must stay inside the cell even when the machine pulses. */
function drawOutlet(ctx: CanvasRenderingContext2D, x: number, y: number, dir: Direction) {
  const { dc, dr } = dirDelta(dir);
  ctx.save();
  ctx.translate(x + dc * (HALF - 7), y + dr * (HALF - 7));
  ctx.rotate(ROTATION[dir]);
  ctx.strokeStyle = '#382016';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#ffdd64';
  ctx.beginPath();
  ctx.moveTo(-8, 4);
  ctx.lineTo(0, -5);
  ctx.lineTo(8, 4);
  ctx.lineTo(0, 1.5);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
}

/** Sweep all paths in a junction together so a rail never closes off another input. */
export function drawConveyor(
  ctx: CanvasRenderingContext2D, f: FacilityInstance, incoming: Direction[], phase: number,
) {
  const c = cellCenter(f.col, f.row);
  const turbo = f.facilityId === 'belt_turbo';
  const outs = f.facilityId === 'splitter' ? splitterExits(f.dir) : [f.dir];
  const ins = incoming.filter((side) => !outs.includes(side));
  if (!ins.length && f.category !== 'stove') ins.push(opposite(f.dir));
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (f.category === 'stove') {
    const b = dirDelta(f.dir);
    ctx.moveTo(0, 0);
    ctx.lineTo(b.dc * HALF, b.dr * HALF);
  }
  for (const entry of ins) {
    const a = dirDelta(entry);
    for (const exit of outs) {
      const b = dirDelta(exit);
      ctx.moveTo(a.dc * HALF, a.dr * HALF);
      if (entry !== opposite(exit) && typeof ctx.quadraticCurveTo === 'function') {
        ctx.quadraticCurveTo(0, 0, b.dc * HALF, b.dr * HALF);
      } else {
        ctx.lineTo(0, 0);
        ctx.lineTo(b.dc * HALF, b.dr * HALF);
      }
    }
  }
  const stroke = (width: number, color: string) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  stroke(46, '#472a20');
  stroke(43, turbo ? '#388897' : '#ab6735');
  stroke(40, turbo ? '#8ae9f2' : '#f4c477');
  stroke(36, '#382a23');
  stroke(32, turbo ? '#214757' : '#514642');
  stroke(27, turbo ? '#315d6b' : '#645754');
  // One pitch divides a full cell exactly. Belts and workstations share the same tread.
  ctx.setLineDash([2, TILE / 6 - 2]);
  ctx.lineDashOffset = -phase * TILE;
  stroke(31, '#231d1ca6');
  ctx.lineDashOffset -= 1.5;
  stroke(29, '#ffffff26');
  ctx.restore();

  if (f.category === 'processor' || f.category === 'stove') {
    drawOutlet(ctx, c.x, c.y, f.dir);
    return;
  }
  if (f.facilityId === 'splitter') return;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(ROTATION[f.dir]);
  ctx.strokeStyle = turbo ? '#92fbff' : '#ffdc7c';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  for (const y of [-19, -10]) {
    ctx.beginPath();
    ctx.moveTo(-7, y + 3);
    ctx.lineTo(0, y - 2);
    ctx.lineTo(7, y + 3);
    ctx.stroke();
  }
  ctx.restore();
}

/** Short metal housing across the track. Only the mounting hardware rotates. */
export function drawProcessor(
  ctx: CanvasRenderingContext2D, f: FacilityInstance, image: CanvasImageSource | null,
  pulse: number, time: number,
) {
  const c = cellCenter(f.col, f.row);
  const accent = ACCENT[f.facilityId] ?? '#efba71';
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.save();
  ctx.rotate(ROTATION[f.dir]);
  const plate = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  };
  plate(-31, -19, 62, 40, 9, '#361d15');
  plate(-29, -18, 58, 37, 7, '#9a542c');
  plate(-29, -18, 58, 34, 7, '#e7ad69');
  plate(-26, -16, 52, 32, 6, '#503329');
  plate(-24, -14, 48, 28, 5, '#74503e');
  for (const x of [-27, 27]) {
    plate(x - 4, -13, 8, 26, 3, '#42251b');
    plate(x - 2, -11, 4, 22, 2, accent);
    plate(x - 2, -11, 4, 5, 2, '#fff5ce');
  }
  if (pulse > 0) {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.roundRect(-32, -20, 64, 42, 10);
    ctx.stroke();
  }
  ctx.restore();
  ctx.save();
  ctx.translate(0, -2);
  const scale = 1 + pulse * 0.08;
  ctx.scale(scale, scale);
  if (image) ctx.drawImage(image, -24, -24, 48, 48);
  else {
    ctx.scale(0.7, 0.7);
    drawFacility(ctx, f, 0, 0);
  }
  ctx.restore();
  if (time > 0 && (f.facilityId === 'proc_cumin' || f.facilityId === 'proc_flame')) {
    const hot = f.facilityId === 'proc_flame';
    for (let i = 0; i < 3; i++) {
      const t = (time * (hot ? 1.45 : 1) + i / 3) % 1;
      ctx.globalAlpha = Math.sin(t * Math.PI);
      ctx.fillStyle = hot ? '#ffae3a' : '#ffe189';
      ctx.beginPath();
      ctx.arc((i % 2 ? -1 : 1) * (14 + 4 * t), hot ? -8 - 17 * t : 5 + 16 * t, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
