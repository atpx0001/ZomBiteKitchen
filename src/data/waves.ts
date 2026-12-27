import type { SpawnEvent, ZombieType } from '../core/types';

function pushLine(out: SpawnEvent[], time: number, type: ZombieType, count: number, startCol: number, dt: number): number {
  let t = time;
  for (let i = 0; i < count; i += 1) {
    out.push({ time: t, type, col: (startCol + i) % 7 });
    t += dt;
  }
  return t;
}

function waveCount(wave: number): number {
  if (wave <= 3) return 5 + wave;
  if (wave <= 5) return 6 + wave;
  if (wave <= 9) return 14 + wave;
  if (wave === 10) return 15;
  if (wave <= 19) return 11 + wave;
  if (wave === 20) return 20;
  if (wave <= 29) return 17 + wave;
  return 24;
}

export function buildWaveSpawns(wave: number): SpawnEvent[] {
  const out: SpawnEvent[] = [];
  const interval = wave <= 5 ? 1.55 : wave <= 10 ? 1.05 : wave <= 20 ? 0.8 : 0.62;
  if (wave === 10) {
    out.push({ time: 0.4, type: 'boss_glutton', col: 3 });
    pushLine(out, 1.2, 'drooler', 7, 0, interval);
    pushLine(out, 2.0, 'scooter', 4, 2, interval);
    pushLine(out, 3.0, 'group_buyer', 3, 4, 0.32);
    return out;
  }
  if (wave === 20) {
    out.push({ time: 0.4, type: 'boss_woktank', col: 3 });
    pushLine(out, 1.0, 'critic', 5, 1, interval);
    pushLine(out, 1.6, 'fatty', 4, 0, interval);
    pushLine(out, 2.2, 'group_buyer', 10, 2, 0.26);
    return out;
  }
  if (wave === 30) {
    out.push({ time: 0.4, type: 'boss_emperor', col: 3 });
    pushLine(out, 1.0, 'critic', 5, 0, interval);
    pushLine(out, 1.4, 'fatty', 4, 3, interval);
    pushLine(out, 1.8, 'scooter', 5, 1, interval);
    pushLine(out, 2.2, 'group_buyer', 9, 2, 0.24);
    return out;
  }

  const total = waveCount(wave);
  let remaining = total;
  let t = 0.35;
  // W1–W2: drooler only. W3 first introduces scooter (preview hint only; spawn table unchanged).
  if (wave <= 2) {
    pushLine(out, t, 'drooler', remaining, 1, interval);
    return out;
  }
  if (wave <= 5) {
    const scooters = wave - 1;
    remaining -= scooters;
    t = pushLine(out, t, 'drooler', remaining, 0, interval);
    pushLine(out, t, 'scooter', scooters, 3, interval);
    return out;
  }
  if (wave <= 9) {
    const groups = 4;
    const fatties = wave >= 7 ? 2 : 1;
    const critics = wave >= 8 ? 2 : 1;
    const scooters = 4;
    remaining -= groups + fatties + critics + scooters;
    t = pushLine(out, t, 'drooler', Math.max(2, remaining), 0, interval);
    t = pushLine(out, t, 'scooter', scooters, 2, interval);
    t = pushLine(out, t, 'group_buyer', groups, 4, 0.3);
    t = pushLine(out, t, 'fatty', fatties, 1, interval);
    pushLine(out, t, 'critic', critics, 5, interval);
    return out;
  }
  const groups = wave >= 21 ? 9 : 6;
  const fatties = wave >= 21 ? 5 : 3;
  const critics = wave >= 16 ? 5 : 3;
  const scooters = wave >= 21 ? 7 : 5;
  remaining -= groups + fatties + critics + scooters;
  t = pushLine(out, t, 'drooler', Math.max(4, remaining), 0, interval);
  t = pushLine(out, t, 'scooter', scooters, 1, interval);
  t = pushLine(out, t, 'group_buyer', groups, 3, 0.28);
  t = pushLine(out, t, 'fatty', fatties, 2, interval);
  pushLine(out, t, 'critic', critics, 4, interval);
  return out;
}

export const WAVE_SPAWNS: SpawnEvent[][] = Array.from({ length: 30 }, (_, i) => buildWaveSpawns(i + 1));
