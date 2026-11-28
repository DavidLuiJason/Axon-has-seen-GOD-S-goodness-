// D0: the packer must give back EXACTLY what it was given, for every text, and refuse (null) when stored text is damaged.
import { packText, unpackText } from '../src/brain/mind/memory/packedText.ts';
let checks = 0;
const ok = (c: unknown, label: string): void => { checks++; if (!c) throw new Error('FAIL: ' + label); };
let seed = 12345; const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
const alphabet = ['a', 'b', ' ', 'é', '漢', '😀', '\n', '"', '{', '0', '~', '\u00A7', '\u0000'];
const samples: string[] = ['', 'a', 'hello world', '~starts with marker', '\u00A7starts with the other marker', '{"x":1}', 'é'.repeat(300), '😀 mixed 漢字 text', 'ab'.repeat(5000)];
samples.push('lone high \uD800 surrogate', 'lone low \uDC00 surrogate', 'ok \uD83D\uDE00 pair');
for (let i = 0; i < 300; i++) { let t = ''; const n = rnd(400); for (let j = 0; j < n; j++) t += alphabet[rnd(alphabet.length)]!; samples.push(t); }
let big = ''; for (let i = 0; i < 4000; i++) big += String.fromCharCode(rnd(65536) & 0xD7FF); samples.push(big);
for (const s of samples) {
  for (const wide of [true, false]) {
    const p = packText(s, { wide });
    ok(unpackText(p) === s, 'round trip exact (len ' + s.length + ', wide ' + wide + ')');
    ok(p.length <= s.length * 2 + 16, 'never much larger than the original');
  }
}
// unmarked older text is plain; marked text that is damaged is refused, never returned altered
ok(unpackText('[{"old":"plain save"}]') === '[{"old":"plain save"}]', 'older plain saves still load');
const text = JSON.stringify(Array.from({ length: 60 }, (_, i) => ({ id: 'c' + i, kind: 'LESSON', text: 'Task did not succeed: count words in item ' + i })));
const packed = packText(text);
ok(packed.length * 2 < text.length / 4, 'repeating records pack to under a quarter of their size in storage bytes');
let refused = 0; let altered = 0;
for (let i = 1; i < packed.length; i += 3) {
  const bad = packed.slice(0, i) + String.fromCharCode(packed.charCodeAt(i) ^ 1) + packed.slice(i + 1);
  const r = unpackText(bad); if (r === null) refused++; else if (r !== text) altered++;
}
ok(altered === 0, 'a damaged save is never returned as different text (checksum)');
ok(refused > 0, 'a damaged save is refused');
ok(unpackText(packed.slice(0, 10)) === null, 'a cut-off save is refused');
// FROZEN FORMAT: this exact packed string must keep unpacking for ever (the model constants must not change)
const GOLDEN_TEXT = 'Task did not succeed: count the words in "hello world" and make it upper case. Task did not succeed: count the words.';
const GOLDEN = '§ズ聹䡩㇈䉁Ꝃ噱佗嗏橦诚炃骙銳㹣廹ꭱꭳ亁㚁裉报号ㅃ掓䁴㭚瑀敒䆳諴䃓蛾䯞剈ꀀ';
ok(unpackText(GOLDEN) === GOLDEN_TEXT, 'golden packed string still unpacks');
ok(packText(GOLDEN_TEXT) === GOLDEN, 'golden packed string is still what the packer produces');
console.log('packedText: ' + checks + ' checks; 0 failed');
