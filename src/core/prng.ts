export interface Prng {
  seed: number;
  next(): number;
  int(maxExclusive: number): number;
  range(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
}

export function mulberry32(seed: number): Prng {
  let state = seed >>> 0;
  const api: Prng = {
    get seed() {
      return state;
    },
    set seed(value: number) {
      state = value >>> 0;
    },
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(maxExclusive: number) {
      if (maxExclusive <= 0) return 0;
      return Math.floor(api.next() * maxExclusive);
    },
    range(min: number, max: number) {
      return min + api.next() * (max - min);
    },
    pick<T>(items: readonly T[]): T {
      const item = items[api.int(items.length)];
      if (item === undefined) {
        throw new Error('prng.pick on empty list');
      }
      return item;
    },
  };
  return api;
}
