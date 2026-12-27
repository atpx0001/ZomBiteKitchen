import { MAX_PARTICLES } from '../core/constants';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  high: boolean;
  active: boolean;
}

export class ParticlePool {
  readonly items: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1,
    size: 3,
    color: '#fff',
    high: false,
    active: false,
  }));

  spawn(p: Omit<Particle, 'active' | 'maxLife'> & { maxLife?: number }): void {
    const highCount = this.items.filter((i) => i.active && i.high).length;
    const lowCount = this.items.filter((i) => i.active && !i.high).length;
    if (p.high && highCount >= 120) return;
    if (!p.high && lowCount >= 180) return;
    const slot = this.items.find((i) => !i.active);
    if (!slot) return;
    slot.x = p.x;
    slot.y = p.y;
    slot.vx = p.vx;
    slot.vy = p.vy;
    slot.life = p.life;
    slot.maxLife = p.maxLife ?? p.life;
    slot.size = p.size;
    slot.color = p.color;
    slot.high = p.high;
    slot.active = true;
  }

  update(dt: number): void {
    for (const p of this.items) {
      if (!p.active) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 40 * dt;
      if (p.life <= 0) p.active = false;
    }
  }

  draw(ctx: CanvasRenderingContext2D, camY: number): void {
    for (const p of this.items) {
      if (!p.active) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y - camY, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
