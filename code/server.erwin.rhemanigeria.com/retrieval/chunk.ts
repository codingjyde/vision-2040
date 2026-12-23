// T019: deterministic chunking per retrieval-design.md. Target 300 source
// tokens, max 384 including overlap, up to 48 tokens overlap within a
// section, embedding input capped at 480 tokens. Token estimate: chars/4.
import { createHash } from 'node:crypto';
import type { ExtractedBlock } from './extract-markdown.js';
export const CHUNKER_REVISION = 'chunker-1.0.0';
export const TARGET_TOKENS = 300; export const MAX_TOKENS = 384; export const OVERLAP_TOKENS = 48; export const MAX_INPUT_TOKENS = 480;
export const estimateTokens = (s: string) => Math.max(1, Math.ceil(s.length / 4));
export interface Chunk { id: string; documentId: string; ordinal: number; text: string; embeddingInput: string; locator: string; heading: string | null; status: 'ok' | 'partial' }
export function chunkId(docId: string, blob: string, extractorRevision: string, ordinal: number): string {
  return createHash('sha256').update([docId, blob, extractorRevision, CHUNKER_REVISION, String(ordinal)].join('|')).digest('hex');
}
export function chunkBlocks(docId: string, blob: string, title: string, extractorRevision: string, blocks: ExtractedBlock[], status: 'ok' | 'partial' = 'ok'): Chunk[] {
  const chunks: Chunk[] = [];
  let current: ExtractedBlock[] = []; let currentTokens = 0; let ordinal = 0;
  const prefix = (heading: string | null) => `Title: ${title}${heading ? `\nHeading: ${heading}` : ''}\n`;
  const truncateToTokens = (s: string, maxTokens: number): string => {
    if (estimateTokens(s) <= maxTokens) return s;
    const words: string[] = [];
    for (const w of s.split(/\s+/).filter(Boolean)) {
      if (estimateTokens([...words, w].join(' ')) > maxTokens) break;
      words.push(w);
    }
    return words.join(' ');
  };
  const flush = () => {
    if (!current.length) return;
    const text = current.map((b) => b.text).join('\n');
    const embeddingInput = truncateToTokens(prefix(current[0]!.heading) + text, MAX_INPUT_TOKENS);
    chunks.push({ id: chunkId(docId, blob, extractorRevision, ordinal++), documentId: docId, ordinal: ordinal - 1, text, embeddingInput, locator: current[0]!.locator, heading: current[0]!.heading, status });
    // Overlap: keep trailing blocks within 48 tokens.
    const tail: ExtractedBlock[] = []; let t = 0;
    for (let i = current.length - 1; i >= 0; i--) { const tk = estimateTokens(current[i]!.text); if (t + tk > OVERLAP_TOKENS) break; tail.unshift(current[i]!); t += tk; }
    current = tail; currentTokens = t;
  };
  const hardSplitSentence = (sentence: string): string[] => {
    if (estimateTokens(sentence) <= MAX_TOKENS) return [sentence];
    const parts: string[] = []; let cur = '';
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      if (cur && estimateTokens(cur + ' ' + word) > MAX_TOKENS) { parts.push(cur); cur = word; }
      else cur = cur ? `${cur} ${word}` : word;
    }
    if (cur) parts.push(cur);
    return parts;
  };
  const splitOversized = (block: ExtractedBlock) => {
    const packed = block.text.split(/(?<=[.!?])\s+/).reduce<string[]>((acc, s) => { const last = acc[acc.length - 1]; if (last && estimateTokens(last + ' ' + s) <= MAX_TOKENS) acc[acc.length - 1] = last + ' ' + s; else acc.push(s); return acc; }, []);
    const parts = packed.flatMap(hardSplitSentence);
    for (const part of parts) {
      const piece: ExtractedBlock = { ...block, text: part, locator: `${block.locator} (part)` };
      if (currentTokens + estimateTokens(part) > MAX_TOKENS) flush();
      current.push(piece); currentTokens += estimateTokens(part);
    }
  };
  for (const block of blocks) {
    if (estimateTokens(block.text) > MAX_TOKENS) { flush(); splitOversized(block); continue; }
    if (block.kind === 'heading' && current.length) flush();
    if (currentTokens + estimateTokens(block.text) > MAX_TOKENS) flush();
    current.push(block); currentTokens += estimateTokens(block.text);
  }
  flush();
  return chunks;
}
