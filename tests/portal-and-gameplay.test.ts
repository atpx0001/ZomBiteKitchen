import { describe, expect, it } from 'vitest';
import { applyHit, spawnZombie, tickZombies, type CombatWorld } from '../src/core/combat';
import { Engine } from '../src/core/engine';
import { mulberry32 } from '../src/core/prng';
import type { DishStats, FacilityId } from '../src/core/types';

function forceShopSlot(engine: Engine, index: number, facilityId: FacilityId, price: number): void {
  engine.shop[index] = {
    index,
    facilityId,
    quality: 'purple',
    price,
    locked: false,
    sold: false,
  };
}

function fillKitchenAndBench(engine: Engine, leaveKitchen: number, leaveBench: number): void {
  engine.addGold(500);
  const kitchenCells: Array<{ col: number; row: number }> = [];
  for (let row = 1; row <= 5; row += 1) {
    for (let col = 0; col <= 6; col += 1) {
      if (!engine.facilities.some((f) => f.col === col && f.row === row)) kitchenCells.push({ col, row });
    }
  }
  const occupy = Math.max(0, kitchenCells.length - leaveKitchen);
  for (let i = 0; i < occupy; i += 1) {
    const cell = kitchenCells[i]!;
    engine.debugPlace('belt_normal', 1, cell.col, cell.row, 'N');
  }
  engine.bench = [null, null, null];
  for (let i = 0; i < 3 - leaveBench; i += 1) {
    engine.bench[i] = engine.debugPlace('proc_flame', 1, -1, -1, 'N');
  }
  engine.facilities = engine.facilities.filter((f) => f.row >= 0);
}

function blankStats(partial: Partial<DishStats> = {}): DishStats {
  return { taste: 20, spice: 0, chill: 0, oil: 0, chew: 0, stink: 0, glamour: 0, ...partial };
}

function makeWorld(wave = 1): CombatWorld {
  return {
    wave,
    simTime: 0,
    recipes: [],
    gold: 0,
    signboardHp: 100,
    signboardMaxHp: 100,
    vipZombieId: null,
    wokFrenzyTimer: 0,
    facilities: [],
    zombies: [],
    projectiles: [],
    spicyPools: [],
    sampleRainDrops: [],
    nextZombieId: 1,
    nextProjectileId: 1,
    nextPoolId: 1,
    prng: mulberry32(1),
    events: [],
    stats: { fedCount: 0, totalGoldEarned: 0, totalDishesThrown: 0 },
    rainImpacts: [],
    rainFlavor: 'plain',
    spawnSerial: 0,
  };
}

describe('portal pair purchase', () => {
  it('grants paired in and out portals from a shop buy', () => {
    const engine = new Engine(61);
    engine.addGold(40);
    forceShopSlot(engine, 0, 'portal', 26);
    const gold = engine.gold;
    const result = engine.buySlot(0);
    expect(result.ok).toBe(true);
    expect(engine.gold).toBe(gold - 26);
    const portals = [
      ...engine.facilities.filter((f) => f.facilityId === 'portal'),
      ...engine.bench.filter((b): b is NonNullable<typeof b> => Boolean(b && b.facilityId === 'portal')),
    ];
    expect(portals).toHaveLength(2);
    expect(portals.some((p) => p.portalRole === 'in')).toBe(true);
    expect(portals.some((p) => p.portalRole === 'out')).toBe(true);
  });

  it('rejects a portal buy with STORAGE_FULL when only one slot remains', () => {
    const engine = new Engine(62);
    fillKitchenAndBench(engine, 1, 0);
    forceShopSlot(engine, 0, 'portal', 26);
    const preview = engine.previewBuySlot(0);
    expect(preview.canBuy).toBe(false);
    expect(preview.disabledReason).toBe('STORAGE_FULL');
    const bought = engine.buySlot(0);
    expect(bought.ok).toBe(false);
    expect(bought.reason).toBe('STORAGE_FULL');
    expect(engine.shop[0]!.sold).toBe(false);
  });

  it('keeps debugPlace portal as a single unpaired gate', () => {
    const engine = new Engine(63);
    const gate = engine.debugPlace('portal', 1, 1, 3, 'N');
    expect(engine.facilities.filter((f) => f.facilityId === 'portal')).toHaveLength(1);
    expect(gate.portalPairIndex).toBe(-1);
  });
});

describe('M3 gameplay', () => {
  it('generates deterministic special tiles that avoid the starter kitchen cells', () => {
    const a = new Engine(71);
    const b = new Engine(71);
    expect(a.specialTiles).toHaveLength(3);
    expect(a.specialTiles.map((t) => t.kind).sort()).toEqual(['fire', 'slide', 'tip']);
    expect(a.specialTiles).toEqual(b.specialTiles);
    for (const tile of a.specialTiles) {
      expect(['3,1', '3,2', '3,3']).not.toContain(`${tile.col},${tile.row}`);
    }
  });

  it('applies fire, slide, and tip tile bonuses', () => {
    const engine = new Engine(72);
    engine.facilities = engine.facilities.filter((f) => f.row === 0);
    const fire = engine.specialTiles.find((t) => t.kind === 'fire')!;
    const slide = engine.specialTiles.find((t) => t.kind === 'slide')!;
    const tip = engine.specialTiles.find((t) => t.kind === 'tip')!;
    engine.debugPlace('stove_baozi', 1, fire.col, fire.row, 'E');
    engine.debugPlace('belt_normal', 1, slide.col, slide.row, 'E');
    engine.debugPlace('belt_normal', 1, tip.col, tip.row, 'E');
    engine.startCombat();
    engine.stepFrames(90);
    const stove = engine.facilities.find((f) => f.facilityId === 'stove_baozi')!;
    expect(stove.cookTimer).toBeGreaterThanOrEqual(0);

    const slideEngine = new Engine(73);
    slideEngine.facilities = slideEngine.facilities.filter((f) => f.row === 0);
    const slideTile = slideEngine.specialTiles.find((t) => t.kind === 'slide')!;
    slideEngine.debugPlace('stove_baozi', 1, slideTile.col === 0 ? 1 : 0, slideTile.row, slideTile.col === 0 ? 'W' : 'E');
    slideEngine.debugPlace('belt_normal', 1, slideTile.col, slideTile.row, 'N');
    slideEngine.startCombat();
    let glam = 0;
    for (let i = 0; i < 240; i += 1) {
      slideEngine.step();
      for (const f of slideEngine.facilities) {
        if (f.heldDish) glam = Math.max(glam, f.heldDish.stats.glamour);
      }
    }
    expect(glam).toBeGreaterThanOrEqual(12);

    const tipEngine = new Engine(74);
    tipEngine.facilities = tipEngine.facilities.filter((f) => f.row === 0);
    const tipTile = tipEngine.specialTiles.find((t) => t.kind === 'tip')!;
    const fromCol = tipTile.col === 0 ? 1 : tipTile.col - 1;
    const dir = tipTile.col === 0 ? 'W' : 'E';
    if (tipTile.row !== 1) {
      tipEngine.debugPlace('belt_normal', 1, tipTile.col, 1, 'N');
      for (let row = 2; row < tipTile.row; row += 1) {
        tipEngine.debugPlace('belt_normal', 1, tipTile.col, row, 'N');
      }
    }
    tipEngine.debugPlace('srv_runner', 1, tipTile.col, 0, 'N');
    tipEngine.debugPlace('stove_xiaolong', 1, fromCol, tipTile.row, dir);
    tipEngine.debugPlace('belt_normal', 1, tipTile.col, tipTile.row, tipTile.row === 1 ? 'N' : 'N');
    const gold = tipEngine.gold;
    tipEngine.startCombat();
    tipEngine.stepFrames(60 * 12);
    expect(tipEngine.gold).toBeGreaterThan(gold);
  });

  it('promotes a dish to signature after four distinct processors or portals', () => {
    const engine = new Engine(75);
    engine.facilities = engine.facilities.filter((f) => f.row === 0);
    engine.debugPlace('stove_baozi', 1, 0, 5, 'E');
    engine.debugPlace('proc_cumin', 1, 1, 5, 'E');
    engine.debugPlace('proc_flame', 1, 2, 5, 'E');
    engine.debugPlace('proc_ice', 1, 3, 5, 'E');
    engine.debugPlace('proc_fryer', 1, 4, 5, 'N');
    engine.debugPlace('belt_normal', 1, 4, 4, 'N');
    engine.debugPlace('belt_normal', 1, 4, 3, 'N');
    engine.debugPlace('belt_normal', 1, 4, 2, 'N');
    engine.debugPlace('belt_normal', 1, 4, 1, 'N');
    engine.facilities.find((f) => f.category === 'server')!.col = 4;
    engine.startCombat();
    let signed = false;
    let taste = 0;
    for (let i = 0; i < 360; i += 1) {
      engine.step();
      for (const f of engine.facilities) {
        const dishes = [f.heldDish, f.outputBuffer, ...f.magazine].filter(Boolean);
        for (const d of dishes) {
          if (d?.isSignature) {
            signed = true;
            taste = Math.max(taste, d.stats.taste);
          }
        }
      }
    }
    expect(signed).toBe(true);
    expect(taste).toBeGreaterThan(18);
  });

  it('lets a critic ignore half armor on high glamour and tip extra gold', () => {
    const world = makeWorld();
    const z = spawnZombie(world, 'critic', 3)!;
    z.armor = 30;
    z.maxArmor = 30;
    applyHit(world, z, blankStats({ taste: 40, glamour: 25 }), 1, { ignoreArmor: false, isAoE: false });
    expect(z.impressedByGlamour).toBe(true);
    z.satiety = z.maxSatiety;
    applyHit(world, z, blankStats({ taste: 80, glamour: 25 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.gold).toBeGreaterThanOrEqual(8);
  });

  it('slips scooters on chill with an internal cooldown', () => {
    const world = makeWorld();
    const z = spawnZombie(world, 'scooter', 2)!;
    applyHit(world, z, blankStats({ chill: 20 }), 1, { ignoreArmor: true, isAoE: false });
    expect(z.slipTimer).toBeGreaterThan(0);
    expect(z.slipCooldown).toBeGreaterThan(3);
    z.slipTimer = 0;
    applyHit(world, z, blankStats({ chill: 20 }), 1, { ignoreArmor: true, isAoE: false });
    expect(z.slipTimer).toBe(0);
  });

  it('marks the third even-wave spawn as an influencer and pays bounty gold', () => {
    const world = makeWorld(6);
    spawnZombie(world, 'drooler', 0);
    spawnZombie(world, 'drooler', 1);
    const star = spawnZombie(world, 'drooler', 2)!;
    expect(star.influencerTimer).toBe(14);
    star.satiety = star.maxSatiety;
    applyHit(world, star, blankStats({ taste: 1 }), 1, { ignoreArmor: true, isAoE: false });
    expect(world.gold).toBeGreaterThanOrEqual(3 + 8 + Math.floor(6 * 0.6));
  });

  it('inherits the dominant processor flavor into sample rain', () => {
    const engine = new Engine(76);
    engine.debugPlace('proc_flame', 2, 0, 4, 'N');
    engine.startCombat();
    engine.castRain(270, 360);
    expect(engine.rainFlavor).toBe('spice');
    engine.stepFrames(40);
    expect(engine.sampleRainDrops.length + engine.pendingVisualEvents.filter((e) => e.kind === 'skill_rain_impact').length).toBeGreaterThan(0);

    const ice = new Engine(77);
    ice.startCombat();
    ice.castRain(270, 360);
    expect(ice.rainFlavor).toBe('plain');
  });
});

void tickZombies;

