export type Direction = 'N' | 'E' | 'S' | 'W';
export type EnginePhase = 'build' | 'combat' | 'recipe_draft' | 'victory' | 'defeat';
export type Quality = 'white' | 'green' | 'blue' | 'purple' | 'gold';
export type FacilityCategory = 'stove' | 'logistics' | 'processor' | 'server';
export type FlowStatus = 'connected' | 'dead_end' | 'cycle' | 'unpaired' | 'none';
export type SpecialTileKind = 'fire' | 'slide' | 'tip';

export type FacilityId =
  | 'stove_baozi'
  | 'stove_xiaolong'
  | 'stove_bone'
  | 'stove_hotpot'
  | 'belt_normal'
  | 'belt_turbo'
  | 'splitter'
  | 'portal'
  | 'proc_cumin'
  | 'proc_flame'
  | 'proc_ice'
  | 'proc_fryer'
  | 'proc_mallet'
  | 'proc_stinky'
  | 'proc_spotlight'
  | 'proc_cat'
  | 'srv_runner'
  | 'srv_frisbee'
  | 'srv_catapult'
  | 'srv_sniper'
  | 'srv_ramen';

export type DishEvolutionId =
  | 'evo_cumin_fire_bao'
  | 'evo_volcano_bao'
  | 'evo_crispy_flame_bao'
  | 'evo_crystal_chew_xl'
  | 'evo_ice_shell_xl'
  | 'evo_flame_bone'
  | 'evo_hell_hotpot'
  | 'evo_crystal_xl';

export type RecipeId =
  | 'laoganma'
  | 'double_cheese'
  | 'kitchen_hustle'
  | 'clean_plate_tip'
  | 'stale_baguette'
  | 'free_refill'
  | 'iced_cola'
  | 'stinky_mania'
  | 'insta_food'
  | 'secret_wok'
  | 'steel_awning'
  | 'group_delivery';

export type ZombieType =
  | 'drooler'
  | 'scooter'
  | 'fatty'
  | 'critic'
  | 'group_buyer'
  | 'boss_glutton'
  | 'boss_woktank'
  | 'boss_emperor';

export interface DishStats {
  taste: number;
  spice: number;
  chill: number;
  oil: number;
  chew: number;
  stink: number;
  glamour: number;
  igniteThresholdOverride?: number;
  maxPiercesOverride?: number;
  extraSplashRatio?: number;
  chillAuraOnHit?: boolean;
  doubleStinkOnHit?: boolean;
  firstPierceNoDecay?: boolean;
}

export interface DishEntity {
  id: number;
  kind: 'baozi' | 'xiaolong' | 'bone' | 'hotpot' | 'sample_box';
  col: number;
  row: number;
  progress: number;
  age: number;
  stats: DishStats;
  appliedFacilityIds: number[];
  originDishId: FacilityId;
  processedTypes: FacilityId[];
  evolutionId?: DishEvolutionId;
  evolutionHitBonusUsed?: boolean;
  entryDir?: Direction;
  popTimer?: number;
  isSignature?: boolean;
  slideBonusApplied?: boolean;
}

export interface FacilityInstance {
  id: number;
  facilityId: FacilityId;
  category: FacilityCategory;
  star: 1 | 2 | 3;
  col: number;
  row: number;
  dir: Direction;
  portalRole?: 'in' | 'out';
  portalPairIndex?: number;
  cookTimer: number;
  outputBuffer: DishEntity | null;
  heldDish: DishEntity | null;
  rrDirIndex: number;
  rrOutIndex: number;
  splitCounter: number;
  catDishCounter: number;
  catWaveGoldEarned: number;
  magazine: DishEntity[];
  throwCounter: number;
  aimTargetZombieId?: number | null;
  waveSatietyDealt: number;
  waveServedCount: number;
  waveNoEnemySec: number;
  waveNoDishSec: number;
}

export interface ZombieState {
  id: number;
  type: ZombieType;
  isBoss: boolean;
  x: number;
  y: number;
  speed: number;
  satiety: number;
  maxSatiety: number;
  armor: number;
  maxArmor: number;
  biteDamage: number;
  biteTimer: number;
  baseTip: number;
  burnTimer: number;
  burnTickTimer: number;
  burnDps: number;
  chillTimer: number;
  chillMeter: number;
  freezeTimer: number;
  freezeImmuneTimer: number;
  stinkStacks: number;
  stinkTimer: number;
  stinkTickTimer: number;
  bossSkillTimer: number;
  enraged: boolean;
  satisfied: boolean;
  satisfiedAnimTimer: number;
  hasteTimer: number;
  slipTimer: number;
  slipCooldown?: number;
  impressedByGlamour?: boolean;
  influencerTimer?: number;
}

export interface ProjectileState {
  id: number;
  dish: DishEntity;
  sourceServerType: FacilityId;
  sourceServerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  targetZombieId: number;
  targetX: number;
  targetY: number;
  progress: number;
  pierceCount: number;
  speed: number;
  remainingChew: number;
  hitIds: number[];
}

export interface SpicyPoolState {
  id: number;
  x: number;
  y: number;
  radius: number;
  remainingSec: number;
  satietyPerSec: number;
}

export interface SampleRainDropState {
  id: number;
  x: number;
  y: number;
  radius: number;
  fallProgress: number;
  satiety: number;
}

export interface ShopSlot {
  index: number;
  facilityId: FacilityId;
  quality: Quality;
  price: number;
  locked: boolean;
  sold: boolean;
}

export interface ActionResult {
  ok: boolean;
  reason?: 'NOT_BUILD_PHASE' | 'INSUFFICIENT_GOLD' | 'STORAGE_FULL' | 'GRID_FULL' | 'INVALID_SLOT' | 'ON_COOLDOWN';
  mergedToStar?: 2 | 3;
}

export interface WaveReceipt {
  wave: number;
  waveFedCount: number;
  waveTotalCount: number;
  runFedCount: number;
  runGoldEarned: number;
  waveMaxCombo: number;
  attributedSatiety: number;
  unattributedSatiety: number;
  mvp: { serverName: string; share: number; flavor: string } | null;
  suggestion: string;
  servers: ReadonlyArray<{
    serverId: number;
    serverName: string;
    servedCount: number;
    starveNoEnemySec: number;
    starveNoDishSec: number;
    waveSatietyDealt: number;
  }>;
}

export interface EngineSnapshot {
  phase: EnginePhase;
  wave: number;
  maxWaves: number;
  simTime: number;
  waveClearTimer: number;
  gold: number;
  signboardHp: number;
  signboardMaxHp: number;
  speedMult: 1 | 2;
  vipZombieId: number | null;
  wokFrenzyTimer: number;
  wokFrenzyCd: number;
  sampleRainCd: number;
  freeRefreshLeft: number;
  shop: ReadonlyArray<Readonly<ShopSlot>>;
  bench: ReadonlyArray<Readonly<FacilityInstance> | null>;
  facilities: ReadonlyArray<Readonly<FacilityInstance>>;
  flowMap: Record<string, FlowStatus>;
  activeDishCount: number;
  projectileCount: number;
  projectiles: ReadonlyArray<Readonly<ProjectileState>>;
  spicyPools: ReadonlyArray<Readonly<SpicyPoolState>>;
  sampleRainDrops: ReadonlyArray<Readonly<SampleRainDropState>>;
  zombies: ReadonlyArray<Readonly<ZombieState>>;
  recipes: ReadonlyArray<RecipeId>;
  recipeDraftChoices: ReadonlyArray<RecipeId>;
  stats: { fedCount: number; totalGoldEarned: number; totalDishesThrown: number };
  waveMvp: { serverName: string; share: number; flavor: string } | null;
  comboCount: number;
  comboTimer: number;
  waveMaxCombo: number;
  waveFedCount: number;
  waveTotalCount: number;
  lastReceipt: Readonly<WaveReceipt> | null;
  paused: boolean;
  selectedFacilityId: number | null;
  rainAim: { x: number; y: number } | null;
  canUndo: boolean;
  specialTiles: ReadonlyArray<{ col: number; row: number; kind: SpecialTileKind }>;
  rainFlavor: 'spice' | 'oil' | 'stink' | 'chew' | 'glamour' | 'chill' | 'plain';
  discoveredEvolutions: ReadonlyArray<DishEvolutionId>;
  pendingDiscoveryToasts: ReadonlyArray<{ evolutionId: DishEvolutionId; dishName: string }>;
}

export type CombatVisualEvent =
  | {
      kind: 'throw';
      serverId: number;
      serverType: FacilityId;
      col: number;
      targetX: number;
      targetY: number;
      dishKind: DishEntity['kind'];
    }
  | {
      kind: 'hit';
      zombieId: number;
      x: number;
      y: number;
      amount: number;
      isCrit: boolean;
      isAoE: boolean;
      isPierce: boolean;
      dominantFlavor: 'none' | 'spice' | 'chill' | 'oil' | 'chew' | 'stink' | 'glamour';
    }
  | { kind: 'reaction'; reaction: 'steam' | 'shatter' | 'oil_stink' | 'insta_chill'; x: number; y: number; bonusAmount: number }
  | { kind: 'armor_break'; zombieId: number; x: number; y: number; reduced: number; remainingArmor: number }
  | {
      kind: 'zombie_satisfied';
      zombieId: number;
      zombieType: ZombieType;
      isBoss: boolean;
      x: number;
      y: number;
      tipGold: number;
      bySpice: boolean;
    }
  | { kind: 'boss_intro'; wave: 10 | 20 | 30; bossType: ZombieType }
  | { kind: 'boss_roar'; x: number; y: number; radius: number }
  | { kind: 'boss_enrage'; zombieId: number; x: number; y: number }
  | { kind: 'counter_bite'; x: number; damage: number; hpLeft: number }
  | { kind: 'skill_wok'; duration: number }
  | { kind: 'skill_rain_impact'; x: number; y: number; radius: number }
  | { kind: 'merge_star'; col: number; row: number; facilityId: FacilityId; toStar: 2 | 3 }
  | { kind: 'cat_coin'; col: number; row: number; amount: number }
  | { kind: 'dish_cook'; col: number; row: number; facilityId: FacilityId }
  | { kind: 'dish_process'; col: number; row: number; facilityId: FacilityId; label: string; color: string }
  | { kind: 'dish_portal'; fromCol: number; fromRow: number; toCol: number; toRow: number }
  | { kind: 'dish_loaded'; col: number; row: number }
  | { kind: 'dish_evolved'; evolutionId: DishEvolutionId; dishName: string; col: number; row: number }
  | { kind: 'combo_tier'; tier: 3 | 5 | 10; count: number };

export interface SpawnEvent {
  time: number;
  type: ZombieType;
  col: number;
}
