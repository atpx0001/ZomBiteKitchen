# Canvas DPR and kitchen layout fix

## Change summary

Two owner-confirmed layout bugs were fixed with a minimal code change. `public/assets/` was not modified (11 original images remain). `COUNTER_DEFENSE_Y=740`, `CAM_COMBAT_Y=0`, pointer mapping in `src/ui/ui-controller.ts` lines 42-47, combat/logistics/economy core logic, and `docs/僵尸干饭屋_玩法策划方案.md` were left unchanged.

### Fix 1: Canvas DPR render scale

`src/render/renderer.ts` `draw()` no longer resets the canvas to the identity matrix. At the start of `draw()` it now sets:

`ctx.setTransform(ctx.canvas.width / VIEW_W, 0, 0, ctx.canvas.height / VIEW_H, 0, 0)`

then `clearRect(0, 0, VIEW_W, VIEW_H)`, and keeps that transform through world layers and HUD. No other `setTransform` identity reset exists under `src/render/`.

### Fix 2: kitchen camera 640 and bottom bar

- `CAM_KITCHEN_Y` changed from `700` to `640` so awning top `AWNING_Y0=712` sits at screen Y `72`, flush under the 72px HUD.
- `src/render/camera.ts` clamps camera Y to `[0, WORLD_H - VIEW_H]` (`0..700`) during slide, peek, and phase sync so `0 <-> 640` stays in range and the bottom of the 1660px world does not tear.
- Bottom action bar moved from world Y `1545` to `1515`. Drawing and hit testing share `ACTION_BAR_Y=1515` and `ACTION_BAR_H=48`. Button bottoms sit at world Y `1563` (`<= 1575`).
- Remaining kitchen-camera literal `slideTo(700)` in `ui-controller.ts` now uses `CAM_KITCHEN_Y`.

## Verification commands

`REQUIRE_ASSET_TIER` was unset.

### `npm test`

```
> zombite-kitchen@2.1.0 test
> vitest run

 RUN  v2.1.9 E:/SelfProject/geminiTestGame2

 ✓ tests/assets-manifest.test.ts (4 tests) 30ms
 ✓ tests/shop-merge.test.ts (4 tests) 15ms
 ✓ tests/combat-reactions.test.ts (6 tests) 35ms
 ✓ tests/pipeline.test.ts (6 tests) 139ms
 ✓ tests/renderer-dpr.test.ts (1 test) 6ms
 ✓ tests/balance-30waves.test.ts (3 tests) 322ms

 Test Files  6 passed (6)
      Tests  24 passed (24)
```

The new case is `tests/renderer-dpr.test.ts`: `renderer.draw()` keeps the physical/logical scale matrix under high DPR (`1.5`) and does not reset to 1x.

### `npx tsc --noEmit`

Exit code `0`, no diagnostics.

### `npm run build`

```
> zombite-kitchen@2.1.0 build
> tsc --noEmit && vite build

vite v5.4.21 building for production...
✓ 25 modules transformed.
dist/index.html                  0.51 kB │ gzip:  0.37 kB
dist/assets/index-DfQD6u0h.css   0.38 kB │ gzip:  0.26 kB
dist/assets/index-DzYRS-Gn.js   79.92 kB │ gzip: 25.94 kB
✓ built in 343ms
```

## Browser play-check

Dev server: `http://localhost:5188/`. Native display DPR was already non-1x, matching the original ~1.35 failure case.

Measured values on the kitchen/build view:

| Metric | Value |
| --- | --- |
| `window.devicePixelRatio` | `1.3499999046325684` |
| Canvas backing size | `728 x 1295` (`floor(540*dpr) x floor(960*dpr)`) |
| Canvas CSS size | `687 x 1222` (`clientWidth/Height`; bounding rect `686.99 x 1221.99`) |
| Transform after draw | `a=1.3481481075286865, b=0, c=0, d=1.3489583730697632, e=0, f=0` |
| Expected scale | `canvas.width/540 = 1.348148148148148`, `canvas.height/960 = 1.3489583333333333` |

Play-check notes:

- Game fills the canvas. Corner and edge samples were opaque game pixels (`alpha=255`); no right or bottom empty band on the canvas. The dark surround outside the canvas is the page background.
- Clicking shop slot 0 center bought the splitter (`gold 25 -> 7`, slot sold).
- Selecting the starter stove and clicking rotate R center changed its dir `N -> E`.
- Clicking 开张迎客! center started combat (`phase: build -> combat`).
- Kitchen camera shows the full awning immediately below the HUD. Sample at logical Y=80 was awning red `(235, 121, 101)`.
- Bottom action bar (旋转 R / 拆除 / 刷新 / 开张迎客!) is fully visible with margin under the buttons. Peek from combat back to kitchen kept the same DPR transform and showed the awning plus action bar with no bottom gap.

Nothing remains for this layout fix. No PR was opened.
