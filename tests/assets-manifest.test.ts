import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSET_MANIFEST, ASSET_KEYS, P0_KEYS } from '../src/render/asset-manifest';

const root = join(process.cwd());
const assetRoot = join(root, 'public', 'assets');

function readU32(buf: Uint8Array, offset: number): number {
  return ((buf[offset]! << 24) | (buf[offset + 1]! << 16) | (buf[offset + 2]! << 8) | buf[offset + 3]!) >>> 0;
}

function readU16(buf: Uint8Array, offset: number): number {
  return (buf[offset]! << 8) | buf[offset + 1]!;
}

function ascii(buf: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...buf.subarray(start, end));
}

function inspectPng(buf: Uint8Array): { width: number; height: number; colorType: number; hasTRNS: boolean } {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  expect(sig.every((b, i) => buf[i] === b)).toBe(true);
  expect(ascii(buf, 12, 16)).toBe('IHDR');
  const width = readU32(buf, 16);
  const height = readU32(buf, 20);
  const colorType = buf[25]!;
  let hasTRNS = false;
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = readU32(buf, offset);
    const type = ascii(buf, offset + 4, offset + 8);
    if (type === 'tRNS') hasTRNS = true;
    if (type === 'IEND') break;
    offset += 12 + len;
  }
  return { width, height, colorType, hasTRNS };
}

function inspectJpeg(buf: Uint8Array): { width: number; height: number } {
  expect(buf[0]).toBe(0xff);
  expect(buf[1]).toBe(0xd8);
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1]!;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const len = readU16(buf, offset + 2);
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      return { height: readU16(buf, offset + 5), width: readU16(buf, offset + 7) };
    }
    offset += 2 + len;
  }
  throw new Error('JPEG SOF not found');
}

function walkFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

describe('assets manifest', () => {
  it('lists 52 unique keys with legal metadata', () => {
    expect(ASSET_KEYS).toHaveLength(52);
    expect(new Set(ASSET_KEYS).size).toBe(52);
    expect(P0_KEYS).toHaveLength(36);
    for (const key of ASSET_KEYS) {
      const spec = ASSET_MANIFEST[key];
      expect(spec).toBeDefined();
      if (!spec) continue;
      expect(spec.key).toBe(key);
      expect(spec.path.startsWith('assets/')).toBe(true);
      expect(spec.path.includes('..')).toBe(false);
      expect(spec.path.toLowerCase().includes('.webp')).toBe(false);
      expect(spec.width).toBeGreaterThan(0);
      expect(spec.height).toBeGreaterThan(0);
      expect(spec.maxBytes).toBeGreaterThan(0);
      expect(spec.tier === 'P0' || spec.tier === 'P1').toBe(true);
    }
  });

  it('scans public/assets for unregistered, webp, and temp files', () => {
    const allowed = new Set(
      ASSET_KEYS.map((key) => ASSET_MANIFEST[key]?.path.replace(/\\/g, '/')).filter((p): p is string => Boolean(p)),
    );
    const files = walkFiles(assetRoot);
    for (const file of files) {
      const rel = file.slice(join(root, 'public').length + 1).replace(/\\/g, '/');
      const lower = rel.toLowerCase();
      expect(lower.endsWith('.webp')).toBe(false);
      expect(lower.includes('.tmp') || lower.endsWith('.temp') || lower.endsWith('.crdownload')).toBe(false);
      expect(allowed.has(rel), `unregistered asset ${rel}`).toBe(true);
    }
  });

  it('validates magic, size, alpha, and maxBytes for files that exist', () => {
    for (const key of ASSET_KEYS) {
      const spec = ASSET_MANIFEST[key];
      if (!spec) continue;
      const file = join(root, 'public', spec.path);
      if (!existsSync(file)) continue;
      const buf = readFileSync(file);
      expect(statSync(file).size).toBeLessThanOrEqual(spec.maxBytes);
      if (spec.format === 'png') {
        const info = inspectPng(buf);
        expect(info.width).toBe(spec.width);
        expect(info.height).toBe(spec.height);
        expect(info.colorType === 6 || (info.colorType === 3 && info.hasTRNS)).toBe(true);
      } else {
        const info = inspectJpeg(buf);
        expect(info.width).toBe(spec.width);
        expect(info.height).toBe(spec.height);
      }
    }
  });

  it('honors REQUIRE_ASSET_TIER gates', () => {
    const present = ASSET_KEYS.filter((key) => existsSync(join(root, 'public', ASSET_MANIFEST[key]?.path ?? '')));
    const tier = process.env.REQUIRE_ASSET_TIER;
    if (!tier) {
      expect(present.length).toBeGreaterThanOrEqual(0);
      return;
    }
    if (tier === 'P0') {
      for (const key of P0_KEYS) {
        expect(existsSync(join(root, 'public', ASSET_MANIFEST[key]?.path ?? '')), `missing P0 ${key}`).toBe(true);
      }
      return;
    }
    if (tier === 'ALL') {
      expect(present).toHaveLength(52);
    }
  });
});
