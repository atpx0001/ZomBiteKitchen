import { ASSET_KEYS, ASSET_MANIFEST, type AssetEntry } from './asset-manifest';

export interface AssetProgress {
  loaded: number;
  failed: number;
  total: number;
  done: boolean;
}

export type ImageLoader = (url: string) => Promise<CanvasImageSource>;

function defaultLoader(url: string): Promise<CanvasImageSource> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth === 0) reject(new Error(`empty ${url}`));
      else resolve(img);
    };
    img.onerror = () => reject(new Error(`failed ${url}`));
    img.src = url;
  });
}

export class AssetManager {
  private readonly cache = new Map<string, CanvasImageSource>();
  private readonly failed = new Set<string>();
  private done = false;
  private readonly loader: ImageLoader;

  constructor(loader: ImageLoader = defaultLoader) {
    this.loader = loader;
  }

  urlFor(entry: AssetEntry): string {
    return `${import.meta.env.BASE_URL}${entry.path}`;
  }

  get(key: string): CanvasImageSource | null {
    return this.cache.get(key) ?? null;
  }

  getProgress(): AssetProgress {
    return {
      loaded: this.cache.size,
      failed: this.failed.size,
      total: ASSET_KEYS.length,
      done: this.done,
    };
  }

  async preloadAll(timeoutMs = 3000): Promise<AssetProgress> {
    const jobs = ASSET_KEYS.map(async (key) => {
      const entry = ASSET_MANIFEST[key];
      if (!entry) return;
      try {
        const img = await this.loader(this.urlFor(entry));
        this.cache.set(key, img);
        this.failed.delete(key);
      } catch {
        if (!this.cache.has(key)) this.failed.add(key);
      }
    });
    await Promise.race([
      Promise.all(jobs).then(() => undefined),
      new Promise<void>((resolve) => {
        setTimeout(resolve, timeoutMs);
      }),
    ]);
    this.done = true;
    void Promise.all(jobs);
    return this.getProgress();
  }
}
