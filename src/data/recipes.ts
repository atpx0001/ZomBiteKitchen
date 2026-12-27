import type { RecipeId } from '../core/types';

export interface RecipeDef {
  id: RecipeId;
  name: string;
  desc: string;
}

export const RECIPES: Record<RecipeId, RecipeDef> = {
  laoganma: { id: 'laoganma', name: '老干妈信仰', desc: '点火阈值降至 12，燃烧伤 +55%' },
  double_cheese: { id: 'double_cheese', name: '双倍芝士', desc: '油炸半径 +30%，溅射 60%→78%' },
  kitchen_hustle: { id: 'kitchen_hustle', name: '后厨内卷', desc: '灶台与物流速度 +25%' },
  clean_plate_tip: { id: 'clean_plate_tip', name: '光盘双倍小费', desc: '吃货小费 +45%' },
  stale_baguette: { id: 'stale_baguette', name: '隔夜法棍', desc: '初始劲道 +22，穿透衰减降至 0.95' },
  free_refill: { id: 'free_refill', name: '免费续杯', desc: '投掷 25% 概率不消耗库存' },
  iced_cola: { id: 'iced_cola', name: '冰镇快乐水', desc: '结冰 2.5s，破冰倍率 2.2×' },
  stinky_mania: { id: 'stinky_mania', name: '越臭越上头', desc: '传染半径 115，叠层 8，臭伤 +40%' },
  insta_food: { id: 'insta_food', name: '网红打卡点', desc: '暴击率 +15%，暴击倍率 +0.45' },
  secret_wok: { id: 'secret_wok', name: '祖传秘制颠勺', desc: '大招 CD -30%，颠勺 8.5s，试吃雨 18 盒' },
  steel_awning: { id: 'steel_awning', name: '加固遮阳棚', desc: '耐久上限 +40 并回复，啃咬伤 -25%' },
  group_delivery: { id: 'group_delivery', name: '外卖拼好饭', desc: '每第 4 次投掷双倍复制' },
};

export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];
