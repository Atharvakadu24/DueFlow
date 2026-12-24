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
 * Independent of Math.random(), Date.now(), and global mutable state.
 */
export class DeterministicRng {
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

  /** Returns a uniform float in (0, 1), strictly bounded away from 0 and 1. */
  nextOpenUnitFloat(): number {
    return (this.nextUint32() + 0.5) / UINT32_RANGE;
  }

  /**
   * Generates a standard normal N(0, 1) variate using the Box–Muller transform.
   * Uses open-interval (0, 1) uniforms to guarantee log(u1) is finite.
   */
  standardNormal(): number {
    const u1 = this.nextOpenUnitFloat();
    const u2 = this.nextOpenUnitFloat();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
}

/**
 * Derives an isolated deterministic RNG stream from a master seed and scoped keys.
 */
export function deriveSimulationRng(
  masterSeed: number,
  ...scopeParts: ReadonlyArray<string | number>
): DeterministicRng {
  const composite = [String(masterSeed), ...scopeParts.map(String)].join("::");
  return new DeterministicRng(composite);
}

/**
 * Standard normal cumulative distribution function Phi(z) using
 * Abramowitz & Stegun formula 7.1.26 (erf rational approximation).
 *
 * Numerical limitation: maximum absolute error is ~1.5e-7; extreme tails
 * (|z| > 8) saturate smoothly to 0 or 1.
 */
export function normalCdf(z: number): number {
  if (z <= -8) {
    return 0;
  }
  if (z >= 8) {
    return 1;
  }

  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;

  const p = 0.3275911;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;

  const t = 1 / (1 + p * x);
  const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
  const erf = 1 - poly * Math.exp(-x * x);

  return Math.max(0, Math.min(1, 0.5 * (1 + sign * erf)));
}
