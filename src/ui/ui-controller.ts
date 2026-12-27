import { BELT_PRICE, CAM_COMBAT_Y, cellCenter, dirDelta } from '../core/constants';
import { camKitchenY, debugHudEnabled, getUiLayout, getViewportMetrics, screenToLogical } from '../render/viewport';
import { hitCookbook, hitShopModal, Renderer, selectedDetailBtnRect, UI_LAYOUT } from '../render/renderer';
import type { Engine } from '../core/engine';
import type { Direction, FacilityId } from '../core/types';
import { FACILITIES, serverMag } from '../data/facilities';
import type { Camera } from '../render/camera';
import type { Synth } from '../audio/synth';

export type ShopModalState =
  | { mode: 'shop_slot'; slotIndex: number; facilityId: FacilityId }
  | { mode: 'placed_facility'; facilityInstanceId: number; facilityId: FacilityId };

interface PointerState {
  x: number;
  y: number;
  down: boolean;
  startX: number;
  startY: number;
  dragging: boolean;
}

function inRect(px: number, py: number, r: { x: number; y: number; w: number; h: number }): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

function dirFromDelta(dc: number, dr: number): Direction | null {
  if (dc === 1 && dr === 0) return 'E';
  if (dc === -1 && dr === 0) return 'W';
  if (dc === 0 && dr === 1) return 'S';
  if (dc === 0 && dr === -1) return 'N';
  return null;
}

export class UiController {
  peekKitchen = false;
  peekStreet = false;
  showDebug = false;
  mute = false;
  beltPaintMode = false;
  beltEraseMode = false;
  rainDrag = false;
  recipeCardOpen = false;
  receiptOpen = false;
  cookbookOpen = false;
  autoPausedByCookbook = false;
  private starveTimers = new Map<number, number>();
  private biteFlash = 0;
  private combatAge = 0;
  private tutorialCombatHinted = false;
  private startWarnUntil = 0;
  private startWarnArmed = false;
  private tutorialDismissed = false;
  private disconnectWarningActive = false;
  colorblind = false;
  reducedMotion = false;
  private shopModal: ShopModalState | null = null;
  private modalPointerLock = false;
  private ptr: PointerState = { x: 0, y: 0, down: false, startX: 0, startY: 0, dragging: false };
  private dragUid: number | null = null;
  private benchDrag: number | null = null;
  private lastTapTime = 0;
  private lastTapUid: number | null = null;
  private lastBeltCell: { col: number; row: number; uid: number | null } | null = null;
  private dragBeltStroke = false;
  private pendingQuickBuySlot: number | null = null;
  private pendingModalDragSlot: number | null = null;
  private shopDragSlot: number | null = null;
  private eraseStroke = false;
  private shiftHeld = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly engine: Engine,
    private readonly camera: Camera,
    private readonly synth: Synth,
    private readonly renderer: Renderer,
  ) {
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', () => this.onCancel());
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.reconcileShopModal();
      if (this.shopModal || this.cookbookOpen || this.modalPointerLock) return;
      if (this.beltPaintMode) {
        this.beltPaintMode = false;
        this.syncOverlay();
      }
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      if (e.key === 'Shift') this.shiftHeld = false;
    });
  }

  getShopModal(): ShopModalState | null {
    this.reconcileShopModal();
    return this.shopModal;
  }

  reconcileShopModal(): void {
    const modal = this.shopModal;
    if (!modal) return;
    if (this.engine.phase !== 'build') {
      this.shopModal = null;
      return;
    }
    if (modal.mode === 'shop_slot') {
      const slot = this.engine.shop[modal.slotIndex];
      if (!slot || slot.sold || slot.facilityId !== modal.facilityId) this.shopModal = null;
      return;
    }
    const exists =
      this.engine.facilities.some((f) => f.id === modal.facilityInstanceId) ||
      this.engine.bench.some((b) => b?.id === modal.facilityInstanceId);
    if (!exists) this.shopModal = null;
  }

  private closeShopModal(): void {
    this.shopModal = null;
  }

  private syncOverlay(): void {
    this.renderer.uiState.beltPaintMode = this.beltPaintMode;
    this.renderer.uiState.beltEraseMode = this.beltEraseMode;
    this.renderer.uiState.muted = this.mute;
    this.renderer.uiState.showDebug = this.showDebug;
    this.renderer.uiState.peekStreet = this.peekStreet;
    this.renderer.uiState.recipeCardOpen = this.recipeCardOpen;
    this.renderer.uiState.cookbookOpen = this.cookbookOpen;
    this.renderer.uiState.colorblind = this.colorblind;
    this.renderer.uiState.reducedMotion = this.reducedMotion;
    this.renderer.uiState.receiptOpen = this.receiptOpen;
    this.renderer.uiState.biteFlash = this.biteFlash;
  }

  private closeCookbook(): void {
    if (!this.cookbookOpen) return;
    this.cookbookOpen = false;
    if (this.autoPausedByCookbook) {
      this.engine.setPaused(false);
      this.autoPausedByCookbook = false;
    }
    this.syncOverlay();
  }

  private openCookbook(): void {
    this.recipeCardOpen = false;
    this.receiptOpen = false;
    this.cookbookOpen = true;
    this.modalPointerLock = true;
    if (this.engine.phase === 'combat' && !this.engine.paused) {
      this.autoPausedByCookbook = true;
      this.engine.setPaused(true);
    } else {
      this.autoPausedByCookbook = false;
    }
    this.syncOverlay();
  }

  private reconcileCookbook(): void {
    if (!this.cookbookOpen) return;
    if (this.engine.phase === 'victory' || this.engine.phase === 'defeat' || this.engine.phase === 'recipe_draft') {
      this.closeCookbook();
    }
  }

  syncPresentation(dt: number): void {
    const snap = this.engine.getSnapshot();
    this.reconcileCookbook();
    if (this.biteFlash > 0) this.biteFlash = Math.max(0, this.biteFlash - dt);
    if (snap.phase === 'combat') this.combatAge += dt;
    else this.combatAge = 0;
    const events = this.engine.pendingVisualEvents;
    if (events.some((e) => e.kind === 'counter_bite')) this.biteFlash = 1.2;

    const supply: Record<number, 'ok' | 'starve' | 'full'> = {};
    const dishesInTransit = snap.facilities.some((f) => f.heldDish || f.outputBuffer);
    for (const f of snap.facilities) {
      if (f.category !== 'server') continue;
      const cap = serverMag(f.facilityId);
      if (f.magazine.length >= cap) {
        supply[f.id] = 'full';
        this.starveTimers.set(f.id, 0);
        continue;
      }
      if (f.magazine.length === 0 && !dishesInTransit) {
        const t = (this.starveTimers.get(f.id) ?? 0) + dt;
        this.starveTimers.set(f.id, t);
        supply[f.id] = t >= 3 ? 'starve' : 'ok';
      } else {
        this.starveTimers.set(f.id, 0);
        supply[f.id] = 'ok';
      }
    }
    this.renderer.uiState.supplyState = supply;

    if (this.disconnectWarningActive && !this.kitchenNeedsWarn()) {
      this.disconnectWarningActive = false;
      this.renderer.uiState.warnCells = [];
    }
    let tutorialText: string | null = null;
    let tutorialTarget: { x: number; y: number } | null = null;
    let tutorialCell: { col: number; row: number } | null = null;
    this.renderer.uiState.wave2RecommendSlot = null;
    const layout = getUiLayout();
    if (snap.phase === 'build' && this.disconnectWarningActive && this.kitchenNeedsWarn()) {
      this.renderer.uiState.disconnectWarning = '产线断路/未配对，点击修复或再点开战强行迎客';
    } else {
      this.renderer.uiState.disconnectWarning = null;
    }
    if (!this.renderer.uiState.disconnectWarning && !this.tutorialDismissed && !this.peekStreet && snap.phase === 'build' && snap.wave === 1) {
      const line = [0, 1, 2, 3].map((row) => snap.facilities.find((f) => f.col === 3 && f.row === row));
      const [server, upper, lower, stove] = line;
      const intact = server?.facilityId === 'srv_runner' && stove?.facilityId === 'stove_baozi'
        && line.every((f) => f?.star === 1 && f.dir === 'N');
      const cuminFirst = lower?.facilityId === 'proc_cumin';
      const flameFirst = upper?.facilityId === 'proc_flame';
      const row = cuminFirst ? 1 : 2;
      const needed = cuminFirst ? 'proc_flame' : 'proc_cumin';
      const slot = snap.shop.find((s) => s.facilityId === needed && !s.sold);
      const card = slot && layout.shopCards[slot.index];
      if (intact && (cuminFirst || flameFirst || upper?.facilityId === 'belt_normal')
        && line[row]?.facilityId === 'belt_normal' && slot && card && snap.gold >= slot.price - BELT_PRICE) {
        tutorialText = cuminFirst || flameFirst
          ? `拖「${FACILITIES[needed].name}」到金框，做出孜然火烤包`
          : '拖「孜然撒料台」到金框，美味 18 → 28';
        tutorialTarget = { x: card.x + card.w / 2, y: card.y + 18 - this.camera.y };
        tutorialCell = { col: 3, row };
      }
    } else if (!this.tutorialDismissed && snap.phase === 'build' && snap.wave === 2) {
      const prefer = ['proc_fryer', 'proc_spotlight', 'proc_ice', 'splitter', 'stove_baozi', 'stove_xiaolong', 'stove_bone', 'stove_hotpot'];
      const rec = prefer
        .map((id) => snap.shop.find((s) => s.facilityId === id && !s.sold && !s.locked && snap.gold >= s.price))
        .find((s) => Boolean(s));
      if (rec) this.renderer.uiState.wave2RecommendSlot = rec.index;
    } else if (!this.tutorialDismissed && snap.phase === 'combat' && snap.wave <= 2 && this.combatAge >= 3 && !this.tutorialCombatHinted) {
      if (this.combatAge >= 8 || this.peekKitchen) this.tutorialCombatHinted = true;
      else {
        tutorialText = '下拉可偷看后厨，点击吃货可集火';
        tutorialTarget = { x: 270, y: 890 };
      }
    }
    this.renderer.uiState.tutorialText = tutorialText;
    this.renderer.uiState.tutorialTarget = tutorialTarget;
    this.renderer.uiState.tutorialCell = tutorialCell;
    this.renderer.uiState.skipTutorialVisible = tutorialCell !== null;
    const toast = snap.pendingDiscoveryToasts[0];
    if (toast && this.camera.y <= 120) {
      this.renderer.uiState.discoveryToast = { text: `首次发现：${toast.dishName}`, life: 1.5 };
    } else if (!toast) {
      this.renderer.uiState.discoveryToast = this.renderer.uiState.discoveryToast;
    }

    const hover = this.renderer.uiState.dragGhost;
    const selected = snap.facilities.find((f) => f.id === snap.selectedFacilityId);
    if (selected?.facilityId === 'proc_spotlight') {
      this.renderer.uiState.spotlightHover = { col: selected.col, row: selected.row, star: selected.star, dir: selected.dir };
    } else if (hover?.facilityId === 'proc_spotlight' && hover.hoverCell) {
      this.renderer.uiState.spotlightHover = {
        col: hover.hoverCell.col,
        row: hover.hoverCell.row,
        star: hover.star,
        dir: hover.dir,
      };
    } else {
      this.renderer.uiState.spotlightHover = null;
    }
    this.syncOverlay();
  }

  private kitchenNeedsWarn(): boolean {
    const snap = this.engine.getSnapshot();
    if (!snap.facilities.some((f) => f.row === 0 && f.category === 'server')) return true;
    return snap.facilities.some((f) => {
      if (f.facilityId === 'belt_normal') return false;
      if (f.category === 'server') return false;
      const st = snap.flowMap[`${f.col},${f.row}`];
      return st === 'dead_end' || st === 'unpaired';
    });
  }

  private tryStartCombat(): void {
    const now = performance.now();
    if (this.kitchenNeedsWarn() && !(this.startWarnArmed && now <= this.startWarnUntil)) {
      this.startWarnArmed = true;
      this.startWarnUntil = now + 3000;
      const snap = this.engine.getSnapshot();
      this.renderer.uiState.warnCells = snap.facilities
        .filter((f) => {
          if (f.facilityId === 'belt_normal' || f.category === 'server') return false;
          const st = snap.flowMap[`${f.col},${f.row}`];
          return st === 'dead_end' || st === 'unpaired';
        })
        .map((f) => ({ col: f.col, row: f.row }));
      this.disconnectWarningActive = true;
      this.renderer.uiState.disconnectWarning = '产线断路/未配对，点击修复或再点开战强行迎客';
      this.renderer.uiState.tutorialText = null;
      this.renderer.uiState.tutorialTarget = { x: 360, y: getUiLayout().startBtn.y - this.camera.y };
      return;
    }
    this.startWarnArmed = false;
    this.disconnectWarningActive = false;
    this.renderer.uiState.disconnectWarning = null;
    this.renderer.uiState.warnCells = [];
    this.beltPaintMode = false;
    this.beltEraseMode = false;
    this.peekStreet = false;
    this.syncOverlay();
    this.engine.startCombat({ prewarmSec: 2.2 });
    this.peekKitchen = false;
    this.camera.slideTo(0);
    this.synth.play('bell');
  }

  private logical(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return screenToLogical(e.clientX, e.clientY, rect);
  }

  cancelActiveDrag(): void {
    this.clearPointer();
  }

  private cellAt(worldX: number, worldY: number): { col: number; row: number } | null {
    for (let row = 0; row <= 5; row += 1) {
      for (let col = 0; col <= 6; col += 1) {
        const c = cellCenter(col, row);
        if (Math.abs(worldX - c.x) <= 34 && Math.abs(worldY - c.y) <= 34) return { col, row };
      }
    }
    return null;
  }

  private benchIndexAt(px: number, wy: number): number | null {
    for (let i = 0; i < 3; i += 1) {
      const layout = getUiLayout();
      const rx = layout.benchX(i);
      if (inRect(px, wy, { x: rx, y: layout.benchY, w: layout.benchW, h: layout.benchH })) return i;
    }
    return null;
  }

  private selectedInstance() {
    const id = this.engine.selectedFacilityId;
    if (id === null) return null;
    return this.engine.facilities.find((f) => f.id === id) ?? this.engine.bench.find((b) => b?.id === id) ?? null;
  }

  private shopDropValid(slotIndex: number, cell: { col: number; row: number } | null): boolean {
    if (!cell) return false;
    const slot = this.engine.shop[slotIndex];
    if (!slot || slot.sold) return false;
    const def = FACILITIES[slot.facilityId];
    if (def.category === 'server' ? cell.row !== 0 : cell.row < 1) return false;
    const occupant = this.engine.facilities.find((f) => f.col === cell.col && f.row === cell.row);
    if (!occupant) return true;
    if (occupant.facilityId === 'belt_normal' && def.aisle && slot.facilityId !== 'belt_normal') return true;
    return false;
  }

  private updateShopDragGhost(slotIndex: number, px: number, py: number, wy: number): void {
    const slot = this.engine.shop[slotIndex];
    if (!slot) return;
    const cell = this.cellAt(px, wy);
    this.renderer.uiState.dragGhost = {
      facilityId: slot.facilityId,
      star: 1,
      dir: 'N',
      screenX: px,
      screenY: py,
      hoverCell: cell,
      valid: this.shopDropValid(slotIndex, cell),
    };
  }

  private eraseBeltAt(cell: { col: number; row: number }): void {
    const belt = this.engine.facilities.find((f) => f.col === cell.col && f.row === cell.row && f.facilityId === 'belt_normal');
    if (!belt) return;
    if (this.engine.sell(belt.id).ok) this.synth.play('sell');
  }

  private paintBeltAtCell(cell: { col: number; row: number }): void {
    if (cell.row < 1) return;
    if (this.lastBeltCell && this.lastBeltCell.col === cell.col && this.lastBeltCell.row === cell.row) return;
    const prev = this.lastBeltCell;
    let dir: Direction = 'N';
    let strokeDir: Direction | null = null;
    if (prev) {
      const d = dirFromDelta(cell.col - prev.col, cell.row - prev.row);
      if (d) {
        dir = d;
        strokeDir = d;
        const prevFac = this.engine.facilities.find((f) => f.col === prev.col && f.row === prev.row);
        if (prevFac && prevFac.facilityId === 'belt_normal') {
          this.engine.setFacilityDir(prevFac.id, d);
        }
      }
    }
    const existing = this.engine.facilities.find((f) => f.col === cell.col && f.row === cell.row);
    if (!existing) {
      const res = this.engine.buyBeltAt(cell.col, cell.row, dir);
      if (res.ok) {
        const placed = this.engine.facilities.find((f) => f.col === cell.col && f.row === cell.row);
        this.lastBeltCell = { col: cell.col, row: cell.row, uid: placed?.id ?? null };
        this.synth.play('click');
      }
    } else if (existing.facilityId === 'belt_normal') {
      if (strokeDir) this.engine.setFacilityDir(existing.id, strokeDir);
      this.lastBeltCell = { col: cell.col, row: cell.row, uid: existing.id };
    }
  }

  private handleShopModalDown(px: number, py: number): void {
    const modal = this.shopModal;
    if (!modal) return;
    const hit = hitShopModal(px, py, modal.mode);
    if (hit === 'mask' || hit === 'close' || hit === 'placedClose') {
      this.closeShopModal();
      this.synth.play('click');
      return;
    }
    if (modal.mode === 'shop_slot' && hit === 'lock') {
      this.engine.toggleLock(modal.slotIndex);
      this.synth.play('lock');
      return;
    }
    if (modal.mode === 'shop_slot' && hit === 'buy') {
      const preview = this.engine.previewBuySlot(modal.slotIndex);
      if (!preview.canBuy) return;
      const res = this.engine.buySlot(modal.slotIndex);
      if (res.ok) {
        this.synth.play(res.mergedToStar ? 'merge' : 'click');
        this.closeShopModal();
      }
    }
  }

  private beginShopDrag(slotIndex: number): void {
    this.shopModal = null;
    this.modalPointerLock = false;
    this.pendingModalDragSlot = null;
    this.pendingQuickBuySlot = null;
    this.shopDragSlot = slotIndex;
    this.camera.locked = true;
    this.beltPaintMode = false;
    this.beltEraseMode = false;
    this.syncOverlay();
  }

  private onDown(e: PointerEvent): void {
    this.synth.unlock();
    this.shiftHeld = Boolean(e.shiftKey);
    const p = this.logical(e);
    this.ptr = { x: p.x, y: p.y, down: true, startX: p.x, startY: p.y, dragging: false };
    const snap = this.engine.getSnapshot();
    this.reconcileShopModal();
    this.reconcileCookbook();

    if (snap.phase === 'victory' || snap.phase === 'defeat') {
      this.shopModal = null;
      this.closeCookbook();
      if (inRect(p.x, p.y, UI_LAYOUT.restartBtn)) {
        this.engine.reset(Date.now() & 0xfffffff);
        this.beltPaintMode = false;
        this.beltEraseMode = false;
        this.peekKitchen = false;
        this.camera.slideTo(camKitchenY(getViewportMetrics().viewH));
        this.synth.play('bell');
        this.syncOverlay();
      }
      return;
    }

    if (snap.phase === 'recipe_draft') {
      this.shopModal = null;
      this.closeCookbook();
      snap.recipeDraftChoices.forEach((id, i) => {
        if (p.y >= 266 + i * 144 && p.y <= 384 + i * 144 && p.x >= 56 && p.x <= 484) {
          this.engine.pickRecipe(id);
          this.camera.slideTo(camKitchenY(getViewportMetrics().viewH));
          this.synth.play('merge');
        }
      });
      return;
    }

    if (this.shopModal) {
      this.modalPointerLock = true;
      this.handleShopModalDown(p.x, p.y);
      return;
    }

    if (this.cookbookOpen) {
      this.modalPointerLock = true;
      const hit = hitCookbook(p.x, p.y);
      if (hit === 'mask' || hit === 'close') {
        this.closeCookbook();
        this.synth.play('click');
      }
      return;
    }

    if (this.recipeCardOpen) {
      this.recipeCardOpen = false;
      this.syncOverlay();
      return;
    }

    if (this.receiptOpen) {
      const receiptBtn = getUiLayout().receiptBtn;
      if (!inRect(p.x, p.y, receiptBtn)) {
        this.receiptOpen = false;
        this.syncOverlay();
        return;
      }
    }

    // Top HUD controls
    if (p.y <= 66) {
      const cookbookBtn = getUiLayout().cookbookBtn;
      if (inRect(p.x, p.y, cookbookBtn)) {
        this.openCookbook();
        this.synth.play('click');
        return;
      }
      if (p.x >= 258 && p.x <= 296) {
        this.reducedMotion = !this.reducedMotion;
        this.syncOverlay();
        this.synth.play('click');
      } else if (p.x >= 300 && p.x <= 340) {
        this.colorblind = !this.colorblind;
        this.syncOverlay();
        this.synth.play('click');
      } else if (p.x >= 344 && p.x <= 390) {
        this.engine.setSpeed(snap.speedMult === 1 ? 2 : 1);
        this.synth.play('click');
      } else if (p.x >= 396 && p.x <= 436) {
        this.mute = !this.mute;
        this.synth.setMuted(this.mute);
        this.syncOverlay();
      } else if (p.x >= 442 && p.x <= 488) {
        this.engine.setPaused(!snap.paused);
        this.synth.play('click');
      } else if (p.x >= 494 && debugHudEnabled()) {
        this.showDebug = !this.showDebug;
        this.syncOverlay();
        this.synth.play('click');
      }
      return;
    }

    // Debug drawer buttons
    if (this.showDebug && p.y >= 72 && p.y <= 112) {
      const idx = Math.floor((p.x - 22) / 83);
      if (idx === 0) this.engine.addGold(100);
      else if (idx === 1) this.engine.setHp(snap.signboardMaxHp);
      else if (idx === 2) this.engine.jumpToWave(Math.min(30, snap.wave + 1));
      else if (idx === 3) this.engine.jumpToWave(10);
      else if (idx === 4) this.engine.jumpToWave(20);
      else if (idx === 5) this.engine.jumpToWave(30);
      if (idx >= 2 && idx <= 5) this.camera.slideTo(camKitchenY(getViewportMetrics().viewH));
      this.synth.play('click');
      return;
    }

    // Combat view interactions
    if (snap.phase === 'combat' && this.camera.y < 200) {
      if (p.x >= 24 && p.x <= 102 && p.y >= 838 && p.y <= 916) {
        const res = this.engine.castWok();
        if (res.ok) this.synth.play('wok');
        return;
      }
      if (p.x >= 438 && p.x <= 516 && p.y >= 838 && p.y <= 916) {
        this.rainDrag = true;
        return;
      }
      if (p.x >= 168 && p.x <= 372 && p.y >= 886 && p.y <= 944) {
        this.camera.togglePeek('combat');
        this.peekKitchen = true;
        this.synth.play('click');
        return;
      }
      const wy = this.camera.screenToWorld(p.y);
      this.engine.setVipAt(p.x, wy);
      return;
    }

    // Combat peeking kitchen — tap top handle to return
    if (snap.phase === 'combat' && this.camera.y > 200) {
      if (p.x >= 168 && p.x <= 372 && p.y >= 70 && p.y <= 116) {
        this.camera.slideTo(0);
        this.peekKitchen = false;
        this.synth.play('click');
      }
      return;
    }

    // Build phase interactions
    if (snap.phase === 'build') {
      if (p.y >= 68 && p.y <= 98 && p.x >= 438) {
        this.peekStreet = !this.peekStreet;
        this.camera.slideTo(this.peekStreet ? CAM_COMBAT_Y : camKitchenY(getViewportMetrics().viewH));
        this.syncOverlay();
        this.synth.play('click');
        return;
      }
      if (this.peekStreet && p.x >= 168 && p.x <= 372 && p.y >= 886 && p.y <= 928) {
        this.peekStreet = false;
        this.camera.slideTo(camKitchenY(getViewportMetrics().viewH));
        this.syncOverlay();
        this.synth.play('click');
        return;
      }
      const layout = getUiLayout();
      if (snap.lastReceipt && inRect(p.x, p.y, layout.receiptBtn)) {
        this.receiptOpen = !this.receiptOpen;
        this.syncOverlay();
        this.synth.play('click');
        return;
      }
      if (this.renderer.uiState.skipTutorialVisible && inRect(p.x, p.y, layout.skipBtn)) {
        this.tutorialDismissed = true;
        this.syncPresentation(0);
        this.synth.play('click');
        return;
      }
      if (inRect(p.x, p.y, layout.recipeBtn)) {
        this.recipeCardOpen = true;
        this.receiptOpen = false;
        this.syncOverlay();
        this.synth.play('click');
        return;
      }
      const wy = this.camera.screenToWorld(p.y);
      if (inRect(p.x, wy, layout.beltBtn)) {
        this.beltPaintMode = !this.beltPaintMode;
        this.beltEraseMode = false;
        this.dragBeltStroke = true;
        this.lastBeltCell = null;
        this.engine.selectFacility(null);
        this.syncOverlay();
        this.synth.play('click');
        return;
      }
      for (const slot of snap.shop) {
        const card = layout.shopCards[slot.index];
        if (!card) continue;
        const rx = card.x;
        if (inRect(p.x, wy, { x: rx, y: card.y, w: card.w, h: card.h })) {
          if (slot.sold) return;
          const hitLock = p.x >= rx + card.w - 28 && wy <= card.y + 26;
          const priceTop = layout.shopMode === 'grid2' ? card.y + card.h - 28 : card.y + 84;
          if (hitLock || e.button === 2 || e.shiftKey) {
            this.engine.toggleLock(slot.index);
            this.synth.play('lock');
          } else if (wy >= priceTop) {
            this.pendingQuickBuySlot = slot.index;
            if (this.beltPaintMode) {
              this.beltPaintMode = false;
              this.syncOverlay();
            }
          } else {
            if (this.beltPaintMode) {
              this.beltPaintMode = false;
              this.syncOverlay();
            }
            this.shopModal = { mode: 'shop_slot', slotIndex: slot.index, facilityId: slot.facilityId };
            this.modalPointerLock = true;
            this.pendingModalDragSlot = slot.index;
            this.synth.play('click');
          }
          return;
        }
      }
      if (inRect(p.x, wy, layout.refreshBtn)) {
        const res = this.engine.refreshShopPaid();
        if (res.ok) this.synth.play('refresh');
        return;
      }
      if (inRect(p.x, wy, layout.startBtn)) {
        this.tryStartCombat();
        return;
      }
      if (snap.selectedFacilityId && inRect(p.x, wy, selectedDetailBtnRect())) {
        const selected = this.selectedInstance();
        if (selected) {
          this.shopModal = {
            mode: 'placed_facility',
            facilityInstanceId: selected.id,
            facilityId: selected.facilityId,
          };
          this.modalPointerLock = true;
          this.synth.play('click');
        }
        return;
      }
      if (inRect(p.x, wy, layout.rotBtn)) {
        if (this.engine.rotateSelected().ok) this.synth.play('rotate');
        return;
      }
      if (inRect(p.x, wy, layout.undoBtn)) {
        if (this.engine.undo().ok) this.synth.play('click');
        return;
      }
      if (inRect(p.x, wy, layout.sellBtn)) {
        if (snap.selectedFacilityId && this.engine.sell(snap.selectedFacilityId).ok) {
          this.engine.selectFacility(null);
          this.synth.play('sell');
        } else if (!snap.selectedFacilityId) {
          this.beltEraseMode = !this.beltEraseMode;
          this.beltPaintMode = false;
          this.eraseStroke = this.beltEraseMode;
          this.syncOverlay();
          this.synth.play('click');
        }
        return;
      }
      if (snap.selectedFacilityId && inRect(p.x, wy, layout.portalBtn)) {
        if (this.engine.togglePortalRole().ok) this.synth.play('rotate');
        return;
      }
      const benchIdx = this.benchIndexAt(p.x, wy);
      if (benchIdx !== null && snap.bench[benchIdx]) {
        const b = snap.bench[benchIdx]!;
        this.engine.selectFacility(b.id);
        this.benchDrag = benchIdx;
        this.camera.locked = true;
        this.beltPaintMode = false;
        this.beltEraseMode = false;
        this.syncOverlay();
        return;
      }
      const cell = this.cellAt(p.x, wy);
      if (cell) {
        if (this.beltEraseMode && cell.row >= 1) {
          this.eraseStroke = true;
          this.eraseBeltAt(cell);
          return;
        }
        if (this.beltPaintMode && cell.row >= 1) {
          this.dragBeltStroke = true;
          this.lastBeltCell = null;
          this.paintBeltAtCell(cell);
          return;
        }
        const f = snap.facilities.find((ff) => ff.col === cell.col && ff.row === cell.row);
        if (f) {
          const now = performance.now();
          this.engine.selectFacility(f.id);
          if (this.lastTapUid === f.id && now - this.lastTapTime < 280) {
            this.engine.rotateSelected();
            this.synth.play('rotate');
          }
          this.lastTapUid = f.id;
          this.lastTapTime = now;
          this.dragUid = f.id;
          this.camera.locked = true;
        } else {
          this.engine.selectFacility(null);
        }
      }
    }
  }

  private onMove(e: PointerEvent): void {
    const p = this.logical(e);
    this.ptr.x = p.x;
    this.ptr.y = p.y;
    this.shiftHeld = Boolean(e.shiftKey);
    if (!this.ptr.down) return;
    this.reconcileShopModal();
    const dx = p.x - this.ptr.startX;
    const dy = p.y - this.ptr.startY;
    const dist = Math.hypot(dx, dy);
    if (dist > 8) this.ptr.dragging = true;

    if (this.pendingModalDragSlot !== null && dist > 12) {
      this.beginShopDrag(this.pendingModalDragSlot);
    }
    if (this.pendingQuickBuySlot !== null && dist > 10) {
      this.beginShopDrag(this.pendingQuickBuySlot);
    }
    if (this.shopDragSlot !== null) {
      const wy = this.camera.screenToWorld(p.y);
      this.updateShopDragGhost(this.shopDragSlot, p.x, p.y, wy);
      return;
    }

    if (this.shopModal || this.cookbookOpen || this.modalPointerLock) return;

    if (this.rainDrag) {
      this.engine.setRainAim(p.x, this.camera.screenToWorld(p.y));
      return;
    }

    if (this.engine.phase === 'build') {
      const wy = this.camera.screenToWorld(p.y);
      const cell = this.cellAt(p.x, wy);
      if (this.eraseStroke || (this.beltEraseMode && this.ptr.down)) {
        if (cell && cell.row >= 1) this.eraseBeltAt(cell);
        return;
      }
      if (this.dragBeltStroke || (this.beltPaintMode && this.ptr.down)) {
        if (cell && cell.row >= 1) {
          this.beltPaintMode = true;
          this.syncOverlay();
          this.paintBeltAtCell(cell);
        }
        return;
      }
      if (this.dragUid !== null && this.ptr.dragging) {
        const f = this.engine.facilities.find((ff) => ff.id === this.dragUid);
        if (f) {
          const occupant = cell ? this.engine.facilities.find((ff) => ff.col === cell.col && ff.row === cell.row) : undefined;
          const overlay = Boolean(
            occupant && occupant.facilityId === 'belt_normal' && FACILITIES[f.facilityId].aisle && f.facilityId !== 'belt_normal',
          );
          const valid = Boolean(
            cell &&
              ((f.category === 'server' && cell.row === 0) || (f.category !== 'server' && cell.row >= 1)) &&
              (!occupant || occupant.id === f.id || overlay || (occupant.category === 'server') === (f.category === 'server')),
          );
          this.renderer.uiState.dragGhost = {
            facilityId: f.facilityId,
            star: f.star,
            dir: f.dir,
            screenX: p.x,
            screenY: p.y,
            hoverCell: cell,
            valid,
          };
          this.renderer.uiState.sellHover = inRect(p.x, wy, getUiLayout().sellBtn);
        }
        return;
      }
      if (this.benchDrag !== null && this.ptr.dragging) {
        const b = this.engine.bench[this.benchDrag];
        if (b) {
          const isSrv = FACILITIES[b.facilityId].category === 'server';
          const occupant = cell ? this.engine.facilities.find((ff) => ff.col === cell.col && ff.row === cell.row) : undefined;
          const overlay = Boolean(
            occupant && occupant.facilityId === 'belt_normal' && FACILITIES[b.facilityId].aisle && b.facilityId !== 'belt_normal',
          );
          const sameZone = occupant ? (occupant.category === 'server') === isSrv : false;
          const valid = Boolean(
            cell && ((isSrv && cell.row === 0) || (!isSrv && cell.row >= 1)) && (!occupant || overlay || sameZone),
          );
          this.renderer.uiState.dragGhost = {
            facilityId: b.facilityId,
            star: b.star,
            dir: b.dir,
            screenX: p.x,
            screenY: p.y,
            hoverCell: cell,
            valid,
          };
          this.renderer.uiState.sellHover = inRect(p.x, wy, getUiLayout().sellBtn);
        }
        return;
      }
    }

    if (!this.camera.locked && this.engine.phase === 'combat' && Math.abs(dy) > 28 && Math.abs(dy) > 1.5 * Math.abs(dx)) {
      this.camera.togglePeek(this.engine.phase);
      this.peekKitchen = this.camera.target > 200;
      this.ptr.down = false;
    }
    if (
      !this.camera.locked &&
      this.engine.phase === 'build' &&
      !this.dragUid &&
      this.benchDrag === null &&
      this.shopDragSlot === null &&
      !this.beltPaintMode &&
      !this.beltEraseMode &&
      !this.shopModal &&
      !this.cookbookOpen &&
      Math.abs(dy) > 28 &&
      Math.abs(dy) > 1.5 * Math.abs(dx)
    ) {
      this.peekStreet = dy < 0 ? true : false;
      this.camera.slideTo(this.peekStreet ? CAM_COMBAT_Y : camKitchenY(getViewportMetrics().viewH));
      this.syncOverlay();
      this.ptr.down = false;
    }
  }

  private clearPointer(): void {
    this.renderer.uiState.dragGhost = null;
    this.renderer.uiState.sellHover = false;
    this.dragUid = null;
    this.benchDrag = null;
    this.dragBeltStroke = false;
    this.lastBeltCell = null;
    this.pendingQuickBuySlot = null;
    this.pendingModalDragSlot = null;
    this.shopDragSlot = null;
    this.eraseStroke = false;
    this.ptr.down = false;
    this.camera.locked = false;
  }

  private onUp(e: PointerEvent): void {
    const p = this.logical(e);
    this.shiftHeld = Boolean(e.shiftKey);

    if (this.pendingModalDragSlot !== null && this.shopDragSlot === null) {
      this.pendingModalDragSlot = null;
      this.modalPointerLock = false;
      this.clearPointer();
      return;
    }

    if (this.pendingQuickBuySlot !== null && this.shopDragSlot === null) {
      const slotIndex = this.pendingQuickBuySlot;
      const preview = this.engine.previewBuySlot(slotIndex);
      if (preview.canBuy) {
        const res = this.engine.buySlot(slotIndex);
        if (res.ok) this.synth.play(res.mergedToStar ? 'merge' : 'click');
      }
      this.clearPointer();
      return;
    }

    if (this.shopDragSlot !== null) {
      const wy = this.camera.screenToWorld(p.y);
      const cell = this.cellAt(p.x, wy);
      if (cell) {
        const res = this.engine.buySlotToCell(this.shopDragSlot, cell.col, cell.row);
        if (res.ok) this.synth.play(res.mergedToStar ? 'merge' : 'click');
      }
      this.modalPointerLock = false;
      this.clearPointer();
      return;
    }

    if (this.modalPointerLock) {
      this.modalPointerLock = false;
      this.clearPointer();
      return;
    }
    if (this.rainDrag) {
      const wy = this.camera.screenToWorld(p.y);
      const dragged = Math.hypot(p.x - this.ptr.startX, p.y - this.ptr.startY) > 16;
      const res = this.engine.castRain(dragged ? p.x : undefined, dragged ? wy : undefined);
      if (res.ok) this.synth.play('rain');
      this.engine.setRainAim(null);
      this.rainDrag = false;
    }
    if (this.engine.phase === 'build') {
      const wy = this.camera.screenToWorld(p.y);
      const cell = this.cellAt(p.x, wy);
      if (this.dragUid !== null && this.ptr.dragging) {
        if (inRect(p.x, wy, getUiLayout().sellBtn)) {
          if (this.engine.sell(this.dragUid).ok) {
            this.engine.selectFacility(null);
            this.synth.play('sell');
          }
        } else {
          const benchIdx = this.benchIndexAt(p.x, wy);
          if (benchIdx !== null) {
            const res = this.engine.moveToBench(this.dragUid, benchIdx);
            if (res.ok) this.synth.play('click');
          } else if (cell) {
            const res = this.engine.swapOrMove(this.dragUid, cell.col, cell.row, { recycleBelt: this.shiftHeld });
            if (res.ok) this.synth.play('click');
          }
        }
      }
      if (this.benchDrag !== null) {
        const b = this.engine.bench[this.benchDrag];
        if (b && inRect(p.x, wy, getUiLayout().sellBtn)) {
          if (this.engine.sell(b.id).ok) this.synth.play('sell');
        } else if (this.ptr.dragging && cell) {
          const res = this.engine.placeBench(this.benchDrag, cell.col, cell.row);
          if (res.ok) this.synth.play('click');
        } else if (!this.ptr.dragging && b) {
          const now = performance.now();
          if (this.lastTapUid === b.id && now - this.lastTapTime < 280) {
            this.shopModal = { mode: 'placed_facility', facilityInstanceId: b.id, facilityId: b.facilityId };
            this.synth.play('click');
          }
          this.lastTapUid = b.id;
          this.lastTapTime = now;
        }
      }
    }
    this.clearPointer();
  }

  private onCancel(): void {
    this.modalPointerLock = false;
    this.rainDrag = false;
    this.clearPointer();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.reconcileShopModal();
    if (this.shopModal || this.cookbookOpen || this.modalPointerLock) return;
    if (this.engine.phase === 'combat') {
      this.camera.togglePeek('combat');
      this.peekKitchen = this.camera.target > 200;
    } else if (this.engine.phase === 'build' && !this.beltPaintMode && !this.beltEraseMode) {
      this.peekStreet = !this.peekStreet;
      this.camera.slideTo(this.peekStreet ? CAM_COMBAT_Y : camKitchenY(getViewportMetrics().viewH));
      this.syncOverlay();
    }
  }

  private onKey(e: KeyboardEvent): void {
    this.reconcileShopModal();
    if (e.key === 'Shift') this.shiftHeld = true;
    if (this.shopModal) {
      if (e.key === 'Escape') {
        this.closeShopModal();
        this.synth.play('click');
      }
      return;
    }
    if (this.cookbookOpen) {
      if (e.key === 'Escape') {
        this.closeCookbook();
        this.synth.play('click');
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      if (this.engine.undo().ok) this.synth.play('click');
      return;
    }
    if (e.key === 'z' || e.key === 'Z') {
      if (this.engine.undo().ok) this.synth.play('click');
      return;
    }
    if (e.key === 'r' || e.key === 'R') {
      if (this.engine.rotateSelected().ok) this.synth.play('rotate');
    }
    if (e.key === ' ') this.engine.setPaused(!this.engine.paused);
    if (e.key === '1') this.engine.setSpeed(1);
    if (e.key === '2') this.engine.setSpeed(2);
    if (e.key === 'Escape' && (this.beltPaintMode || this.beltEraseMode || this.recipeCardOpen || this.receiptOpen || this.peekStreet)) {
      this.beltPaintMode = false;
      this.beltEraseMode = false;
      this.recipeCardOpen = false;
      this.receiptOpen = false;
      if (this.peekStreet) {
        this.peekStreet = false;
        this.camera.slideTo(camKitchenY(getViewportMetrics().viewH));
      }
      this.syncOverlay();
    }
  }
}

void dirDelta;
