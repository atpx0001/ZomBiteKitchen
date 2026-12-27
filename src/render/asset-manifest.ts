export type AssetTier = 'P0' | 'P1';
export type AssetFormat = 'png' | 'jpg';

export interface AssetEntry {
  key: string;
  path: string;
  tier: AssetTier;
  width: number;
  height: number;
  format: AssetFormat;
  maxBytes: number;
  logicalW: number;
  logicalH: number;
  anchorX: number;
  anchorY: number;
}

function jpg(
  key: string,
  path: string,
  width: number,
  height: number,
  maxBytes: number,
  logicalW: number,
  logicalH: number,
): AssetEntry {
  return { key, path, tier: 'P0', width, height, format: 'jpg', maxBytes, logicalW, logicalH, anchorX: 0, anchorY: 0 };
}

function png(
  key: string,
  path: string,
  tier: AssetTier,
  width: number,
  height: number,
  maxBytes: number,
  logicalW: number,
  logicalH: number,
  anchorX: number,
  anchorY: number,
): AssetEntry {
  return { key, path, tier, width, height, format: 'png', maxBytes, logicalW, logicalH, anchorX, anchorY };
}

const ENTRIES: AssetEntry[] = [
  jpg('bg_street', 'assets/bg/bg_street.jpg', 810, 1110, 160 * 1024, 540, 740),
  jpg('bg_kitchen', 'assets/bg/bg_kitchen.jpg', 810, 1380, 180 * 1024, 540, 920),
  png('bg_awning', 'assets/bg/bg_awning.png', 'P0', 810, 180, 75 * 1024, 540, 120, 0, 0),
  png('bg_awning_damaged', 'assets/bg/bg_awning_damaged.png', 'P0', 810, 180, 75 * 1024, 540, 120, 0, 0),
  png('zombie_drooler', 'assets/zombies/zombie_drooler.png', 'P0', 128, 128, 28 * 1024, 68, 68, 0.5, 0.88),
  png('zombie_scooter', 'assets/zombies/zombie_scooter.png', 'P0', 128, 128, 28 * 1024, 68, 68, 0.5, 0.88),
  png('zombie_fatty', 'assets/zombies/zombie_fatty.png', 'P0', 128, 128, 28 * 1024, 68, 68, 0.5, 0.88),
  png('zombie_critic', 'assets/zombies/zombie_critic.png', 'P0', 128, 128, 28 * 1024, 68, 68, 0.5, 0.88),
  png('zombie_group_buyer', 'assets/zombies/zombie_group_buyer.png', 'P0', 128, 128, 28 * 1024, 68, 68, 0.5, 0.88),
  png('boss_glutton', 'assets/zombies/boss_glutton.png', 'P0', 192, 192, 48 * 1024, 116, 116, 0.5, 0.88),
  png('boss_woktank', 'assets/zombies/boss_woktank.png', 'P0', 192, 192, 48 * 1024, 116, 116, 0.5, 0.88),
  png('boss_woktank_broken', 'assets/zombies/boss_woktank_broken.png', 'P0', 192, 192, 48 * 1024, 116, 116, 0.5, 0.88),
  png('boss_emperor', 'assets/zombies/boss_emperor.png', 'P0', 192, 192, 48 * 1024, 116, 116, 0.5, 0.88),
  png('boss_emperor_enraged', 'assets/zombies/boss_emperor_enraged.png', 'P0', 192, 192, 48 * 1024, 116, 116, 0.5, 0.88),
  png('srv_runner', 'assets/servers/srv_runner.png', 'P0', 128, 128, 28 * 1024, 66, 66, 0.5, 0.52),
  png('srv_frisbee', 'assets/servers/srv_frisbee.png', 'P0', 128, 128, 28 * 1024, 66, 66, 0.5, 0.52),
  png('srv_catapult', 'assets/servers/srv_catapult.png', 'P0', 128, 128, 28 * 1024, 66, 66, 0.5, 0.52),
  png('srv_sniper', 'assets/servers/srv_sniper.png', 'P0', 128, 128, 28 * 1024, 66, 66, 0.5, 0.52),
  png('srv_ramen', 'assets/servers/srv_ramen.png', 'P0', 128, 128, 28 * 1024, 66, 66, 0.5, 0.52),
  png('dish_baozi', 'assets/dishes/dish_baozi.png', 'P0', 96, 96, 18 * 1024, 34, 34, 0.5, 0.5),
  png('dish_xiaolong', 'assets/dishes/dish_xiaolong.png', 'P0', 96, 96, 18 * 1024, 34, 34, 0.5, 0.5),
  png('dish_bone', 'assets/dishes/dish_bone.png', 'P0', 96, 96, 18 * 1024, 36, 36, 0.5, 0.5),
  png('dish_hotpot', 'assets/dishes/dish_hotpot.png', 'P0', 96, 96, 18 * 1024, 36, 36, 0.5, 0.5),
  png('dish_fried_combo', 'assets/dishes/dish_fried_combo.png', 'P0', 96, 96, 18 * 1024, 36, 36, 0.5, 0.5),
  png('dish_sample_box', 'assets/dishes/dish_sample_box.png', 'P0', 96, 96, 20 * 1024, 46, 46, 0.5, 0.5),
  png('fx_reaction_steam', 'assets/fx/fx_reaction_steam.png', 'P0', 160, 160, 38 * 1024, 80, 80, 0.5, 0.5),
  png('fx_reaction_shatter', 'assets/fx/fx_reaction_shatter.png', 'P0', 160, 160, 38 * 1024, 80, 80, 0.5, 0.5),
  png('fx_reaction_oil_stink', 'assets/fx/fx_reaction_oil_stink.png', 'P0', 160, 160, 38 * 1024, 80, 80, 0.5, 0.5),
  png('fx_camera_flash', 'assets/fx/fx_camera_flash.png', 'P0', 160, 160, 32 * 1024, 80, 80, 0.5, 0.5),
  png('fx_spicy_pool', 'assets/fx/fx_spicy_pool.png', 'P0', 128, 128, 28 * 1024, 64, 64, 0.5, 0.5),
  png('fx_bubble_burp', 'assets/fx/fx_bubble_burp.png', 'P0', 128, 96, 22 * 1024, 64, 48, 0.5, 1),
  png('fx_bubble_yummy', 'assets/fx/fx_bubble_yummy.png', 'P0', 128, 96, 22 * 1024, 64, 48, 0.5, 1),
  png('fx_bubble_spicy', 'assets/fx/fx_bubble_spicy.png', 'P0', 128, 96, 22 * 1024, 64, 48, 0.5, 1),
  png('ui_skill_wok', 'assets/ui/ui_skill_wok.png', 'P0', 128, 128, 28 * 1024, 56, 56, 0.5, 0.5),
  png('ui_skill_rain', 'assets/ui/ui_skill_rain.png', 'P0', 128, 128, 28 * 1024, 56, 56, 0.5, 0.5),
  png('ui_michelin_plaque', 'assets/ui/ui_michelin_plaque.png', 'P0', 320, 160, 55 * 1024, 280, 140, 0.5, 0.5),
  png('fac_stove_baozi', 'assets/facilities/fac_stove_baozi.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_stove_xiaolong', 'assets/facilities/fac_stove_xiaolong.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_stove_bone', 'assets/facilities/fac_stove_bone.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_stove_hotpot', 'assets/facilities/fac_stove_hotpot.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_belt_normal', 'assets/facilities/fac_belt_normal.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_belt_turbo', 'assets/facilities/fac_belt_turbo.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_splitter', 'assets/facilities/fac_splitter.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_portal', 'assets/facilities/fac_portal.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_cumin', 'assets/facilities/fac_proc_cumin.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_flame', 'assets/facilities/fac_proc_flame.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_ice', 'assets/facilities/fac_proc_ice.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_fryer', 'assets/facilities/fac_proc_fryer.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_mallet', 'assets/facilities/fac_proc_mallet.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_stinky', 'assets/facilities/fac_proc_stinky.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_spotlight', 'assets/facilities/fac_proc_spotlight.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
  png('fac_proc_cat', 'assets/facilities/fac_proc_cat.png', 'P1', 128, 128, 28 * 1024, 66, 66, 0.5, 0.5),
];

export const ASSET_KEYS = ENTRIES.map((e) => e.key);
export const P0_KEYS = ENTRIES.filter((e) => e.tier === 'P0').map((e) => e.key);
export const ASSET_MANIFEST: Record<string, AssetEntry> = Object.fromEntries(ENTRIES.map((e) => [e.key, e]));
