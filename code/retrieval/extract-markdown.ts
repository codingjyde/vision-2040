// T017: Markdown extraction. Frontmatter handled separately; fenced code,
// raw HTML and navigation lines are skipped. Locators: heading + line range.
import { parseFrontmatter, type FrontmatterRecord } from '../repository-service/document-metadata.js';

export interface ExtractedBlock { text: string; locator: string; heading: string | null; kind: 'heading' | 'paragraph' | 'list' | 'table_row' }
export type ExtractionStatus = 'ok' | 'partial' | 'unavailable';
export interface ExtractionResult { blocks: ExtractedBlock[]; status: ExtractionStatus; warnings: string[]; record?: FrontmatterRecord }

export function extractMarkdown(text: string): ExtractionResult {
  const warnings: string[] = [];
  let body = text; let record: FrontmatterRecord | undefined;
  try { const parsed = parseFrontmatter(text); record = parsed.record; body = parsed.body; } catch { warnings.push('no valid frontmatter; body indexed without record'); }
  const lines = body.split(/\r?\n/);
  const blocks: ExtractedBlock[] = [];
  let heading: string | null = null; let inFence = false; let para: string[] = []; let paraStart = 0;
  const flush = () => { if (para.length) { blocks.push({ text: para.join(' '), locator: `${heading ?? 'Document'} (lines ${paraStart}-${paraStart + para.length - 1})`, heading, kind: 'paragraph' }); para = []; } };
  lines.forEach((line, i) => {
    if (line.trim().startsWith('```')) { inFence = !inFence; return; }
    if (inFence) return;
    if (/^\s*<[^>]+>/.test(line)) return; // raw HTML
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) { flush(); heading = h[2]!.trim(); blocks.push({ text: heading, locator: `${heading} (line ${i + 1})`, heading, kind: 'heading' }); return; }
    if (/^\s*[-*+]\s+/.test(line)) { flush(); blocks.push({ text: line.trim().replace(/^\s*[-*+]\s+/, ''), locator: `${heading ?? 'Document'} (line ${i + 1})`, heading, kind: 'list' }); return; }
    if (line.includes('|') && line.trim().startsWith('|')) {
      flush();
      if (/^\|[\s:|-]+\|$/.test(line.trim())) return; // separator
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).filter(Boolean);
      blocks.push({ text: cells.join(': '), locator: `${heading ?? 'Document'} (line ${i + 1})`, heading, kind: 'table_row' }); return;
    }
    if (line.trim() === '') { flush(); return; }
    if (!para.length) paraStart = i + 1;
    para.push(line.trim());
  });
  flush();
  return { blocks, status: blocks.length ? 'ok' : 'partial', warnings, ...(record ? { record } : {}) };
}
