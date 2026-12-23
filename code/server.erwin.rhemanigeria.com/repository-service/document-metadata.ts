// T016: frontmatter + binary catalogue parsing and index eligibility.
// Parity reference: scripts/check_corpus_metadata.py. Dependency-free
// minimal YAML subset parser (scalars, null, quoted strings, block and
// inline lists, nested mappings by indentation). Duplicate keys rejected.
import { readFile } from 'node:fs/promises';

export const STATUSES = ['Proposed', 'Draft', 'Review', 'Approved', 'Released', 'Superseded', 'Archived'] as const;
export const KINDS = ['document', 'scaffold', 'navigation', 'template', 'historical', 'duplicate'] as const;
export const APPROVALS = ['approved', 'draft_approved', 'unapproved'] as const;
export const RETRIEVAL_MODES = ['default', 'reference', 'excluded'] as const;
export const REQUIRED_FIELDS = ['id', 'title', 'purpose', 'kind', 'owner', 'status', 'version', 'classification', 'workstream', 'related_documents', 'approval_status', 'review_cycle', 'provenance', 'last_updated', 'retrieval'];
export const OPTIONAL_FIELDS = ['canonical', 'superseded_by', 'period', 'official_workstream_name'];

export type FrontmatterRecord = Record<string, unknown>;

function scalar(raw: string): unknown {
  const v = raw.trim();
  if (v === 'null' || v === '~') return null;
  if (v === 'true') return true; if (v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}
function inlineList(raw: string): unknown[] {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(',').map((p) => scalar(p));
}
// Generic indentation-based parser for the subset above.
export function parseYamlSubset(text: string): unknown {
  const lines: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    lines.push(rawLine);
  }
  if (lines.length === 0) return null;
  let pos = 0;
  const indentOf = (l: string) => l.length - l.trimStart().length;
  function parseBlock(minIndent: number): unknown {
    const first = lines[pos]!;
    if (indentOf(first) < minIndent) return null;
    if (first.trim().startsWith('- ')) {
      const arr: unknown[] = [];
      while (pos < lines.length && indentOf(lines[pos]!) === indentOf(first) && lines[pos]!.trim().startsWith('- ')) {
        const item = lines[pos]!.trim().slice(2).trim(); pos++;
        if (item.includes(': ') || item.endsWith(':')) {
          // list item that is a mapping: treat remainder as first key at virtual indent
          lines.splice(pos, 0, ' '.repeat(indentOf(first) + 2) + item);
          arr.push(parseBlock(indentOf(first) + 2));
        } else if (item.startsWith('[')) arr.push(inlineList(item));
        else arr.push(scalar(item));
      }
      return arr;
    }
    const obj: Record<string, unknown> = {};
    while (pos < lines.length && indentOf(lines[pos]!) >= minIndent && !lines[pos]!.trim().startsWith('- ')) {
      const line = lines[pos]!; const ind = indentOf(line); const trimmed = line.trim();
      const ci = trimmed.indexOf(':');
      if (ci < 0) throw new Error(`Invalid YAML line: ${trimmed}`);
      const key = trimmed.slice(0, ci).trim();
      if (key in obj) throw new Error(`Duplicate YAML key: ${key}`);
      const rest = trimmed.slice(ci + 1).trim(); pos++;
      if (rest === '') {
        obj[key] = pos < lines.length && indentOf(lines[pos]!) > ind ? parseBlock(ind + 1) : null;
      } else if (rest.startsWith('[')) obj[key] = inlineList(rest);
      else obj[key] = scalar(rest);
    }
    return obj;
  }
  const result = parseBlock(indentOf(lines[0]!));
  if (pos < lines.length) throw new Error('Trailing unparsed YAML');
  return result;
}

export function parseFrontmatter(text: string): { record: FrontmatterRecord; body: string } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!lines[0] || lines[0].trim() !== '---') throw new Error('expected a YAML frontmatter block at the start of the file');
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error('missing closing frontmatter delimiter');
  const parsed = parseYamlSubset(lines.slice(1, end).join('\n'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('frontmatter must be a mapping');
  return { record: parsed as FrontmatterRecord, body: lines.slice(end + 1).join('\n') };
}

export async function loadFrontmatter(path: string): Promise<{ record: FrontmatterRecord; body: string }> {
  return parseFrontmatter(await readFile(path, 'utf8'));
}

export async function parseBinaryCatalogue(path: string): Promise<Map<string, FrontmatterRecord>> {
  const parsed = parseYamlSubset(await readFile(path, 'utf8'));
  const out = new Map<string, FrontmatterRecord>();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('catalogue must be a mapping');
  const files = (parsed as Record<string, unknown>).files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw new Error('catalogue expected a files mapping');
  for (const [name, rec] of Object.entries(files as Record<string, unknown>)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) throw new Error(`${name}: metadata must be a mapping`);
    out.set(name, rec as FrontmatterRecord);
  }
  return out;
}

const nonempty = (v: unknown): boolean => typeof v === 'string' && v.trim() === v && v.length > 0;
const isDateStr = (v: unknown): boolean => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;

export interface ValidationOptions { accessClasses: string[]; existingFiles?: Set<string>; allRecords?: Map<string, FrontmatterRecord>; path?: string }

export function validateRecord(record: FrontmatterRecord, opts: ValidationOptions): string[] {
  const errors: string[] = [];
  const keys = new Set(Object.keys(record));
  for (const k of [...REQUIRED_FIELDS].sort()) if (!keys.has(k)) errors.push(`missing field ${k}`);
  for (const k of [...keys].sort()) if (!REQUIRED_FIELDS.includes(k) && !OPTIONAL_FIELDS.includes(k)) errors.push(`unknown field ${k}`);
  for (const f of ['id', 'title', 'purpose', 'provenance']) if (!nonempty(record[f])) errors.push(`${f} must be a non-empty string`);
  if (typeof record.id === 'string' && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(record.id)) errors.push('id must contain letters, numbers, dots, underscores or hyphens');
  for (const f of ['owner', 'version', 'classification', 'review_cycle']) if (record[f] !== undefined && record[f] !== null && !nonempty(record[f])) errors.push(`${f} must be a non-empty string or null`);
  for (const f of ['period', 'official_workstream_name']) if (f in record && !nonempty(record[f])) errors.push(`${f} must be a non-empty string`);
  const choices: Record<string, readonly string[]> = { kind: KINDS, status: [...STATUSES, 'null'], approval_status: [...APPROVALS, 'null'], retrieval: RETRIEVAL_MODES };
  for (const [f, allowed] of Object.entries(choices)) {
    const v = record[f];
    if (!(v === null || (typeof v === 'string' && allowed.includes(v)))) errors.push(`${f} must be one of ${allowed.map((a) => (a === 'null' ? 'null' : a)).join(', ')}`);
  }
  const ws = record.workstream;
  if (ws !== null && ws !== undefined && (typeof ws !== 'string' || !/^WS0[1-9]$/.test(ws))) errors.push('workstream must be WS01 through WS09 or null');
  if (record.last_updated !== null && record.last_updated !== undefined && !isDateStr(record.last_updated)) errors.push('last_updated must be a quoted YYYY-MM-DD date or null');
  const rel = record.related_documents;
  if (!Array.isArray(rel) || rel.some((p) => typeof p !== 'string')) errors.push('related_documents must be a list of repository-relative file paths');
  else {
    if (new Set(rel).size !== rel.length) errors.push('related_documents contains duplicate paths');
    if (opts.existingFiles) for (const p of rel) if (!opts.existingFiles.has(p)) errors.push(`related document does not exist in the repository: ${p}`);
  }
  const { kind, status, approval_status: approval, retrieval: mode } = record as { kind?: string; status?: string | null; approval_status?: string | null; retrieval?: string };
  if ((kind && KINDS.slice(1).includes(kind as never)) || status === 'Superseded' || status === 'Archived') {
    if (mode !== 'excluded') errors.push('scaffolds, navigation, templates, historical material and copies must be excluded');
  }
  if ((status === 'Approved' || status === 'Released') && approval !== 'approved') errors.push('Approved and Released documents require approved approval_status');
  if (approval === 'approved' && status !== 'Approved' && status !== 'Released' && status !== 'Superseded' && status !== 'Archived') errors.push('approved approval_status requires a recorded approval or historical status');
  if (approval === 'draft_approved' && !['Draft', 'Review', 'Superseded', 'Archived'].includes(status ?? '')) errors.push('draft_approved requires a draft, review or historical status');
  if (mode === 'default' && (status !== 'Approved' && status !== 'Released' || !nonempty(record.version))) errors.push('default guidance requires Approved or Released status and a known version');
  if (mode === 'reference' && !STATUSES.slice(0, 5).includes(status as never)) errors.push('reference retrieval requires a known, current document status');
  if (kind === 'duplicate' && !('canonical' in record)) errors.push('duplicates must name their canonical record');
  if ('canonical' in record && kind !== 'duplicate') errors.push('canonical is reserved for duplicate records');
  if ('superseded_by' in record && status !== 'Superseded') errors.push('superseded_by requires Superseded status');
  if (typeof record.classification === 'string' && !opts.accessClasses.includes(record.classification)) errors.push(`unknown Access Class ${JSON.stringify(record.classification)}`);
  if (opts.allRecords && opts.path) {
    for (const f of ['canonical', 'superseded_by'] as const) {
      if (!(f in record)) continue;
      const target = record[f];
      if (typeof target !== 'string' || target === opts.path || !opts.allRecords.has(target)) errors.push(`${f} must name another managed corpus record`);
      else if (opts.allRecords.get(target)?.kind === 'duplicate') errors.push(`${f} must point directly to the canonical record`);
    }
  }
  return errors;
}

// Eligibility for the first-release index (retrieval-design.md): excluded,
// duplicate, superseded, archived, scaffold/navigation/template/historical,
// unclassified and version-less reference records stay out.
export function isIndexEligible(record: FrontmatterRecord): boolean {
  if (record.retrieval !== 'default' && record.retrieval !== 'reference') return false;
  if (record.kind !== 'document') return false;
  if (!['Approved', 'Released', 'Draft', 'Review', 'Proposed'].includes(String(record.status))) return false;
  if (record.retrieval === 'default' && record.status !== 'Approved' && record.status !== 'Released') return false;
  if (!nonempty(record.version)) return false;
  if (!nonempty(record.classification)) return false;
  if (!nonempty(record.id) || !nonempty(record.title)) return false;
  return true;
}
