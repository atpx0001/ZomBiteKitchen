import { DIRS, dirDelta, opposite, turnLeft, turnRight } from './constants';
import type { Direction, FacilityInstance, FlowStatus } from './types';

export function cellKey(col: number, row: number): string {
  return `${col},${row}`;
}

export function inKitchen(col: number, row: number): boolean {
  return col >= 0 && col <= 6 && row >= 1 && row <= 5;
}

export function inCounter(col: number, row: number): boolean {
  return col >= 0 && col <= 6 && row === 0;
}

export function inGrid(col: number, row: number): boolean {
  return inCounter(col, row) || inKitchen(col, row);
}

export function neighbor(col: number, row: number, dir: Direction): { col: number; row: number } {
  const d = dirDelta(dir);
  return { col: col + d.dc, row: row + d.dr };
}

export function findAt(facilities: readonly FacilityInstance[], col: number, row: number): FacilityInstance | undefined {
  return facilities.find((f) => f.col === col && f.row === row);
}

export function splitterExits(dir: Direction): Direction[] {
  return [dir, turnLeft(dir), turnRight(dir)];
}

export function canAcceptFrom(
  target: FacilityInstance,
  fromDir: Direction | 'TELEPORT',
): boolean {
  if (target.category === 'server') {
    return target.row === 0 && fromDir === 'S';
  }
  if (target.facilityId === 'splitter') {
    return fromDir === opposite(target.dir);
  }
  if (target.facilityId === 'proc_spotlight') {
    return false;
  }
  if (target.facilityId === 'portal' && target.portalRole === 'out') {
    return fromDir === 'TELEPORT';
  }
  return true;
}

export function isReceiver(target: FacilityInstance | undefined): boolean {
  if (!target) return false;
  if (target.facilityId === 'proc_spotlight') return false;
  if (target.category === 'stove') return false;
  return true;
}

export function pairPortals(facilities: FacilityInstance[]): void {
  const ins = facilities
    .filter((f) => f.facilityId === 'portal' && f.portalRole === 'in' && f.row >= 1)
    .sort((a, b) => a.row - b.row || a.col - b.col);
  const outs = facilities
    .filter((f) => f.facilityId === 'portal' && f.portalRole === 'out' && f.row >= 1)
    .sort((a, b) => a.row - b.row || a.col - b.col);
  for (const f of facilities) {
    if (f.facilityId === 'portal') f.portalPairIndex = -1;
  }
  const n = Math.min(2, ins.length, outs.length);
  for (let i = 0; i < n; i += 1) {
    const inn = ins[i];
    const out = outs[i];
    if (inn && out) {
      inn.portalPairIndex = i;
      out.portalPairIndex = i;
    }
  }
}

export function pairedOut(facilities: readonly FacilityInstance[], inn: FacilityInstance): FacilityInstance | undefined {
  if (inn.portalPairIndex === undefined || inn.portalPairIndex < 0) return undefined;
  return facilities.find(
    (f) => f.facilityId === 'portal' && f.portalRole === 'out' && f.portalPairIndex === inn.portalPairIndex,
  );
}

export function analyzeKitchenFlow(facilities: readonly FacilityInstance[]): Record<string, FlowStatus> {
  const map: Record<string, FlowStatus> = {};
  const byCell = new Map<string, FacilityInstance>();
  for (const f of facilities) {
    if (f.row >= 0) byCell.set(cellKey(f.col, f.row), f);
  }

  const outgoing = (f: FacilityInstance): Array<{ col: number; row: number; fromDir: Direction | 'TELEPORT' }> => {
    const result: Array<{ col: number; row: number; fromDir: Direction | 'TELEPORT' }> = [];
    if (f.facilityId === 'proc_spotlight') return result;
    if (f.category === 'server') return result;
    if (f.facilityId === 'splitter') {
      for (const dir of splitterExits(f.dir)) {
        const n = neighbor(f.col, f.row, dir);
        result.push({ col: n.col, row: n.row, fromDir: opposite(dir) });
      }
      return result;
    }
    if (f.facilityId === 'portal' && f.portalRole === 'in') {
      const out = pairedOut(facilities, f);
      if (out) result.push({ col: out.col, row: out.row, fromDir: 'TELEPORT' });
      return result;
    }
    const n = neighbor(f.col, f.row, f.dir);
    result.push({ col: n.col, row: n.row, fromDir: opposite(f.dir) });
    return result;
  };

  const reachesServer = (start: FacilityInstance): { connected: boolean; cycle: boolean } => {
    const seen = new Set<string>();
    const stack: FacilityInstance[] = [start];
    let cycle = false;
    while (stack.length > 0) {
      const cur = stack.pop();
      if (!cur) break;
      const key = cellKey(cur.col, cur.row);
      if (seen.has(key)) {
        cycle = true;
        continue;
      }
      seen.add(key);
      if (cur.category === 'server') return { connected: true, cycle };
      for (const n of outgoing(cur)) {
        if (inCounter(n.col, n.row)) {
          const srv = byCell.get(cellKey(n.col, n.row));
          if (
            srv &&
            srv.category === 'server' &&
            canAcceptFrom(srv, n.fromDir) &&
            cur.row === 1 &&
            (cur.facilityId !== 'splitter' ? cur.dir === 'N' : splitterExits(cur.dir).includes('N'))
          ) {
            return { connected: true, cycle };
          }
        }
        const next = byCell.get(cellKey(n.col, n.row));
        if (next && canAcceptFrom(next, n.fromDir)) stack.push(next);
      }
    }
    return { connected: false, cycle };
  };

  for (let row = 0; row <= 5; row += 1) {
    for (let col = 0; col <= 6; col += 1) {
      const f = byCell.get(cellKey(col, row));
      if (!f) {
        map[cellKey(col, row)] = 'none';
        continue;
      }
      if (f.facilityId === 'portal' && (f.portalPairIndex === undefined || f.portalPairIndex < 0)) {
        map[cellKey(col, row)] = 'unpaired';
        continue;
      }
      const info = reachesServer(f);
      if (info.connected && info.cycle) map[cellKey(col, row)] = 'cycle';
      else if (info.connected) map[cellKey(col, row)] = 'connected';
      else if (info.cycle) map[cellKey(col, row)] = 'cycle';
      else map[cellKey(col, row)] = 'dead_end';
    }
  }
  return map;
}

export function uniqueReceiverDir(
  facilities: readonly FacilityInstance[],
  col: number,
  row: number,
): Direction | null {
  const found: Direction[] = [];
  for (const dir of DIRS) {
    const n = neighbor(col, row, dir);
    const target = findAt(facilities, n.col, n.row);
    if (target && isReceiver(target) && canAcceptFrom(target, opposite(dir))) {
      found.push(dir);
    }
  }
  return found.length === 1 ? found[0]! : found[0] ?? null;
}

function facilityExitsToward(src: FacilityInstance, col: number, row: number): boolean {
  if (src.facilityId === 'proc_spotlight') return false;
  if (src.category === 'server') return false;
  if (src.facilityId === 'splitter') {
    return splitterExits(src.dir).some((exit) => {
      const n = neighbor(src.col, src.row, exit);
      return n.col === col && n.row === row;
    });
  }
  if (src.facilityId === 'portal' && src.portalRole === 'in') return false;
  const n = neighbor(src.col, src.row, src.dir);
  return n.col === col && n.row === row;
}

function incomingDirs(facilities: readonly FacilityInstance[], inst: FacilityInstance): Direction[] {
  const dirs: Direction[] = [];
  for (const dir of DIRS) {
    const n = neighbor(inst.col, inst.row, dir);
    const src = findAt(facilities, n.col, n.row);
    if (!src || src.id === inst.id) continue;
    if (facilityExitsToward(src, inst.col, inst.row)) dirs.push(dir);
  }
  return dirs;
}

function receiverDirs(facilities: readonly FacilityInstance[], inst: FacilityInstance): Direction[] {
  const found: Direction[] = [];
  for (const dir of DIRS) {
    const n = neighbor(inst.col, inst.row, dir);
    if (inCounter(n.col, n.row) && inst.row === 1 && dir === 'N') {
      const srv = findAt(facilities, n.col, 0);
      if (srv && srv.category === 'server') found.push(dir);
      continue;
    }
    const target = findAt(facilities, n.col, n.row);
    if (target && target.id !== inst.id && isReceiver(target) && canAcceptFrom(target, opposite(dir))) {
      found.push(dir);
    }
  }
  return found;
}

export function autoOrientFacility(facilities: readonly FacilityInstance[], inst: FacilityInstance): void {
  if (inst.category === 'server') {
    inst.dir = 'N';
    return;
  }
  if (inst.facilityId === 'portal' && inst.portalRole === 'in') {
    inst.dir = 'N';
    return;
  }

  if (inst.row === 1) {
    const srv = findAt(facilities, inst.col, 0);
    if (srv && srv.category === 'server') {
      const unique = uniqueReceiverDir(facilities, inst.col, inst.row);
      const forcedSide = unique === 'S' || unique === 'E' || unique === 'W';
      if (!forcedSide) {
        inst.dir = 'N';
        return;
      }
    }
  }

  const inDirs = incomingDirs(facilities, inst);
  if (inDirs.length > 0) {
    const incoming = inDirs[0]!;
    const reverse = incoming;
    const receivers = receiverDirs(facilities, inst).filter((dir) => dir !== reverse);
    if (receivers[0]) {
      inst.dir = receivers[0];
      return;
    }
    inst.dir = opposite(incoming);
    return;
  }

  const uniqueDown = receiverDirs(facilities, inst);
  if (uniqueDown.length === 1) inst.dir = uniqueDown[0]!;
}

export function firstEmptyKitchen(facilities: readonly FacilityInstance[]): { col: number; row: number } | null {
  for (let row = 1; row <= 5; row += 1) {
    for (let col = 0; col <= 6; col += 1) {
      if (!findAt(facilities, col, row)) return { col, row };
    }
  }
  return null;
}

export function firstEmptyCounter(facilities: readonly FacilityInstance[]): { col: number; row: number } | null {
  for (let col = 0; col <= 6; col += 1) {
    if (!findAt(facilities, col, 0)) return { col, row: 0 };
  }
  return null;
}

export function kitchenFull(facilities: readonly FacilityInstance[]): boolean {
  return firstEmptyKitchen(facilities) === null;
}

export function counterFull(facilities: readonly FacilityInstance[]): boolean {
  return firstEmptyCounter(facilities) === null;
}
