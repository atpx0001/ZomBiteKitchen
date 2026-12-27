import { cellCenter, GRID_COLS, KITCHEN_ROWS, TILE } from '../core/constants';
import type { EngineSnapshot, SpecialTileKind } from '../core/types';

type Ctx = CanvasRenderingContext2D;

function glaze(ctx: Ctx, y: number, height: number, top: string, bottom: string) {
  if (typeof ctx.createLinearGradient !== 'function') return top;
  const fill = ctx.createLinearGradient(0, y, 0, y + height);
  fill.addColorStop(0, top);
  fill.addColorStop(1, bottom);
  return fill;
}

function panel(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function circle(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function stud(ctx: Ctx, x: number, y: number) {
  circle(ctx, x, y + 0.5, 2.8, '#542a18');
  circle(ctx, x, y, 2, '#d29345');
  circle(ctx, x - 0.5, y - 0.6, 1, '#fff0a6');
}

export function drawServiceCounter(ctx: Ctx, snap: EngineSnapshot, placingServer: boolean): void {
  ctx.save();
  const y = cellCenter(0, 0).y;
  panel(ctx, 14, y - 30, 512, 67, 9, '#4b2618');
  panel(ctx, 17, y - 28, 506, 61, 8, glaze(ctx, y - 28, 61, '#ad5f36', '#6c321d'));
  const recess = glaze(ctx, y - 30, 60, '#3d2019', '#834626');
  for (let col = 0; col < GRID_COLS; col++) {
    const { x } = cellCenter(col, 0);
    const staffed = snap.facilities.some((f) => f.row === 0 && f.col === col);
    panel(ctx, x - 32, y - 34, 64, 65, 15, staffed || placingServer ? '#ffd37d' : '#cb8851');
    panel(ctx, x - 30, y - 32, 60, 62, 13, '#472416');
    panel(ctx, x - 28, y - 30, 56, 56, 12, staffed ? '#bb652d' : recess);
    if (staffed || snap.phase !== 'build') continue;

    // Embossed serving dome: a quiet placeholder until a server is dragged.
    ctx.save();
    ctx.translate(x, y - (placingServer ? 7 : 0));
    ctx.strokeStyle = placingServer ? '#ffdc86' : '#b37a50';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 4, 10, Math.PI, Math.PI * 2);
    ctx.moveTo(-13, 5);
    ctx.lineTo(13, 5);
    ctx.moveTo(-1, -9);
    ctx.lineTo(1, -9);
    ctx.stroke();
    if (placingServer) {
      ctx.fillStyle = '#ffe2a2';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('派餐位', 0, 23);
    }
    ctx.restore();
  }
  panel(ctx, 11, y + 26, 518, 10, 4, '#492014');
  panel(ctx, 12, y + 26, 516, 7, 3, glaze(ctx, y + 26, 7, '#ffc884', '#8a4321'));
  for (const x of [19, 521]) stud(ctx, x, y + 29);
  ctx.restore();
}

const SPECIAL = {
  fire: { light: '#ffc18a', dark: '#ce6841', ink: '#a93e20', text: '火' },
  slide: { light: '#a9ded0', dark: '#509e96', ink: '#206972', text: '速' },
  tip: { light: '#ffe299', dark: '#dfa542', ink: '#9b5415', text: '财' },
} satisfies Record<SpecialTileKind, { light: string; dark: string; ink: string; text: string }>;

function drawSeal(ctx: Ctx, kind: SpecialTileKind) {
  const color = SPECIAL[kind];
  // A recessed seal, drawn twice to pick up the same light as the ceramic rim.
  for (const offset of [2, 0]) {
    ctx.save();
    ctx.translate(0, offset);
    const ink = offset ? color.ink : '#fff1bd';
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (kind === 'tip') {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -1, 15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeRect(-5, -6, 10, 10);
    } else if (kind === 'slide') {
      // Lightning means speed in any direction, unlike a belt's chevrons.
      ctx.beginPath();
      ctx.moveTo(7, -20);
      ctx.lineTo(-13, 2);
      ctx.lineTo(-2, 2);
      ctx.lineTo(-7, 17);
      ctx.lineTo(13, -6);
      ctx.lineTo(3, -6);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(-3, -20);
      ctx.quadraticCurveTo(9, -13, 7, -3);
      ctx.lineTo(12, -9);
      ctx.quadraticCurveTo(22, 9, 4, 16);
      ctx.quadraticCurveTo(8, 9, 0, 1);
      ctx.quadraticCurveTo(-6, 8, -4, 16);
      ctx.quadraticCurveTo(-19, 12, -13, -6);
      ctx.lineTo(-9, -1);
      ctx.quadraticCurveTo(-1, -10, -3, -20);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawInlay(ctx: Ctx, kind: SpecialTileKind, showText: boolean) {
  const color = SPECIAL[kind];
  panel(ctx, -32, -32, 64, 64, 7, color.ink);
  panel(ctx, -31, -30, 62, 61, 6, glaze(ctx, -30, 61, color.dark, color.light));
  panel(ctx, -28, 28, 56, 2, 1, '#ffffff66');
  for (const x of [-26, 26]) {
    for (const y of [-26, 25]) circle(ctx, x, y, 1.6, color.ink);
  }
  drawSeal(ctx, kind);
  if (showText) {
    ctx.fillStyle = color.ink;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(color.text, 20, 23);
  }
}

/** Keep the buff legible after a machine or a curved belt covers the central seal. */
export function drawOccupiedInlays(ctx: Ctx, snap: EngineSnapshot, colorblind: boolean) {
  for (const tile of snap.specialTiles) {
    if (!snap.facilities.some((f) => f.col === tile.col && f.row === tile.row)) continue;
    const { x, y } = cellCenter(tile.col, tile.row);
    const color = SPECIAL[tile.kind];
    ctx.save();
    ctx.translate(x + 24, y - 24);
    circle(ctx, 0, 0, 10, '#4e2b1e');
    circle(ctx, 0, 0, 8.5, color.ink);
    if (colorblind) {
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff5d3';
      ctx.fillText(color.text, 0, 4);
    } else {
      ctx.scale(0.37, 0.37);
      drawSeal(ctx, tile.kind);
    }
    ctx.restore();
  }
}

export function drawKitchenFloor(ctx: Ctx, texture: CanvasImageSource | null, snap: EngineSnapshot, colorblind: boolean) {
  const first = cellCenter(0, 1);
  const left = first.x - TILE / 2;
  const top = first.y - TILE / 2;
  const width = GRID_COLS * TILE;
  const height = KITCHEN_ROWS * TILE;
  ctx.save();
  panel(ctx, left - 12, top - 6, width + 24, height + 14, 10, '#442013');
  panel(ctx, left - 10, top - 4, width + 20, height + 10, 8, glaze(ctx, top, height, '#bc7241', '#844020'));
  panel(ctx, left - 3, top - 2, width + 6, height + 5, 4, '#623319');

  // bg_kitchen is 810×1380. Crop at the painted grout centres, not at the image edges.
  if (texture) {
    ctx.drawImage(texture, 17, 66, 97 * GRID_COLS, 97 * KITCHEN_ROWS, left, top, width, height);
  } else {
    for (let row = 0; row < KITCHEN_ROWS; row++) {
      for (let col = 0; col < GRID_COLS; col++) {
        panel(ctx, left + col * TILE + 1, top + row * TILE + 1, TILE - 2, TILE - 2, 6,
          (row + col) % 2 ? '#e9c597' : '#ffdfad');
      }
    }
  }
  ctx.fillStyle = glaze(ctx, top, height, '#a65f2238', '#9d552556');
  ctx.fillRect(left, top, width, height);
  for (let row = 1; row < KITCHEN_ROWS; row++) {
    for (let col = 1; col < GRID_COLS; col++) {
      const x = left + col * TILE;
      const y = top + row * TILE;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      panel(ctx, -3, -3, 6, 6, 1, '#ac6943');
      panel(ctx, -1.5, -1.5, 3, 3, 0.5, '#f9ce8e');
      ctx.restore();
    }
  }
  for (const tile of snap.specialTiles) {
    const c = cellCenter(tile.col, tile.row);
    ctx.save();
    ctx.translate(c.x, c.y);
    drawInlay(ctx, tile.kind, colorblind);
    ctx.restore();
  }
  ctx.fillStyle = glaze(ctx, top, 18, '#59230e52', '#59230e00');
  ctx.fillRect(left, top, width, 18);
  for (const x of [left - 7, left + width + 7]) {
    for (let row = 0; row <= KITCHEN_ROWS; row++) stud(ctx, x, top + row * TILE);
  }
  ctx.restore();
}
