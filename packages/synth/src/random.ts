const UINT32_RANGE = 0x100000000;

/**
 * Hashes an arbitrary string or number into a 32-bit unsigned integer
 * using FNV-1a followed by Murmur3-style finalization.
 */
export function hashSeed(seed: string | number): number {
  const input = typeof seed === "number" ? `num:${seed}` : `str:${seed}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Pure TypeScript deterministic PRNG backed by Mulberry32.
 * Never uses Math.random() or system clock state.
 */
export class SeededRng {
  private state: number;

  constructor(seed: string | number) {
    this.state = hashSeed(seed);
  }

  /** Returns a 32-bit unsigned integer. */
  nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Returns a float in [0, 1). */
  nextFloat(): number {
    return this.nextUint32() / UINT32_RANGE;
  }

  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    if (min > max) {
      throw new RangeError(`SeededRng.int: min (${min}) must be <= max (${max})`);
    }
    if (min === max) {
      return min;
    }
    const span = max - min + 1;
    return min + Math.floor(this.nextFloat() * span);
  }

  /** Returns a float in [min, max). */
  float(min: number, max: number): number {
    if (min > max) {
      throw new RangeError(`SeededRng.float: min (${min}) must be <= max (${max})`);
    }
    return min + this.nextFloat() * (max - min);
  }

  /** Returns true with the given probability in [0, 1]. */
  chance(probability: number): boolean {
    if (probability <= 0) {
      return false;
    }
    if (probability >= 1) {
      return true;
    }
    return this.nextFloat() < probability;
  }

  /** Selects one element uniformly from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError("SeededRng.pick requires a non-empty array");
    }
    const idx = this.int(0, items.length - 1);
    const selected = items[idx];
    if (selected === undefined) {
      throw new Error("SeededRng.pick selected an out-of-bounds index");
    }
    return selected;
  }

  /** Selects one element according to positive weights. */
  pickWeighted<T>(items: ReadonlyArray<{ readonly value: T; readonly weight: number }>): T {
    let total = 0;
    for (const item of items) {
      if (item.weight > 0) {
        total += item.weight;
      }
    }
    if (total <= 0) {
      throw new RangeError("SeededRng.pickWeighted requires positive total weight");
    }
    let threshold = this.nextFloat() * total;
    for (const item of items) {
      if (item.weight <= 0) {
        continue;
      }
      threshold -= item.weight;
      if (threshold <= 0) {
        return item.value;
      }
    }
    const last = items[items.length - 1];
    if (last === undefined) {
      throw new RangeError("SeededRng.pickWeighted requires a non-empty array");
    }
    return last.value;
  }

  /** Standard normal via Box-Muller transform. */
  normal(mean = 0, stdDev = 1): number {
    let u1 = this.nextFloat();
    while (u1 <= 1e-12) {
      u1 = this.nextFloat();
    }
    const u2 = this.nextFloat();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * stdDev;
  }
}

/**
 * Derives an isolated child PRNG stream from a master seed and scoped keys.
 * Changing or appending sibling entities does not perturb other derived streams.
 */
export function deriveRng(
  masterSeed: string | number,
  ...scopeParts: ReadonlyArray<string | number>
): SeededRng {
  const composite = [String(masterSeed), ...scopeParts.map(String)].join("::");
  return new SeededRng(composite);
}
