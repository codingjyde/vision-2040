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

function readBalancedParen(text: string, openIdx: number): { value: string; nextIdx: number } | null {
  let i = openIdx + 1;
  let depth = 1;
  let out = '';
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '\\' && i + 1 < text.length) {
      out += ch + text[i + 1]!;
      i += 2;
      continue;
    }
    if (ch === '(') {
      depth++;
      out += ch;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) return { value: out, nextIdx: i + 1 };
      out += ch;
    } else {
      out += ch;
    }
    i++;
  }
  return null;
}

function textFromStream(raw: Buffer): string {
  let buf: Buffer = raw;
  try { buf = inflateSync(raw); } catch { /* uncompressed */ }
  const text = buf.toString('latin1');
  const out: string[] = [];
  // Linear single pass over Tj strings and TJ arrays (no backtracking regexes).
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '(') {
      const parsed = readBalancedParen(text, i);
      if (!parsed) break;
      let j = parsed.nextIdx;
      while (j < text.length && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r' || text[j] === '\n')) j++;
      if (text[j] === 'T' && text[j + 1] === 'j') {
        out.push(decodePdfString(parsed.value));
        i = j + 2;
        continue;
      }
      i = parsed.nextIdx;
      continue;
    }
    if (ch === '[') {
      let j = i + 1;
      const parts: string[] = [];
      let valid = true;
      while (j < text.length) {
        while (j < text.length && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r' || text[j] === '\n')) j++;
        if (j >= text.length) { valid = false; break; }
        const c = text[j]!;
        if (c === ']') { j++; break; }
        if (c === '(') {
          const parsed = readBalancedParen(text, j);
          if (!parsed) { valid = false; break; }
          parts.push(decodePdfString(parsed.value));
          j = parsed.nextIdx;
          continue;
        }
        if (c === '-' || (c >= '0' && c <= '9')) {
          j++;
          while (j < text.length && ((text[j]! >= '0' && text[j]! <= '9') || text[j] === '.')) j++;
          continue;
        }
        valid = false;
        break;
      }
      if (valid && parts.length > 0) {
        let k = j;
        while (k < text.length && (text[k] === ' ' || text[k] === '\t' || text[k] === '\r' || text[k] === '\n')) k++;
        if (text[k] === 'T' && text[k + 1] === 'J') {
          out.push(parts.join(''));
          i = k + 2;
          continue;
        }
      }
    }
    i++;
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

function parseLeadingObjNumber(latin: string, dictStart: number): number | null {
  const windowStart = Math.max(0, dictStart - 64);
  const before = latin.slice(windowStart, dictStart);
  const m = before.match(/(\d+)\s+0\s+obj\s*$/);
  return m ? Number(m[1]) : null;
}

export function extractPdf(buffer: Buffer): ExtractionResult {
  const warnings: string[] = [];
  if (buffer.includes(Buffer.from('/Encrypt'))) return { blocks: [], status: 'unavailable', warnings: ['encrypted PDF rejected'] };
  const latin = buffer.toString('latin1');
  // Linear scan over indirect objects to avoid quadratic regex backtracking on large PDFs.
  const pageByContents = new Map<number, number>();
  const blocks: ExtractedBlock[] = [];
  let pageIndex = 0;
  let streamIndex = 0;
  let pos = 0;

  while (pos < latin.length) {
    const objIdx = latin.indexOf(' 0 obj', pos);
    if (objIdx === -1) break;
    // Extract object number immediately preceding ' 0 obj'.
    let numStart = objIdx;
    while (numStart > 0 && latin[numStart - 1]! >= '0' && latin[numStart - 1]! <= '9') numStart--;
    const objNum = numStart < objIdx ? Number(latin.slice(numStart, objIdx)) : null;

    const headerStart = objIdx + 6;
    const endObjIdx = latin.indexOf('endobj', headerStart);
    const limitIdx = endObjIdx === -1 ? latin.length : endObjIdx;

    // Look for dictionary close and optional stream inside this object only.
    const dictStart = latin.indexOf('<<', headerStart);
    const streamIdx = latin.indexOf('stream', headerStart);
    if (dictStart !== -1 && dictStart < limitIdx && (streamIdx === -1 || dictStart < streamIdx)) {
      const dictEnd = streamIdx !== -1 && streamIdx < limitIdx
        ? latin.lastIndexOf('>>', streamIdx)
        : latin.indexOf('>>', dictStart + 2);
      if (dictEnd !== -1 && dictEnd < limitIdx) {
        const dict = latin.slice(dictStart, dictEnd + 2);
        if (/\/Type\s*\/Page(?![A-Za-z])/.test(dict)) {
          pageIndex++;
          const contents = dict.match(/\/Contents\s+(\d+)\s+0\s+R/);
          if (contents) pageByContents.set(Number(contents[1]), pageIndex);
        }
      }
    }

    if (streamIdx !== -1 && streamIdx < limitIdx) {
      let dataStart = streamIdx + 6;
      if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
      else if (latin[dataStart] === '\n') dataStart += 1;
      else {
        pos = headerStart;
        continue;
      }
      const endStreamIdx = latin.indexOf('endstream', dataStart);
      if (endStreamIdx !== -1 && endStreamIdx <= limitIdx) {
        let dataEnd = endStreamIdx;
        if (dataEnd >= 2 && latin[dataEnd - 2] === '\r' && latin[dataEnd - 1] === '\n') dataEnd -= 2;
        else if (dataEnd >= 1 && latin[dataEnd - 1] === '\n') dataEnd -= 1;
        streamIndex++;
        const resolvedObj = objNum ?? parseLeadingObjNumber(latin, dictStart === -1 ? streamIdx : dictStart);
        const txt = textFromStream(Buffer.from(latin.slice(dataStart, dataEnd), 'latin1'));
        if (txt) {
          const page = (resolvedObj !== null ? pageByContents.get(resolvedObj) : undefined) ?? streamIndex;
          blocks.push({ text: txt, locator: `p. ${page}`, heading: null, kind: 'paragraph' });
        }
      }
    }

    pos = endObjIdx === -1 ? latin.length : endObjIdx + 6;
  }

  const pageCount = pageIndex || 1;
  for (const b of blocks) {
    const m = b.locator?.match(/^p\. (\d+)$/);
    if (m && Number(m[1]) > pageCount) b.locator = `p. ${pageCount}`;
  }
  if (!pageByContents.size) warnings.push('page numbers derived from stream order; page object mapping unavailable');
  if (blocks.length === 0) return { blocks: [], status: 'unavailable', warnings: ['no extractable text; scanned PDF requires a separately prepared text source'] };
  if (blocks.length < pageCount) warnings.push(`text found on ${blocks.length} of ${pageCount} pages; missing pages flagged partial`);
  return { blocks, status: warnings.length ? 'partial' : 'ok', warnings };
}
