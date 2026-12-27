import type { Direction, DishEntity, FacilityInstance, ZombieState } from '../core/types';

const OUTLINE = '#3A2012';

function strokeFill(ctx: CanvasRenderingContext2D, fill: string, line = 3): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
}

export function drawRounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  strokeFill(ctx, fill);
}

export function drawDish(ctx: CanvasRenderingContext2D, dish: DishEntity, x: number, y: number, scale = 1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const oil = dish.stats.oil > 0 && dish.kind !== 'hotpot' && dish.kind !== 'sample_box';
  if (dish.kind === 'baozi') {
    ctx.beginPath();
    ctx.ellipse(0, 2, 14, 11, 0, 0, Math.PI * 2);
    strokeFill(ctx, '#f3e0b8');
    ctx.beginPath();
    ctx.arc(0, -2, 4, 0, Math.PI * 2);
    strokeFill(ctx, '#e8c98a', 2);
  } else if (dish.kind === 'xiaolong') {
    ctx.beginPath();
    ctx.ellipse(0, 3, 12, 9, 0, 0, Math.PI * 2);
    strokeFill(ctx, '#f7edd2');
  } else if (dish.kind === 'bone') {
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 8, 0.4, 0, Math.PI * 2);
    strokeFill(ctx, '#c9844a');
  } else if (dish.kind === 'hotpot') {
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    strokeFill(ctx, '#d23a2a');
  } else {
    drawRounded(ctx, -12, -10, 24, 20, 4, '#f0c14a');
  }
  if (oil) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 12, 0, 0, Math.PI * 2);
    strokeFill(ctx, '#f0b429', 2);
  }
  if (dish.stats.spice >= 20) {
    ctx.fillStyle = '#ff5a2a';
    ctx.beginPath();
    ctx.moveTo(-4, -12);
    ctx.quadraticCurveTo(0, -22, 5, -12);
    ctx.fill();
  }
  if (dish.stats.chill >= 20) {
    ctx.strokeStyle = '#8ad4ff';
    ctx.strokeRect(-10, -10, 20, 20);
  }
  ctx.restore();
}

export function drawFacility(ctx: CanvasRenderingContext2D, f: FacilityInstance, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  const starGlow = f.star === 3 ? '#ffd24a' : f.star === 2 ? '#d0d7e2' : '#0000';
  if (f.star > 1) {
    ctx.strokeStyle = starGlow;
    ctx.lineWidth = 3;
    ctx.strokeRect(-32, -32, 64, 64);
  }
  if (f.facilityId.startsWith('belt') || f.facilityId === 'splitter' || f.facilityId === 'portal') {
    drawRounded(ctx, -28, -28, 56, 56, 8, f.facilityId === 'belt_turbo' ? '#5aa0c8' : '#8b5a32');
    drawArrow(ctx, f.dir, f.facilityId === 'splitter');
    if (f.facilityId === 'portal') {
      ctx.beginPath();
      ctx.arc(0, 0, 16, 0, Math.PI * 2);
      strokeFill(ctx, f.portalRole === 'out' ? '#c77dff' : '#4cc9f0');
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.portalRole === 'out' ? 'OUT' : 'IN', 0, 4);
    }
  } else if (f.category === 'stove') {
    drawRounded(ctx, -28, -26, 56, 52, 10, '#c45c26');
    ctx.fillStyle = '#ffe6b0';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('灶', 0, 4);
    drawArrow(ctx, f.dir, false);
  } else if (f.category === 'processor') {
    drawRounded(ctx, -28, -26, 56, 52, 10, f.facilityId === 'proc_cat' ? '#f4c430' : '#6a994e');
    ctx.fillStyle = '#fff8e8';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(f.facilityId.replace('proc_', '').slice(0, 4), 0, 4);
    if (f.facilityId === 'proc_spotlight') drawArrow(ctx, f.dir, false);
  } else {
    drawRounded(ctx, -26, -28, 52, 56, 12, '#ef8354');
    ctx.beginPath();
    ctx.arc(0, -8, 10, 0, Math.PI * 2);
    strokeFill(ctx, '#ffd6b0');
  }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${f.star}★`, -30, -22);
  ctx.restore();
}

function drawArrow(ctx: CanvasRenderingContext2D, dir: Direction, triple: boolean): void {
  const rot = dir === 'N' ? 0 : dir === 'E' ? Math.PI / 2 : dir === 'S' ? Math.PI : -Math.PI / 2;
  ctx.save();
  ctx.rotate(rot);
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(8, -4);
  ctx.lineTo(-8, -4);
  ctx.closePath();
  ctx.fill();
  if (triple) {
    ctx.rotate(-Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(8, -4);
    ctx.lineTo(-8, -4);
    ctx.fill();
    ctx.rotate(Math.PI);
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(8, -4);
    ctx.lineTo(-8, -4);
    ctx.fill();
  }
  ctx.restore();
}

export function drawZombie(ctx: CanvasRenderingContext2D, z: ZombieState, x: number, y: number, time: number): void {
  const bob = Math.sin(time * 8 + z.id) * 3;
  const sway = Math.sin(time * 6 + z.id) * 0.1;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(sway);
  const body = z.isBoss ? 28 : 20;
  ctx.fillStyle = 'rgba(38,22,12,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, body + 4, 18, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  const color =
    z.type === 'scooter' ? '#7dcf6a' : z.type === 'fatty' ? '#8fbc5a' : z.type === 'critic' ? '#9ad07a' : z.enraged ? '#d94b3a' : '#86c56a';
  ctx.beginPath();
  ctx.ellipse(0, 0, body, body + 4, 0, 0, Math.PI * 2);
  strokeFill(ctx, color);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(-6, -6, 4, 0, Math.PI * 2);
  ctx.arc(6, -6, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.arc(-5, -6, 2, 0, Math.PI * 2);
  ctx.arc(7, -6, 2, 0, Math.PI * 2);
  ctx.fill();
  if (z.satisfied) {
    ctx.scale(1.2, 0.9);
  }
  if (z.freezeTimer > 0) {
    ctx.strokeStyle = '#9be7ff';
    ctx.lineWidth = 3;
    ctx.strokeRect(-body, -body, body * 2, body * 2);
  }
  if (z.burnTimer > 0) {
    ctx.fillStyle = '#ff6b35';
    ctx.fillRect(-3, -body - 8, 6, 8);
  }
  const ratio = Math.max(0, Math.min(1, 1 - z.satiety / z.maxSatiety));
  const barTop = -body - 16;
  ctx.fillStyle = '#3a2012';
  ctx.fillRect(-18, barTop, 36, 6);
  ctx.fillStyle = ratio > 0.7 ? '#ff7a3a' : '#f0c14a';
  if (ratio > 0) ctx.fillRect(-18, barTop, 36 * ratio, 6);
  ctx.restore();
}

export function drawAwning(ctx: CanvasRenderingContext2D, damaged: boolean): void {
  ctx.fillStyle = damaged ? '#8a3030' : '#d64545';
  ctx.fillRect(0, 712, 540, 28);
  ctx.fillStyle = '#f4efe6';
  for (let i = 0; i < 9; i += 1) ctx.fillRect(i * 60, 712, 30, 28);
  ctx.fillStyle = '#c9a36a';
  ctx.fillRect(0, 740, 540, 100);
}

export function drawStreetFallback(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#6d7b8a';
  ctx.fillRect(0, 0, 540, 740);
  ctx.fillStyle = '#4d5a66';
  ctx.fillRect(0, 0, 540, 86);
  ctx.fillStyle = '#8899aa';
  for (let i = 0; i < 7; i += 1) ctx.fillRect(40 + i * 70, 90, 8, 640);
}

export function drawKitchenFallback(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#c9844a';
  ctx.fillRect(0, 840, 540, 820);
  ctx.strokeStyle = '#8a5a32';
  for (let r = 0; r <= 5; r += 1) {
    for (let c = 0; c <= 6; c += 1) {
      ctx.strokeRect(25 + c * 70, 770 + r * 70, 70, 70);
    }
  }
}
