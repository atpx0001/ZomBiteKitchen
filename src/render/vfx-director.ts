import { cellCenter } from '../core/constants';
import type { CombatVisualEvent, EngineSnapshot } from '../core/types';
import type { AssetManager } from './assets';
import { ParticlePool } from './particles';
import { projectStreet } from './street';

function visualHash(n: number): number {
  let x = (n + 1) * 374761393;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

interface Bubble {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  kind: 'burp' | 'yummy' | 'spicy';
}

interface SpriteFx {
  key: string;
  x: number;
  y: number;
  size: number;
  life: number;
  maxLife: number;
  rot: number;
}

interface RingFx {
  x: number;
  y: number;
  r0: number;
  r1: number;
  color: string;
  life: number;
  maxLife: number;
}

interface Coin {
  x: number;
  y: number;
  sx: number;
  sy: number;
  t: number;
  cx: number;
  cy: number;
  tx: number;
  ty: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
  crit: boolean;
  small: boolean;
  zombieId: number;
}

export class CombatVfxDirector {
  trauma = 0;
  shakeEnabled = true;
  reducedMotion = false;
  comboStamp: { tier: 3 | 5 | 10; life: number } | null = null;
  bubbles: Bubble[] = [];
  sprites: SpriteFx[] = [];
  rings: RingFx[] = [];
  coins: Coin[] = [];
  floats: FloatText[] = [];
  flash = 0;
  banner: { text: string; life: number; maxLife: number } | null = null;
  hitStop = 0;
  readonly particles = new ParticlePool();
  goldPulse = 0;
  readonly zombieHitFlash = new Map<number, number>();
  readonly serverRecoil = new Map<number, number>();
  readonly procPulse = new Map<string, { t: number; color: string }>();

  consume(events: CombatVisualEvent[]): { hitchMs: number } {
    let hitchMs = 0;
    for (const event of events) {
      // Street events carry world coordinates. Kitchen effects use grid cells
      // and HUD effects stay in screen space.
      const ev = 'x' in event && 'y' in event ? { ...event, ...projectStreet(event.x, event.y) } : event;
      if (ev.kind === 'hit') {
        this.zombieHitFlash.set(ev.zombieId, 0.14);
        const flavorColor =
          ev.dominantFlavor === 'spice'
            ? '#ff7a45'
            : ev.dominantFlavor === 'chill'
              ? '#8ae3ff'
              : ev.dominantFlavor === 'oil'
                ? '#ffbe3d'
                : ev.dominantFlavor === 'stink'
                  ? '#9ef066'
                  : ev.dominantFlavor === 'glamour'
                    ? '#f0b8ff'
                    : '#fff8e8';
        this.floats.push({
          x: ev.x + (visualHash(ev.zombieId + this.floats.length) - 0.5) * 18,
          y: ev.y - 26,
          text: `${ev.isCrit ? '咔嚓!' : ''}+${ev.amount}`,
          life: 0.72,
          maxLife: 0.72,
          color: ev.isCrit ? '#ffd24a' : flavorColor,
          crit: ev.isCrit,
          small: false,
          zombieId: ev.zombieId,
        });
        if (ev.isCrit && !this.reducedMotion) {
          this.flash = 0.06;
          this.sprites.push({ key: 'fx_camera_flash', x: ev.x, y: ev.y - 10, size: 68, life: 0.34, maxLife: 0.34, rot: 0 });
        }
        const n = this.reducedMotion ? 1 : ev.isCrit ? 6 : 3;
        for (let i = 0; i < n; i += 1) {
          const ang = visualHash(ev.zombieId * 7 + i * 13) * Math.PI * 2;
          const spd = 45 + visualHash(i * 19 + ev.amount) * 70;
          this.particles.spawn({
            x: ev.x,
            y: ev.y - 6,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 35,
            life: 0.32 + visualHash(i) * 0.14,
            size: ev.isCrit ? 4 : 3,
            color: ev.isCrit ? '#ffd24a' : flavorColor,
            high: ev.isCrit,
          });
        }
      } else if (ev.kind === 'throw') {
        this.serverRecoil.set(ev.serverId, 0.18);
        const c = cellCenter(ev.col, 0);
        this.particles.spawn({ x: c.x, y: c.y - 18, vx: (visualHash(ev.serverId) - 0.5) * 40, vy: -55, life: 0.24, size: 3.5, color: '#fff3d6', high: false });
      } else if (ev.kind === 'dish_cook') {
        const c = cellCenter(ev.col, ev.row);
        this.procPulse.set(`${ev.col},${ev.row}`, { t: 0.24, color: '#ffe0a3' });
        for (let i = 0; i < 3; i += 1) {
          this.particles.spawn({
            x: c.x + (i - 1) * 10,
            y: c.y - 12,
            vx: (i - 1) * 12,
            vy: -38 - i * 8,
            life: 0.42,
            size: 4,
            color: 'rgba(255,250,238,0.85)',
            high: false,
          });
        }
      } else if (ev.kind === 'dish_process') {
        const c = cellCenter(ev.col, ev.row);
        this.procPulse.set(`${ev.col},${ev.row}`, { t: 0.26, color: ev.color });
        this.floats.push({
          x: c.x + (visualHash(ev.col * 11 + ev.row * 7 + this.floats.length) - 0.5) * 14,
          y: c.y - 24,
          text: ev.label,
          life: 0.78,
          maxLife: 0.78,
          color: ev.color,
          crit: false,
          small: true,
          zombieId: 0,
        });
        for (let i = 0; i < 4; i += 1) {
          const ang = -Math.PI + (i / 3) * Math.PI;
          this.particles.spawn({
            x: c.x,
            y: c.y - 4,
            vx: Math.cos(ang) * 42,
            vy: Math.sin(ang) * 32 - 18,
            life: 0.28,
            size: 3,
            color: ev.color,
            high: false,
          });
        }
      } else if (ev.kind === 'dish_portal') {
        const a = cellCenter(ev.fromCol, ev.fromRow);
        const b = cellCenter(ev.toCol, ev.toRow);
        this.rings.push({ x: a.x, y: a.y, r0: 6, r1: 34, color: '#4cc9f0', life: 0.28, maxLife: 0.28 });
        this.rings.push({ x: b.x, y: b.y, r0: 6, r1: 34, color: '#c77dff', life: 0.28, maxLife: 0.28 });
      } else if (ev.kind === 'cat_coin') {
        const c = cellCenter(ev.col, ev.row);
        this.procPulse.set(`${ev.col},${ev.row}`, { t: 0.3, color: '#ffd24a' });
        this.floats.push({
          x: c.x,
          y: c.y - 28,
          text: `+${ev.amount}金`,
          life: 0.85,
          maxLife: 0.85,
          color: '#ffd24a',
          crit: false,
          small: true,
          zombieId: 0,
        });
        this.rings.push({ x: c.x, y: c.y, r0: 8, r1: 36, color: '#ffd24a', life: 0.35, maxLife: 0.35 });
      } else if (ev.kind === 'merge_star') {
        const c = cellCenter(ev.col, ev.row);
        this.rings.push({ x: c.x, y: c.y, r0: 10, r1: 64, color: '#ffd24a', life: 0.55, maxLife: 0.55 });
        this.sprites.push({ key: 'fx_camera_flash', x: c.x, y: c.y, size: 88, life: 0.45, maxLife: 0.45, rot: 0 });
        this.floats.push({
          x: c.x,
          y: c.y - 34,
          text: `升至 ${ev.toStar}★!`,
          life: 1.0,
          maxLife: 1.0,
          color: '#ffd24a',
          crit: true,
          small: false,
          zombieId: 0,
        });
      } else if (ev.kind === 'reaction') {
        this.trauma = Math.min(1, this.trauma + 0.24);
        const key =
          ev.reaction === 'steam'
            ? 'fx_reaction_steam'
            : ev.reaction === 'shatter'
              ? 'fx_reaction_shatter'
              : ev.reaction === 'oil_stink'
                ? 'fx_reaction_oil_stink'
                : 'fx_camera_flash';
        this.sprites.push({ key, x: ev.x, y: ev.y - 12, size: 92, life: 0.48, maxLife: 0.48, rot: (visualHash(Math.floor(ev.x)) - 0.5) * 0.4 });
        this.rings.push({
          x: ev.x,
          y: ev.y - 8,
          r0: 12,
          r1: 72,
          color: ev.reaction === 'shatter' ? '#8ae3ff' : ev.reaction === 'oil_stink' ? '#9ef066' : '#ff9f43',
          life: 0.36,
          maxLife: 0.36,
        });
        this.floats.push({
          x: ev.x,
          y: ev.y - 42,
          text:
            ev.reaction === 'steam'
              ? '冰火两重天!'
              : ev.reaction === 'shatter'
                ? '破冰暴击!'
                : ev.reaction === 'oil_stink'
                  ? '焦香爆表!'
                  : '网红暴击!',
          life: 0.9,
          maxLife: 0.9,
          color: '#ffdd66',
          crit: true,
          small: false,
          zombieId: 0,
        });
      } else if (ev.kind === 'combo_tier') {
        this.comboStamp = { tier: ev.tier, life: 1.1 };
        this.floats.push({
          x: 270,
          y: 188,
          text: ev.tier >= 10 ? '爆单!!' : '爆单!',
          life: 1.0,
          maxLife: 1.0,
          color: '#ff6b5a',
          crit: true,
          small: false,
          zombieId: 0,
        });
        if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + 0.12);
      } else if (ev.kind === 'dish_evolved') {
        const c = cellCenter(ev.col, ev.row);
        this.floats.push({
          x: c.x,
          y: c.y - 28,
          text: ev.dishName,
          life: 1.1,
          maxLife: 1.1,
          color: '#ffd24a',
          crit: true,
          small: false,
          zombieId: 0,
        });
      } else if (ev.kind === 'zombie_satisfied') {
        const roll = visualHash(ev.zombieId * 17);
        const kind = ev.bySpice ? 'spicy' : roll > 0.48 ? 'burp' : 'yummy';
        if (this.bubbles.length < 10) {
          this.bubbles.push({ x: ev.x, y: ev.y - 42, life: 0.92, maxLife: 0.92, kind });
        }
        const n = ev.isBoss ? 18 : 3 + Math.floor(visualHash(ev.zombieId) * 5);
        for (let i = 0; i < n && this.coins.length < 44; i += 1) {
          const ang = visualHash(ev.zombieId + i * 9) * Math.PI * 2;
          this.coins.push({
            x: ev.x,
            y: ev.y,
            sx: ev.x,
            sy: ev.y,
            t: 0,
            cx: ev.x + Math.cos(ang) * 56,
            cy: ev.y - 78 - visualHash(i + 3) * 44,
            tx: 162,
            ty: 28,
          });
        }
        this.goldPulse = 0.25;
        if (ev.isBoss) {
          this.rings.push({ x: ev.x, y: ev.y, r0: 14, r1: 120, color: '#ffd24a', life: 0.65, maxLife: 0.65 });
          hitchMs = 45;
        }
      } else if (ev.kind === 'boss_intro') {
        this.banner = {
          text: ev.wave === 10 ? '🔥 大胃王食神来袭!' : ev.wave === 20 ? '🛡️ 铁锅战车压迫推进!' : '👑 食评帝王驾到!',
          life: 2.0,
          maxLife: 2.0,
        };
      } else if (ev.kind === 'boss_roar') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 16, r1: ev.radius * ev.scale, color: '#ff8a4c', life: 0.55, maxLife: 0.55 });
      } else if (ev.kind === 'boss_enrage' || ev.kind === 'skill_wok') {
        hitchMs = this.reducedMotion ? 0 : 45;
        if (!this.reducedMotion) this.trauma = Math.min(1, this.trauma + 0.3);
        if (ev.kind === 'skill_wok') {
          this.banner = { text: '🔥 猛火颠勺！全厂×2!', life: 1.2, maxLife: 1.2 };
        }
      } else if (ev.kind === 'skill_rain_impact') {
        this.rings.push({ x: ev.x, y: ev.y, r0: 10, r1: 68 * ev.scale, color: '#ffd166', life: 0.36, maxLife: 0.36 });
        for (let i = 0; i < 6; i += 1) {
          const ang = (i / 6) * Math.PI * 2;
          this.particles.spawn({
            x: ev.x,
            y: ev.y,
            vx: Math.cos(ang) * 70,
            vy: Math.sin(ang) * 50 - 30,
            life: 0.38,
            size: 4,
            color: i % 2 === 0 ? '#ffd166' : '#8ae3ff',
            high: true,
          });
        }
      } else if (ev.kind === 'counter_bite') {
        this.trauma = Math.min(1, this.trauma + 0.22);
        this.rings.push({ x: ev.x, y: 740, r0: 6, r1: 38, color: '#ff5a5a', life: 0.3, maxLife: 0.3 });
      }
    }
    if (this.floats.length > 48) this.floats = this.floats.slice(-48);
    if (this.sprites.length > 20) this.sprites = this.sprites.slice(-20);
    if (this.rings.length > 24) this.rings = this.rings.slice(-24);
    return { hitchMs };
  }

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - 2.6 * dt);
    this.flash = this.reducedMotion ? 0 : Math.max(0, this.flash - dt);
    if (this.comboStamp) {
      this.comboStamp.life -= dt;
      if (this.comboStamp.life <= 0) this.comboStamp = null;
    }
    this.goldPulse = Math.max(0, this.goldPulse - dt);
    if (this.banner) {
      this.banner.life -= dt;
      if (this.banner.life <= 0) this.banner = null;
    }
    for (const [id, t] of this.zombieHitFlash) {
      if (t - dt <= 0) this.zombieHitFlash.delete(id);
      else this.zombieHitFlash.set(id, t - dt);
    }
    for (const [id, t] of this.serverRecoil) {
      if (t - dt <= 0) this.serverRecoil.delete(id);
      else this.serverRecoil.set(id, t - dt);
    }
    for (const [k, v] of this.procPulse) {
      if (v.t - dt <= 0) this.procPulse.delete(k);
      else this.procPulse.set(k, { t: v.t - dt, color: v.color });
    }
    for (const b of this.bubbles) b.life -= dt;
    this.bubbles = this.bubbles.filter((b) => b.life > 0);
    for (const s of this.sprites) s.life -= dt;
    this.sprites = this.sprites.filter((s) => s.life > 0);
    for (const r of this.rings) r.life -= dt;
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const c of this.coins) c.t += dt * 1.45;
    this.coins = this.coins.filter((c) => c.t < 1);
    for (const f of this.floats) {
      f.life -= dt;
      f.y -= (f.small ? 26 : 30) * dt;
    }
    this.floats = this.floats.filter((f) => f.life > 0);
    this.particles.update(dt);
  }

  shakeOffset(): { x: number; y: number } {
    if (!this.shakeEnabled || this.reducedMotion) return { x: 0, y: 0 };
    const mag = this.trauma * this.trauma * 8;
    return {
      x: (visualHash(Math.floor(this.trauma * 1000)) - 0.5) * mag,
      y: (visualHash(Math.floor(this.trauma * 777)) - 0.5) * mag,
    };
  }

  drawOverlay(ctx: CanvasRenderingContext2D, camY: number, _snap: EngineSnapshot, assets?: AssetManager): void {
    this.particles.draw(ctx, camY);

    for (const r of this.rings) {
      const p = 1 - r.life / r.maxLife;
      const rad = r.r0 + (r.r1 - r.r0) * (1 - (1 - p) * (1 - p));
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.5, (1 - p) * 6);
      ctx.beginPath();
      ctx.arc(r.x, r.y - camY, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const sp of this.sprites) {
      const p = 1 - sp.life / sp.maxLife;
      const scale = p < 0.25 ? 0.4 + p * 3.0 : 1.15 - (p - 0.25) * 0.25;
      const alpha = p < 0.65 ? 1 : (1 - p) / 0.35;
      const img = assets?.get(sp.key);
      if (img) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(sp.x, sp.y - camY);
        ctx.rotate(sp.rot);
        const s = sp.size * scale;
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    for (const b of this.bubbles) {
      const p = 1 - b.life / b.maxLife;
      const scale = p < 0.16 ? 0.45 + p * 4.0 : p > 0.78 ? 1.0 - (p - 0.78) * 1.2 : 1.0;
      const rise = p * 26;
      const key = b.kind === 'spicy' ? 'fx_bubble_spicy' : b.kind === 'burp' ? 'fx_bubble_burp' : 'fx_bubble_yummy';
      const img = assets?.get(key);
      ctx.save();
      ctx.globalAlpha = p > 0.75 ? Math.max(0, (1 - p) / 0.25) : 1;
      ctx.translate(b.x, b.y - camY - rise);
      ctx.scale(scale, scale);
      if (img) {
        ctx.drawImage(img, -30, -44, 60, 45);
      } else {
        ctx.fillStyle = '#fff8e8';
        ctx.strokeStyle = '#3A2012';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(-28, -28, 56, 24, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#3A2012';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(b.kind === 'spicy' ? '辣喷火!' : b.kind === 'burp' ? '嗝~★' : '真香!', 0, -12);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    for (const f of this.floats) {
      const p = 1 - f.life / f.maxLife;
      const alpha = p < 0.7 ? 1 : (1 - p) / 0.3;
      const sc = f.crit && p < 0.2 ? 0.8 + p * 2.2 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(f.x, f.y - camY);
      ctx.scale(sc, sc);
      ctx.font = f.crit ? 'bold 18px sans-serif' : f.small ? 'bold 11px sans-serif' : 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      if (typeof ctx.strokeText === 'function') {
        ctx.strokeStyle = '#3A2012';
        ctx.lineWidth = f.crit ? 4 : 3;
        ctx.strokeText(f.text, 0, 0);
      }
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawScreenFx(ctx: CanvasRenderingContext2D): void {
    for (const c of this.coins) {
      const t = Math.min(1, c.t);
      const x = (1 - t) * (1 - t) * c.sx + 2 * (1 - t) * t * c.cx + t * t * c.tx;
      const y = (1 - t) * (1 - t) * c.sy + 2 * (1 - t) * t * c.cy + t * t * c.ty;
      ctx.fillStyle = '#ffd24a';
      ctx.strokeStyle = '#3A2012';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (this.banner) {
      const p = 1 - this.banner.life / this.banner.maxLife;
      const alpha = p < 0.12 ? p / 0.12 : p > 0.8 ? (1 - p) / 0.2 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = 'rgba(42,18,8,0.88)';
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(36, 286, 468, 52, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe699';
      ctx.font = 'bold 21px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(this.banner.text, 270, 319);
      ctx.restore();
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,250,220,${this.flash * 4})`;
      ctx.fillRect(0, 0, 540, 960);
    }
  }
}
