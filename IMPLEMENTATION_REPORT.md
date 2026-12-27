# 《僵尸干饭屋》M1–M5 Implementation Report

Implemented the owner-approved v2.1 plan in `E:\SelfProject\geminiTestGame2`. `docs/僵尸干饭屋_玩法策划方案.md` was preserved. This worker wrote **0** image files under `public/assets/`.

**This round is ready for 04 under zero-image / partial procedural fallback.** Owner-approved gate: do not wait for 05's 52 original images, and do not run `REQUIRE_ASSET_TIER=ALL`. ALL-tier art verification stays deferred until the 52 originals exist.

## File change summary

Initialized Vite 5 + TypeScript 5 (`strict: true`) + Canvas 2D + native WebAudio + Vitest.

| Area | Files |
| --- | --- |
| Scaffold | `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts` (`base: './'`), `index.html`, `.gitignore`, `src/style.css`, `src/vite-env.d.ts` |
| Core | `src/core/types.ts`, `constants.ts`, `prng.ts`, `grid.ts`, `pipeline.ts`, `combat.ts`, `shop.ts`, `engine.ts` |
| Data | `src/data/facilities.ts`, `recipes.ts`, `zombies.ts`, `waves.ts` |
| Render | `src/render/asset-manifest.ts`, `assets.ts`, `camera.ts`, `cartoon-sprites.ts`, `particles.ts`, `vfx-director.ts`, `renderer.ts` |
| Audio / UI / debug | `src/audio/synth.ts`, `src/ui/ui-controller.ts`, `src/debug/debug-bridge.ts`, `src/main.ts` |
| Tests | `tests/pipeline.test.ts`, `shop-merge.test.ts`, `combat-reactions.test.ts`, `balance-30waves.test.ts`, `assets-manifest.test.ts` |

Locked v2.1 rules covered in code:

- 540×960 dual-zone world, camera slide, 60 Hz sim with persistent accumulator, mulberry32 only in `src/core/`
- 21 facilities with 1/2/3★ stats, 12 recipes, 8 zombies including 3 bosses, 30 waves
- Shop / 3-merge / 100% refund, two chef skills, VIP targeting
- Portal in/out + `R` cycle `in → out(N/E/S/W)`, out-portal push along `dir`
- Snapshot exposes `projectiles`, `spicyPools`, `sampleRainDrops`, `waveClearTimer`
- 3★ splitter copy uses a new id and deep-copied stats / `appliedFacilityIds`, skipped at 120 dishes
- `waveClearTimer` re-entry guard; chef skills rejected while clearing
- CombatVfxDirector uses presentation-only visual hash, never core PRNG
- AssetManager loads `${import.meta.env.BASE_URL}${entry.path}` with 3s non-blocking fallback and Q-style procedural drawing
- `COUNTER_DEFENSE_Y = 740`; zombies with `y >= 725` get a visual lift only
- Wave 1 default layout `(3,3)` stove, `(3,2)/(3,1)` belts, `(3,0)` runner
- `window.__ZOMBITE_DEBUG__` exposes the required 10 methods

This FPS follow-up did not change game code. Steady-state measurement in a focused Chrome window showed the loop already running at display refresh, so the earlier ~10 FPS samples were automation throttling.

## Full Vitest output (`REQUIRE_ASSET_TIER` unset)

```
> zombite-kitchen@2.1.0 test
> vitest run

 RUN  v2.1.9 E:/SelfProject/geminiTestGame2

 ✓ tests/assets-manifest.test.ts (4 tests) 34ms
 ✓ tests/shop-merge.test.ts (4 tests) 25ms
 ✓ tests/combat-reactions.test.ts (6 tests) 53ms
 ✓ tests/pipeline.test.ts (6 tests) 194ms
 ✓ tests/balance-30waves.test.ts (3 tests) 454ms
   ✓ 30-wave balance > runs a 30-wave headless simulation without crashing 353ms

 Test Files  5 passed (5)
      Tests  23 passed (23)
   Start at  17:59:46
   Duration  2.09s (transform 962ms, setup 0ms, collect 2.89s, tests 760ms, environment 3ms, prepare 1.77s)
```

## tsc and build output

`npx tsc --noEmit` exited 0 with no diagnostics.

```
> zombite-kitchen@2.1.0 build
> tsc --noEmit && vite build

vite v5.4.21 building for production...
transforming...
✓ 25 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  0.51 kB │ gzip:  0.36 kB
dist/assets/index-DfQD6u0h.css   0.38 kB │ gzip:  0.26 kB
dist/assets/index-DfFDTEbd.js   79.81 kB │ gzip: 25.87 kB
✓ built in 537ms
```

`dist/index.html` uses relative `./assets/...` paths because `base` is `'./'`.

## Steady-state FPS

M3 asks for about 60 FPS. Remeasured in a focused Chrome window at `http://localhost:5174/` (`hasFocus: true`, `visibility: visible`), counting both `requestAnimationFrame` callbacks and canvas `clearRect` draws over 3 seconds.

| Window | Frames / draws | Game FPS | p50 frame | p95 frame | Debug FPS |
| --- | --- | --- | --- | --- | --- |
| Build, 3s | 541 / 541 | 180.1 | 5.6 ms | 5.7 ms | 179.7 |
| Combat, 3s | 540 / 540 | 179.9 | 5.6 ms | 5.7 ms | 179.7 |
| After Wave 1 clear, 3s | 540 / 540 | 179.8 | 5.6 ms | 5.7 ms | 179.7 |

The machine display is about 180 Hz, so 5.6 ms frames are vsync. No measured frame exceeded 33 ms. Combat `simTime` advanced 3.0 s over the 3.0 s sample, so the 60 Hz accumulator stayed locked to real time.

Earlier ~10 FPS / ~100 ms samples came from ego-browser: that window reported `hasFocus: false`, ran near 180 FPS for the first second of an in-page measurement, then throttled to 10 FPS. Those waits were not the game loop's steady state. No FPS code fix was required.

## Browser play-check notes

Checked `http://localhost:5174/` in a focused Chrome window, with procedural fallback for every missing sprite.

- Boot: title `僵尸干饭屋 · ZomBite Kitchen`, Wave 1 default layout `(3,3)` stove, `(3,2)/(3,1)` belts, `(3,0)` runner, all 10 debug methods present.
- Build/shop: added gold, bought a belt and a shop card; gold 75 → 55, facilities 4 → 6, one shop slot sold.
- Start combat: phase `combat`, `simTime ≈ 1.67`, 1 zombie spawned.
- Skills: 猛火颠勺 `wokFrenzyTimer ≈ 5.97`; 试吃雨 `sampleRainCd ≈ 25.92`.
- Camera: peek from combat returned to the kitchen build UI while phase stayed `combat`.
- Debug bridge: `setSpeed(2)`, `setHp(91)`, `grantRecipe('laoganma')`, `stepFrames(20)` worked.
- Wave 1 default layout threw and fed: later snapshot `phase = build`, `wave = 2`, `thrown = 11`, `fedCount = 6`, gold 89. HP stayed 91 from the debug `setHp` call.
- FPS after that clear: 179.7, `frameMs` 5.7.
- Missing dish fetch `./assets/dishes/dish_baozi.png` returned Vite `text/html` fallback. Present background files loaded as images. Facilities still drew simple fallback tiles. Console 404 was only `/favicon.ico`.

## 52 assets present?

No. This worker wrote no files under `public/assets/`. During this round, 05 began dropping originals; a late scan saw background and zombie files appearing, still far short of 52. `REQUIRE_ASSET_TIER=ALL` was not enabled. Regular `npm test` stayed green.

## Remaining owner checks

1. After 05 delivers the 52 originals, rerun `$env:REQUIRE_ASSET_TIER='ALL'; npm test`, then tsc, build, and a real-image play-check.
2. 04-交付审核 can review this fallback build now; real-art acceptance waits on 05.
3. Combat Juice polish with the full sprite set, Boss banners, and awning occlusion should be rechecked once the 52 images exist.
