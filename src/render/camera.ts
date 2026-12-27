import { CAM_COMBAT_Y, CAM_KITCHEN_Y, CAMERA_SLIDE_SEC, VIEW_H } from '../core/constants';
import type { EnginePhase } from '../core/types';
import { camKitchenY, getViewportMetrics } from './viewport';

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function currentViewH(): number {
  return getViewportMetrics().viewH || VIEW_H;
}

function kitchenY(): number {
  return camKitchenY(currentViewH());
}

function clampCamY(y: number): number {
  return Math.max(CAM_COMBAT_Y, Math.min(kitchenY(), y));
}

export class Camera {
  y = CAM_KITCHEN_Y;
  target = CAM_KITCHEN_Y;
  sliding = false;
  private from = CAM_KITCHEN_Y;
  private t = 1;
  locked = false;

  worldToScreen(worldY: number): number {
    return worldY - this.y;
  }

  screenToWorld(screenY: number): number {
    return screenY + this.y;
  }

  slideTo(target: number): void {
    this.from = clampCamY(this.y);
    this.target = clampCamY(target);
    this.t = 0;
    this.sliding = true;
  }

  syncPhase(phase: EnginePhase, peekKitchen: boolean): void {
    if (this.sliding) return;
    const kitchen = kitchenY();
    if (phase === 'combat') this.target = peekKitchen ? kitchen : CAM_COMBAT_Y;
    else if (phase === 'build') this.target = peekKitchen ? CAM_COMBAT_Y : kitchen;
    this.target = clampCamY(this.target);
    this.y = this.target;
  }

  update(dt: number): void {
    if (!this.sliding) {
      this.y = clampCamY(this.target);
      this.target = this.y;
      return;
    }
    this.t += dt / CAMERA_SLIDE_SEC;
    if (this.t >= 1) {
      this.t = 1;
      this.sliding = false;
      this.y = clampCamY(this.target);
      this.target = this.y;
      return;
    }
    this.y = clampCamY(this.from + (this.target - this.from) * easeOutCubic(this.t));
  }

  togglePeek(phase: EnginePhase): void {
    if (phase !== 'combat' && phase !== 'build') return;
    const kitchen = kitchenY();
    const next = this.target < 100 ? kitchen : CAM_COMBAT_Y;
    this.slideTo(next);
  }

  visible(worldY: number, pad = 80): boolean {
    const sy = this.worldToScreen(worldY);
    return sy > -pad && sy < currentViewH() + pad;
  }

  syncView(): void {
    const kitchen = kitchenY();
    if (!this.sliding && this.target >= 200) {
      this.target = kitchen;
      this.y = kitchen;
    } else {
      this.y = clampCamY(this.y);
      this.target = clampCamY(this.target);
    }
  }
}
