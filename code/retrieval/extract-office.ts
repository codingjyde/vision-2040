// T018: bounded OOXML extraction via JSZip. Visible content only: deleted
// Word text, comments, headers/footers, hidden slides/sheets and speaker
// notes are excluded. XLSX uses saved cached formula values only.
import JSZip from 'jszip';
import type { ExtractedBlock, ExtractionResult } from './extract-markdown.js';
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024;
export const MAX_EXPANDED_BYTES = 100 * 1024 * 1024;
export const MAX_ENTRIES = 5000;
const stripTags = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const texts = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => stripTags(m[1]!)).filter(Boolean);
const decodeXml = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

async function unzip(buffer: Buffer): Promise<JSZip> {
  if (buffer.length > MAX_SOURCE_BYTES) throw new Error('source exceeds 50 MiB cap');
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.keys(zip.files);
  if (entries.length > MAX_ENTRIES) throw new Error('archive exceeds 5000 entry cap');
  let expanded = 0;
  for (const e of entries) expanded += (zip.files[e] as unknown as { _originalSize?: number })._originalSize ?? 0;
  if (expanded > MAX_EXPANDED_BYTES) throw new Error('archive expansion exceeds 100 MiB cap');
  return zip;
}
async function readEntry(zip: JSZip, path: string): Promise<string | null> {
  const f = zip.file(path); return f ? decodeXml(await f.async('string')) : null;
}
export async function extractDocx(buffer: Buffer): Promise<ExtractionResult> {
  try {
    const zip = await unzip(buffer);
    const xml = await readEntry(zip, 'word/document.xml');
    if (!xml) return { blocks: [], status: 'unavailable', warnings: ['missing word/document.xml'] };
    const warnings: string[] = [];
    if (/<w:ins\b/.test(xml)) warnings.push('unresolved tracked insertions flagged for review');
    const blocks: ExtractedBlock[] = [];
    // Remove deleted text, comments, and hidden (w:vanish) runs before extracting.
    const cleaned = xml
      .replace(/<w:del\b[\s\S]*?<\/w:del>/g, '')
      .replace(/<w:comment[^>]*\/>/g, '')
      .replace(/<w:r\b[^>]*>(?:(?!<\/w:r>).)*?<w:vanish\b[\s\S]*?<\/w:r>/g, '')
      .replace(/<w:vanish\b[^>]*\/>/g, '');
    // Single pass over the body in document order: paragraphs and tables
    // interleaved as they appear. Paragraphs inside tables are consumed
    // with their table, not emitted separately.
    let paraIndex = 0; let pos = 0;
    while (pos < cleaned.length) {
      const pAt = cleaned.indexOf('<w:p', pos);
      const tAt = cleaned.indexOf('<w:tbl', pos);
      if (pAt < 0 && tAt < 0) break;
      if (tAt >= 0 && (pAt < 0 || tAt < pAt)) {
        const end = cleaned.indexOf('</w:tbl>', tAt);
        if (end < 0) break;
        const tbl = cleaned.slice(tAt, end);
        let r = 0;
        for (const row of tbl.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
          r++; const cells = [...row[1]!.matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((c) => texts(c[1]!, 'w:t').join(' ')).filter(Boolean);
          if (cells.length) blocks.push({ text: cells.join(': '), locator: `Table row ${r}`, heading: null, kind: 'table_row' });
        }
        pos = end + '</w:tbl>'.length;
        continue;
      }
      const end = cleaned.indexOf('</w:p>', pAt);
      if (end < 0) break;
      const inner = cleaned.slice(pAt, end);
      paraIndex++;
      const style = inner.match(/<w:pStyle w:val="([^"]+)"/)?.[1];
      const text = texts(inner, 'w:t').join(' ').trim();
      if (text) {
        if (/^Heading/.test(style ?? '')) blocks.push({ text, locator: `${text} (paragraph ${paraIndex})`, heading: text, kind: 'heading' });
        else blocks.push({ text, locator: `Paragraph ${paraIndex}`, heading: null, kind: 'paragraph' });
      }
      pos = end + '</w:p>'.length;
    }
    return { blocks, status: blocks.length ? (warnings.length ? 'partial' : 'ok') : 'partial', warnings };
  } catch (e) { return { blocks: [], status: 'unavailable', warnings: [(e as Error).message] }; }
}
export async function extractPptx(buffer: Buffer): Promise<ExtractionResult> {
  try {
    const zip = await unzip(buffer);
    const pres = await readEntry(zip, 'ppt/presentation.xml');
    const rels = await readEntry(zip, 'ppt/_rels/presentation.xml.rels');
    const targetById = new Map<string, string>();
    if (rels) for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = m[0].match(/Id="([^"]+)"/)?.[1]; const target = m[0].match(/Target="([^"]+)"/)?.[1];
      if (id && target) targetById.set(id, target);
    }
    // Hidden slides come from sldIdLst entries resolved through the rels
    // targets (not filename numbers); order follows sldIdLst.
    const ordered: { file: string; hidden: boolean }[] = [];
    if (pres && targetById.size) {
      const lst = pres.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/)?.[1];
      if (lst) for (const m of lst.matchAll(/<p:sldId\b[^>]*>/g)) {
        const rid = m[0].match(/r:id="([^"]+)"/)?.[1] ?? m[0].match(/r:embed="([^"]+)"/)?.[1];
        const target = rid ? targetById.get(rid) : undefined;
        if (!target) continue;
        const file = 'ppt/' + target.replace(/^\//, '').replace(/^ppt\//, '');
        ordered.push({ file, hidden: /show="0"/.test(m[0]) });
      }
    }
    const blocks: ExtractedBlock[] = [];
    const sortedFiles = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/slide(\d+)/)![1]) - Number(b.match(/slide(\d+)/)![1]));
    let candidates = ordered;
    if (!candidates.length && pres) {
      // No rels: fall back to sldIdLst position mapped onto sorted slide files.
      const lst = pres.match(/<p:sldIdLst>([\s\S]*?)<\/p:sldIdLst>/)?.[1];
      if (lst) candidates = [...lst.matchAll(/<p:sldId\b[^>]*>/g)].map((m, i) => ({ file: sortedFiles[i]!, hidden: /show="0"/.test(m[0]) })).filter((c) => !!c.file);
    }
    if (!candidates.length) candidates = sortedFiles.map((f) => ({ file: f, hidden: false }));
    for (const { file, hidden } of candidates) {
      if (hidden) continue;
      const xml = await readEntry(zip, file); if (!xml) continue;
      if (/<p:sld[^>]*show="0"/.test(xml)) continue;
      const n = Number(file.match(/slide(\d+)/)?.[1] ?? 0);
      const paras = [...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((m) => texts(m[1]!, 'a:t').join(' ').trim()).filter(Boolean);
      const title = paras[0] ?? `Slide ${n}`;
      paras.forEach((text, i) => blocks.push({ text, locator: `Slide ${n} (${title})`, heading: title, kind: i === 0 ? 'heading' : 'paragraph' }));
    }
    return { blocks, status: blocks.length ? 'ok' : 'partial', warnings: [] };
  } catch (e) { return { blocks: [], status: 'unavailable', warnings: [(e as Error).message] }; }
}
const DATE_BUILTINS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 57]);
function formatNumeric(raw: string, numFmtId: number | undefined, customFmt: string | undefined): string {
  const n = Number(raw);
  if (Number.isNaN(n)) return raw;
  const fmt = customFmt ?? '';
  if (numFmtId === 9 || numFmtId === 10 || fmt.includes('%')) return `${(n * 100).toFixed(numFmtId === 10 || /0\.00/.test(fmt) ? 2 : 0)}%`;
  if ((numFmtId !== undefined && DATE_BUILTINS.has(numFmtId)) || /yyyy|mm-dd|dd\/mm|d\/m|h:mm/i.test(fmt)) {
    const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return raw;
}
export async function extractXlsx(buffer: Buffer): Promise<ExtractionResult> {
  try {
    const zip = await unzip(buffer);
    const wb = await readEntry(zip, 'xl/workbook.xml');
    const sharedXml = await readEntry(zip, 'xl/sharedStrings.xml');
    const shared = sharedXml ? texts(sharedXml, 't') : [];
    if (!wb) return { blocks: [], status: 'unavailable', warnings: ['missing xl/workbook.xml'] };
    const warnings: string[] = [];
    const rels = await readEntry(zip, 'xl/_rels/workbook.xml.rels');
    const targetById = new Map<string, string>();
    if (rels) for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = m[0].match(/Id="([^"]+)"/)?.[1]; const target = m[0].match(/Target="([^"]+)"/)?.[1];
      if (id && target) targetById.set(id, target);
    }
    // Style index -> numFmtId (basic numFmt resolution).
    const stylesXml = await readEntry(zip, 'xl/styles.xml');
    const customFmts = new Map<number, string>();
    const cellXfs: number[] = [];
    if (stylesXml) {
      for (const m of stylesXml.matchAll(/<numFmt\b[^>]*>/g)) { const id = Number(m[0].match(/numFmtId="(\d+)"/)?.[1]); const f = m[0].match(/formatCode="([^"]*)"/)?.[1]; if (id && f) customFmts.set(id, f); }
      const xfs = stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1];
      if (xfs) for (const m of xfs.matchAll(/<xf\b[^>]*>/g)) cellXfs.push(Number(m[0].match(/numFmtId="(\d+)"/)?.[1] ?? 0));
    }
    const blocks: ExtractedBlock[] = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      if (/state="hidden"|state="veryHidden"/.test(m[0])) continue;
      const name = m[0].match(/name="([^"]+)"/)?.[1] ?? 'Sheet';
      const rid = m[0].match(/r:id="([^"]+)"/)?.[1];
      // Sheets resolve via rels only; no filename/name fallback.
      const target = rid ? targetById.get(rid) : undefined;
      if (!target) { warnings.push(`sheet ${name}: no rels target for ${rid ?? 'unknown id'}; skipped`); continue; }
      const relPath = target.replace(/^\//, '').replace(/^xl\//, '');
      const sheet = await readEntry(zip, `xl/${relPath.startsWith('worksheets/') ? relPath : `worksheets/${relPath}`}`);
      if (!sheet) { warnings.push(`sheet ${name}: worksheet not found`); continue; }
      let header: string[] = [];
      for (const row of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells: { ref: string; text: string }[] = [];
        for (const c of row[1]!.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g)) {
          const attrs = c[1] ?? c[3] ?? ''; const body = c[2] ?? '';
          const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1] ?? '?';
          const t = attrs.match(/t="([^"]+)"/)?.[1];
          const f = body.match(/<f[^>]*>[\s\S]*?<\/f>/) ? 'formula' : null;
          const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
          let value: string | null = null;
          if (t === 'inlineStr') value = texts(body, 't').join(' ') || null;
          else if (t === 's' && v !== undefined) value = shared[Number(v)] ?? null;
          else if (t === 'str' && v !== undefined) value = v;
          else if (v !== undefined) {
            const sIdx = Number(attrs.match(/s="(\d+)"/)?.[1] ?? 0);
            const numFmtId = cellXfs[sIdx];
            value = formatNumeric(v, numFmtId, numFmtId !== undefined ? customFmts.get(numFmtId) : undefined);
          }
          if (f && value === null) { warnings.push(`${name}!${ref}: formula cell without cached value flagged`); continue; }
          if (value !== null && value !== '') cells.push({ ref, text: value });
        }
        if (!cells.length) continue;
        if (!header.length && cells.length > 1) header = cells.map((c) => c.text);
        blocks.push({ text: (header.length ? header.join(': ') + ' = ' : '') + cells.map((c) => `${c.ref}=${c.text}`).join(' '), locator: `${name}!${cells.map((c) => c.ref).join(':')}`, heading: name, kind: 'table_row' });
      }
    }
    return { blocks, status: blocks.length ? (warnings.length ? 'partial' : 'ok') : 'partial', warnings };
  } catch (e) { return { blocks: [], status: 'unavailable', warnings: [(e as Error).message] }; }
}
export async function extractOffice(buffer: Buffer, ext: string): Promise<ExtractionResult> {
  switch (ext.toLowerCase()) {
    case '.docx': return extractDocx(buffer);
    case '.pptx': return extractPptx(buffer);
    case '.xlsx': return extractXlsx(buffer);
    default: return { blocks: [], status: 'unavailable', warnings: [`unsupported Office format ${ext}`] };
  }
}
