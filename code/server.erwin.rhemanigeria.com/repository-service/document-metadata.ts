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
  const parts: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (quote) {
      cur += ch;
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
        cur += inner[++i]!;
      } else if (quote === "'" && ch === "'" && inner[i + 1] === "'") {
        cur += inner[++i]!;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ']') {
      depth = Math.max(0, depth - 1);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  parts.push(cur);
  return parts.map((p) => {
    const t = p.trim();
    return t.startsWith('[') && t.endsWith(']') ? inlineList(t) : scalar(t);
  });
}
const isSequenceLine = (trimmed: string): boolean => trimmed === '-' || trimmed.startsWith('- ');
const isQuotedScalar = (value: string): boolean =>
  (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
  || (value.startsWith("'") && value.endsWith("'") && value.length >= 2);
function hasUnquotedMappingColon(value: string): boolean {
  let quote: '"' | "'" | null = null;
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]!;
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < value.length) { i++; continue; }
      if (quote === "'" && ch === "'" && value[i + 1] === "'") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ':' && depth === 0) {
      const next = value[i + 1];
      if (next === undefined || next === ' ' || next === '\t') return true;
    }
  }
  return false;
}
const BLOCK_SCALAR_RE = /^([>|])([+-]?)(?:\s+#.*)?$/;

function foldParagraphs(contentLines: string[]): string {
  let out = '';
  let pendingBlanks = 0;
  let seenContent = false;
  let prevMoreIndented = false;
  for (const line of contentLines) {
    if (line === '') {
      pendingBlanks++;
      continue;
    }
    const moreIndented = line.startsWith(' ') || line.startsWith('\t');
    if (!seenContent) {
      if (pendingBlanks > 0) out += '\n'.repeat(pendingBlanks);
      out += line;
      seenContent = true;
    } else if (moreIndented || prevMoreIndented) {
      out += '\n'.repeat(pendingBlanks + 1) + line;
    } else if (pendingBlanks > 0) {
      out += '\n'.repeat(pendingBlanks) + line;
    } else {
      out += ' ' + line;
    }
    prevMoreIndented = moreIndented;
    pendingBlanks = 0;
  }
  return out;
}

function applyChomp(text: string, chomp: string, hadTrailingEmpty: number): string {
  if (chomp === '-') return text.replace(/\n+$/, '');
  if (chomp === '+') return text + (hadTrailingEmpty > 0 ? '\n'.repeat(hadTrailingEmpty) : (text.length > 0 ? '\n' : ''));
  return text.length > 0 ? `${text}\n` : '';
}

// Generic indentation-based parser for frontmatter and binary catalogue YAML:
// scalars, null, quoted strings, block/literal and folded scalars, multi-line
// plain scalar continuations, block and inline lists, and nested mappings.
export function parseYamlSubset(text: string): unknown {
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '' && /\r?\n$/.test(text)) {
    lines.pop();
  }
  let pos = 0;
  const indentOf = (l: string) => l.length - l.trimStart().length;
  const skipBlankAndComments = () => {
    while (pos < lines.length) {
      const t = lines[pos]!.trim();
      if (!t || t.startsWith('#')) pos++;
      else break;
    }
  };
  const parseBlockScalar = (parentIndent: number, style: '>' | '|', chomp: string): string => {
    const raw: string[] = [];
    let contentIndent: number | null = null;
    while (pos < lines.length) {
      const line = lines[pos]!;
      const t = line.trim();
      if (t === '') {
        raw.push('');
        pos++;
        continue;
      }
      const ind = indentOf(line);
      if (ind <= parentIndent) break;
      if (contentIndent === null) contentIndent = ind;
      raw.push(line.slice(Math.min(contentIndent, line.length)));
      pos++;
    }
    let trailingEmpty = 0;
    while (raw.length > 0 && raw[raw.length - 1] === '') {
      raw.pop();
      trailingEmpty++;
    }
    if (raw.length === 0) {
      return chomp === '+' ? '\n'.repeat(trailingEmpty) : '';
    }
    const body = style === '|' ? raw.join('\n') : foldParagraphs(raw);
    return applyChomp(body, chomp, trailingEmpty + (raw.length > 0 ? 1 : 0));
  };
  const readPlainContinuation = (initial: string, keyIndent: number): string => {
    let result = initial;
    while (pos < lines.length) {
      let look = pos;
      let blanks = 0;
      while (look < lines.length) {
        const t = lines[look]!.trim();
        if (!t || t.startsWith('#')) {
          if (!t) blanks++;
          look++;
        } else {
          break;
        }
      }
      if (look >= lines.length) break;
      const next = lines[look]!;
      if (indentOf(next) > keyIndent) {
        result += (blanks > 0 ? '\n'.repeat(blanks) : ' ') + next.trim();
        pos = look + 1;
      } else {
        break;
      }
    }
    return result;
  };
  skipBlankAndComments();
  if (pos >= lines.length) return null;
  function parseBlock(minIndent: number): unknown {
    skipBlankAndComments();
    if (pos >= lines.length) return null;
    const first = lines[pos]!;
    const firstIndent = indentOf(first);
    if (firstIndent < minIndent) return null;
    if (isSequenceLine(first.trim())) {
      const arr: unknown[] = [];
      while (pos < lines.length) {
        skipBlankAndComments();
        if (pos >= lines.length) break;
        const cur = lines[pos]!;
        const curTrim = cur.trim();
        if (indentOf(cur) !== firstIndent || !isSequenceLine(curTrim)) break;
        const item = curTrim === '-' ? '' : curTrim.slice(2).trim(); pos++;
        if (item === '') {
          skipBlankAndComments();
          arr.push(pos < lines.length && indentOf(lines[pos]!) > firstIndent ? parseBlock(indentOf(lines[pos]!)) : null);
        } else if (item.startsWith('[')) {
          arr.push(inlineList(item));
        } else if (BLOCK_SCALAR_RE.test(item)) {
          const m = BLOCK_SCALAR_RE.exec(item)!;
          arr.push(parseBlockScalar(firstIndent, m[1] as '>' | '|', m[2] ?? ''));
        } else if (hasUnquotedMappingColon(item)) {
          // list item that is a mapping: treat remainder as first key at virtual indent
          lines.splice(pos, 0, ' '.repeat(firstIndent + 2) + item);
          arr.push(parseBlock(firstIndent + 2));
        } else {
          arr.push(scalar(isQuotedScalar(item) ? item : readPlainContinuation(item, firstIndent)));
        }
      }
      return arr;
    }
    const obj: Record<string, unknown> = {};
    while (pos < lines.length) {
      skipBlankAndComments();
      if (pos >= lines.length) break;
      const line = lines[pos]!;
      const ind = indentOf(line);
      const trimmed = line.trim();
      if (ind < minIndent || isSequenceLine(trimmed)) break;
      const ci = trimmed.indexOf(':');
      if (ci < 0) throw new Error(`Invalid YAML line: ${trimmed}`);
      const key = trimmed.slice(0, ci).trim();
      if (key in obj) throw new Error(`Duplicate YAML key: ${key}`);
      const rest = trimmed.slice(ci + 1).trim(); pos++;
      if (rest === '') {
        skipBlankAndComments();
        if (pos < lines.length) {
          const next = lines[pos]!;
          const nextInd = indentOf(next);
          if (nextInd > ind) obj[key] = parseBlock(nextInd);
          else if (nextInd === ind && isSequenceLine(next.trim())) obj[key] = parseBlock(ind);
          else obj[key] = null;
        } else {
          obj[key] = null;
        }
      } else if (BLOCK_SCALAR_RE.test(rest)) {
        const m = BLOCK_SCALAR_RE.exec(rest)!;
        obj[key] = parseBlockScalar(ind, m[1] as '>' | '|', m[2] ?? '');
      } else if (rest.startsWith('[')) {
        obj[key] = inlineList(rest);
      } else {
        obj[key] = scalar(isQuotedScalar(rest) ? rest : readPlainContinuation(rest, ind));
      }
    }
    return obj;
  }
  const result = parseBlock(indentOf(lines[pos]!));
  skipBlankAndComments();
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
