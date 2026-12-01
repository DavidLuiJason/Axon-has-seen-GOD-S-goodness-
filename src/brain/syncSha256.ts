/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Director D321 (2026-12-01): a small SYNCHRONOUS SHA-256 of UTF-8 text. The Charter's integrity check (`Sha256 = (text) => string`)
 * is synchronous, while the browser's own hash is asynchronous, so the app had no way to check a signed Charter. Pure, no I/O.
 * Proven against Node's crypto on fixed vectors and on 1,000 generated strings (tests/cortexRealSourcesD321.test.ts).
 */
const primes = (count: number): number[] => {
  const out: number[] = [];
  for (let candidate = 2; out.length < count; candidate++) if (out.every((p) => candidate % p !== 0)) out.push(candidate);
  return out;
};
const fraction32 = (x: number): number => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
const K: readonly number[] = primes(64).map((p) => fraction32(Math.cbrt(p)));
const H0: readonly number[] = primes(8).map((p) => fraction32(Math.sqrt(p)));
const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

export function sha256Sync(text: string): string {
  const data = new TextEncoder().encode(text);
  const padded = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = data.length * 8;
  view.setUint32(padded.length - 8, Math.floor(bits / 4294967296));
  view.setUint32(padded.length - 4, bits >>> 0);
  const h = H0.slice();
  const w = new Array<number>(64).fill(0);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!, b = w[i - 2]!;
      const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
      const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    const next = [a, b, c, d, e, f, g, hh];
    for (let i = 0; i < 8; i++) h[i] = (h[i]! + next[i]!) >>> 0;
  }
  return h.map((x) => x.toString(16).padStart(8, '0')).join('');
}
