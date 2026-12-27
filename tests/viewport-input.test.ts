import { describe, expect, it } from 'vitest';
import { VIEW_W } from '../src/core/constants';
import {
  camKitchenY,
  computeUiLayout,
  computeViewportMetrics,
  logicalToScreen,
  SERVER_LABEL_Y,
  screenToLogical,
  setViewportMetrics,
} from '../src/render/viewport';

const CASES = [
  { w: 360, h: 800, viewH: 1200, kitchen: 460, mode: 'grid2' as const },
  { w: 390, h: 844, viewH: 1169, kitchen: 491, mode: 'grid2' as const },
  { w: 360, h: 720, viewH: 1080, kitchen: 580, mode: 'grid2' as const },
  { w: 540, h: 960, viewH: 960, kitchen: 640, mode: 'row4' as const },
  { w: 1440, h: 900, viewH: 960, kitchen: 640, mode: 'row4' as const },
];

function overlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

describe('viewport input A4', () => {
  it('round-trips logical/screen transforms within 0.5px across DPR 1 and 2', () => {
    for (const c of CASES) {
      for (const dpr of [1, 2]) {
        const metrics = computeViewportMetrics(c.w, c.h, dpr);
        expect(metrics.viewH).toBe(c.viewH);
        expect(metrics.camKitchenY).toBe(c.kitchen);
        expect(camKitchenY(metrics.viewH)).toBe(c.kitchen);
        setViewportMetrics(metrics);
        const rect = { left: 10, top: 20, width: metrics.cssW, height: metrics.cssH };
        const samples = [
          { x: 0, y: 0 },
          { x: 270, y: metrics.viewH / 2 },
          { x: 539, y: metrics.viewH - 1 },
        ];
        for (const p of samples) {
          const screen = logicalToScreen(p.x, p.y, rect);
          const back = screenToLogical(screen.x, screen.y, rect);
          expect(Math.abs(back.x - p.x)).toBeLessThan(0.5);
          expect(Math.abs(back.y - p.y)).toBeLessThan(0.5);
        }
        expect(metrics.viewW).toBe(VIEW_W);
      }
    }
    setViewportMetrics(computeViewportMetrics(540, 960, 1));
  });

  it('keeps onboarding clear of server estimates, counter and purchase controls', () => {
    for (const c of CASES) {
      const layout = computeUiLayout(computeViewportMetrics(c.w, c.h, 2));
      const { tutorialBanner, skipBtn, startBtn } = layout;
      expect(overlap(tutorialBanner, skipBtn)).toBe(0);
      for (const rect of [tutorialBanner, skipBtn]) {
        expect(rect.y + rect.h).toBeLessThanOrEqual(c.viewH);
        if (layout.shopMode === 'grid2') {
          expect(rect.y + rect.h).toBeLessThan(SERVER_LABEL_Y - c.kitchen);
        } else {
          expect(rect.y).toBeGreaterThan(startBtn.y + startBtn.h - c.kitchen);
        }
      }
    }
  });

  it('keeps recipe and tutorial zones disjoint and 960 layout compatible with shop modal', () => {
    for (const c of CASES) {
      const metrics = computeViewportMetrics(c.w, c.h, 1);
      const layout = computeUiLayout(metrics);
      expect(layout.shopMode).toBe(c.mode);
      expect(overlap(layout.recipeBtn, layout.tutorialBanner)).toBe(0);
      for (const card of layout.shopCards) {
        expect(overlap(card.lock, card.price)).toBe(0);
      }
      if (c.mode === 'grid2') {
        expect(layout.shopCards[0]!.w).toBe(194);
        expect(layout.startBtn.h).toBe(66);
        expect(layout.startBtn.y + layout.startBtn.h).toBeLessThanOrEqual(1612);
      } else {
        expect(layout.shopY).toBe(1322);
        expect(layout.shopW).toBe(96);
        expect(layout.shopH).toBe(112);
      }
    }
  });
});
