import type { FacilityCategory, FacilityId, Quality } from '../core/types';

export interface FacilityDef {
  id: FacilityId;
  name: string;
  category: FacilityCategory;
  quality: Quality;
  price: number;
  shopPool: boolean;
  aisle: boolean;
}

export const FACILITIES: Record<FacilityId, FacilityDef> = {
  stove_baozi: { id: 'stove_baozi', name: '大肉包子铺', category: 'stove', quality: 'white', price: 8, shopPool: true, aisle: false },
  stove_xiaolong: { id: 'stove_xiaolong', name: '小笼包蒸笼', category: 'stove', quality: 'green', price: 12, shopPool: true, aisle: false },
  stove_bone: { id: 'stove_bone', name: '铁板大骨灶', category: 'stove', quality: 'blue', price: 18, shopPool: true, aisle: false },
  stove_hotpot: { id: 'stove_hotpot', name: '滚烫火锅炉', category: 'stove', quality: 'purple', price: 26, shopPool: true, aisle: false },
  belt_normal: { id: 'belt_normal', name: '普通传送带', category: 'logistics', quality: 'white', price: 2, shopPool: false, aisle: true },
  belt_turbo: { id: 'belt_turbo', name: '涡轮快餐带', category: 'logistics', quality: 'green', price: 12, shopPool: true, aisle: true },
  splitter: { id: 'splitter', name: '旋转分流器', category: 'logistics', quality: 'blue', price: 18, shopPool: true, aisle: true },
  portal: { id: 'portal', name: '飞饼传菜口', category: 'logistics', quality: 'purple', price: 26, shopPool: true, aisle: true },
  proc_cumin: { id: 'proc_cumin', name: '孜然撒料台', category: 'processor', quality: 'white', price: 8, shopPool: true, aisle: true },
  proc_flame: { id: 'proc_flame', name: '变态辣喷火灶', category: 'processor', quality: 'green', price: 12, shopPool: true, aisle: true },
  proc_ice: { id: 'proc_ice', name: '刨冰冷风机', category: 'processor', quality: 'green', price: 12, shopPool: true, aisle: true },
  proc_fryer: { id: 'proc_fryer', name: '黄金油炸锅', category: 'processor', quality: 'blue', price: 18, shopPool: true, aisle: true },
  proc_mallet: { id: 'proc_mallet', name: '手工揉面锤', category: 'processor', quality: 'blue', price: 18, shopPool: true, aisle: true },
  proc_stinky: { id: 'proc_stinky', name: '臭豆腐发酵缸', category: 'processor', quality: 'blue', price: 18, shopPool: true, aisle: true },
  proc_spotlight: { id: 'proc_spotlight', name: '米其林摆盘灯', category: 'processor', quality: 'purple', price: 26, shopPool: true, aisle: false },
  proc_cat: { id: 'proc_cat', name: '招财猫收银台', category: 'processor', quality: 'gold', price: 36, shopPool: true, aisle: true },
  srv_runner: { id: 'srv_runner', name: '快手跑堂', category: 'server', quality: 'white', price: 8, shopPool: true, aisle: false },
  srv_frisbee: { id: 'srv_frisbee', name: '飞盘杂技师', category: 'server', quality: 'green', price: 12, shopPool: true, aisle: false },
  srv_catapult: { id: 'srv_catapult', name: '大勺投石手', category: 'server', quality: 'blue', price: 18, shopPool: true, aisle: false },
  srv_sniper: { id: 'srv_sniper', name: '铁板狙击厨神', category: 'server', quality: 'purple', price: 26, shopPool: true, aisle: false },
  srv_ramen: { id: 'srv_ramen', name: '拉面甩面大师', category: 'server', quality: 'gold', price: 36, shopPool: true, aisle: false },
};

export const FACILITY_IDS = Object.keys(FACILITIES) as FacilityId[];
export const SHOP_POOL_IDS = FACILITY_IDS.filter((id) => FACILITIES[id].shopPool);

export function starIndex(star: 1 | 2 | 3): 0 | 1 | 2 {
  return (star - 1) as 0 | 1 | 2;
}

export function stoveInterval(id: FacilityId, star: 1 | 2 | 3): number {
  const i = starIndex(star);
  if (id === 'stove_baozi') return [1.8, 1.5, 1.2][i]!;
  if (id === 'stove_xiaolong') return [0.95, 0.78, 0.62][i]!;
  if (id === 'stove_bone') return [2.6, 2.2, 1.8][i]!;
  if (id === 'stove_hotpot') return [2.4, 2.0, 1.6][i]!;
  return 1.8;
}

export function stoveTaste(id: FacilityId, star: 1 | 2 | 3): number {
  const i = starIndex(star);
  if (id === 'stove_baozi') return [18, 30, 48][i]!;
  if (id === 'stove_xiaolong') return [11, 18, 29][i]!;
  if (id === 'stove_bone') return [36, 62, 100][i]!;
  if (id === 'stove_hotpot') return [34, 58, 96][i]!;
  return 18;
}

export function beltSpeed(id: FacilityId, star: 1 | 2 | 3): number {
  const i = starIndex(star);
  if (id === 'belt_normal') return 1.6;
  if (id === 'belt_turbo') return [2.56, 3.2, 4.0][i]!;
  if (id === 'splitter') return [2.0, 2.6, 3.4][i]!;
  if (id === 'portal') return 1.6;
  return 1.6;
}

export function serverRange(id: FacilityId): number {
  if (id === 'srv_runner') return 560;
  if (id === 'srv_frisbee') return 500;
  if (id === 'srv_catapult') return 640;
  if (id === 'srv_sniper') return 720;
  if (id === 'srv_ramen') return 580;
  return 560;
}

export function serverFireRate(id: FacilityId, star: 1 | 2 | 3): number {
  if (id === 'srv_runner') return star === 3 ? 2.0 : 1.4;
  if (id === 'srv_frisbee') return 1.1;
  if (id === 'srv_catapult') return 0.75;
  if (id === 'srv_sniper') return 0.65;
  if (id === 'srv_ramen') return star === 3 ? 4.0 : 2.8;
  return 1.4;
}

export function serverMag(id: FacilityId): number {
  if (id === 'srv_runner') return 10;
  if (id === 'srv_frisbee') return 12;
  if (id === 'srv_catapult') return 8;
  if (id === 'srv_sniper') return 8;
  if (id === 'srv_ramen') return 16;
  return 10;
}

export function serverTasteMult(id: FacilityId, star: 1 | 2 | 3): number {
  const i = starIndex(star);
  if (id === 'srv_runner') return [1.0, 1.35, 1.85][i]!;
  if (id === 'srv_frisbee') return [0.62, 0.82, 1.1][i]!;
  if (id === 'srv_catapult') return [1.45, 2.0, 2.75][i]!;
  if (id === 'srv_sniper') return [1.9, 2.65, 3.7][i]!;
  if (id === 'srv_ramen') return [0.85, 1.15, 1.6][i]!;
  return 1;
}

export function refundValue(id: FacilityId, star: 1 | 2 | 3): number {
  const price = FACILITIES[id].price;
  if (id === 'belt_normal') return 2;
  if (star === 1) return price;
  if (star === 2) return price * 3;
  return price * 9;
}

export function catNeed(star: 1 | 2 | 3): number {
  return [5, 3, 2][starIndex(star)]!;
}

export function catCap(star: 1 | 2 | 3): number {
  return [20, 35, 55][starIndex(star)]!;
}

export function spotlightLen(star: 1 | 2 | 3): number {
  return [3, 4, 5][starIndex(star)]!;
}

export type FacilityPlacementZone = 'counter_row0' | 'kitchen_grid';

export interface FacilityDetailSpec {
  id: FacilityId;
  placementZone: FacilityPlacementZone;
  placementLabel: string;
  summary: string;
  directionHint: string;
  starLines: [string, string, string];
  star3Bonus: string;
}

export const FACILITY_DETAILS: Record<FacilityId, FacilityDetailSpec> = {
  stove_baozi: {
    id: 'stove_baozi',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格',
    summary: '均衡产大肉包，百搭起手灶台',
    directionHint: '沿朝向吐餐，出口被占时暂存 1 份',
    starLines: ['1★ 间隔 1.8s · 美味 18', '2★ 间隔 1.5s · 美味 30', '3★ 间隔 1.2s · 美味 48'],
    star3Bonus: '25% 额外吐双黄大肉包（美味 ×1.5）',
  },
  stove_xiaolong: {
    id: 'stove_xiaolong',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格',
    summary: '极速产小笼包，高频铺状态',
    directionHint: '沿朝向高频出餐，出口被占暂停蓄力',
    starLines: ['1★ 间隔 0.95s · 美味 11', '2★ 间隔 0.78s · 美味 18', '3★ 间隔 0.62s · 美味 29'],
    star3Bonus: '自带颜值 glamour +10',
  },
  stove_bone: {
    id: 'stove_bone',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格',
    summary: '高美味+天生劲道，破甲专克',
    directionHint: '沿朝向吐餐，自带高劲道破甲',
    starLines: ['1★ 间隔 2.6s · 美味 36 · 劲道 30', '2★ 间隔 2.2s · 美味 62 · 劲道 48', '3★ 间隔 1.8s · 美味 100 · 劲道 72'],
    star3Bonus: '首次穿透不衰减',
  },
  stove_hotpot: {
    id: 'stove_hotpot',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格',
    summary: '自带辣度+热量，爆辣油炸核心',
    directionHint: '沿朝向吐餐，兼带辣度与油脂',
    starLines: [
      '1★ 间隔 2.4s · 美味 34 · 辣 28 · 油 20',
      '2★ 间隔 2.0s · 美味 58 · 辣 42 · 油 32',
      '3★ 间隔 1.6s · 美味 96 · 辣 60 · 油 48',
    ],
    star3Bonus: '命中留 2s 辣油池',
  },
  belt_normal: {
    id: 'belt_normal',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '基础传送带，2金/格可划线连铺',
    directionHint: '按箭头单槽输送，支持轮询合流',
    starLines: ['1★ 常驻 2g · 运速 1.6 格/秒（不升星）', '2★ 常驻基础带，不参与升星', '3★ 常驻基础带，不参与升星'],
    star3Bonus: '常驻基础带，不参与升星',
  },
  belt_turbo: {
    id: 'belt_turbo',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '运速+60%，高密产线防堵车',
    directionHint: '按箭头单槽高速输送，可升星',
    starLines: ['1★ 运速 2.56 格/秒', '2★ 运速 3.20 格/秒', '3★ 运速 4.00 格/秒'],
    star3Bonus: '经过美味 ×1.12',
  },
  splitter: {
    id: 'splitter',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '1进3出轮询分餐，多炮均衡供餐',
    directionHint: '背面唯一入口，前/左/右 3 口轮询输出',
    starLines: ['1★ 运速 2.0 格/秒', '2★ 运速 2.6 格/秒', '3★ 运速 3.4 格/秒'],
    star3Bonus: '每分流 4 份免费复制 1 份',
  },
  portal: {
    id: 'portal',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '成对放置，跨格瞬移飞饼传菜',
    directionHint: '单口购入，选中切 in/out 与出口朝向，最多激活 2 对',
    starLines: ['1★ 成对最高星级 美味 ×1.0', '2★ 成对最高星级 美味 ×1.15', '3★ 成对最高星级 美味 ×1.35'],
    star3Bonus: '额外颜值 glamour +15',
  },
  proc_cumin: {
    id: 'proc_cumin',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '经过美食美味度大幅提升',
    directionHint: '美食经过自动撒料，同份限 1 次',
    starLines: ['1★ 美味 +10', '2★ 美味 +22', '3★ 美味 +42'],
    star3Bonus: '额外美味 ×1.15',
  },
  proc_flame: {
    id: 'proc_flame',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '叠加辣度，灼烧并配合冰爽爆发',
    directionHint: '美食经过喷火加辣，同份限 1 次',
    starLines: ['1★ 辣 +22 · 美味 +4', '2★ 辣 +38 · 美味 +10', '3★ 辣 +60 · 美味 +18'],
    star3Bonus: '点火阈值降至 10',
  },
  proc_ice: {
    id: 'proc_ice',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '叠加冰爽减速/冰冻，配合爆辣',
    directionHint: '美食经过吹冷加冰，同份限 1 次',
    starLines: ['1★ 冰爽 +24', '2★ 冰爽 +42', '3★ 冰爽 +65'],
    star3Bonus: '命中附 r=55 减速光环',
  },
  proc_fryer: {
    id: 'proc_fryer',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '增加热量范围爆炸+美味倍率',
    directionHint: '美食经过油炸增香，同份限 1 次',
    starLines: ['1★ 油 +22 · 美味 ×1.25', '2★ 油 +38 · 美味 ×1.45', '3★ 油 +58 · 美味 ×1.75'],
    star3Bonus: '溅射比例 +15%',
  },
  proc_mallet: {
    id: 'proc_mallet',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '大幅加劲道，穿透挑食牙口甲',
    directionHint: '美食经过捶打提劲道，同份限 1 次',
    starLines: ['1★ 劲道 +26 · 美味 +8', '2★ 劲道 +45 · 美味 +16', '3★ 劲道 +75 · 美味 +28'],
    star3Bonus: '穿透上限 4 → 6',
  },
  proc_stinky: {
    id: 'proc_stinky',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '附加臭香云，持续叠层并传染',
    directionHint: '美食经过腌制加臭香，同份限 1 次',
    starLines: ['1★ 臭香 +20 · 美味 +6', '2★ 臭香 +38 · 美味 +14', '3★ 臭香 +60 · 美味 +24'],
    star3Bonus: '命中直接叠 2 层臭香',
  },
  proc_spotlight: {
    id: 'proc_spotlight',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（非占道）',
    summary: '射出光束跨线加颜值暴击与美味',
    directionHint: '沿朝向照射光束，不占轨道；多灯可叠加，同灯限 1 次',
    starLines: [
      '1★ 照 3 格 · 颜值 +18 · 美味 ×1.18',
      '2★ 照 4 格 · 颜值 +32 · 美味 ×1.32',
      '3★ 正反双向各照 3 格 · 颜值 +52 · 美味 ×1.55',
    ],
    star3Bonus: '正反双向各照 3 格',
  },
  proc_cat: {
    id: 'proc_cat',
    placementZone: 'kitchen_grid',
    placementLabel: '7×5 后厨网格（过道）',
    summary: '每过若干份美食叮当吐+1金币',
    directionHint: '不同美食经过计数吐币，同份限 1 次',
    starLines: ['1★ 每 5 份 +1g · 单波上限 20g', '2★ 每 3 份 +1g · 单波上限 35g', '3★ 每 2 份 +1g · 单波上限 55g'],
    star3Bonus: '额外美味 ×1.20',
  },
  srv_runner: {
    id: 'srv_runner',
    placementZone: 'counter_row0',
    placementLabel: '第 0 行出餐柜台',
    summary: '全能单点快投，稳健过渡',
    directionHint: '仅接正下方朝北送餐，跨列二维索敌',
    starLines: [
      '1★ 射程 560 · 容弹 10 · 射速 1.4/s · 倍率 1.0',
      '2★ 射程 560 · 容弹 10 · 射速 1.4/s · 倍率 1.35',
      '3★ 射程 560 · 容弹 10 · 射速 2.0/s · 倍率 1.85',
    ],
    star3Bonus: '射速升至 2.0/s',
  },
  srv_frisbee: {
    id: 'srv_frisbee',
    placementZone: 'counter_row0',
    placementLabel: '第 0 行出餐柜台',
    summary: '一次扇形甩出3份餐盘散射',
    directionHint: '仅接正下方朝北送餐，扇形散射',
    starLines: [
      '1★ 射程 500 · 射速 1.1/s · 容弹 12 · 3 枚倍率 0.62',
      '2★ 射程 500 · 射速 1.1/s · 容弹 12 · 3 枚倍率 0.82',
      '3★ 射程 500 · 射速 1.1/s · 容弹 12 · 3 枚倍率 1.10',
    ],
    star3Bonus: '散射增至 5 枚',
  },
  srv_catapult: {
    id: 'srv_catapult',
    placementZone: 'counter_row0',
    placementLabel: '第 0 行出餐柜台',
    summary: '高弧抛物线重砸，自带AOE爆炸',
    directionHint: '仅接正下方朝北送餐，抛物线范围砸击',
    starLines: [
      '1★ 射程 640 · 射速 0.75/s · 容弹 8 · r=75 倍率 1.45',
      '2★ 射程 640 · 射速 0.75/s · 容弹 8 · r=75 倍率 2.0',
      '3★ 射程 640 · 射速 0.75/s · 容弹 8 · r=75 倍率 2.75',
    ],
    star3Bonus: 'AOE 半径 75 → 105',
  },
  srv_sniper: {
    id: 'srv_sniper',
    placementZone: 'counter_row0',
    placementLabel: '第 0 行出餐柜台',
    summary: '超远射程红线瞄准，破甲点杀',
    directionHint: '仅接正下方朝北送餐，优先瞄准 VIP',
    starLines: [
      '1★ 射程 720 · 射速 0.65/s · 容弹 8 · 劲道 +25 · 倍率 1.9',
      '2★ 射程 720 · 射速 0.65/s · 容弹 8 · 劲道 +25 · 倍率 2.65',
      '3★ 射程 720 · 射速 0.65/s · 容弹 8 · 劲道 +25 · 倍率 3.7',
    ],
    star3Bonus: '对 Boss 与 VIP ×1.35',
  },
  srv_ramen: {
    id: 'srv_ramen',
    placementZone: 'counter_row0',
    placementLabel: '第 0 行出餐柜台',
    summary: '极高速连发弹幕，后期主C',
    directionHint: '仅接正下方朝北送餐，高速连发',
    starLines: [
      '1★ 射程 580 · 容弹 16 · 射速 2.8/s · 倍率 0.85',
      '2★ 射程 580 · 容弹 16 · 射速 2.8/s · 倍率 1.15',
      '3★ 射程 580 · 容弹 16 · 射速 4.0/s · 倍率 1.60',
    ],
    star3Bonus: '每 5 投免耗连发 2 份',
  },
};

export function getFacilityDetail(id: FacilityId): FacilityDetailSpec {
  return FACILITY_DETAILS[id];
}

export function facilityDesc(id: FacilityId): string {
  return FACILITY_DETAILS[id].summary;
}
