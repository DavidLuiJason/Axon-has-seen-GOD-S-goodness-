// Restore points, line comparison and the pure helpers behind them.
export const MAX_POINTS = 20;

/** Line comparison (longest common subsequence). Returns [{type:' '|'+'|'-', text}] or null when too large to compare. */
export function diffLines(before, after, limit = 4_000_000) {
  const a = before === '' ? [] : before.split('\n'); const b = after === '' ? [] : after.split('\n');
  let start = 0; while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length; let endB = b.length; while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const x = a.slice(start, endA); const y = b.slice(start, endB);
  if (x.length * y.length > limit) return null;
  const table = Array.from({length: x.length + 1}, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const out = a.slice(0, start).map((text) => ({type: ' ', text}));
  let i = 0; let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { out.push({type: ' ', text: x[i]}); i++; j++; }
    else if (i < x.length && (j >= y.length || table[i + 1][j] >= table[i][j + 1])) out.push({type: '-', text: x[i++]});
    else out.push({type: '+', text: y[j++]});
  }
  return out.concat(a.slice(endA).map((text) => ({type: ' ', text})));
}

const sameBytes = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
/** What differs between two file lists. */
export function compareFiles(before, after) {
  const old = new Map(before.map((f) => [f.path, f])); const now = new Map(after.map((f) => [f.path, f]));
  const out = [];
  for (const path of [...new Set([...old.keys(), ...now.keys()])].sort()) {
    const a = old.get(path); const b = now.get(path);
    if (!a) out.push({path, kind: 'added', before: '', after: b.content, binary: Boolean(b.bytes)});
    else if (!b) out.push({path, kind: 'removed', before: a.content, after: '', binary: Boolean(a.bytes)});
    else if (a.bytes || b.bytes) { if (!(a.bytes && b.bytes && sameBytes(a.bytes, b.bytes))) out.push({path, kind: 'changed', before: '', after: '', binary: true}); }
    else if (a.content !== b.content) out.push({path, kind: 'changed', before: a.content, after: b.content, binary: false});
  }
  return out;
}

/** Draws changes with only the changed lines and two lines around them. */
export function renderChanges(target, changes) {
  target.replaceChildren();
  if (!changes.length) { target.textContent = 'No differences.'; return; }
  for (const change of changes) {
    const title = document.createElement('strong'); title.textContent = `${change.path} (${change.kind})`; target.append(title);
    const pre = document.createElement('pre'); target.append(pre);
    if (change.binary) { pre.textContent = 'Not a text file.'; continue; }
    const lines = diffLines(change.before, change.after);
    if (!lines) { pre.textContent = 'Too large to compare line by line.'; continue; }
    const keep = new Set();
    lines.forEach((line, i) => { if (line.type !== ' ') for (let n = i - 2; n <= i + 2; n++) keep.add(n); });
    let last = -1;
    for (let i = 0; i < lines.length && pre.childElementCount < 600; i++) {
      if (!keep.has(i)) continue;
      if (i !== last + 1) { const gap = document.createElement('div'); gap.textContent = '…'; pre.append(gap); }
      const row = document.createElement('div'); row.textContent = `${lines[i].type} ${lines[i].text}`;
      row.className = lines[i].type === '+' ? 'line-added' : lines[i].type === '-' ? 'line-removed' : '';
      pre.append(row); last = i;
    }
  }
}
