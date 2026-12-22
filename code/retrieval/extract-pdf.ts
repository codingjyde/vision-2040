// T017: text-only PDF extraction. FlateDecode content streams are inflated
// and Tj/TJ string operators collected in a single pass over the stream, so
// interleaved Tj and TJ text keeps document order. Page numbers derive from
// /Type /Page objects (via /Contents references) when possible; the
// stream-order fallback is disclosed in warnings. Scanned/encrypted/empty
// PDFs are partial or unavailable, never silently faked.
import { inflateSync } from 'node:zlib';
import type { ExtractedBlock, ExtractionResult } from './extract-markdown.js';

function decodePdfString(s: string): string {
  return s.replace(/\\([nrtbf()\\])/g, (_, c: string) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[c] ?? c))
    .replace(/\\(\d{3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}
const pdfString = (raw: string): string => raw.slice(1, raw.indexOf(')'));
function textFromStream(raw: Buffer): string {
  let buf: Buffer = raw;
  try { buf = inflateSync(raw); } catch { /* uncompressed */ }
  const text = buf.toString('latin1');
  const out: string[] = [];
  // Single pass: Tj and TJ operators in stream order.
  const re = /\((?:\\.|[^\\()])*\)\s*Tj|\[((?:\s*\([^)]*\)|\s*-?\d+)+)\]\s*TJ/g;
  for (const m of text.matchAll(re)) {
    if (m[0].endsWith('Tj')) {
      const str = m[0].slice(0, m[0].indexOf(')') + 1);
      out.push(decodePdfString(pdfString(str)));
    } else {
      out.push((m[1]!.match(/\((?:\\.|[^\\()])*\)/g) ?? []).map((s) => decodePdfString(pdfString(s))).join(''));
    }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
export function extractPdf(buffer: Buffer): ExtractionResult {
  const warnings: string[] = [];
  if (buffer.includes(Buffer.from('/Encrypt'))) return { blocks: [], status: 'unavailable', warnings: ['encrypted PDF rejected'] };
  const latin = buffer.toString('latin1');
  // Page objects in document order: objNum -> page index (1-based), and
  // contents objNum -> page index via /Contents references.
  const pageByContents = new Map<number, number>();
  let pageIndex = 0;
  for (const m of latin.matchAll(/(\d+)\s+0\s+obj\s*<<[^>]*?\/Type\s*\/Page[^s][\s\S]*?>>/g)) {
    pageIndex++;
    const contents = m[0].match(/\/Contents\s+(\d+)\s+0\s+R/);
    if (contents) pageByContents.set(Number(contents[1]), pageIndex);
  }
  const pageCount = pageIndex || ((latin.match(/\/Type\s*\/Page[^s]/g) ?? []).length || 1);
  if (!pageByContents.size) warnings.push('page numbers derived from stream order; page object mapping unavailable');
  const blocks: ExtractedBlock[] = [];
  let streamIndex = 0;
  for (const m of latin.matchAll(/(\d+)\s+0\s+obj\s*<<[\s\S]*?>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    streamIndex++;
    const txt = textFromStream(Buffer.from(m[2]!, 'latin1'));
    if (!txt) continue;
    const page = pageByContents.get(Number(m[1])) ?? Math.min(streamIndex, pageCount);
    blocks.push({ text: txt, locator: `p. ${page}`, heading: null, kind: 'paragraph' });
  }
  if (blocks.length === 0) return { blocks: [], status: 'unavailable', warnings: ['no extractable text; scanned PDF requires a separately prepared text source'] };
  if (blocks.length < pageCount) warnings.push(`text found on ${blocks.length} of ${pageCount} pages; missing pages flagged partial`);
  return { blocks, status: warnings.length ? 'partial' : 'ok', warnings };
}
