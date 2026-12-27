import type { ZombieType } from '../core/types';

export interface ZombieDef {
  type: ZombieType;
  name: string;
  baseSatiety: number;
  speed: number;
  baseArmor: number;
  bite: number;
  tip: number;
  isBoss: boolean;
}

export const ZOMBIES: Record<ZombieType, ZombieDef> = {
  drooler: { type: 'drooler', name: '流口水小饿鬼', baseSatiety: 32, speed: 46, baseArmor: 0, bite: 4, tip: 3, isBoss: false },
  scooter: { type: 'scooter', name: '平衡车外卖僵尸', baseSatiety: 26, speed: 84, baseArmor: 0, bite: 5, tip: 4, isBoss: false },
  fatty: { type: 'fatty', name: '铁胃大胖子', baseSatiety: 95, speed: 28, baseArmor: 8, bite: 8, tip: 7, isBoss: false },
  critic: { type: 'critic', name: '挑食美食评委', baseSatiety: 62, speed: 38, baseArmor: 30, bite: 7, tip: 6, isBoss: false },
  group_buyer: { type: 'group_buyer', name: '团购干饭小队', baseSatiety: 22, speed: 54, baseArmor: 0, bite: 3, tip: 2, isBoss: false },
  boss_glutton: { type: 'boss_glutton', name: '大胃王食神', baseSatiety: 950, speed: 30, baseArmor: 15, bite: 12, tip: 35, isBoss: true },
  boss_woktank: { type: 'boss_woktank', name: '霸王餐铁锅战车', baseSatiety: 3600, speed: 24, baseArmor: 55, bite: 16, tip: 55, isBoss: true },
  boss_emperor: { type: 'boss_emperor', name: '满汉全席食评帝王', baseSatiety: 11500, speed: 28, baseArmor: 65, bite: 20, tip: 100, isBoss: true },
};
