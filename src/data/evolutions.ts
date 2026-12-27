import type { DishEvolutionId, FacilityId } from '../core/types';

export type EvolutionMode = 'unordered' | 'ordered';

export interface DishEvolutionRecipe {
  id: DishEvolutionId;
  originDishId: FacilityId;
  mode: EvolutionMode;
  required: FacilityId[];
  name: string;
  enabled: boolean;
  effectText: string;
  badgeChar: string;
  badgeColor: string;
}

export const DISH_EVOLUTIONS: DishEvolutionRecipe[] = [
  {
    id: 'evo_cumin_fire_bao',
    originDishId: 'stove_baozi',
    mode: 'unordered',
    required: ['proc_cumin', 'proc_flame'],
    name: '孜然火烤包',
    enabled: true,
    effectText: '首击向附近目标追加 20% 余火',
    badgeChar: '烤',
    badgeColor: '#d4542a',
  },
  {
    id: 'evo_volcano_bao',
    originDishId: 'stove_baozi',
    mode: 'ordered',
    required: ['proc_flame', 'proc_fryer'],
    name: '火山爆浆包',
    enabled: true,
    effectText: '油炸溅射半径 ×1.2',
    badgeChar: '熔',
    badgeColor: '#ff6a1a',
  },
  {
    id: 'evo_crispy_flame_bao',
    originDishId: 'stove_baozi',
    mode: 'ordered',
    required: ['proc_fryer', 'proc_flame'],
    name: '脆皮火焰包',
    enabled: true,
    effectText: '燃烧时间延长 1 秒',
    badgeChar: '脆',
    badgeColor: '#e0a040',
  },
  {
    id: 'evo_crystal_chew_xl',
    originDishId: 'stove_xiaolong',
    mode: 'ordered',
    required: ['proc_ice', 'proc_mallet'],
    name: '冰晶弹牙包',
    enabled: true,
    effectText: '首次命中额外 +12 冰量',
    badgeChar: '弹',
    badgeColor: '#7ad7ff',
  },
  {
    id: 'evo_ice_shell_xl',
    originDishId: 'stove_xiaolong',
    mode: 'ordered',
    required: ['proc_mallet', 'proc_ice'],
    name: '冰壳小笼',
    enabled: true,
    effectText: '冰爽减速延长 1 秒',
    badgeChar: '壳',
    badgeColor: '#b8ecff',
  },
  {
    id: 'evo_flame_bone',
    originDishId: 'stove_bone',
    mode: 'unordered',
    required: ['proc_mallet', 'proc_flame'],
    name: '烈焰大骨',
    enabled: true,
    effectText: '穿透上限 +1',
    badgeChar: '焰',
    badgeColor: '#ff8a3a',
  },
  {
    id: 'evo_hell_hotpot',
    originDishId: 'stove_hotpot',
    mode: 'unordered',
    required: ['proc_stinky', 'proc_fryer'],
    name: '地狱臭锅',
    enabled: true,
    effectText: '首次命中额外 +1 层臭味',
    badgeChar: '狱',
    badgeColor: '#9ef066',
  },
  {
    id: 'evo_crystal_xl',
    originDishId: 'stove_xiaolong',
    mode: 'unordered',
    required: ['proc_spotlight', 'proc_cumin'],
    name: '水晶小笼',
    enabled: true,
    effectText: '本份暴击率 +8%',
    badgeChar: '晶',
    badgeColor: '#f0b8ff',
  },
];

export function evolutionName(id: DishEvolutionId): string {
  return DISH_EVOLUTIONS.find((r) => r.id === id)?.name ?? id;
}

export function evolutionRecipe(id: DishEvolutionId): DishEvolutionRecipe | undefined {
  return DISH_EVOLUTIONS.find((r) => r.id === id);
}

function hasOrderedSubsequence(seq: readonly FacilityId[], required: readonly FacilityId[]): boolean {
  let i = 0;
  for (const step of seq) {
    if (step === required[i]) i += 1;
    if (i >= required.length) return true;
  }
  return required.length === 0;
}

export function matchEvolution(
  originDishId: FacilityId,
  processedTypes: readonly FacilityId[],
): DishEvolutionRecipe | undefined {
  for (const recipe of DISH_EVOLUTIONS) {
    if (!recipe.enabled) continue;
    if (recipe.originDishId !== originDishId) continue;
    if (recipe.mode === 'unordered') {
      if (recipe.required.every((id) => processedTypes.includes(id))) return recipe;
    } else if (hasOrderedSubsequence(processedTypes, recipe.required)) {
      return recipe;
    }
  }
  return undefined;
}
