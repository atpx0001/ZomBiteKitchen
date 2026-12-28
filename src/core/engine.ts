import {
  bonusGold,
  DIRS,
  FIXED_DT,
  isBossWave,
  isRecipeWave,
  MAX_FRAME_DT,
  MAX_VISUAL_EVENTS,
  RAIN_BOXES,
  RAIN_RADIUS,
  START_GOLD,
  START_HP,
  VIP_PICK_RADIUS,
  WAVE_CLEAR_BOSS,
  WAVE_CLEAR_NORMAL,
  WOK_CD,
  WOK_DURATION,
  RAIN_CD,
  scaleWave,
} from './constants';
import {
  livingUnsatisfied,
  spawnZombie,
  tickComboTimer,
  tickProjectiles,
  tickServers,
  tickZombies,
  type CombatWorld,
} from './combat';
import {
  analyzeKitchenFlow,
  findAt,
  pairPortals,
  uniqueReceiverDir,
} from './grid';
import {
  clearKitchenDishes,
  countActiveDishes,
  resetWaveProcessors,
  tickPipeline,
  type PipelineWorld,
} from './pipeline';
import { mulberry32, type Prng } from './prng';
import { ProjectileGrid } from './projectile-grid';
import {
  buyBelt,
  buyBeltAt,
  buyShopSlot,
  buyShopSlotToCell,
  createEmptyBench,
  createEmptyShop,
  makeFacility,
  moveFacility,
  moveGridToBench,
  placeFromBench,
  previewShopBuy,
  refreshShop,
  sellFacility,
  swapOrMoveFacility,
  toggleLock,
  tryMerge,
  type ShopBuyPreview,
  type ShopWorld,
} from './shop';
import type {
  ActionResult,
  CombatVisualEvent,
  Direction,
  EnginePhase,
  EngineSnapshot,
  FacilityId,
  FacilityInstance,
  ProjectileState,
  RecipeId,
  SampleRainDropState,
  ShopSlot,
  SpecialTileKind,
  SpicyPoolState,
  WaveReceipt,
  ZombieState,
} from './types';
import { FACILITIES } from '../data/facilities';
import { RECIPE_IDS } from '../data/recipes';
import { WAVE_SPAWNS } from '../data/waves';

const FLAVOR_CN: Record<string, string> = {
  spice: '辣',
  chill: '冰',
  oil: '油',
  chew: '劲道',
  stink: '臭',
  glamour: '颜值',
  none: '原味',
  plain: '原味',
};

function cloneDishEntity(d: NonNullable<FacilityInstance['heldDish']>): NonNullable<FacilityInstance['heldDish']> {
  return {
    ...d,
    stats: { ...d.stats },
    appliedFacilityIds: d.appliedFacilityIds.slice(),
    processedTypes: (d.processedTypes ?? []).slice(),
    originDishId: d.originDishId ?? 'stove_baozi',
  };
}

function cloneFacility(f: FacilityInstance): FacilityInstance {
  return {
    ...f,
    outputBuffer: f.outputBuffer ? cloneDishEntity(f.outputBuffer) : null,
    heldDish: f.heldDish ? cloneDishEntity(f.heldDish) : null,
    magazine: f.magazine.map((d) => cloneDishEntity(d)),
  };
}

export class Engine {
  phase: EnginePhase = 'build';
  wave = 1;
  simTime = 0;
  combatTime = 0;
  waveClearTimer = 0;
  waveClearing = false;
  gold = START_GOLD;
  signboardHp = START_HP;
  signboardMaxHp = START_HP;
  speedMult: 1 | 2 = 1;
  vipZombieId: number | null = null;
  wokFrenzyTimer = 0;
  wokFrenzyCd = 0;
  sampleRainCd = 0;
  freeRefreshLeft = 1;
  shop: ShopSlot[] = [];
  bench: Array<FacilityInstance | null> = createEmptyBench();
  facilities: FacilityInstance[] = [];
  zombies: ZombieState[] = [];
  projectiles: ProjectileState[] = [];
  private readonly projectileGrid = new ProjectileGrid();
  spicyPools: SpicyPoolState[] = [];
  sampleRainDrops: SampleRainDropState[] = [];
  recipes: RecipeId[] = [];
  recipeDraftChoices: RecipeId[] = [];
  stats = { fedCount: 0, totalGoldEarned: 0, totalDishesThrown: 0 };
  waveMvp: { serverName: string; share: number; flavor: string } | null = null;
  comboCount = 0;
  comboTimer = 0;
  waveMaxCombo = 0;
  waveFedCount = 0;
  waveTotalCount = 0;
  unattributedSatiety = 0;
  pendingComboTier: 0 | 3 | 5 | 10 = 0;
  lastReceipt: WaveReceipt | null = null;
  waveFlavorDealt: Record<string, number> = {};
  specialTiles: Array<{ col: number; row: number; kind: SpecialTileKind }> = [];
  tipDishCount = 0;
  tipWaveGold = 0;
  spawnSerial = 0;
  rainFlavor: 'spice' | 'oil' | 'stink' | 'chew' | 'glamour' | 'chill' | 'plain' = 'plain';
  discoveredEvolutions: import('./types').DishEvolutionId[] = [];
  pendingDiscoveryToasts: Array<{ evolutionId: import('./types').DishEvolutionId; dishName: string }> = [];
  paused = false;
  selectedFacilityId: number | null = null;
  rainAim: { x: number; y: number } | null = null;
  seed = 1;
  prng: Prng = mulberry32(1);
  nextFacilityId = 1;
  nextDishId = 1;
  nextZombieId = 1;
  nextProjectileId = 1;
  nextPoolId = 1;
  nextDropId = 1;
  spawnQueue: Array<{ time: number; type: ZombieState['type']; col: number }> = [];
  pendingVisualEvents: CombatVisualEvent[] = [];
  rainPending = 0;
  rainCenter = { x: 270, y: 360 };
  rainTick = 0;
  catGoldGranted = 0;
  flowMap: Record<string, import('./types').FlowStatus> = {};
  undoStack: Array<{
    gold: number;
    shop: ShopSlot[];
    bench: Array<FacilityInstance | null>;
    facilities: FacilityInstance[];
    selectedFacilityId: number | null;
    nextFacilityId: number;
  }> = [];
  private tickAcc = 0;

  constructor(seed = 1) {
    this.reset(seed);
  }

  reset(seed = 1): void {
    this.seed = seed >>> 0;
    this.prng = mulberry32(this.seed);
    this.phase = 'build';
    this.wave = 1;
    this.simTime = 0;
    this.combatTime = 0;
    this.waveClearTimer = 0;
    this.waveClearing = false;
    this.gold = START_GOLD;
    this.signboardHp = START_HP;
    this.signboardMaxHp = START_HP;
    this.speedMult = 1;
    this.vipZombieId = null;
    this.wokFrenzyTimer = 0;
    this.wokFrenzyCd = 0;
    this.sampleRainCd = 0;
    this.freeRefreshLeft = 1;
    this.recipes = [];
    this.recipeDraftChoices = [];
    this.stats = { fedCount: 0, totalGoldEarned: 0, totalDishesThrown: 0 };
    this.waveMvp = null;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.waveMaxCombo = 0;
    this.waveFedCount = 0;
    this.waveTotalCount = 0;
    this.unattributedSatiety = 0;
    this.pendingComboTier = 0;
    this.lastReceipt = null;
    this.waveFlavorDealt = {};
    this.tipDishCount = 0;
    this.tipWaveGold = 0;
    this.spawnSerial = 0;
    this.rainFlavor = 'plain';
    this.discoveredEvolutions = [];
    this.pendingDiscoveryToasts = [];
    this.generateSpecialTiles();
    this.paused = false;
    this.selectedFacilityId = null;
    this.rainAim = null;
    this.nextFacilityId = 1;
    this.nextDishId = 1;
    this.nextZombieId = 1;
    this.nextProjectileId = 1;
    this.nextPoolId = 1;
    this.nextDropId = 1;
    this.tickAcc = 0;
    this.facilities = [];
    this.bench = createEmptyBench();
    this.zombies = [];
    this.projectiles = [];
    this.spicyPools = [];
    this.sampleRainDrops = [];
    this.pendingVisualEvents = [];
    this.rainPending = 0;
    this.placeStarter();
    this.shop = createEmptyShop(this.prng, this.wave, { openingGuarantee: true });
    this.undoStack = [];
    this.refreshFlow();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  private cloneShopSlot(slot: ShopSlot): ShopSlot {
    return { ...slot };
  }

  private captureUndo(): (typeof this.undoStack)[number] {
    return {
      gold: this.gold,
      shop: this.shop.map((s) => this.cloneShopSlot(s)),
      bench: this.bench.map((b) => (b ? cloneFacility(b) : null)),
      facilities: this.facilities.map(cloneFacility),
      selectedFacilityId: this.selectedFacilityId,
      nextFacilityId: this.nextFacilityId,
    };
  }

  private pushUndo(snap: (typeof this.undoStack)[number]): void {
    this.undoStack.push(snap);
    while (this.undoStack.length > 10) this.undoStack.shift();
  }

  private clearUndo(): void {
    this.undoStack = [];
  }

  private withUndo(run: () => ActionResult): ActionResult {
    const snap = this.captureUndo();
    const result = run();
    if (result.ok) this.pushUndo(snap);
    return result;
  }

  undo(): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    const snap = this.undoStack.pop();
    if (!snap) return { ok: false, reason: 'INVALID_SLOT' };
    this.gold = snap.gold;
    this.shop = snap.shop.map((s) => this.cloneShopSlot(s));
    this.bench = snap.bench.map((b) => (b ? cloneFacility(b) : null));
    this.facilities = snap.facilities.map(cloneFacility);
    this.selectedFacilityId = snap.selectedFacilityId;
    this.nextFacilityId = snap.nextFacilityId;
    this.refreshFlow();
    return { ok: true };
  }

  private pipelineWorld(): PipelineWorld {
    return {
      facilities: this.facilities,
      recipes: this.recipes,
      get gold() {
        return engineRef.gold;
      },
      set gold(v: number) {
        engineRef.gold = v;
      },
      wokFrenzyTimer: this.wokFrenzyTimer,
      get nextDishId() {
        return engineRef.nextDishId;
      },
      set nextDishId(v: number) {
        engineRef.nextDishId = v;
      },
      prng: this.prng,
      events: this.pendingVisualEvents,
      get catGoldGranted() {
        return engineRef.catGoldGranted;
      },
      set catGoldGranted(v: number) {
        engineRef.catGoldGranted = v;
      },
      specialTiles: this.specialTiles,
      discoveredEvolutions: this.discoveredEvolutions,
      pendingDiscoveryToasts: this.pendingDiscoveryToasts,
      get tipDishCount() {
        return engineRef.tipDishCount;
      },
      set tipDishCount(v: number) {
        engineRef.tipDishCount = v;
      },
      get tipWaveGold() {
        return engineRef.tipWaveGold;
      },
      set tipWaveGold(v: number) {
        engineRef.tipWaveGold = v;
      },
    };
  }

  private combatWorld(): CombatWorld {
    return {
      wave: this.wave,
      simTime: this.combatTime,
      recipes: this.recipes,
      get gold() {
        return engineRef.gold;
      },
      set gold(v: number) {
        engineRef.gold = v;
      },
      get signboardHp() {
        return engineRef.signboardHp;
      },
      set signboardHp(v: number) {
        engineRef.signboardHp = v;
      },
      signboardMaxHp: this.signboardMaxHp,
      get vipZombieId() {
        return engineRef.vipZombieId;
      },
      set vipZombieId(v: number | null) {
        engineRef.vipZombieId = v;
      },
      wokFrenzyTimer: this.wokFrenzyTimer,
      facilities: this.facilities,
      zombies: this.zombies,
      projectiles: this.projectiles,
      spicyPools: this.spicyPools,
      sampleRainDrops: this.sampleRainDrops,
      get nextZombieId() {
        return engineRef.nextZombieId;
      },
      set nextZombieId(v: number) {
        engineRef.nextZombieId = v;
      },
      get nextProjectileId() {
        return engineRef.nextProjectileId;
      },
      set nextProjectileId(v: number) {
        engineRef.nextProjectileId = v;
      },
      get nextPoolId() {
        return engineRef.nextPoolId;
      },
      set nextPoolId(v: number) {
        engineRef.nextPoolId = v;
      },
      prng: this.prng,
      events: this.pendingVisualEvents,
      stats: this.stats,
      rainImpacts: [],
      waveFlavorDealt: this.waveFlavorDealt,
      rainFlavor: this.rainFlavor,
      get spawnSerial() {
        return engineRef.spawnSerial;
      },
      set spawnSerial(v: number) {
        engineRef.spawnSerial = v;
      },
      get comboCount() {
        return engineRef.comboCount;
      },
      set comboCount(v: number) {
        engineRef.comboCount = v;
      },
      get comboTimer() {
        return engineRef.comboTimer;
      },
      set comboTimer(v: number) {
        engineRef.comboTimer = v;
      },
      get waveMaxCombo() {
        return engineRef.waveMaxCombo;
      },
      set waveMaxCombo(v: number) {
        engineRef.waveMaxCombo = v;
      },
      get waveFedCount() {
        return engineRef.waveFedCount;
      },
      set waveFedCount(v: number) {
        engineRef.waveFedCount = v;
      },
      get waveTotalCount() {
        return engineRef.waveTotalCount;
      },
      set waveTotalCount(v: number) {
        engineRef.waveTotalCount = v;
      },
      get unattributedSatiety() {
        return engineRef.unattributedSatiety;
      },
      set unattributedSatiety(v: number) {
        engineRef.unattributedSatiety = v;
      },
      get pendingComboTier() {
        return engineRef.pendingComboTier;
      },
      set pendingComboTier(v: 0 | 3 | 5 | 10) {
        engineRef.pendingComboTier = v;
      },
    };
  }

  private generateSpecialTiles(): void {
    const rng = mulberry32((this.seed ^ 0x5f3759df) >>> 0);
    const blocked = new Set(['3,1', '3,2', '3,3']);
    const cells: Array<{ col: number; row: number }> = [];
    for (let row = 1; row <= 5; row += 1) {
      for (let col = 0; col <= 6; col += 1) {
        if (!blocked.has(`${col},${row}`)) cells.push({ col, row });
      }
    }
    const kinds: SpecialTileKind[] = ['fire', 'slide', 'tip'];
    this.specialTiles = [];
    for (const kind of kinds) {
      if (cells.length === 0) break;
      const idx = rng.int(cells.length);
      const cell = cells.splice(idx, 1)[0]!;
      this.specialTiles.push({ col: cell.col, row: cell.row, kind });
    }
  }

  private pickRainFlavor(): 'spice' | 'oil' | 'stink' | 'chew' | 'glamour' | 'chill' | 'plain' {
    const weights: Record<string, number> = {};
    for (const f of this.facilities) {
      if (f.category !== 'processor') continue;
      weights[f.facilityId] = (weights[f.facilityId] ?? 0) + f.star;
    }
    const ranked = Object.entries(weights).sort((a, b) => b[1] - a[1]);
    const top = ranked[0]?.[0];
    if (top === 'proc_flame') return 'spice';
    if (top === 'proc_fryer') return 'oil';
    if (top === 'proc_stinky') return 'stink';
    if (top === 'proc_mallet') return 'chew';
    if (top === 'proc_spotlight') return 'glamour';
    if (top === 'proc_ice') return 'chill';
    return 'plain';
  }

  private placeStarter(): void {
    const dummy: ShopWorld = {
      wave: 1,
      gold: this.gold,
      shop: [],
      bench: this.bench,
      facilities: this.facilities,
      nextFacilityId: this.nextFacilityId,
      freeRefreshLeft: 1,
      prng: this.prng,
    };
    const stove = makeFacility(dummy, 'stove_baozi', 1, 3, 3, 'N');
    const beltA = makeFacility(dummy, 'belt_normal', 1, 3, 2, 'N');
    const beltB = makeFacility(dummy, 'belt_normal', 1, 3, 1, 'N');
    const srv = makeFacility(dummy, 'srv_runner', 1, 3, 0, 'N');
    this.nextFacilityId = dummy.nextFacilityId;
    this.facilities.push(stove, beltA, beltB, srv);
  }

  private refreshFlow(): void {
    pairPortals(this.facilities);
    this.flowMap = analyzeKitchenFlow(this.facilities);
  }

  private requireBuild(): ActionResult | null {
    if (this.phase !== 'build') return { ok: false, reason: 'NOT_BUILD_PHASE' };
    return null;
  }

  previewBuySlot(index: number): ShopBuyPreview {
    return previewShopBuy(this.bindShop(), index, this.phase);
  }

  buySlot(index: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = buyShopSlot(world, index, this.phase);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  buySlotToCell(slotIndex: number, col: number, row: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = buyShopSlotToCell(world, slotIndex, col, row, this.phase);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  buyBelt(): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = buyBelt(world);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  buyBeltAt(col: number, row: number, dir: Direction = 'N'): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = buyBeltAt(world, col, row, dir);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  swapOrMove(uid: number, col: number, row: number, opts?: { recycleBelt?: boolean }): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = swapOrMoveFacility(world, uid, col, row, opts);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  setFacilityDir(uid: number, dir: Direction): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    const current = this.facilities.find((x) => x.id === uid);
    if (!current) return { ok: false, reason: 'INVALID_SLOT' };
    if (current.dir === dir) return { ok: true };
    return this.withUndo(() => {
      const f = this.facilities.find((x) => x.id === uid);
      if (!f) return { ok: false, reason: 'INVALID_SLOT' };
      f.dir = dir;
      this.refreshFlow();
      return { ok: true };
    });
  }

  refreshShopPaid(): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    this.clearUndo();
    const world = this.bindShop();
    const result = refreshShop(world, true);
    this.syncShop(world);
    return result;
  }

  toggleLock(index: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    const world = this.bindShop();
    const result = toggleLock(world, index);
    this.syncShop(world);
    return result;
  }

  sell(uid: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = sellFacility(world, uid);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  placeBench(index: number, col: number, row: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = placeFromBench(world, index, col, row);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  moveToBench(uid: number, benchIndex: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = moveGridToBench(world, uid, benchIndex);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  move(uid: number, col: number, row: number): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const world = this.bindShop();
      const result = moveFacility(world, uid, col, row);
      this.syncShop(world);
      this.refreshFlow();
      return result;
    });
  }

  selectFacility(uid: number | null): void {
    this.selectedFacilityId = uid;
  }

  rotateSelected(): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const f =
        this.facilities.find((x) => x.id === this.selectedFacilityId) ??
        this.bench.find((b) => b?.id === this.selectedFacilityId) ??
        null;
      if (!f) return { ok: false, reason: 'INVALID_SLOT' };
      if (f.facilityId === 'portal') {
        if (f.portalRole !== 'out') {
          f.portalRole = 'out';
          const snap = uniqueReceiverDir(this.facilities, f.col, f.row);
          f.dir = snap ?? 'N';
        } else if (f.dir === 'N') f.dir = 'E';
        else if (f.dir === 'E') f.dir = 'S';
        else if (f.dir === 'S') f.dir = 'W';
        else {
          f.portalRole = 'in';
          f.dir = 'N';
        }
      } else {
        const idx = DIRS.indexOf(f.dir);
        f.dir = DIRS[(idx + 1) % 4]!;
      }
      this.refreshFlow();
      return { ok: true };
    });
  }

  togglePortalRole(): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    return this.withUndo(() => {
      const f = this.facilities.find((x) => x.id === this.selectedFacilityId);
      if (!f || f.facilityId !== 'portal') return { ok: false, reason: 'INVALID_SLOT' };
      if (f.portalRole === 'in') {
        f.portalRole = 'out';
        const snap = uniqueReceiverDir(this.facilities, f.col, f.row);
        if (snap) f.dir = snap;
      } else {
        f.portalRole = 'in';
      }
      this.refreshFlow();
      return { ok: true };
    });
  }

  mergeNow(facilityId: FacilityId, star: 1 | 2 | 3): ActionResult {
    const blocked = this.requireBuild();
    if (blocked) return blocked;
    const world = this.bindShop();
    const merged = tryMerge(world, facilityId, star);
    this.syncShop(world);
    this.refreshFlow();
    if (merged) {
      this.pushEvent({ kind: 'merge_star', col: 0, row: 0, facilityId, toStar: merged });
      return { ok: true, mergedToStar: merged };
    }
    return { ok: false, reason: 'INVALID_SLOT' };
  }

  startCombat(opts?: { prewarmSec?: number }): ActionResult {
    if (this.phase !== 'build') return { ok: false, reason: 'NOT_BUILD_PHASE' };
    this.clearUndo();
    this.phase = 'combat';
    this.combatTime = 0;
    this.waveClearing = false;
    this.waveClearTimer = 0;
    this.wokFrenzyCd = 0;
    this.sampleRainCd = 0;
    this.wokFrenzyTimer = 0;
    this.spawnQueue = (WAVE_SPAWNS[this.wave - 1] ?? []).map((s) => ({ ...s }));
    this.spawnSerial = 0;
    this.tipDishCount = 0;
    this.tipWaveGold = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.waveMaxCombo = 0;
    this.waveFedCount = 0;
    this.waveTotalCount = this.spawnQueue.length;
    this.unattributedSatiety = 0;
    this.pendingComboTier = 0;
    this.zombies = [];
    this.projectiles = [];
    this.spicyPools = [];
    this.sampleRainDrops = [];
    resetWaveProcessors(this.facilities);
    for (const f of this.facilities) {
      if (f.category === 'server') {
        f.waveSatietyDealt = 0;
        f.waveServedCount = 0;
        f.waveNoEnemySec = 0;
        f.waveNoDishSec = 0;
      }
    }
    this.waveFlavorDealt = {};
    const prewarmSec = opts?.prewarmSec ?? 0;
    if (prewarmSec > 0) {
      engineRef = this;
      const steps = Math.round(prewarmSec / FIXED_DT);
      for (let i = 0; i < steps; i += 1) {
        const pipe = this.pipelineWorld();
        tickPipeline(pipe);
        this.gold = pipe.gold;
        this.nextDishId = pipe.nextDishId;
        this.catGoldGranted = pipe.catGoldGranted;
      }
    }
    if (this.wave === 10) this.pushEvent({ kind: 'boss_intro', wave: 10, bossType: 'boss_glutton' });
    if (this.wave === 20) this.pushEvent({ kind: 'boss_intro', wave: 20, bossType: 'boss_woktank' });
    if (this.wave === 30) this.pushEvent({ kind: 'boss_intro', wave: 30, bossType: 'boss_emperor' });
    return { ok: true };
  }

  setVipAt(x: number, y: number): void {
    if (this.phase !== 'combat') return;
    let best: ZombieState | null = null;
    let bestD = VIP_PICK_RADIUS;
    for (const z of this.zombies) {
      if (z.satisfied) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d <= bestD) {
        bestD = d;
        best = z;
      }
    }
    if (!best) return;
    this.vipZombieId = this.vipZombieId === best.id ? null : best.id;
  }

  castWok(): ActionResult {
    if (this.phase !== 'combat' || this.waveClearing) return { ok: false, reason: 'ON_COOLDOWN' };
    if (this.wokFrenzyCd > 0) return { ok: false, reason: 'ON_COOLDOWN' };
    const secret = this.recipes.includes('secret_wok');
    this.wokFrenzyTimer = secret ? 8.5 : WOK_DURATION;
    this.wokFrenzyCd = secret ? 15.4 : WOK_CD;
    this.pushEvent({ kind: 'skill_wok', duration: this.wokFrenzyTimer });
    return { ok: true };
  }

  setRainAim(x: number | null, y?: number): void {
    if (x === null) this.rainAim = null;
    else this.rainAim = { x, y: y ?? 360 };
  }

  castRain(x?: number, y?: number): ActionResult {
    if (this.phase !== 'combat' || this.waveClearing) return { ok: false, reason: 'ON_COOLDOWN' };
    if (this.sampleRainCd > 0) return { ok: false, reason: 'ON_COOLDOWN' };
    const secret = this.recipes.includes('secret_wok');
    this.sampleRainCd = secret ? 18.2 : RAIN_CD;
    this.rainPending = secret ? 18 : RAIN_BOXES;
    this.rainFlavor = this.pickRainFlavor();
    this.rainTick = 0;
    if (x !== undefined && y !== undefined) {
      this.rainCenter = { x, y };
    } else {
      this.rainCenter = this.bestRainCenter();
    }
    return { ok: true };
  }

  private bestRainCenter(): { x: number; y: number } {
    const living = this.zombies.filter((z) => !z.satisfied);
    if (living.length === 0) return { x: 270, y: 360 };
    let best = living[0]!;
    let bestCount = -1;
    for (const z of living) {
      const count = living.filter((o) => Math.hypot(o.x - z.x, o.y - z.y) <= 150).length;
      if (count > bestCount) {
        bestCount = count;
        best = z;
      }
    }
    return { x: best.x, y: best.y };
  }

  pickRecipe(id: RecipeId): ActionResult {
    if (this.phase !== 'recipe_draft') return { ok: false, reason: 'NOT_BUILD_PHASE' };
    if (!this.recipeDraftChoices.includes(id)) return { ok: false, reason: 'INVALID_SLOT' };
    this.recipes.push(id);
    if (id === 'steel_awning') {
      this.signboardMaxHp += 40;
      this.signboardHp = Math.min(this.signboardMaxHp, this.signboardHp + 40);
    }
    this.recipeDraftChoices = [];
    this.advanceAfterWave();
    return { ok: true };
  }

  grantRecipe(id: RecipeId): void {
    if (!this.recipes.includes(id)) {
      this.recipes.push(id);
      if (id === 'steel_awning') {
        this.signboardMaxHp += 40;
        this.signboardHp = Math.min(this.signboardMaxHp, this.signboardHp + 40);
      }
    }
  }

  addGold(n: number): void {
    this.gold += n;
  }

  setHp(hp: number): void {
    this.signboardHp = hp;
  }

  setSpeed(speed: 1 | 2): void {
    this.speedMult = speed;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setSeed(seed: number): void {
    this.reset(seed);
  }

  jumpToWave(wave: number): void {
    const w = Math.max(1, Math.min(30, Math.floor(wave)));
    this.phase = 'build';
    this.wave = w;
    this.waveClearing = false;
    this.waveClearTimer = 0;
    this.zombies = [];
    this.projectiles = [];
    this.comboCount = 0;
    this.comboTimer = 0;
    this.waveMaxCombo = 0;
    this.waveFedCount = 0;
    this.waveTotalCount = 0;
    this.pendingComboTier = 0;
    clearKitchenDishes(this.facilities);
    this.freeRefreshLeft = 1;
    this.shop = createEmptyShop(this.prng, this.wave);
    this.clearUndo();
    this.refreshFlow();
  }

  debugPlace(facilityId: FacilityId, star: 1 | 2 | 3, col: number, row: number, dir: Direction = 'N'): FacilityInstance {
    const existing = findAt(this.facilities, col, row);
    if (existing) this.facilities = this.facilities.filter((f) => f.id !== existing.id);
    const world = this.bindShop();
    const inst = makeFacility(world, facilityId, star, col, row, dir);
    this.syncShop(world);
    inst.star = star;
    inst.col = col;
    inst.row = row;
    inst.dir = dir;
    this.facilities.push(inst);
    this.refreshFlow();
    return inst;
  }

  stepFrames(n: number): void {
    for (let i = 0; i < n; i += 1) this.step();
  }

  tickReal(rawDt: number): void {
    if (this.paused) return;
    const realDt = Math.min(rawDt, MAX_FRAME_DT);
    const maxSteps = this.speedMult === 2 ? 10 : 5;
    this.tickAcc += realDt * this.speedMult;
    let steps = 0;
    while (this.tickAcc >= FIXED_DT && steps < maxSteps) {
      this.step();
      this.tickAcc -= FIXED_DT;
      steps += 1;
    }
  }

  step(): void {
    if (this.phase !== 'combat') return;
    engineRef = this;
    this.simTime += FIXED_DT;
    if (this.waveClearing) {
      this.waveClearTimer -= FIXED_DT;
      for (const z of this.zombies) {
        if (z.satisfied) z.satisfiedAnimTimer -= FIXED_DT;
      }
      this.zombies = this.zombies.filter((z) => !z.satisfied || z.satisfiedAnimTimer > 0);
      if (this.waveClearTimer <= 0) this.finishWaveClear();
      this.trimEvents();
      return;
    }

    this.combatTime += FIXED_DT;
    if (this.wokFrenzyTimer > 0) this.wokFrenzyTimer -= FIXED_DT;
    if (this.wokFrenzyCd > 0) this.wokFrenzyCd -= FIXED_DT;
    if (this.sampleRainCd > 0) this.sampleRainCd -= FIXED_DT;

    const combat = this.combatWorld();
    while (this.spawnQueue.length > 0 && this.spawnQueue[0]!.time <= this.combatTime) {
      const ev = this.spawnQueue.shift()!;
      spawnZombie(combat, ev.type, ev.col);
      this.nextZombieId = combat.nextZombieId;
    }

    if (this.rainPending > 0) {
      this.rainTick -= FIXED_DT;
      if (this.rainTick <= 0) {
        this.rainTick = 0.1;
        const ang = this.prng.next() * Math.PI * 2;
        const rad = Math.sqrt(this.prng.next()) * RAIN_RADIUS;
        this.sampleRainDrops.push({
          id: this.nextDropId,
          x: this.rainCenter.x + Math.cos(ang) * rad,
          y: this.rainCenter.y + Math.sin(ang) * rad,
          radius: RAIN_RADIUS,
          fallProgress: 0,
          satiety: Math.round(24 * scaleWave(this.wave)),
        });
        this.nextDropId += 1;
        this.rainPending -= 1;
      }
    }

    const pipe = this.pipelineWorld();
    tickPipeline(pipe);
    this.gold = pipe.gold;
    this.nextDishId = pipe.nextDishId;
    this.catGoldGranted = pipe.catGoldGranted;

    const combat2 = this.combatWorld();
    tickServers(combat2);
    tickProjectiles(combat2, this.projectileGrid);
    tickZombies(combat2);
    if (!this.paused) tickComboTimer(combat2);
    this.flushComboTier();
    this.gold = combat2.gold;
    this.signboardHp = combat2.signboardHp;
    this.vipZombieId = combat2.vipZombieId;
    this.nextZombieId = combat2.nextZombieId;
    this.nextProjectileId = combat2.nextProjectileId;
    this.nextPoolId = combat2.nextPoolId;
    this.zombies = combat2.zombies;
    this.projectiles = combat2.projectiles;
    this.spicyPools = combat2.spicyPools;
    this.sampleRainDrops = combat2.sampleRainDrops;

    if (this.signboardHp <= 0) {
      this.phase = 'defeat';
      this.trimEvents();
      return;
    }

    if (!this.waveClearing && this.spawnQueue.length === 0 && livingUnsatisfied(this.combatWorld()) === 0) {
      this.beginWaveClear();
    }
    this.trimEvents();
  }

  private flavorLabel(): string {
    const flavors = Object.entries(this.waveFlavorDealt).sort((a, b) => b[1] - a[1]);
    const key = flavors[0]?.[0] ?? 'none';
    if ((flavors[0]?.[1] ?? 0) <= 0) return '原味';
    return FLAVOR_CN[key] ?? '原味';
  }

  private receiptSuggestion(): string {
    const servers = this.facilities.filter((f) => f.category === 'server');
    if (servers.some((s) => (s.waveNoDishSec ?? 0) >= 3)) return '建议补灶/提速带';
    if (Object.values(this.flowMap).some((s) => s === 'dead_end' || s === 'unpaired')) return '建议接通';
    const spawns = WAVE_SPAWNS[this.wave - 1] ?? [];
    const highArmor = spawns.some((s) =>
      s.type === 'fatty' || s.type === 'critic' || s.type === 'boss_glutton' || s.type === 'boss_woktank' || s.type === 'boss_emperor',
    );
    if (highArmor) return '建议揉面/大骨';
    return '建议加加工台';
  }

  private captureWaveMvp(): void {
    const servers = this.facilities.filter((f) => f.category === 'server');
    const total = servers.reduce((sum, f) => sum + f.waveSatietyDealt, 0);
    let best = servers[0];
    for (const f of servers) {
      if (!best || f.waveSatietyDealt > best.waveSatietyDealt) best = f;
    }
    const flavor = this.flavorLabel();
    this.waveMvp =
      best && total > 0
        ? {
            serverName: FACILITIES[best.facilityId].name,
            share: best.waveSatietyDealt / total,
            flavor,
          }
        : null;
    this.lastReceipt = {
      wave: this.wave,
      waveFedCount: this.waveFedCount,
      waveTotalCount: this.waveTotalCount,
      runFedCount: this.stats.fedCount,
      runGoldEarned: this.stats.totalGoldEarned,
      waveMaxCombo: this.waveMaxCombo,
      attributedSatiety: total,
      unattributedSatiety: this.unattributedSatiety,
      mvp: this.waveMvp ? { ...this.waveMvp } : null,
      suggestion: this.receiptSuggestion(),
      servers: servers.map((s) => ({
        serverId: s.id,
        serverName: FACILITIES[s.facilityId].name,
        servedCount: s.waveServedCount ?? 0,
        starveNoEnemySec: s.waveNoEnemySec ?? 0,
        starveNoDishSec: s.waveNoDishSec ?? 0,
        waveSatietyDealt: s.waveSatietyDealt,
      })),
    };
  }

  private flushComboTier(): void {
    const tier = this.pendingComboTier;
    this.pendingComboTier = 0;
    if (tier === 3 || tier === 5 || tier === 10) {
      this.pushEvent({ kind: 'combo_tier', tier, count: this.comboCount });
    }
  }

  private beginWaveClear(): void {
    this.captureWaveMvp();
    this.comboCount = 0;
    this.comboTimer = 0;
    this.pendingComboTier = 0;
    this.waveClearing = true;
    this.waveClearTimer = isBossWave(this.wave) ? WAVE_CLEAR_BOSS : WAVE_CLEAR_NORMAL;
    clearKitchenDishes(this.facilities);
    this.projectiles = [];
    this.spicyPools = [];
    this.sampleRainDrops = [];
    this.rainPending = 0;
    this.wokFrenzyTimer = 0;
  }

  private finishWaveClear(): void {
    this.waveClearing = false;
    this.waveClearTimer = 0;
    const bonus = bonusGold(this.wave);
    this.gold += bonus;
    this.stats.totalGoldEarned += bonus;
    if (this.wave >= 30) {
      this.phase = 'victory';
      return;
    }
    if (isRecipeWave(this.wave)) {
      this.phase = 'recipe_draft';
      this.recipeDraftChoices = this.rollRecipes();
      return;
    }
    this.advanceAfterWave();
  }

  private rollRecipes(): RecipeId[] {
    const pool = RECIPE_IDS.filter((id) => !this.recipes.includes(id));
    const choices: RecipeId[] = [];
    const copy = pool.slice();
    while (choices.length < 3 && copy.length > 0) {
      const idx = this.prng.int(copy.length);
      const id = copy.splice(idx, 1)[0];
      if (id) choices.push(id);
    }
    return choices;
  }

  private advanceAfterWave(): void {
    this.wave += 1;
    this.phase = 'build';
    this.freeRefreshLeft = 1;
    const locked = this.shop;
    this.shop = createEmptyShop(this.prng, this.wave).map((slot, i) => {
      const prev = locked[i];
      if (prev?.locked && !prev.sold) return { ...prev, index: i, locked: true };
      return slot;
    });
    this.refreshFlow();
  }

  drainVisualEvents(): CombatVisualEvent[] {
    const out = this.pendingVisualEvents.slice();
    this.pendingVisualEvents = [];
    return out;
  }

  getSnapshot(): EngineSnapshot {
    return {
      phase: this.phase,
      wave: this.wave,
      maxWaves: 30,
      simTime: this.simTime,
      waveClearTimer: this.waveClearTimer,
      gold: this.gold,
      signboardHp: this.signboardHp,
      signboardMaxHp: this.signboardMaxHp,
      speedMult: this.speedMult,
      vipZombieId: this.vipZombieId,
      wokFrenzyTimer: this.wokFrenzyTimer,
      wokFrenzyCd: this.wokFrenzyCd,
      sampleRainCd: this.sampleRainCd,
      freeRefreshLeft: this.freeRefreshLeft,
      shop: this.shop.map((s) => ({ ...s })),
      bench: this.bench.map((b) => (b ? cloneFacility(b) : null)),
      facilities: this.facilities.map(cloneFacility),
      flowMap: { ...this.flowMap },
      activeDishCount: countActiveDishes(this.facilities),
      projectileCount: this.projectiles.length,
      projectiles: this.projectiles.map((p) => ({
        ...p,
        dish: cloneDishEntity(p.dish),
        hitIds: p.hitIds.slice(),
      })),
      spicyPools: this.spicyPools.map((p) => ({ ...p })),
      sampleRainDrops: this.sampleRainDrops.map((d) => ({ ...d })),
      zombies: this.zombies.map((z) => ({ ...z })),
      recipes: this.recipes.slice(),
      recipeDraftChoices: this.recipeDraftChoices.slice(),
      stats: { ...this.stats },
      waveMvp: this.waveMvp ? { ...this.waveMvp } : null,
      comboCount: this.comboCount,
      comboTimer: this.comboTimer,
      waveMaxCombo: this.waveMaxCombo,
      waveFedCount: this.waveFedCount,
      waveTotalCount: this.waveTotalCount,
      lastReceipt: this.lastReceipt
        ? {
            ...this.lastReceipt,
            mvp: this.lastReceipt.mvp ? { ...this.lastReceipt.mvp } : null,
            servers: this.lastReceipt.servers.map((s) => ({ ...s })),
          }
        : null,
      paused: this.paused,
      selectedFacilityId: this.selectedFacilityId,
      rainAim: this.rainAim ? { ...this.rainAim } : null,
      canUndo: this.undoStack.length > 0,
      specialTiles: this.specialTiles.map((t) => ({ ...t })),
      rainFlavor: this.rainFlavor,
      discoveredEvolutions: this.discoveredEvolutions.slice(),
      pendingDiscoveryToasts: this.pendingDiscoveryToasts.map((t) => ({ ...t })),
    };
  }

  private pushEvent(ev: CombatVisualEvent): void {
    this.pendingVisualEvents.push(ev);
    this.trimEvents();
  }

  private trimEvents(): void {
    while (this.pendingVisualEvents.length > MAX_VISUAL_EVENTS) this.pendingVisualEvents.shift();
  }

  private bindShop(): ShopWorld {
    engineRef = this;
    return {
      wave: this.wave,
      gold: this.gold,
      shop: this.shop,
      bench: this.bench,
      facilities: this.facilities,
      nextFacilityId: this.nextFacilityId,
      freeRefreshLeft: this.freeRefreshLeft,
      prng: this.prng,
    };
  }

  private syncShop(world: ShopWorld): void {
    this.gold = world.gold;
    this.shop = world.shop;
    this.bench = world.bench;
    this.facilities = world.facilities;
    this.nextFacilityId = world.nextFacilityId;
    this.freeRefreshLeft = world.freeRefreshLeft;
  }
}

let engineRef: Engine;

export function createEngine(seed = 1): Engine {
  return new Engine(seed);
}
