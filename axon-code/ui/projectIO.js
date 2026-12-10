// Reading files and zips into the project store without changing a byte.
import {SafeZipExtractor, MemoryTransactionalExtractionSink} from '../dist/security/zipExtractor.js';
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export const MAX_PROJECT_BYTES = 64 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;

/** Text only when it decodes exactly and fits the editor; everything else is kept as raw bytes. */
export function classify(bytes) {
  if (bytes.byteLength <= MAX_TEXT_BYTES && !bytes.includes(0)) {
    try { return {content: new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes)}; } catch {}
  }
  return {content: '', bytes};
}
export const fileBytes = (file) => file.bytes ?? new TextEncoder().encode(file.content);

export async function unzip(buffer) {
  const sink = new MemoryTransactionalExtractionSink(MAX_PROJECT_BYTES);
  const extractor = new SafeZipExtractor({maxArchiveBytes: MAX_PROJECT_BYTES, maxEntryBytes: MAX_FILE_BYTES, maxTotalUncompressedBytes: MAX_PROJECT_BYTES, maxEntries: 5000});
  await extractor.extract(new Uint8Array(buffer), sink, `import-${Date.now()}`);
  return [...sink.committed].map(([path, bytes]) => ({path, bytes}));
}
const MIME = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml'};
export function imageDataUrl(file) {
  const type = MIME[file.path.split('.').pop().toLowerCase()];
  if (!type) return null;
  const bytes = fileBytes(file); let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return `data:${type};base64,${btoa(binary)}`;
}
export function searchFiles(files, term, limit = 200) {
  const needle = term.toLowerCase(); const hits = [];
  if (!needle) return hits;
  for (const file of files) {
    if (file.bytes) continue;
    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length && hits.length < limit; i++) {
      if (lines[i].toLowerCase().includes(needle)) hits.push({path: file.path, line: i + 1, text: lines[i].trim().slice(0, 120)});
    }
  }
  return hits;
}
