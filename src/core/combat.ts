import {
  BITE_INTERVAL,
  cellCenter,
  COMBO_WINDOW_SEC,
  COUNTER_DEFENSE_Y,
  FINAL_OIL_RADIUS_CAP,
  FIXED_DT,
  MAX_PROJECTILES,
  MAX_ZOMBIES,
  RAIN_HIT_RADIUS,
  SATISFIED_ANIM_BOSS,
  SATISFIED_ANIM_NORMAL,
  armorBonus,
  scaleBite,
  scaleBossSatiety,
  scaleWave,
  scaleZombieSpeed,
  SPAWN_Y,
  colCenterX,
  V23_FLAGS,
} from './constants';
import type { Prng } from './prng';
import type {
  CombatVisualEvent,
  DishEntity,
  DishEvolutionId,
  DishStats,
  FacilityId,
  FacilityInstance,
  ProjectileState,
  RecipeId,
  SampleRainDropState,
  SpicyPoolState,
  ZombieState,
} from './types';
import { serverFireRate, serverMag, serverRange, serverTasteMult } from '../data/facilities';
import { ZOMBIES } from '../data/zombies';

export interface CombatWorld {
  wave: number;
  simTime: number;
  recipes: RecipeId[];
  gold: number;
  signboardHp: number;
  signboardMaxHp: number;
  vipZombieId: number | null;
  wokFrenzyTimer: number;
  facilities: FacilityInstance[];
  zombies: ZombieState[];
  projectiles: ProjectileState[];
  spicyPools: SpicyPoolState[];
  sampleRainDrops: SampleRainDropState[];
  nextZombieId: number;
  nextProjectileId: number;
  nextPoolId: number;
  prng: Prng;
  events: CombatVisualEvent[];
  stats: { fedCount: number; totalGoldEarned: number; totalDishesThrown: number };
  rainImpacts: Array<{ x: number; y: number }>;
  waveFlavorDealt?: Record<string, number>;
  rainFlavor?: 'spice' | 'oil' | 'stink' | 'chew' | 'glamour' | 'chill' | 'plain';
  spawnSerial?: number;
  comboCount?: number;
  comboTimer?: number;
  waveMaxCombo?: number;
  waveFedCount?: number;
  waveTotalCount?: number;
  unattributedSatiety?: number;
  pendingComboTier?: 0 | 3 | 5 | 10;
}

function hasRecipe(world: CombatWorld, id: RecipeId): boolean {
  return world.recipes.includes(id);
}

export function spawnZombie(
  world: CombatWorld,
  type: ZombieState['type'],
  col: number,
  opts?: { summon?: boolean },
): ZombieState | null {
  if (world.zombies.filter((z) => !z.satisfied).length >= MAX_ZOMBIES) return null;
  const def = ZOMBIES[type];
  const maxSatiety = def.isBoss
    ? scaleBossSatiety(def.baseSatiety, world.wave)
    : Math.round(def.baseSatiety * scaleWave(world.wave));
  const armor = def.baseArmor + armorBonus(world.wave);
  const z: ZombieState = {
    id: world.nextZombieId,
    type,
    isBoss: def.isBoss,
    x: colCenterX(Math.max(0, Math.min(6, col))),
    y: SPAWN_Y,
    speed: scaleZombieSpeed(def.speed, world.wave),
    satiety: 0,
    maxSatiety,
    armor,
    maxArmor: armor,
    biteDamage: scaleBite(def.bite, world.wave),
    biteTimer: 0,
    baseTip: def.tip,
    burnTimer: 0,
    burnTickTimer: 0,
    burnDps: 0,
    chillTimer: 0,
    chillMeter: 0,
    freezeTimer: 0,
    freezeImmuneTimer: 0,
    stinkStacks: 0,
    stinkTimer: 0,
    stinkTickTimer: 0,
    bossSkillTimer: type === 'boss_glutton' ? 7 : type === 'boss_emperor' ? 8 : 0,
    enraged: false,
    satisfied: false,
    satisfiedAnimTimer: 0,
    hasteTimer: 0,
    slipTimer: 0,
    slipCooldown: 0,
    impressedByGlamour: false,
  };
  world.nextZombieId += 1;
  world.spawnSerial = (world.spawnSerial ?? 0) + 1;
  if (world.wave >= 6 && world.wave % 2 === 0 && !def.isBoss && world.spawnSerial === 3) {
    z.influencerTimer = 14;
  }
  world.zombies.push(z);
  if (opts?.summon && world.waveTotalCount !== undefined) world.waveTotalCount += 1;
  return z;
}

function living(world: CombatWorld): ZombieState[] {
  return world.zombies.filter((z) => !z.satisfied);
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

export function pickTarget(world: CombatWorld, server: FacilityInstance): ZombieState | null {
  const origin = cellCenter(server.col, server.row);
  const range = serverRange(server.facilityId);
  const inRange = living(world).filter((z) => dist(origin.x, origin.y, z.x, z.y) <= range);
  if (inRange.length === 0) return null;
  if (world.vipZombieId !== null) {
    const vip = inRange.find((z) => z.id === world.vipZombieId);
    if (vip) return vip;
  }
  return inRange.slice().sort((a, b) => b.y - a.y || a.id - b.id)[0] ?? null;
}

function cloneDish(dish: DishEntity): DishEntity {
  return {
    ...dish,
    stats: { ...dish.stats },
    appliedFacilityIds: dish.appliedFacilityIds.slice(),
    processedTypes: (dish.processedTypes ?? []).slice(),
    originDishId: dish.originDishId ?? 'stove_baozi',
  };
}

function dominantFlavor(stats: DishStats): 'none' | 'spice' | 'chill' | 'oil' | 'chew' | 'stink' | 'glamour' {
  const entries: Array<['spice' | 'chill' | 'oil' | 'chew' | 'stink' | 'glamour', number]> = [
    ['spice', stats.spice],
    ['chill', stats.chill],
    ['oil', stats.oil],
    ['chew', stats.chew],
    ['stink', stats.stink],
    ['glamour', stats.glamour],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0] && entries[0][1] > 0 ? entries[0][0] : 'none';
}

function igniteThreshold(world: CombatWorld, stats: DishStats): number {
  if (stats.igniteThresholdOverride !== undefined) return stats.igniteThresholdOverride;
  if (hasRecipe(world, 'laoganma')) return 12;
  return 20;
}

function comboTierFor(count: number): 0 | 3 | 5 | 10 {
  if (count >= 10) return 10;
  if (count >= 5) return 5;
  if (count >= 3) return 3;
  return 0;
}

function noteCombo(world: CombatWorld): void {
  if (!V23_FLAGS.comboFeedback) return;
  const timer = world.comboTimer ?? 0;
  const prev = world.comboCount ?? 0;
  const next = timer > 0 ? prev + 1 : 1;
  world.comboCount = next;
  world.comboTimer = COMBO_WINDOW_SEC;
  world.waveMaxCombo = Math.max(world.waveMaxCombo ?? 0, next);
  const prevTier = comboTierFor(prev);
  const nextTier = comboTierFor(next);
  if (nextTier > prevTier) {
    world.pendingComboTier = Math.max(world.pendingComboTier ?? 0, nextTier) as 0 | 3 | 5 | 10;
  }
}

function satisfy(world: CombatWorld, z: ZombieState, bySpice: boolean): void {
  if (z.satisfied) return;
  z.satisfied = true;
  noteCombo(world);
  if (world.waveFedCount !== undefined) world.waveFedCount += 1;
  z.satisfiedAnimTimer = z.isBoss ? SATISFIED_ANIM_BOSS : SATISFIED_ANIM_NORMAL;
  const tipMult = hasRecipe(world, 'clean_plate_tip') ? 1.45 : 1;
  let tip = Math.round(z.baseTip * tipMult);
  if (z.impressedByGlamour) tip += 2;
  if (z.influencerTimer && z.influencerTimer > 0) {
    tip += 8 + Math.floor(world.wave * 0.6);
  }
  world.gold += tip;
  world.stats.fedCount += 1;
  world.stats.totalGoldEarned += tip;
  if (world.vipZombieId === z.id) world.vipZombieId = null;
  world.events.push({
    kind: 'zombie_satisfied',
    zombieId: z.id,
    zombieType: z.type,
    isBoss: z.isBoss,
    x: z.x,
    y: z.y,
    tipGold: tip,
    bySpice,
  });
}

function addSatiety(
  world: CombatWorld,
  z: ZombieState,
  amount: number,
  bySpice: boolean,
  attributed = false,
): void {
  if (z.satisfied || amount <= 0) return;
  if (!attributed) world.unattributedSatiety = (world.unattributedSatiety ?? 0) + amount;
  z.satiety += amount;
  if (z.type === 'boss_emperor' && !z.enraged && z.satiety >= z.maxSatiety * 0.5) {
    z.enraged = true;
    z.speed *= 1.45;
    world.events.push({ kind: 'boss_enrage', zombieId: z.id, x: z.x, y: z.y });
  }
  if (z.satiety >= z.maxSatiety) satisfy(world, z, bySpice);
}

export function applyHit(
  world: CombatWorld,
  z: ZombieState,
  stats: DishStats,
  tasteMult: number,
  opts: {
    ignoreArmor: boolean;
    isAoE: boolean;
    sourceServer?: FacilityId;
    sourceServerId?: number;
    star?: 1 | 2 | 3;
    vipOrBossBonus?: boolean;
    evolutionId?: DishEvolutionId;
  },
): { remainingChew: number; pierced: boolean } {
  if (z.satisfied) return { remainingChew: stats.chew, pierced: false };
  const pre = {
    chilled: z.chillTimer > 0,
    frozen: z.freezeTimer > 0,
    stinkStacks: z.stinkStacks,
  };
  let chew = stats.chew;
  if (opts.sourceServer === 'srv_sniper') chew += 25;
  let armorMult = 1;
  let pierced = false;
  let remainingChew = chew;
  let armor = z.armor;
  if (z.type === 'critic' && stats.glamour >= 25) {
    armor *= 0.5;
    z.impressedByGlamour = true;
    world.events.push({ kind: 'dish_process', col: 0, row: 0, facilityId: 'proc_spotlight', label: '米其林水准!', color: '#ffd24a' });
  }
  if (!opts.ignoreArmor) {
    if (chew <= armor) {
      armorMult = 1 - Math.min(0.65, armor / (armor + 25));
    } else {
      pierced = true;
      remainingChew = chew - Math.max(10, armor);
    }
  }
  let reactionMult = 1;
  const spiceTh = igniteThreshold(world, stats);
  if (stats.spice >= spiceTh && (pre.chilled || pre.frozen)) {
    reactionMult *= 2.2;
    z.freezeTimer = 0;
    z.chillTimer = 0;
    z.chillMeter = 0;
    world.events.push({ kind: 'reaction', reaction: 'steam', x: z.x, y: z.y, bonusAmount: 0 });
    if (z.type === 'boss_woktank') {
      z.armor = Math.max(0, z.armor - 10);
      world.events.push({ kind: 'armor_break', zombieId: z.id, x: z.x, y: z.y, reduced: 10, remainingArmor: z.armor });
    }
  }
  const iceBreak = hasRecipe(world, 'iced_cola') ? 2.2 : 1.75;
  if (chew >= 25 && pre.frozen) {
    reactionMult *= iceBreak;
    z.freezeTimer = 0;
    z.chillMeter = 0;
    z.freezeImmuneTimer = 2.5;
    world.events.push({ kind: 'reaction', reaction: 'shatter', x: z.x, y: z.y, bonusAmount: 0 });
    if (z.type === 'boss_woktank') {
      z.armor = Math.max(0, z.armor - 10);
      world.events.push({ kind: 'armor_break', zombieId: z.id, x: z.x, y: z.y, reduced: 10, remainingArmor: z.armor });
    }
  }
  let oilRadiusMult = 1;
  if (stats.oil > 0 && pre.stinkStacks > 0) {
    oilRadiusMult *= 1.35;
    world.events.push({ kind: 'reaction', reaction: 'oil_stink', x: z.x, y: z.y, bonusAmount: 0 });
  }
  let extraCrit = 0;
  if (stats.glamour >= 20 && (pre.chilled || pre.frozen)) {
    extraCrit = 0.25;
    world.events.push({ kind: 'reaction', reaction: 'insta_chill', x: z.x, y: z.y, bonusAmount: 0 });
  }
  const recipeCritBonus = hasRecipe(world, 'insta_food') ? 0.15 : 0;
  const recipeCritDmg = hasRecipe(world, 'insta_food') ? 0.45 : 0;
  const evoCrit =
    V23_FLAGS.dishEvolutionBonus && opts.evolutionId === 'evo_crystal_xl' ? 0.08 : 0;
  const critChance = Math.min(0.75, 0.05 + stats.glamour * 0.012 + recipeCritBonus + extraCrit + evoCrit);
  const critMult = 1.6 + stats.glamour * 0.01 + recipeCritDmg;
  const isCrit = world.prng.next() < critChance;
  let taste = stats.taste * tasteMult;
  if (opts.vipOrBossBonus) taste *= 1.35;
  const amount = Math.round(taste * armorMult * reactionMult * (isCrit ? critMult : 1));
  addSatiety(world, z, amount, false, opts.sourceServerId !== undefined);
  if (opts.sourceServerId !== undefined) {
    const srv = world.facilities.find((f) => f.id === opts.sourceServerId);
    if (srv && srv.category === 'server') srv.waveSatietyDealt += amount;
  }
  if (world.waveFlavorDealt) {
    const flavor = dominantFlavor(stats);
    world.waveFlavorDealt[flavor] = (world.waveFlavorDealt[flavor] ?? 0) + amount;
  }
  world.events.push({
    kind: 'hit',
    zombieId: z.id,
    x: z.x,
    y: z.y,
    amount,
    isCrit,
    isAoE: opts.isAoE,
    isPierce: pierced,
    dominantFlavor: dominantFlavor(stats),
  });

  if (stats.oil > 0) {
    const cheeseR = hasRecipe(world, 'double_cheese') ? 1.3 : 1;
    const splash = (hasRecipe(world, 'double_cheese') ? 0.78 : 0.6) + (stats.extraSplashRatio ?? 0);
    let radius = Math.min(145, 58 + stats.oil * 1.4) * cheeseR * oilRadiusMult;
    if (V23_FLAGS.dishEvolutionBonus && opts.evolutionId === 'evo_volcano_bao') radius *= 1.2;
    radius = Math.min(FINAL_OIL_RADIUS_CAP, radius);
    const extra = stats.oil > 0 && pre.stinkStacks > 0 ? Math.round(0.15 * pre.stinkStacks * stats.taste) : 0;
    for (const other of living(world)) {
      if (other.id === z.id) continue;
      if (dist(z.x, z.y, other.x, other.y) <= radius) {
        addSatiety(world, other, Math.round(stats.taste * splash) + extra, false);
      }
    }
  }

  if (stats.spice >= spiceTh) {
    const burnMult = hasRecipe(world, 'laoganma') ? 1.55 : 1;
    z.burnTimer =
      V23_FLAGS.dishEvolutionBonus && opts.evolutionId === 'evo_crispy_flame_bao' ? 5 : 4;
    z.burnTickTimer = 0.5;
    z.burnDps = stats.taste * (0.18 + stats.spice * 0.004) * burnMult;
  }
  if (stats.chill >= 20) {
    z.chillTimer =
      V23_FLAGS.dishEvolutionBonus && opts.evolutionId === 'evo_ice_shell_xl' ? 4.5 : 3.5;
    z.chillMeter += stats.chill;
    if (z.chillMeter >= 60 && z.freezeImmuneTimer <= 0) {
      z.freezeTimer = hasRecipe(world, 'iced_cola') ? 2.5 : 1.8;
      if (z.type === 'scooter') z.slipTimer = 0.5;
    }
    if (z.type === 'scooter' && (z.slipCooldown ?? 0) <= 0) {
      z.slipTimer = 0.55;
      z.slipCooldown = 3.5;
    }
  }
  if (stats.chillAuraOnHit) {
    for (const other of living(world)) {
      if (dist(z.x, z.y, other.x, other.y) <= 55) other.chillTimer = Math.max(other.chillTimer, 3.5);
    }
  }
  if (stats.stink > 0) {
    const cap = hasRecipe(world, 'stinky_mania') ? 8 : 5;
    const add = stats.doubleStinkOnHit ? 2 : 1;
    z.stinkStacks = Math.min(cap, z.stinkStacks + add);
    z.stinkTimer = 5;
    z.stinkTickTimer = 1;
  }
  return { remainingChew, pierced };
}

function fireProjectile(
  world: CombatWorld,
  server: FacilityInstance,
  dish: DishEntity,
  target: ZombieState,
  angleOff: number,
): void {
  if (world.projectiles.length >= MAX_PROJECTILES) return;
  const origin = cellCenter(server.col, server.row);
  const tasteMult = serverTasteMult(server.facilityId, server.star);
  const shot = cloneDish(dish);
  shot.stats.taste *= tasteMult;
  const tx = target.x + Math.sin(angleOff) * 36;
  const ty = target.y;
  const speed = server.facilityId === 'srv_sniper' ? 980 : server.facilityId === 'srv_ramen' ? 720 : 540;
  world.projectiles.push({
    id: world.nextProjectileId,
    dish: shot,
    sourceServerType: server.facilityId,
    sourceServerId: server.id,
    startX: origin.x,
    startY: origin.y - 20,
    x: origin.x,
    y: origin.y - 20,
    targetZombieId: target.id,
    targetX: tx,
    targetY: ty,
    progress: 0,
    pierceCount: 0,
    speed,
    remainingChew: shot.stats.chew + (server.facilityId === 'srv_sniper' ? 25 : 0),
    hitIds: [],
  });
  world.nextProjectileId += 1;
  world.stats.totalDishesThrown += 1;
  world.events.push({
    kind: 'throw',
    serverId: server.id,
    serverType: server.facilityId,
    col: server.col,
    targetX: tx,
    targetY: ty,
    dishKind: dish.kind,
  });
}

export function tickServers(world: CombatWorld): void {
  const servers = world.facilities.filter((f) => f.category === 'server').sort((a, b) => a.col - b.col);
  const rateMult = world.wokFrenzyTimer > 0 ? 1.5 : 1;
  for (const server of servers) {
    const target = pickTarget(world, server);
    server.aimTargetZombieId = target ? target.id : null;
    if (!target) {
      server.waveNoEnemySec = (server.waveNoEnemySec ?? 0) + FIXED_DT;
      continue;
    }
    if (server.magazine.length === 0) {
      server.waveNoDishSec = (server.waveNoDishSec ?? 0) + FIXED_DT;
      continue;
    }
    const interval = 1 / (serverFireRate(server.facilityId, server.star) * rateMult);
    server.cookTimer += FIXED_DT;
    if (server.cookTimer < interval) continue;
    server.cookTimer = 0;
    const dish = server.magazine.shift();
    if (!dish) continue;
    const consume = !(hasRecipe(world, 'free_refill') && world.prng.next() < 0.25);
    if (!consume) {
      const refill = cloneDish(dish);
      refill.evolutionHitBonusUsed = true;
      server.magazine.unshift(refill);
    }
    server.throwCounter += 1;
    const shots = server.facilityId === 'srv_frisbee' ? (server.star === 3 ? 5 : 3) : 1;
    const midIndex = Math.floor(shots / 2);
    for (let i = 0; i < shots; i += 1) {
      const off = shots === 1 ? 0 : (i - (shots - 1) / 2) * 0.28;
      const shotDish = i === midIndex ? dish : cloneDish(dish);
      if (i !== midIndex) shotDish.evolutionHitBonusUsed = true;
      fireProjectile(world, server, shotDish, target, off);
    }
    const extra =
      (hasRecipe(world, 'group_delivery') && server.throwCounter % 4 === 0) ||
      (server.facilityId === 'srv_ramen' && server.star === 3 && server.throwCounter % 5 === 0);
    if (extra) {
      const extraDish = cloneDish(dish);
      extraDish.evolutionHitBonusUsed = true;
      fireProjectile(world, server, extraDish, target, 0.1);
      if (server.facilityId === 'srv_ramen' && server.star === 3) {
        const extraDish2 = cloneDish(dish);
        extraDish2.evolutionHitBonusUsed = true;
        fireProjectile(world, server, extraDish2, target, -0.1);
      }
    }
  }
}

function applyBonusChill(world: CombatWorld, z: ZombieState, extra: number): void {
  if (z.satisfied || extra <= 0) return;
  z.chillTimer = Math.max(z.chillTimer, 3.5);
  z.chillMeter += extra;
  if (z.chillMeter >= 60 && z.freezeImmuneTimer <= 0) {
    z.freezeTimer = hasRecipe(world, 'iced_cola') ? 2.5 : 1.8;
    if (z.type === 'scooter') z.slipTimer = 0.5;
  }
}

function applyEvolutionHitBonus(world: CombatWorld, p: ProjectileState, hit: ZombieState): void {
  if (!V23_FLAGS.dishEvolutionBonus) {
    p.dish.evolutionHitBonusUsed = true;
    return;
  }
  if (!p.dish.evolutionId) return;
  if (p.dish.evolutionHitBonusUsed) return;
  p.dish.evolutionHitBonusUsed = true;
  if (p.dish.evolutionId === 'evo_cumin_fire_bao') {
    const bonus = Math.round(p.dish.stats.taste * 0.2);
    let nearest: ZombieState | null = null;
    let best = 65;
    for (const other of living(world)) {
      if (other.id === hit.id) continue;
      const d = dist(hit.x, hit.y, other.x, other.y);
      if (d <= best) {
        best = d;
        nearest = other;
      }
    }
    if (nearest) addSatiety(world, nearest, bonus, false);
    return;
  }
  if (p.dish.evolutionId === 'evo_crystal_chew_xl') {
    applyBonusChill(world, hit, 12);
    return;
  }
  if (p.dish.evolutionId === 'evo_hell_hotpot') {
    const cap = hasRecipe(world, 'stinky_mania') ? 8 : 5;
    hit.stinkStacks = Math.min(cap, hit.stinkStacks + 1);
    hit.stinkTimer = 5;
    if (hit.stinkTickTimer <= 0) hit.stinkTickTimer = 1;
  }
}

function resolveProjectileHit(world: CombatWorld, p: ProjectileState): void {
  const target = world.zombies.find((z) => z.id === p.targetZombieId && !z.satisfied);
  const hit =
    target ??
    living(world)
      .slice()
      .sort((a, b) => dist(p.x, p.y, a.x, a.y) - dist(p.x, p.y, b.x, b.y))[0];
  if (!hit) return;
  const starServer = world.facilities.find((f) => f.id === p.sourceServerId);
  const vipBonus =
    p.sourceServerType === 'srv_sniper' &&
    starServer?.star === 3 &&
    (hit.isBoss || hit.id === world.vipZombieId);
  const firstHit = p.pierceCount === 0;
  const result = applyHit(world, hit, p.dish.stats, 1, {
    ignoreArmor: false,
    isAoE: p.sourceServerType === 'srv_catapult',
    sourceServer: p.sourceServerType,
    sourceServerId: p.sourceServerId,
    star: starServer?.star,
    vipOrBossBonus: Boolean(vipBonus),
    evolutionId: p.dish.evolutionId,
  });
  p.hitIds.push(hit.id);
  if (starServer && starServer.category === 'server') {
    starServer.waveServedCount = (starServer.waveServedCount ?? 0) + 1;
  }
  if (firstHit) applyEvolutionHitBonus(world, p, hit);
  if (p.sourceServerType === 'srv_catapult') {
    const radius = starServer?.star === 3 ? 105 : 75;
    for (const other of living(world)) {
      if (other.id === hit.id) continue;
      if (dist(hit.x, hit.y, other.x, other.y) <= radius) {
        applyHit(world, other, p.dish.stats, 0.6, {
          ignoreArmor: false,
          isAoE: true,
          sourceServer: p.sourceServerType,
          sourceServerId: p.sourceServerId,
          evolutionId: p.dish.evolutionId,
        });
      }
    }
  }
  if (p.dish.kind === 'hotpot' && starServer) {
    const stove = world.facilities.find((f) => f.facilityId === 'stove_hotpot' && f.star === 3);
    if (stove) {
      world.spicyPools.push({
        id: world.nextPoolId,
        x: hit.x,
        y: hit.y,
        radius: 48,
        remainingSec: 2,
        satietyPerSec: Math.max(4, p.dish.stats.taste * 0.12),
      });
      world.nextPoolId += 1;
    }
  }
  let maxPierces = p.dish.stats.maxPiercesOverride ?? 4;
  if (V23_FLAGS.dishEvolutionBonus && p.dish.evolutionId === 'evo_flame_bone') maxPierces += 1;
  if (result.pierced && p.pierceCount < maxPierces) {
    p.pierceCount += 1;
    p.remainingChew = result.remainingChew;
    const decay = p.dish.stats.firstPierceNoDecay && p.pierceCount === 1 ? 1 : hasRecipe(world, 'stale_baguette') ? 0.95 : 0.85;
    p.dish.stats.taste *= decay;
    p.dish.stats.chew = result.remainingChew;
    const next = living(world)
      .filter((z) => !p.hitIds.includes(z.id) && z.y < hit.y)
      .sort((a, b) => b.y - a.y)[0];
    if (next) {
      p.targetZombieId = next.id;
      p.targetX = next.x;
      p.targetY = next.y;
      p.startX = p.x;
      p.startY = p.y;
      p.progress = 0;
      return;
    }
  }
  p.progress = 1;
}

export function tickProjectiles(world: CombatWorld): void {
  for (const p of world.projectiles) {
    const target = world.zombies.find((z) => z.id === p.targetZombieId);
    if (target && !target.satisfied) {
      p.targetX = target.x;
      p.targetY = target.y;
    }
    const travel = Math.max(24, dist(p.startX, p.startY, p.targetX, p.targetY));
    p.progress += (p.speed * FIXED_DT) / travel;
    const t = Math.min(1, p.progress);
    p.x = p.startX + (p.targetX - p.startX) * t;
    p.y = p.startY + (p.targetY - p.startY) * t;
    if (p.progress >= 1) resolveProjectileHit(world, p);
  }
  world.projectiles = world.projectiles.filter((p) => p.progress < 1);
}

export function tickZombies(world: CombatWorld): void {
  const stinkRadius = hasRecipe(world, 'stinky_mania') ? 115 : 85;
  const stinkMult = hasRecipe(world, 'stinky_mania') ? 1.4 : 1;
  let infectLeft = 12;
  for (const z of world.zombies) {
    if (z.satisfied) {
      z.satisfiedAnimTimer -= FIXED_DT;
      continue;
    }
    if (z.burnTimer > 0) {
      z.burnTimer -= FIXED_DT;
      z.burnTickTimer -= FIXED_DT;
      if (z.burnTickTimer <= 0) {
        z.burnTickTimer += 0.5;
        const fattyMult = z.type === 'fatty' && (z.burnTimer > 0 || z.stinkStacks >= 2) ? 1.3 : 1;
        addSatiety(world, z, Math.round(z.burnDps * 0.5 * fattyMult), true);
      }
    }
    if (z.chillTimer > 0) z.chillTimer -= FIXED_DT;
    if (z.freezeTimer > 0) {
      z.freezeTimer -= FIXED_DT;
      if (z.freezeTimer <= 0) {
        z.chillMeter = 0;
        z.freezeImmuneTimer = 2.5;
      }
    }
    if (z.freezeImmuneTimer > 0) z.freezeImmuneTimer -= FIXED_DT;
    if (z.slipTimer > 0) z.slipTimer -= FIXED_DT;
    if ((z.slipCooldown ?? 0) > 0) z.slipCooldown = (z.slipCooldown ?? 0) - FIXED_DT;
    if (z.influencerTimer && z.influencerTimer > 0) z.influencerTimer -= FIXED_DT;
    if (z.hasteTimer > 0) z.hasteTimer -= FIXED_DT;
    if (z.stinkTimer > 0) {
      z.stinkTimer -= FIXED_DT;
      z.stinkTickTimer -= FIXED_DT;
      if (z.stinkTickTimer <= 0) {
        z.stinkTickTimer += 1;
        const fattyMult = z.type === 'fatty' && (z.burnTimer > 0 || z.stinkStacks >= 2) ? 1.3 : 1;
        addSatiety(world, z, Math.round(z.stinkStacks * 4 * stinkMult * fattyMult), false);
        const near = living(world)
          .filter((o) => o.id !== z.id && dist(z.x, z.y, o.x, o.y) <= stinkRadius)
          .slice(0, 2);
        for (const o of near) {
          if (infectLeft <= 0) break;
          const cap = hasRecipe(world, 'stinky_mania') ? 8 : 5;
          o.stinkStacks = Math.min(cap, o.stinkStacks + 1);
          o.stinkTimer = 5;
          infectLeft -= 1;
        }
      }
    }

    if (z.type === 'boss_glutton') {
      z.bossSkillTimer -= FIXED_DT;
      if (z.bossSkillTimer <= 0) {
        z.bossSkillTimer = 7;
        world.events.push({ kind: 'boss_roar', x: z.x, y: z.y, radius: 220 });
        for (const o of living(world)) {
          if (o.id !== z.id && dist(z.x, z.y, o.x, o.y) <= 220) o.hasteTimer = 3;
        }
      }
    }
    if (z.type === 'boss_emperor' && z.enraged) {
      z.bossSkillTimer -= FIXED_DT;
      if (z.bossSkillTimer <= 0) {
        z.bossSkillTimer = 8;
        for (let i = 0; i < 4; i += 1) spawnZombie(world, 'drooler', (z.id + i) % 7, { summon: true });
      }
    }

    const frozen = z.freezeTimer > 0 || z.slipTimer > 0;
    if (!frozen && z.y < COUNTER_DEFENSE_Y) {
      let spd = z.speed;
      if (z.chillTimer > 0) spd *= 0.65;
      if (z.hasteTimer > 0) spd *= 1.4;
      z.y = Math.min(COUNTER_DEFENSE_Y, z.y + spd * FIXED_DT);
    }
    if (z.y >= COUNTER_DEFENSE_Y) {
      z.y = COUNTER_DEFENSE_Y;
      z.biteTimer += FIXED_DT;
      if (z.biteTimer >= BITE_INTERVAL) {
        z.biteTimer = 0;
        let dmg = z.biteDamage;
        if (hasRecipe(world, 'steel_awning')) dmg *= 0.75;
        world.signboardHp -= dmg;
        world.events.push({ kind: 'counter_bite', x: z.x, damage: dmg, hpLeft: world.signboardHp });
      }
    }
  }

  for (const pool of world.spicyPools) {
    pool.remainingSec -= FIXED_DT;
    for (const z of living(world)) {
      if (dist(pool.x, pool.y, z.x, z.y) <= pool.radius) {
        addSatiety(world, z, Math.round(pool.satietyPerSec * FIXED_DT), true);
        if (z.type === 'scooter' && (z.slipCooldown ?? 0) <= 0) {
          z.slipTimer = 0.55;
          z.slipCooldown = 3.5;
        }
      }
    }
  }
  world.spicyPools = world.spicyPools.filter((p) => p.remainingSec > 0);

  for (const drop of world.sampleRainDrops) {
    drop.fallProgress += FIXED_DT / 0.45;
    if (drop.fallProgress >= 1) {
      world.events.push({ kind: 'skill_rain_impact', x: drop.x, y: drop.y, radius: drop.radius });
      const flavor = world.rainFlavor ?? 'plain';
      const stats: DishStats = {
        taste: drop.satiety,
        spice: flavor === 'spice' ? 26 : 0,
        chill: flavor === 'chill' ? 40 : 25,
        oil: flavor === 'oil' ? 24 : 0,
        chew: flavor === 'chew' ? 35 : 0,
        stink: flavor === 'stink' ? 24 : 0,
        glamour: flavor === 'glamour' ? 30 : 0,
      };
      if (flavor === 'plain' || !world.facilities.some((f) => f.category === 'processor')) {
        stats.spice = 0;
        stats.chill = 25;
        stats.oil = 0;
        stats.chew = 0;
        stats.stink = 0;
        stats.glamour = 0;
      }
      for (const z of living(world)) {
        if (dist(drop.x, drop.y, z.x, z.y) <= RAIN_HIT_RADIUS) {
          applyHit(world, z, stats, 1, { ignoreArmor: true, isAoE: true });
          const knock = z.isBoss ? 10 : 36;
          z.y = Math.max(SPAWN_Y, z.y - knock);
        }
      }
    }
  }
  world.sampleRainDrops = world.sampleRainDrops.filter((d) => d.fallProgress < 1);
  world.zombies = world.zombies.filter((z) => !z.satisfied || z.satisfiedAnimTimer > 0);
}

export function tickComboTimer(world: CombatWorld): void {
  if (!V23_FLAGS.comboFeedback) {
    world.comboCount = 0;
    world.comboTimer = 0;
    world.pendingComboTier = 0;
    return;
  }
  const timer = world.comboTimer ?? 0;
  if (timer <= 0) return;
  world.comboTimer = Math.max(0, timer - FIXED_DT);
  if ((world.comboTimer ?? 0) <= 0) world.comboCount = 0;
}

export function livingUnsatisfied(world: CombatWorld): number {
  return world.zombies.filter((z) => !z.satisfied).length;
}

export function magazineCapacity(id: FacilityId): number {
  return serverMag(id);
}
