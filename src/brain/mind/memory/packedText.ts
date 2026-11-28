// PACKED TEXT (D0, owner decision 2026-11-26): everything the brain keeps on the phone is packed as small as the code can make it,
// and unpacking gives back EXACTLY the same text. It cannot damage what it packs: pack() unpacks its own result and compares it to
// the original; if the two differ in even one character, the text is stored unpacked instead.
// Method: a context-mixing model (orders 0..4 and the current word, mixed in the logistic domain) feeding an integer-only
// arithmetic coder. Only integer arithmetic (plus exact double products below 2^53) is used, so every phone decodes identically.
// FROZEN FORMAT: stored text must stay readable for ever. Do not change the model constants; make a new mode number instead.
// tests/packedText.test.ts pins a golden packed string so an accidental change fails at once.

const SQ = [1, 2, 3, 6, 10, 16, 27, 45, 73, 120, 194, 310, 488, 747, 1101, 1546, 2047, 2549, 2994, 3348, 3607, 3785, 3901, 3975, 4022, 4050, 4068, 4079, 4085, 4089, 4092, 4093, 4094];
function squash(d: number): number {
  if (d > 2047) return 4095;
  if (d < -2047) return 0;
  const w = d & 127; const i = (d >> 7) + 16;
  return (SQ[i]! * (128 - w) + SQ[i + 1]! * w + 64) >> 7;
}
const STRETCH = ((): Int16Array => {
  const t = new Int16Array(4096); let pi = 0;
  for (let x = -2047; x <= 2047; x++) { const v = squash(x); for (let i = pi; i <= v; i++) t[i] = x; pi = v + 1; }
  for (let i = pi; i < 4096; i++) t[i] = 2047;
  return t;
})();
const RECIP = ((): Int32Array => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) t[n] = Math.floor(131072 / (2 * n + 3)); return t; })();

const NCTX = 6; // orders 0..4 and the current word
const INPUTS = NCTX + 2; // plus the long-repeat (match) input and a bias
const MATCH_MIN = 5; const MATCH_BITS = 16;
const TABLE_BITS = 18;
const COUNT_LIMIT = 60;
const MIX_RATE = 24;

class Model {
  private readonly prob: Uint16Array[] = [];
  private readonly count: Uint8Array[] = [];
  private readonly weights = new Int32Array(1024 * INPUTS).fill(19660);
  private readonly hist: Uint8Array; private histPos = 0;
  private readonly matchTable = new Int32Array(1 << MATCH_BITS);
  private matchPtr = 0; private matchLen = 0; private matchBit = -1; private matchIdx = 0; private bitPos = 0;
  private readonly matchProb = new Uint16Array(64).fill(32768);
  private readonly st = new Int32Array(INPUTS);
  private readonly idx = new Int32Array(INPUTS);
  private readonly ctx = new Int32Array(INPUTS);
  private c0 = 1; private c4 = 0; private word = 0; private pr = 2048; private mixBase = 0;
  constructor(capacity: number) {
    this.hist = new Uint8Array(capacity + 1);
    for (let k = 0; k < NCTX; k++) { this.prob.push(new Uint16Array(1 << TABLE_BITS).fill(32768)); this.count.push(new Uint8Array(1 << TABLE_BITS)); }
    this.setContexts(); this.predict();
  }
  /** Probability (1..4095, 12 bits) that the next bit is 1. */
  p(): number { return this.pr; }
  private setContexts(): void {
    const c4 = this.c4;
    this.ctx[0] = 0;
    this.ctx[1] = Math.imul((c4 & 0xff) + 0x100, 0x2545F491);
    this.ctx[2] = Math.imul((c4 & 0xffff) + 0x20000, 0x2545F491) ^ 0x1234567;
    this.ctx[3] = Math.imul((c4 & 0xffffff) + 0x3000000, 0x2545F491) ^ 0x2345678;
    this.ctx[4] = Math.imul(c4, 0x2545F491) ^ 0x3456789;
    this.ctx[5] = Math.imul(this.word + 0x55, 0x2545F491) ^ 0x456789A;
  }
  private predict(): void {
    let dot = 0;
    const salt = Math.imul(this.c0, 0x6F4F2A5D);
    for (let k = 0; k < NCTX; k++) {
      const i = Math.imul(this.ctx[k]! + salt, 0x9E3779B1) >>> (32 - TABLE_BITS);
      this.idx[k] = i;
      this.st[k] = STRETCH[this.prob[k]![i]! >>> 4]!;
    }
    // long-repeat input: if the text so far matches an earlier place, the bit that followed there is a strong guess
    this.matchBit = -1; this.matchIdx = 0;
    let bucket = 0;
    if (this.matchLen > 0) {
      const expected = this.hist[this.matchPtr]! | 256;
      if ((expected >> (8 - this.bitPos)) === this.c0) {
        this.matchBit = (expected >> (7 - this.bitPos)) & 1;
        const lb = this.matchLen > 31 ? 31 : this.matchLen;
        this.matchIdx = lb * 2 + this.matchBit;
        bucket = this.matchLen < 16 ? 1 : this.matchLen < 32 ? 2 : 3;
      }
    }
    this.st[NCTX] = this.matchBit < 0 ? 0 : STRETCH[this.matchProb[this.matchIdx]! >>> 4]!;
    this.st[NCTX + 1] = 256;
    this.mixBase = (this.c0 + 256 * bucket) * INPUTS;
    for (let k = 0; k < INPUTS; k++) dot += this.st[k]! * this.weights[this.mixBase + k]!;
    let p = squash(Math.floor(dot / 65536));
    if (p < 1) p = 1; else if (p > 4095) p = 4095;
    this.pr = p;
  }
  update(bit: number): void {
    const err = ((bit << 12) - this.pr) * MIX_RATE;
    for (let k = 0; k < INPUTS; k++) this.weights[this.mixBase + k] = this.weights[this.mixBase + k]! + Math.floor((this.st[k]! * err + 8192) / 16384);
    if (this.matchBit >= 0) {
      const cur = this.matchProb[this.matchIdx]!;
      const want = this.matchBit === bit ? 65535 : 0; // the table learns how often a match of this length is right
      this.matchProb[this.matchIdx] = cur + Math.trunc(((want - cur) * 2048) / 65536);
    }
    for (let k = 0; k < NCTX; k++) {
      const i = this.idx[k]!; const pt = this.prob[k]!; const ct = this.count[k]!;
      const n = ct[i]!; const cur = pt[i]!;
      const next = cur + Math.trunc((((bit << 16) - cur) * RECIP[n]!) / 65536);
      pt[i] = next < 32 ? 32 : next > 65503 ? 65503 : next;
      if (n < COUNT_LIMIT) ct[i] = n + 1;
    }
    this.c0 = (this.c0 << 1) | bit; this.bitPos++;
    if (this.c0 >= 256) {
      const c = this.c0 & 255;
      this.bitPos = 0;
      this.hist[this.histPos++] = c;
      if (this.matchLen > 0 && this.hist[this.matchPtr] === c) { this.matchLen++; this.matchPtr++; } else this.matchLen = 0;
      if (this.histPos >= MATCH_MIN) {
        let h = 0; for (let j = 1; j <= MATCH_MIN; j++) h = Math.imul(h + this.hist[this.histPos - j]! + 1, 0x2F0B4C27);
        const slot = h >>> (32 - MATCH_BITS);
        if (this.matchLen === 0) {
          const cand = this.matchTable[slot]!;
          if (cand > 0) { let l = 0; while (l < 32 && cand - 1 - l >= 0 && this.hist[cand - 1 - l] === this.hist[this.histPos - 1 - l]) l++; if (l >= MATCH_MIN) { this.matchPtr = cand; this.matchLen = l; } }
        }
        this.matchTable[slot] = this.histPos;
      }
      this.c4 = ((this.c4 << 8) | c) >>> 0;
      const isWordChar = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128;
      this.word = isWordChar ? (Math.imul(this.word, 0x2F0B4C27) + c + 1) | 0 : 0;
      this.c0 = 1;
      this.setContexts();
    }
    this.predict();
  }
}

function encodeCm(data: Uint8Array): Uint8Array {
  const out: number[] = []; const m = new Model(data.length);
  let x1 = 0; let x2 = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    for (let b = 7; b >= 0; b--) {
      const bit = (data[i]! >> b) & 1;
      const xmid = x1 + Math.floor((x2 - x1) / 4096) * m.p();
      if (bit === 1) x2 = xmid; else x1 = xmid + 1;
      m.update(bit);
      while (((x1 ^ x2) & 0xff000000) === 0) { out.push(x2 >>> 24); x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; }
    }
  }
  // shortest tail: the decoder reads zeros past the end, so any value in [x1, x2] with trailing zero bytes will do
  for (let k = 1; k <= 4; k++) {
    const unit = 2 ** (32 - 8 * k); const cand = Math.ceil(x1 / unit) * unit;
    if (cand <= x2) { for (let j = 0; j < k; j++) out.push(Math.floor(cand / 2 ** (24 - 8 * j)) & 255); break; }
  }
  return Uint8Array.from(out);
}
function decodeCm(src: Uint8Array, from: number, length: number): Uint8Array {
  const out = new Uint8Array(length); const m = new Model(length);
  let pos = from; const next = (): number => (pos < src.length ? src[pos++]! : (pos++, 0));
  let x1 = 0; let x2 = 0xffffffff; let x = 0;
  for (let i = 0; i < 4; i++) x = ((x << 8) | next()) >>> 0;
  for (let i = 0; i < length; i++) {
    let c = 0;
    for (let b = 0; b < 8; b++) {
      const xmid = x1 + Math.floor((x2 - x1) / 4096) * m.p();
      const bit = x <= xmid ? 1 : 0;
      if (bit === 1) x2 = xmid; else x1 = xmid + 1;
      m.update(bit); c = (c << 1) | bit;
      while (((x1 ^ x2) & 0xff000000) === 0) { x1 = (x1 << 8) >>> 0; x2 = ((x2 << 8) | 255) >>> 0; x = ((x << 8) | next()) >>> 0; }
    }
    out[i] = c;
  }
  return out;
}

function check16(data: Uint8Array): number { let h = 0x811c9dc5; for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i]!, 0x01000193); return ((h >>> 16) ^ h) & 0xffff; }
function putVarint(out: number[], n: number): void { while (n >= 128) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); }

const MODE_RAW = 0; const MODE_CM1 = 1;
function buildBytes(data: Uint8Array, mode: number): Uint8Array {
  const head: number[] = [mode]; putVarint(head, data.length); const c = check16(data); head.push(c >> 8, c & 255);
  const body = mode === MODE_CM1 ? encodeCm(data) : data;
  const all = new Uint8Array(head.length + body.length); all.set(head, 0); all.set(body, head.length); return all;
}
function readBytes(all: Uint8Array): Uint8Array | null {
  if (all.length < 4) return null;
  const mode = all[0]!; let pos = 1; let len = 0; let mul = 1;
  for (;;) { if (pos >= all.length || mul > 2 ** 28) return null; const b = all[pos++]!; len += (b & 127) * mul; mul *= 128; if (b < 128) break; }
  if (pos + 2 > all.length || len > 2 ** 27) return null;
  const want = (all[pos]! << 8) | all[pos + 1]!; pos += 2;
  let data: Uint8Array;
  if (mode === MODE_RAW) { if (all.length - pos < len) return null; data = all.slice(pos, pos + len); }
  else if (mode === MODE_CM1) data = decodeCm(all, pos, len);
  else return null;
  return check16(data) === want ? data : null;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : '') + (i + 2 < b.length ? B64[n & 63]! : '');
  }
  return s;
}
function fromB64(s: string): Uint8Array | null {
  const out: number[] = []; let acc = 0; let bits = 0;
  for (let i = 0; i < s.length; i++) { const v = B64.indexOf(s[i]!); if (v < 0) return null; acc = (acc << 6) | v; bits += 6; if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); acc &= (1 << bits) - 1; } }
  return Uint8Array.from(out);
}
const WIDE_BASE = 0x3000; // 15 bits per character: 0x3000..0xAFFF, never a surrogate, so any storage keeps it
function toWide(b: Uint8Array): string {
  let s = ''; let acc = 0; let bits = 0;
  for (let i = 0; i < b.length; i++) { acc = (acc << 8) | b[i]!; bits += 8; while (bits >= 15) { bits -= 15; s += String.fromCharCode(WIDE_BASE + ((acc >> bits) & 32767)); acc &= (1 << bits) - 1; } }
  if (bits > 0) s += String.fromCharCode(WIDE_BASE + ((acc << (15 - bits)) & 32767));
  return s;
}
function fromWide(s: string): Uint8Array | null {
  const out: number[] = []; let acc = 0; let bits = 0;
  for (let i = 0; i < s.length; i++) { const v = s.charCodeAt(i) - WIDE_BASE; if (v < 0 || v > 32767) return null; acc = (acc << 15) | v; bits += 15; while (bits >= 8) { bits -= 8; out.push((acc >> bits) & 255); acc &= (1 << bits) - 1; } }
  return Uint8Array.from(out);
}

const MARK_SAFE = '~'; const MARK_WIDE = '\u00A7';
function startsMarked(text: string): boolean { return text.length > 0 && (text[0] === MARK_SAFE || text[0] === MARK_WIDE); }

/** Reads stored text back. Unmarked text is plain (older saves). Returns null when the stored text is damaged; it never returns altered text. */
export function unpackText(stored: string): string | null {
  if (!startsMarked(stored)) return stored;
  const bytes = stored[0] === MARK_WIDE ? fromWide(stored.slice(1)) : fromB64(stored.slice(1));
  if (bytes === null) return null;
  const data = readBytes(bytes);
  if (data === null) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return null; }
}

/** Packs as small as possible and proves the round trip before returning. `wide` (default) uses 15 bits per character; `safe` uses base64. */
export function packText(text: string, options: { readonly wide?: boolean } = {}): string {
  const wide = options.wide !== false;
  const data = new TextEncoder().encode(text);
  const candidates: string[] = [];
  if (!startsMarked(text)) candidates.push(text);
  for (const mode of [MODE_CM1, MODE_RAW]) {
    const bytes = buildBytes(data, mode);
    candidates.push(wide ? MARK_WIDE + toWide(bytes) : MARK_SAFE + toB64(bytes));
  }
  let best: string | null = null;
  for (const c of candidates) {
    if (best !== null && c.length >= best.length) continue;
    if (unpackText(c) === text) best = c; // proof: only a candidate that comes back identical is allowed
  }
  return best ?? text;
}
