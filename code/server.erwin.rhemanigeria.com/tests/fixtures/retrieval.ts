// T022: synthetic QA recipes (DOCX/PPTX/XLSX) + fixture Markdown corpus
// keyed to Q01-Q20, plus a generation builder using the real extractors.
import JSZip from 'jszip';
import { extractMarkdown } from '../../retrieval/extract-markdown.js';
import { extractPdf } from '../../retrieval/extract-pdf.js';
import { extractOffice } from '../../retrieval/extract-office.js';
import { chunkBlocks } from '../../retrieval/chunk.js';
import { GenerationStore, type IndexedDocument } from '../../retrieval/generations.js';
import { EMBEDDING_PROFILE } from '../../agents/embedding-profile.js';
import { FixtureGateway } from '../../agents/gateway.js';
import type { Chunk } from '../../retrieval/chunk.js';

export async function buildQADocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Review handover</w:t></w:r></w:p>
    <w:p><w:r><w:t>Use packet Mica for the synthetic review handover.</w:t></w:r></w:p>
    <w:p><w:del><w:r><w:delText>Deleted packet Granite</w:delText></w:r></w:del></w:p></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
export async function buildQAXlsx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Counts" sheetId="1" r:id="rId1"/><sheet name="Internal" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="worksheets/sheet2.xml"/></Relationships>`);
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Check</t></is></c><c r="B1" t="inlineStr"><is><t>Complete</t></is></c><c r="C1" t="inlineStr"><is><t>Pending</t></is></c><c r="D1" t="inlineStr"><is><t>Total</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Quartz review</t></is></c><c r="B2"><v>7</v></c><c r="C2"><v>16</v></c><c r="D2"><f>B2+C2</f><v>23</v></c></row></sheetData></worksheet>`);
  zip.file('xl/worksheets/sheet2.xml', `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Hidden count 981</t></is></c></row></sheetData></worksheet>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
export async function buildQAPptx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('ppt/presentation.xml', `<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst><p:sldId id="256"/><p:sldId id="257" show="0"/></p:sldIdLst></p:presentation>`);
  zip.file('ppt/slides/slide1.xml', `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Review station</a:t></a:r></a:p><a:p><a:r><a:t>The synthetic review meets at desk Cedar.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  zip.file('ppt/slides/slide2.xml', `<?xml version="1.0"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Desk Granite</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
export function buildTextPdf(lines: string[]): Buffer {
  const stream = `BT /F1 12 Tf 72 720 Td ${lines.map((l) => `(${l}) Tj 0 -20 Td`).join(' ')} ET`;
  const objects = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`];
  let pdf = '%PDF-1.4\n'; const offsets: number[] = [];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length; pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}
const fm = (id: string, title: string, status: string, version: string, classification: string, workstream: string | null, retrieval: string, kind = 'document') => `---\nid: ${id}\ntitle: ${title}\npurpose: Fixture source for acceptance tests.\nkind: ${kind}\nowner: Fixture\nstatus: ${status}\nversion: ${version}\nclassification: ${classification}\nworkstream: ${workstream ?? 'null'}\nrelated_documents: []\napproval_status: ${status === 'Approved' ? 'approved' : 'unapproved'}\nreview_cycle: annual\nprovenance: Synthetic fixture\nlast_updated: "2026-12-22"\nretrieval: ${retrieval}\n---\n`;
export function fixtureMarkdownDocs(): Record<string, string> {
  return {
    goals: fm('goals', 'Vision 2040 Goals', 'Approved', '1.1.0', 'team', null, 'default') + `# Vision 2040 Goals\n## Purpose\nThese goals govern the programme.\n## Goal 2\n40 campuses, including four in Lagos and at least one in each state and the FCT.\n## Goal 4\nTen percent of graduates are expected to pioneer 10,000 churches, and graduates will pastor ten of Nigeria's largest and most influential churches.\n## Goal 6\nTen percent become significantly influential leaders who bring measurable improvement across society.\n## Goal 8\nTen million copies of Faith Library Publications books to print and distribute in Nigeria.\n## Goal 9\nFifty books by Brother Hagin and Pastor Hagin to be translated into Hausa, with other key language groups to follow.\n## Goal 10\n500,000 students.\n## Goal 11\nNationwide TV and radio, with timeless programming from Brother Hagin and Pastor Hagin plus current and local Rhema Nigeria activities.\n## Goal 12\n500,000 children and youth, forming an ambition for one million young Nigerians.\n## Goal 15\nPermanent ownership across all 36 states and the FCT.\n`,
    naming: fm('naming', 'Decision 0003', 'Approved', '1.0.0', 'team', null, 'default') + `# Decision 0003\n## Decision item 4\nWS04 is Training & Leadership Development.\n## Decision items 6-7\nWS06 is Finance, Stewardship & Sustainability and WS07 is Data, Insights & Reporting.\n## Consequences\nThe eight-workstream model in the First 100 Days plan remains unadopted. The nine-workstream model governs.\n`,
    cohort: fm('cohort', '2026 Graduation Cohort', 'Draft', '1.0.0', 'workstream', 'WS07', 'reference') + `# 2026 Graduation Cohort\n## Figures\n| Level | Count |\n|---|---|\n| Level 1 | 879 Level 1 certificates |\n| Level 2 | 601 Level 2 diplomas |\n| Overall | 1,480 combined |\n## Source Note\nThe figures were provided verbally and the draft calls for verification against the official graduation register or report.\n`,
    alumni: fm('alumni', 'AfterGrad, Missions & Alumni', 'Draft', '0.2.0', 'workstream', 'WS05', 'reference') + `# AfterGrad, Missions & Alumni\n## Document Control\nThe AfterGrad Leadership Guide should be reviewed quarterly.\n`,
    campus: fm('campus', 'Campus Expansion Model', 'Draft', '0.2.0', 'workstream', 'WS03', 'reference') + `# Campus Expansion Model\n## Why This Workstream Exists\nWS03 should design, document and validate the operating model for future campus launches from 2028 onwards.\n`,
  };
}
export interface FixtureDocSpec { id: string; path: string; blob: string; buffer: Buffer; ext: string; record: Record<string, unknown> }
export async function buildFixtureGeneration(): Promise<{ store: GenerationStore; generation: ReturnType<GenerationStore['active']>; embeddings: Map<string, number[]> }> {
  const docs: IndexedDocument[] = []; const chunks: Chunk[] = [];
  const add = async (spec: FixtureDocSpec) => {
    const ext = spec.ext;
    const res = ext === '.md' ? extractMarkdown(spec.buffer.toString('utf8')) : ext === '.pdf' ? extractPdf(spec.buffer) : await extractOffice(spec.buffer, ext);
    const r = spec.record;
    docs.push({ id: spec.id, path: spec.path, blob: spec.blob, commit: 'fixture-head', version: String(r.version ?? ''), status: String(r.status ?? ''), classification: String(r.classification ?? ''), workstream: (r.workstream as string) ?? null, retrieval: String(r.retrieval), kind: String(r.kind ?? 'document'), title: String(r.title ?? spec.id), state: res.status === 'unavailable' ? 'unavailable' : res.status });
    if (res.blocks.length) chunks.push(...chunkBlocks(spec.id, spec.blob, String(r.title ?? spec.id), EMBEDDING_PROFILE.extractorRevision, res.blocks, res.status === 'unavailable' ? 'partial' : res.status));
  };
  const md = fixtureMarkdownDocs();
  for (const [key, text] of Object.entries(md)) {
    const { record } = extractMarkdown(text).record ? { record: extractMarkdown(text).record! } : { record: {} };
    await add({ id: key, path: `corpus/${key}.md`, blob: `blob-${key}`, buffer: Buffer.from(text), ext: '.md', record });
  }
  const docx = await buildQADocx(); await add({ id: 'qa-handovers', path: 'corpus/qa-handovers.docx', blob: 'blob-qa-handovers', buffer: docx, ext: '.docx', record: { id: 'qa-handovers', title: 'QA Handovers', status: 'Approved', version: '1.0.0', classification: 'team', workstream: null, retrieval: 'default', kind: 'document' } });
  const xlsx = await buildQAXlsx(); await add({ id: 'qa-counts', path: 'corpus/qa-counts.xlsx', blob: 'blob-qa-counts', buffer: xlsx, ext: '.xlsx', record: { id: 'qa-counts', title: 'QA Counts', status: 'Approved', version: '1.0.0', classification: 'restricted', workstream: null, retrieval: 'default', kind: 'document' } });
  const pptx = await buildQAPptx(); await add({ id: 'qa-review', path: 'corpus/qa-review.pptx', blob: 'blob-qa-review', buffer: pptx, ext: '.pptx', record: { id: 'qa-review', title: 'QA Review', status: 'Approved', version: '1.0.0', classification: 'workstream', workstream: 'WS06', retrieval: 'default', kind: 'document' } });
  const regional = buildTextPdf(['Six Regional Ministries, four Shared Services Groups and two National Functions.']);
  await add({ id: 'regional', path: 'corpus/regional.pdf', blob: 'blob-regional', buffer: regional, ext: '.pdf', record: { id: 'regional', title: 'Regional Operating Structure proposal', status: 'Proposed', version: '0.1', classification: 'workstream', workstream: 'WS01', retrieval: 'reference', kind: 'document' } });
  const plan = buildTextPdf(['The approved Vision 2040 Goals v1.1.0 control the wording and numbering of the goals.']);
  await add({ id: 'plan', path: 'corpus/plan.pdf', blob: 'blob-plan', buffer: plan, ext: '.pdf', record: { id: 'plan', title: 'Vision 2040 Execution Plan', status: 'Draft', version: '0.5', classification: 'workstream', workstream: 'WS01', retrieval: 'reference', kind: 'document' } });
  const gateway = new FixtureGateway();
  const embeddings = new Map<string, number[]>();
  if (chunks.length) {
    const vectors = await gateway.embed({ inputs: chunks.map((c) => c.embeddingInput), inputType: 'passage', synthetic: true });
    chunks.forEach((c, i) => { const v = vectors[i]; if (v) embeddings.set(c.id, v); });
  }
  const store = new GenerationStore();
  const gen = store.build('gen-fixture-1', 'fixture-head', 1, docs, chunks, embeddings);
  store.activate(gen.id, 'fixture-head');
  return { store, generation: store.active(), embeddings };
}
