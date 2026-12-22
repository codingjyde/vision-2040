// Organising Rhema Nigeria for Vision 2040 - decision deck
// Palette: navy (dominant) + gold (accent) + warm paper (light). Georgia display, Calibri body.
const pptxgen = require("pptxgenjs");
const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5
pres.author = "Rhema Nigeria";
pres.title = "Organising Rhema Nigeria for Vision 2040";

const W = 13.33, H = 7.5, M = 0.6;
const NAVY = "0E2A3C", NAVY2 = "163A52", GOLD = "C8A24B", GOLD_D = "9E7E35",
      PAPER = "F5F1E8", WHITE = "FFFFFF", INK = "1C2B36", MUTED = "5E6B76",
      LINE = "D8D2C4", ROWBAND = "EFEAE0";
const GE = "Georgia", CA = "Calibri";
const bu = () => ({ code: "2022", indent: 13 });

// ---- helpers -------------------------------------------------------------
function bg(s, c) { s.background = { color: c }; }
function footer(s, num, dark) {
  s.addText("Rhema Nigeria  |  Vision 2040", { x: M, y: H - 0.42, w: 6, h: 0.3, fontSize: 10, color: dark ? "6E7B86" : MUTED, fontFace: CA, align: "left", margin: 0 });
  s.addText(String(num), { x: W - M - 1.2, y: H - 0.42, w: 1.2, h: 0.3, fontSize: 10, color: dark ? "8A97A1" : MUTED, fontFace: CA, align: "right", margin: 0 });
}
// kicker + title header for content (light) slides; title may wrap to 2 lines
function header(s, kicker, title) {
  s.addText(kicker.toUpperCase(), { x: M, y: 0.4, w: W - 2 * M, h: 0.3, fontSize: 12.5, bold: true, color: GOLD_D, fontFace: CA, charSpacing: 2.5, margin: 0 });
  s.addText(title, { x: M, y: 0.72, w: W - 2 * M, h: 0.95, fontSize: 29, bold: true, color: NAVY, fontFace: GE, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 1.74, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
}
function footerContent(s, num) { footer(s, num, false); }
// container-free row list with bold gold lead-in
function rowList(s, items, x, y, w, rowH) {
  items.forEach((it, i) => {
    const yy = y + i * rowH;
    s.addText(it.lead, { x, y: yy, w: 0.42, h: 0.4, fontSize: 19, bold: true, color: GOLD_D, fontFace: GE, align: "left", valign: "top", margin: 0 });
    if (it.sub !== undefined) {
      s.addText([
        { text: it.sub, options: { bold: true, color: INK, fontSize: 16.5, breakLine: true } },
        { text: it.desc, options: { color: MUTED, fontSize: 13.5 } }
      ], { x: x + 0.5, y: yy - 0.04, w: w - 0.5, h: rowH - 0.12, fontFace: CA, margin: 0 });
    } else {
      s.addText(it.sub, { x: x + 0.5, y: yy, w: w - 0.5, h: rowH - 0.12, fontSize: 16, color: INK, fontFace: CA, margin: 0, valign: "top" });
    }
    if (i < items.length - 1) s.addShape(pres.shapes.LINE, { x, y: yy + rowH - 0.14, w, h: 0, line: { color: LINE, width: 1 } });
  });
}
function note(s, txt, x, y, w) {
  s.addText(txt, { x, y, w, h: 0.5, fontSize: 14, italic: true, color: GOLD_D, fontFace: GE, margin: 0 });
}
function bullets(s, arr, x, y, w, h, fs, color) {
  const items = arr.map((t, i) => ({ text: t, options: { bullet: bu(), breakLine: i < arr.length - 1 } }));
  s.addText(items, { x, y, w, h, fontSize: fs || 15.5, color: color || INK, fontFace: CA, paraSpaceAfter: 9, margin: 0 });
}
// big stat
function stat(s, num, label, x, y, w) {
  s.addText(num, { x, y, w, h: 1.35, fontSize: 72, bold: true, color: NAVY, fontFace: GE, align: "center", margin: 0 });
  s.addShape(pres.shapes.LINE, { x: x + w / 2 - 0.3, y: y + 1.5, w: 0.6, h: 0, line: { color: GOLD, width: 2.5 } });
  s.addText(label, { x: x, y: y + 1.62, w, h: 0.7, fontSize: 15, color: MUTED, fontFace: CA, align: "center", margin: 0 });
}

let N = 0;
function slide() { N++; return pres.addSlide(); }

/* ============================== SLIDE 1 · COVER ========================= */
{
  const s = slide(); bg(s, NAVY);
  // faint oversized "2040" motif, bottom-right, very low contrast
  s.addText("2040", { x: 7.0, y: 3.4, w: 6.0, h: 4.0, fontSize: 220, bold: true, color: NAVY2, fontFace: GE, align: "right", margin: 0 });
  s.addText("A PROPOSAL TO THE NATIONAL DIRECTORS", { x: M, y: 1.55, w: 9.5, h: 0.4, fontSize: 14, bold: true, color: GOLD, fontFace: CA, charSpacing: 3, margin: 0 });
  s.addText("Organising Rhema Nigeria\nfor Vision 2040", { x: M, y: 2.15, w: 10.5, h: 2.1, fontSize: 46, bold: true, color: WHITE, fontFace: GE, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 4.5, w: 2.2, h: 0, line: { color: GOLD, width: 3 } });
  s.addText("From National Departments to Accountable Regional Ministries", { x: M, y: 4.72, w: 10.5, h: 0.7, fontSize: 20, italic: true, color: "C9D2DA", fontFace: GE, margin: 0 });
  s.addText("November 2026", { x: M, y: 6.55, w: 5, h: 0.4, fontSize: 14, color: "93A1AC", fontFace: CA, margin: 0 });
}

/* ============================== SLIDE 2 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "The Structure That Brought Us Here");
  bullets(s, [
    "National departments have built specialist expertise.",
    "Central coordination has supported consistency.",
    "Dedicated teams have managed training, operations, partnerships and expansion.",
    "Our people have developed valuable institutional knowledge."
  ], M, 2.05, 7.1, 3.6, 16.5);
  // right: pull statement
  s.addShape(pres.shapes.RECTANGLE, { x: 8.3, y: 1.95, w: 4.4, h: 3.9, fill: { color: WHITE } });
  s.addText("The structure has served us.", { x: 8.6, y: 2.25, w: 3.8, h: 1.4, fontSize: 21, bold: true, color: NAVY, fontFace: GE, margin: 0 });
  s.addText("The question is whether it is the right structure for the next stage of growth.", { x: 8.6, y: 3.9, w: 3.8, h: 1.7, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 3 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "Vision 2040 Changes the Scale of Our Assignment");
  const data = [["40", "Campuses established"], ["100,000", "Leaders trained"], ["10,000", "Churches planted by graduates"], ["10,000", "Missionaries mobilised"]];
  const cw = 2.9, gap = 0.22, x0 = M + 0.05;
  data.forEach((d, i) => {
    const x = x0 + i * (cw + gap);
    stat(s, d[0], d[1], x, 2.1, cw);
  });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 5.0, w: W - 2 * M, h: 1.35, fill: { color: WHITE } });
  s.addText("These goals require more than additional staff and campuses. They require an organisation capable of developing leaders, making decisions and multiplying ministry across Nigeria.", { x: M + 0.35, y: 5.15, w: W - 2 * M - 0.7, h: 1.1, fontSize: 16, italic: true, color: NAVY, fontFace: GE, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 4 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "Challenge One: Too Many Parallel Geographical Structures");
  s.addText("Several national departments currently manage activities across the same geographical areas.", { x: M, y: 1.85, w: W - 2 * M, h: 0.5, fontSize: 16, color: MUTED, fontFace: CA, margin: 0 });
  const items = [
    { lead: "01", sub: "Campus operations" }, { lead: "02", sub: "Student recruitment" },
    { lead: "03", sub: "Business development" }, { lead: "04", sub: "Partner relationships" },
    { lead: "05", sub: "Alumni and ministerial relationships" }, { lead: "06", sub: "Outreach and expansion" }
  ];
  rowList(s, items, M, 2.5, W - 2 * M, 0.52);
  note(s, "This produces overlapping responsibilities and competing priorities.", M, 6.0, 7.5);
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.45, w: W - 2 * M, h: 0.5, fill: { color: NAVY } });
  s.addText("We need one accountable regional leader with a complete view of the ministry in each area.", { x: M, y: 6.45, w: W - 2 * M, h: 0.5, fontSize: 14.5, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 5 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "Challenge Two: Relationships Through Separate Departments");
  s.addText("A Rhema graduate may also be a minister, partner, instructor, prospective campus leader or outreach volunteer.", { x: M, y: 2.05, w: 7.3, h: 1.0, fontSize: 16.5, color: INK, fontFace: CA, margin: 0 });
  s.addText("Today, different departments may engage that same person for different purposes.", { x: M, y: 3.1, w: 7.3, h: 0.9, fontSize: 16.5, color: MUTED, fontFace: CA, margin: 0 });
  // right: one person, many hats diagram
  const cx = 9.6, cy = 3.0;
  const hats = ["Graduate", "Minister", "Instructor", "Partner", "Campus leader"];
  s.addShape(pres.shapes.OVAL, { x: cx - 0.95, y: cy - 0.95, w: 1.9, h: 1.9, fill: { color: NAVY } });
  s.addText("One person", { x: cx - 0.95, y: cy - 0.95, w: 1.9, h: 1.9, fontSize: 15, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  const pos = [[-2.7, -1.1], [-2.7, 1.1], [0, 2.5], [2.7, 1.1], [2.7, -1.1]];
  hats.forEach((h, i) => {
    const px = cx + pos[i][0], py = cy + pos[i][1];
    s.addShape(pres.shapes.RECTANGLE, { x: px - 0.85, y: py - 0.28, w: 1.7, h: 0.56, fill: { color: WHITE }, line: { color: LINE, width: 1 } });
    s.addText(h, { x: px - 0.85, y: py - 0.28, w: 1.7, h: 0.56, fontSize: 11.5, color: NAVY, fontFace: CA, align: "center", valign: "middle", margin: 0 });
    s.addShape(pres.shapes.LINE, { x: cx, y: cy, w: pos[i][0], h: pos[i][1], line: { color: LINE, width: 1 } });
  });
  s.addText("Different departments engage the same person for different purposes, fragmenting the relationship.", { x: 7.7, y: 6.0, w: 5.1, h: 0.9, fontSize: 12.5, italic: true, color: MUTED, fontFace: CA, align: "center", margin: 0 });
  note(s, "Regional leadership should provide continuity in our relationships, supported by common national systems.", M, 5.9, 7.2);
  footerContent(s, N);
}

/* ============================== SLIDE 6 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "Challenge Three: Operational Responsibilities Overlap");
  s.addText("As campuses multiply, routine responsibilities become more complex.", { x: M, y: 1.85, w: W - 2 * M, h: 0.5, fontSize: 16, color: MUTED, fontFace: CA, margin: 0 });
  const qs = ["Who owns student recruitment?", "Who is accountable for campus performance?", "Who develops local partnerships?", "Who identifies new campus opportunities?", "Who ensures regional activities work together?"];
  qs.forEach((q, i) => {
    const yy = 2.5 + i * 0.66;
    s.addText(q, { x: M, y: yy, w: 8.4, h: 0.5, fontSize: 16, color: INK, fontFace: CA, margin: 0, valign: "top" });
    if (i < qs.length - 1) s.addShape(pres.shapes.LINE, { x: M, y: yy + 0.58, w: 8.4, h: 0, line: { color: LINE, width: 1 } });
  });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.05, w: W - 2 * M, h: 0.9, fill: { color: NAVY } });
  s.addText("When several departments share responsibility, overall accountability becomes unclear. Each region needs one leader accountable for its combined results.", { x: M + 0.35, y: 6.05, w: W - 2 * M - 0.7, h: 0.9, fontSize: 14.5, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 7 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "Challenge Four: National Leadership Can Become a Bottleneck");
  const colW = (W - 2 * M - 0.5) / 2;
  // left
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 2.0, w: colW, h: 3.6, fill: { color: WHITE } });
  s.addText("The risk", { x: M + 0.35, y: 2.25, w: colW - 0.7, h: 0.5, fontSize: 13, bold: true, color: GOLD_D, fontFace: CA, charSpacing: 2, margin: 0 });
  s.addText("Growth increases the number of operational decisions, relationships and exceptions requiring attention. If too many routine decisions depend on national leadership, expansion may outpace management capacity.", { x: M + 0.35, y: 2.85, w: colW - 0.7, h: 2.5, fontSize: 16, color: INK, fontFace: CA, margin: 0 });
  // right
  const rx = M + colW + 0.5;
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 2.0, w: colW, h: 3.6, fill: { color: NAVY } });
  s.addText("The response", { x: rx + 0.35, y: 2.25, w: colW - 0.7, h: 0.5, fontSize: 13, bold: true, color: GOLD, fontFace: CA, charSpacing: 2, margin: 0 });
  s.addText("The National Directors retain responsibility for spiritual direction, doctrine, national priorities and major institutional decisions. Routine ministry delivery is managed closer to where the work happens.", { x: rx + 0.35, y: 2.85, w: colW - 0.7, h: 2.5, fontSize: 16, color: WHITE, fontFace: CA, margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 8 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 1 · Why We Need to Change", "The Case for a Different Operating Model");
  const rows = [
    ["Activities coordinated through multiple national departments", "Integrated regional responsibility"],
    ["Several leaders managing different aspects of one location", "One Regional Coordinator accountable for regional results"],
    ["National leadership involved in routine operational decisions", "Delegated authority within approved policies"],
    ["Separate local relationship structures", "Coordinated regional engagement"],
    ["Expansion dependent on a few experienced individuals", "Repeatable systems and developed regional leaders"]
  ];
  const xF = M, xT = M + 6.05, cw = 5.7;
  s.addText("FROM", { x: xF, y: 1.8, w: cw, h: 0.4, fontSize: 13, bold: true, color: MUTED, fontFace: CA, charSpacing: 2, margin: 0 });
  s.addText("TO", { x: xT, y: 1.8, w: cw, h: 0.4, fontSize: 13, bold: true, color: GOLD_D, fontFace: CA, charSpacing: 2, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 2.25, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  rows.forEach((r, i) => {
    const yy = 2.5 + i * 0.72;
    s.addText(r[0], { x: xF, y: yy, w: 5.5, h: 0.62, fontSize: 14.5, color: MUTED, fontFace: CA, margin: 0, valign: "middle" });
    s.addText(r[1], { x: xT, y: yy, w: cw, h: 0.62, fontSize: 14.5, bold: true, color: NAVY, fontFace: CA, margin: 0, valign: "middle" });
    if (i < rows.length - 1) s.addShape(pres.shapes.LINE, { x: M, y: yy + 0.66, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  });
  note(s, "Our proposed change is about how we organise responsibility, not whether existing work remains necessary.", M, 6.2, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 9 =============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 2 · Building on Our Earlier Thinking", "Regionalisation Was Already Part of Our Thinking");
  s.addText("At the 2025 Management Retreat, we introduced the distinction between campuses and regions:", { x: M, y: 1.9, w: W - 2 * M, h: 0.5, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  // two big concept cards
  const colW = (W - 2 * M - 0.5) / 2;
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 2.6, w: colW, h: 2.6, fill: { color: WHITE } });
  s.addText("Campuses", { x: M + 0.4, y: 2.9, w: colW - 0.8, h: 0.6, fontSize: 24, bold: true, color: NAVY, fontFace: GE, margin: 0 });
  s.addText("stabilise and express our ministry", { x: M + 0.4, y: 3.6, w: colW - 0.8, h: 1.2, fontSize: 18, italic: true, color: INK, fontFace: GE, margin: 0 });
  const rx = M + colW + 0.5;
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 2.6, w: colW, h: 2.6, fill: { color: NAVY } });
  s.addText("Regions", { x: rx + 0.4, y: 2.9, w: colW - 0.8, h: 0.6, fontSize: 24, bold: true, color: WHITE, fontFace: GE, margin: 0 });
  s.addText("mentor and multiply our ministry", { x: rx + 0.4, y: 3.6, w: colW - 0.8, h: 1.2, fontSize: 18, italic: true, color: GOLD, fontFace: GE, margin: 0 });
  bullets(s, [
    "The proposal develops that thinking into an organisational structure.",
    "Campuses remain essential centres of training and ministry delivery.",
    "Regions become responsible for developing leaders, strengthening campuses, building relationships and multiplying the work."
  ], M, 5.5, W - 2 * M, 1.5, 15);
  footerContent(s, N);
}

/* ============================== SLIDE 10 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 2 · Building on Our Earlier Thinking", "From Strategic Thinking to Organisational Implementation");
  s.addText("The 2025 expansion roadmap introduced regional leadership responsibilities, including:", { x: M, y: 1.9, w: 7.4, h: 0.9, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  bullets(s, [
    "Campus planting targets",
    "Church planting targets",
    "Leadership development pipelines",
    "Regional partnerships",
    "Relationships with ministerial and Christian organisations"
  ], M, 2.9, 7.4, 3.0, 16);
  // right: progression
  const rx = 8.5, rw = W - M - rx;
  s.addText("Envisaged progression", { x: rx, y: 2.0, w: rw, h: 0.5, fontSize: 13, bold: true, color: GOLD_D, fontFace: CA, charSpacing: 2, margin: 0 });
  const steps = ["Stabilisation", "Role clarity", "Leadership development", "Multiplication readiness"];
  steps.forEach((st, i) => {
    const yy = 2.6 + i * 0.92;
    s.addShape(pres.shapes.RECTANGLE, { x: rx, y: yy, w: rw, h: 0.62, fill: { color: i === steps.length - 1 ? NAVY : WHITE }, line: { color: i === steps.length - 1 ? NAVY : LINE, width: 1 } });
    s.addText((i + 1) + ".  " + st, { x: rx + 0.15, y: yy, w: rw - 0.3, h: 0.62, fontSize: 13.5, bold: true, color: i === steps.length - 1 ? WHITE : NAVY, fontFace: CA, valign: "middle", margin: 0 });
  });
  note(s, "We now need the reporting relationships, delegated authority and operating systems to make this practical.", M, 6.2, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 11 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "The Proposed Operating Model");
  // top: national directors band
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 1.85, w: W - 2 * M, h: 0.7, fill: { color: NAVY } });
  s.addText("National Directors", { x: M, y: 1.85, w: 4.5, h: 0.7, fontSize: 16, bold: true, color: WHITE, fontFace: CA, valign: "middle", margin: 0.2 });
  s.addText("Spiritual leadership · doctrine · institutional direction · final oversight", { x: M + 4.5, y: 1.85, w: W - 2 * M - 4.5, h: 0.7, fontSize: 13.5, color: "C9D2DA", fontFace: CA, align: "right", valign: "middle", margin: 0.2 });
  // connector
  s.addShape(pres.shapes.LINE, { x: W / 2, y: 2.55, w: 0, h: 0.35, line: { color: GOLD, width: 2 } });
  // three pillars
  const pillars = [["6", "Regional Ministries", "Ministry delivery and growth"], ["4", "Shared Services", "Systems and specialist support"], ["2", "National Functions", "Academic and strategic oversight"]];
  const colW = (W - 2 * M - 0.6) / 3;
  pillars.forEach((p, i) => {
    const x = M + i * (colW + 0.3);
    s.addShape(pres.shapes.LINE, { x: x + colW / 2, y: 2.9, w: 0, h: 0.3, line: { color: GOLD, width: 2 } });
    s.addShape(pres.shapes.RECTANGLE, { x, y: 3.2, w: colW, h: 2.3, fill: { color: WHITE } });
    s.addText(p[0], { x, y: 3.35, w: colW, h: 1.0, fontSize: 54, bold: true, color: GOLD_D, fontFace: GE, align: "center", margin: 0 });
    s.addText(p[1], { x: x + 0.2, y: 4.45, w: colW - 0.4, h: 0.6, fontSize: 16, bold: true, color: NAVY, fontFace: CA, align: "center", margin: 0 });
    s.addText(p[2], { x: x + 0.2, y: 5.05, w: colW - 0.4, h: 0.4, fontSize: 12.5, color: MUTED, fontFace: CA, align: "center", margin: 0 });
  });
  s.addText("Twelve leaders report directly to the National Directors. No intermediate management layer.", { x: M, y: 5.9, w: W - 2 * M, h: 0.5, fontSize: 15, bold: true, color: NAVY, fontFace: GE, align: "center", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 12 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Preserving Our Strengths, Reorganising for Growth");
  s.addText("We are not proposing that existing departmental responsibilities disappear. We propose redistributing them according to where accountability belongs.", { x: M, y: 1.85, w: W - 2 * M, h: 0.9, fontSize: 16, color: INK, fontFace: CA, margin: 0 });
  const items = [
    { lead: "01", sub: "Regional delivery responsibilities move into Regional Ministries." },
    { lead: "02", sub: "Specialist expertise is consolidated into Shared Services." },
    { lead: "03", sub: "Academic standards remain nationally governed." },
    { lead: "04", sub: "Strategy and Vision 2040 receive dedicated national attention." },
    { lead: "05", sub: "Existing staff and institutional knowledge are retained and reassigned appropriately." }
  ];
  rowList(s, items, M, 2.95, W - 2 * M, 0.72);
  note(s, "The work continues. The structure through which we deliver it changes.", M, 6.5, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 13 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Bringing Ministry Delivery Closer to the Regions");
  s.addText("Each Regional Ministry coordinates Rhema Nigeria's work within its geographical area. This includes:", { x: M, y: 1.85, w: 8.2, h: 0.9, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  bullets(s, [
    "Campus operations and training delivery",
    "Student recruitment and local marketing",
    "Business development and partnerships",
    "Alumni, RMAI and partner relationships",
    "REACH, CSSS, outreaches and missions",
    "Campus expansion and leadership development",
    "Regional budgets and performance"
  ], M, 2.85, 7.6, 3.4, 15.5);
  // right: motto stack
  const rx = 8.7, rw = W - M - rx;
  [["One", "region"], ["One", "accountable leader"], ["One", "integrated ministry plan"]].forEach((m, i) => {
    const yy = 2.7 + i * 1.15;
    s.addShape(pres.shapes.RECTANGLE, { x: rx, y: yy, w: rw, h: 0.95, fill: { color: i === 1 ? NAVY : WHITE }, line: { color: i === 1 ? NAVY : LINE, width: 1 } });
    s.addText([
      { text: m[0] + " ", options: { fontSize: 17, bold: true, color: i === 1 ? GOLD : GOLD_D } },
      { text: m[1], options: { fontSize: 17, bold: true, color: i === 1 ? WHITE : NAVY } }
    ], { x: rx, y: yy, w: rw, h: 0.95, fontFace: GE, align: "center", valign: "middle", margin: 0 });
  });
  footerContent(s, N);
}

/* ============================== SLIDE 14 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Six Regions. Six Substantial Ministry Operations.");
  s.addText("Each Regional Coordinator should develop the capacity to lead a substantial ministry operation, comparable in operational scope to RHEMA country-level operations elsewhere in West Africa. This does not imply equal institutional rank or independent national authority.", { x: M, y: 1.85, w: W - 2 * M, h: 1.1, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  const caps = [
    ["Lead", "multiple campuses and ministry initiatives"],
    ["Develop", "leaders who can assume greater responsibilities"],
    ["Manage", "substantial budgets and teams"],
    ["Build", "relationships with churches and other organisations"],
    ["Deliver", "measurable progress towards Vision 2040"]
  ];
  rowList(s, caps.map(c => ({ lead: c[0], sub: c[1] })), M, 3.1, 10.5, 0.62);
  note(s, "We are developing leaders who can multiply ministry, rather than merely supervise activities.", M, 6.45, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 15 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Six Regional Ministries");
  const regions = [
    ["North Central", "Including the Federal Capital Territory"],
    ["North East", ""], ["North West", ""],
    ["South East", ""], ["South South", ""], ["South West", ""]
  ];
  const cw = (W - 2 * M - 0.4) / 3, ch = 1.5, gx = 0.2, gy = 0.3, x0 = M, y0 = 2.0;
  regions.forEach((r, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = x0 + col * (cw + gx), y = y0 + row * (ch + gy);
    s.addShape(pres.shapes.RECTANGLE, { x, y, w: cw, h: ch, fill: { color: WHITE }, line: { color: LINE, width: 1 } });
    s.addText(r[0], { x: x + 0.25, y: y + 0.2, w: cw - 0.5, h: 0.55, fontSize: 18, bold: true, color: NAVY, fontFace: CA, margin: 0 });
    if (r[1]) s.addText(r[1], { x: x + 0.25, y: y + 0.8, w: cw - 0.5, h: 0.5, fontSize: 12.5, color: MUTED, fontFace: CA, margin: 0 });
    s.addShape(pres.shapes.LINE, { x: x + 0.25, y: y + 0.78, w: 0.5, h: 0, line: { color: GOLD, width: 2 } });
  });
  s.addText("Each region follows Nigeria's established geopolitical boundaries. The boundaries define operational accountability, not exclusive territorial rights.", { x: M, y: 5.6, w: W - 2 * M, h: 0.7, fontSize: 15, color: INK, fontFace: CA, margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.35, w: W - 2 * M, h: 0.5, fill: { color: NAVY } });
  s.addText("All six Regional Ministries remain part of one Rhema Nigeria, under the National Directors.   See Appendix A for the state-by-state allocation.", { x: M, y: 6.35, w: W - 2 * M, h: 0.5, fontSize: 13.5, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 16 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Shared Services Exist to Serve Regional Ministries");
  s.addText("Regional Ministries must have the authority and resources to deliver results. Shared Services provide the expertise, systems and standards that enable them to do so.", { x: M, y: 1.85, w: W - 2 * M, h: 0.9, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  const items = [
    { lead: "01", sub: "Regional Coordinators manage their regional teams." },
    { lead: "02", sub: "Shared Services establish national professional standards." },
    { lead: "03", sub: "Shared Services support regional operations." },
    { lead: "04", sub: "Shared Services do not create parallel reporting lines over regional personnel." },
    { lead: "05", sub: "Disagreements are resolved through approved policies and, where necessary, the National Directors." }
  ];
  rowList(s, items, M, 2.9, W - 2 * M, 0.7);
  note(s, "Shared Services should strengthen regional accountability, not compete with it.", M, 6.5, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 17 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Four Shared Services Groups and Two National Functions");
  const rows = [
    ["People & Corporate Services", "Human resources, administration, employment policies and corporate support", true],
    ["Technology, Data & Business Systems", "Technology platforms, data, automation and business systems", true],
    ["Finance, Treasury & Asset Management", "Accounting, treasury, financial controls, budgets and asset stewardship", true],
    ["Media & Marketing", "Brand standards, national communications, publishing and marketing support", true],
    ["Academic Affairs", "Curriculum, instructor development, academic standards and quality assurance", false],
    ["Strategy & Vision 2040", "Strategic planning, workstream coordination and performance monitoring", false]
  ];
  s.addText("Unit", { x: M, y: 1.8, w: 4.6, h: 0.4, fontSize: 13, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addText("Principal responsibility", { x: M + 4.9, y: 1.8, w: 6, h: 0.4, fontSize: 13, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 2.2, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  rows.forEach((r, i) => {
    const yy = 2.35 + i * 0.66;
    const isSS = r[2];
    s.addText(r[0], { x: M, y: yy, w: 4.7, h: 0.55, fontSize: 14.5, bold: true, color: isSS ? NAVY : GOLD_D, fontFace: CA, margin: 0, valign: "middle" });
    s.addText(r[1], { x: M + 4.9, y: yy, w: W - 2 * M - 4.9, h: 0.55, fontSize: 13.5, color: INK, fontFace: CA, margin: 0, valign: "middle" });
    if (i < rows.length - 1) s.addShape(pres.shapes.LINE, { x: M, y: yy + 0.6, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  });
  note(s, "The first four are Shared Services Groups. The last two are National Functions.", M, 6.4, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 18 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "FLP Publishing, Printing and Distribution");
  s.addText("Faith Library Publications illustrates how national and regional responsibilities can be separated.", { x: M, y: 1.85, w: W - 2 * M, h: 0.5, fontSize: 15, color: MUTED, fontFace: CA, margin: 0 });
  const colW = (W - 2 * M - 0.5) / 2;
  // national
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 2.5, w: colW, h: 2.9, fill: { color: NAVY } });
  s.addText("National · Media & Marketing", { x: M + 0.35, y: 2.7, w: colW - 0.7, h: 0.5, fontSize: 15, bold: true, color: WHITE, fontFace: CA, margin: 0 });
  bullets(s, ["Publishing coordination", "Printing and production", "Brand and publication standards", "National campaigns and marketing materials"], M + 0.35, 3.25, colW - 0.7, 2.0, 13.5, WHITE);
  // regional
  const rx = M + colW + 0.5;
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 2.5, w: colW, h: 2.9, fill: { color: WHITE } });
  s.addText("Regional · Regional Ministries", { x: rx + 0.35, y: 2.7, w: colW - 0.7, h: 0.5, fontSize: 15, bold: true, color: NAVY, fontFace: CA, margin: 0 });
  bullets(s, ["Local sales and distribution", "Church and ministry relationships", "Regional sales targets", "Local market development"], rx + 0.35, 3.25, colW - 0.7, 2.0, 13.5);
  s.addText("Finance provides financial controls, inventory accountability and reporting standards.", { x: M, y: 5.6, w: W - 2 * M, h: 0.5, fontSize: 13.5, italic: true, color: MUTED, fontFace: CA, align: "center", margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.25, w: W - 2 * M, h: 0.55, fill: { color: GOLD } });
  s.addText("National production.  Regional market development.", { x: M, y: 6.25, w: W - 2 * M, h: 0.55, fontSize: 16, bold: true, color: NAVY, fontFace: GE, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 19 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Our Proposed Leadership Structure");
  // national directors band
  const ndW = 5.2, ndX = (W - ndW) / 2;
  s.addShape(pres.shapes.RECTANGLE, { x: ndX, y: 1.8, w: ndW, h: 0.7, fill: { color: NAVY } });
  s.addText("National Directors", { x: ndX, y: 1.8, w: ndW, h: 0.7, fontSize: 16, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  s.addShape(pres.shapes.LINE, { x: W / 2, y: 2.5, w: 0, h: 0.35, line: { color: GOLD, width: 2 } });
  // three group columns
  const groups = [
    { title: "Regional Coordinators", items: ["1. North Central", "2. North East", "3. North West", "4. South East", "5. South South", "6. South West"], tone: NAVY },
    { title: "Shared Services Heads", items: ["7. People & Corporate Services", "8. Technology, Data & Business Systems", "9. Finance, Treasury & Asset Management", "10. Media & Marketing"], tone: GOLD_D },
    { title: "National Functional Heads", items: ["11. Academic Affairs", "12. Strategy & Vision 2040"], tone: NAVY }
  ];
  const gw = (W - 2 * M - 0.6) / 3, gy = 2.95;
  groups.forEach((g, gi) => {
    const x = M + gi * (gw + 0.3);
    s.addShape(pres.shapes.LINE, { x: x + gw / 2, y: 2.5, w: 0, h: 0.45, line: { color: GOLD, width: 2 } });
    s.addText(g.title.toUpperCase(), { x, y: gy, w: gw, h: 0.4, fontSize: 12.5, bold: true, color: g.tone === GOLD_D ? GOLD_D : NAVY, fontFace: CA, charSpacing: 1.5, align: "center", margin: 0 });
    g.items.forEach((it, i) => {
      const yy = gy + 0.55 + i * 0.5;
      s.addShape(pres.shapes.RECTANGLE, { x: x + 0.2, y: yy, w: gw - 0.4, h: 0.42, fill: { color: WHITE }, line: { color: LINE, width: 1 } });
      s.addText(it, { x: x + 0.3, y: yy, w: gw - 0.6, h: 0.42, fontSize: 12, color: INK, fontFace: CA, valign: "middle", margin: 0 });
    });
  });
  s.addText("All twelve leaders report directly to the National Directors.  The model does not introduce National Coordinators above the regions.", { x: M, y: 6.5, w: W - 2 * M, h: 0.5, fontSize: 14, bold: true, color: NAVY, fontFace: GE, align: "center", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 20 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 3 · The Proposed Structure", "Why Direct Reporting Matters");
  const adv = [
    ["Clear accountability", "Every leader owns a defined area of responsibility."],
    ["Faster escalation", "Regional and national leaders bring significant matters directly to the National Directors."],
    ["Leadership development", "Regional Coordinators participate directly in national leadership discussions."],
    ["Less organisational complexity", "We avoid introducing another management layer between the National Directors and ministry delivery."]
  ];
  const cw = (W - 2 * M - 0.4) / 2, chh = 1.7, gx = 0.2, gy = 0.3, x0 = M, y0 = 2.0;
  adv.forEach((a, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = x0 + col * (cw + gx), y = y0 + row * (chh + gy);
    s.addShape(pres.shapes.RECTANGLE, { x, y, w: cw, h: chh, fill: { color: WHITE }, line: { color: LINE, width: 1 } });
    s.addText(String(i + 1).padStart(2, "0"), { x: x + 0.3, y: y + 0.2, w: 0.7, h: 0.6, fontSize: 30, bold: true, color: GOLD_D, fontFace: GE, margin: 0 });
    s.addText(a[0], { x: x + 1.0, y: y + 0.25, w: cw - 1.3, h: 0.5, fontSize: 16.5, bold: true, color: NAVY, fontFace: CA, margin: 0 });
    s.addText(a[1], { x: x + 0.3, y: y + 0.9, w: cw - 0.6, h: 0.7, fontSize: 13, color: MUTED, fontFace: CA, margin: 0 });
  });
  note(s, "Direct reporting must be supported by clear authority limits and disciplined management routines.", M, 6.5, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 21 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 4 · Governance and Implementation", "How We Will Manage Twelve Direct Reports");
  s.addText("The proposed model requires a deliberate leadership rhythm.", { x: M, y: 1.85, w: W - 2 * M, h: 0.5, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  const items = [
    { lead: "01", sub: "Annual plans and approved budgets for all twelve units." },
    { lead: "02", sub: "Monthly performance scorecards." },
    { lead: "03", sub: "Regular leadership reviews focused on results, risks and decisions." },
    { lead: "04", sub: "Delegated authority for routine operational matters." },
    { lead: "05", sub: "Exception-based escalation for significant issues." },
    { lead: "06", sub: "Shared systems that make performance visible." }
  ];
  rowList(s, items, M, 2.5, W - 2 * M, 0.62);
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.35, w: W - 2 * M, h: 0.55, fill: { color: NAVY } });
  s.addText("Manage through agreed priorities, accountability and oversight, not routine operational intervention.", { x: M, y: 6.35, w: W - 2 * M, h: 0.55, fontSize: 14.5, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 22 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 4 · Governance and Implementation", "What Must Remain with the National Directors?");
  const left = [
    "Spiritual direction and doctrinal integrity.",
    "National strategy and institutional priorities.",
    "Approval of major policies and significant commitments.",
    "Senior leadership appointments.",
    "Major expansion decisions.",
    "Institutional relationships requiring national representation.",
    "Final resolution of significant organisational disputes."
  ];
  bullets(s, left, M, 1.95, 8.0, 4.2, 15);
  // right column: delegated notes
  const rx = 9.0, rw = W - M - rx;
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 1.95, w: rw, h: 1.7, fill: { color: WHITE } });
  s.addText("Regional Coordinators", { x: rx + 0.3, y: 2.08, w: rw - 0.6, h: 0.4, fontSize: 13, bold: true, color: GOLD_D, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addText("exercise operational authority within approved policies, budgets and delegated limits.", { x: rx + 0.3, y: 2.5, w: rw - 0.6, h: 1.05, fontSize: 13, color: INK, fontFace: CA, margin: 0 });
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 3.85, w: rw, h: 1.7, fill: { color: NAVY } });
  s.addText("Academic Affairs", { x: rx + 0.3, y: 3.98, w: rw - 0.6, h: 0.4, fontSize: 13, bold: true, color: GOLD, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addText("retains authority over academic standards and teaching eligibility.", { x: rx + 0.3, y: 4.4, w: rw - 0.6, h: 1.05, fontSize: 13, color: WHITE, fontFace: CA, margin: 0 });
  note(s, "See Appendix B for the proposed reporting and authority framework.", M, 6.4, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 23 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 4 · Governance and Implementation", "Instructor Development: National Standards, Regional Delivery");
  const colW = (W - 2 * M - 0.5) / 2;
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 1.95, w: colW, h: 3.5, fill: { color: NAVY } });
  s.addText("Academic Affairs will", { x: M + 0.35, y: 2.15, w: colW - 0.7, h: 0.45, fontSize: 15, bold: true, color: GOLD, fontFace: CA, margin: 0 });
  bullets(s, ["Establish instructor selection and training standards.", "Assess and authorise instructors.", "Approve subject-specific teaching eligibility.", "Monitor academic quality.", "Maintain a national instructor development framework."], M + 0.35, 2.65, colW - 0.7, 2.7, 13.5, WHITE);
  const rx = M + colW + 0.5;
  s.addShape(pres.shapes.RECTANGLE, { x: rx, y: 1.95, w: colW, h: 3.5, fill: { color: WHITE } });
  s.addText("Regional Coordinators will", { x: rx + 0.35, y: 2.15, w: colW - 0.7, h: 0.45, fontSize: 15, bold: true, color: GOLD_D, fontFace: CA, margin: 0 });
  bullets(s, ["Identify potential instructors.", "Facilitate mentoring and supervised teaching.", "Deploy authorised instructors.", "Manage regional teaching schedules.", "Address local staffing requirements."], rx + 0.35, 2.65, colW - 0.7, 2.7, 13.5);
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 5.75, w: W - 2 * M, h: 0.7, fill: { color: GOLD } });
  s.addText("Regional Ministries manage instructors.  Academic Affairs determines their eligibility to teach.", { x: M, y: 5.75, w: W - 2 * M, h: 0.7, fontSize: 15, bold: true, color: NAVY, fontFace: GE, align: "center", valign: "middle", margin: 0 });
  footerContent(s, N);
}

/* ============================== SLIDE 24 ============================== */
{
  const s = slide(); bg(s, PAPER); header(s, "Part 4 · Governance and Implementation", "Implementation Priorities");
  s.addText("A managed transition will conclude on 30 March 2027.", { x: M, y: 1.85, w: W - 2 * M, h: 0.5, fontSize: 15.5, color: MUTED, fontFace: CA, margin: 0 });
  const steps = [
    ["Approve the operating model", "Confirm the six regions, four Shared Services Groups and two National Functions."],
    ["Define authority and accountability", "Finalise job descriptions, reporting relationships, delegated authority and performance measures."],
    ["Prepare the leadership and staffing transition", "Determine appointments, staff assignments, budgets and continuity arrangements."],
    ["Establish operating systems", "Introduce reporting dashboards, leadership routines, academic quality controls and regional planning."],
    ["Complete the transition", "Transfer agreed responsibilities and activate the new reporting arrangements by 30 March 2027."]
  ];
  const n = steps.length, cw = (W - 2 * M) / n, x0 = M, y0 = 2.6;
  // connector line
  s.addShape(pres.shapes.LINE, { x: x0 + cw / 2, y: y0 + 0.55, w: (n - 1) * cw, h: 0, line: { color: LINE, width: 2 } });
  steps.forEach((st, i) => {
    const x = x0 + i * cw;
    s.addShape(pres.shapes.OVAL, { x: x + cw / 2 - 0.28, y: y0 + 0.27, w: 0.56, h: 0.56, fill: { color: i === n - 1 ? GOLD : NAVY } });
    s.addText(String(i + 1), { x: x + cw / 2 - 0.28, y: y0 + 0.27, w: 0.56, h: 0.56, fontSize: 16, bold: true, color: i === n - 1 ? NAVY : WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
    s.addText(st[0], { x: x + 0.1, y: y0 + 1.0, w: cw - 0.2, h: 0.9, fontSize: 13.5, bold: true, color: NAVY, fontFace: CA, align: "center", margin: 0 });
    s.addText(st[1], { x: x + 0.12, y: y0 + 1.9, w: cw - 0.24, h: 2.0, fontSize: 11.5, color: MUTED, fontFace: CA, align: "center", margin: 0 });
  });
  note(s, "Existing departments will continue their responsibilities during the transition to protect ministry continuity.", M, 6.5, 11.5);
  footerContent(s, N);
}

/* ============================== SLIDE 25 · CLOSING ===================== */
{
  const s = slide(); bg(s, NAVY);
  s.addText("DECISION REQUIRED", { x: M, y: 1.1, w: 9, h: 0.4, fontSize: 14, bold: true, color: GOLD, fontFace: CA, charSpacing: 3, margin: 0 });
  s.addText("We request approval in principle to establish:", { x: M, y: 1.65, w: 11, h: 0.6, fontSize: 22, color: WHITE, fontFace: GE, margin: 0 });
  const blocks = [["6", "Regional Ministries"], ["4", "Shared Services Groups"], ["2", "National Functions"]];
  const cw = 3.4, gap = 0.4, x0 = (W - (3 * cw + 2 * gap)) / 2;
  blocks.forEach((b, i) => {
    const x = x0 + i * (cw + gap);
    s.addShape(pres.shapes.RECTANGLE, { x, y: 2.6, w: cw, h: 1.9, fill: { color: NAVY2 } });
    s.addText(b[0], { x, y: 2.7, w: cw, h: 1.0, fontSize: 56, bold: true, color: GOLD, fontFace: GE, align: "center", margin: 0 });
    s.addText(b[1], { x: x + 0.2, y: 3.75, w: cw - 0.4, h: 0.6, fontSize: 15, bold: true, color: WHITE, fontFace: CA, align: "center", margin: 0 });
  });
  s.addText("All twelve leaders will report directly to the National Directors.", { x: M, y: 4.75, w: W - 2 * M, h: 0.5, fontSize: 15.5, bold: true, color: WHITE, fontFace: CA, align: "center", margin: 0 });
  s.addText("Subject to approval, the Head of AfterGrad Care, Outreaches and Expansion will work with Human Resources to prepare the detailed organisational structure and phased implementation plan.", { x: M + 1.2, y: 5.35, w: W - 2 * M - 2.4, h: 0.9, fontSize: 13.5, color: "B9C3CC", fontFace: CA, align: "center", margin: 0 });
  s.addText("Transition completion: 30 March 2027.", { x: M, y: 6.35, w: W - 2 * M, h: 0.5, fontSize: 16, bold: true, color: GOLD, fontFace: GE, align: "center", margin: 0 });
  footer(s, 25, true);
}

/* ============================== APPENDIX A ============================ */
{
  const s = slide(); bg(s, PAPER); header(s, "Appendix A", "Geographical Boundaries");
  const rows = [
    ["North Central", "Benue, Kogi, Kwara, Nasarawa, Niger, Plateau, FCT"],
    ["North East", "Adamawa, Bauchi, Borno, Gombe, Taraba, Yobe"],
    ["North West", "Jigawa, Kaduna, Kano, Katsina, Kebbi, Sokoto, Zamfara"],
    ["South East", "Abia, Anambra, Ebonyi, Enugu, Imo"],
    ["South South", "Akwa Ibom, Bayelsa, Cross River, Delta, Edo, Rivers"],
    ["South West", "Ekiti, Lagos, Ogun, Ondo, Osun, Oyo"]
  ];
  s.addText("Region", { x: M, y: 1.8, w: 3.2, h: 0.4, fontSize: 13, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addText("States and Territory", { x: M + 3.4, y: 1.8, w: 8, h: 0.4, fontSize: 13, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 2.2, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  rows.forEach((r, i) => {
    const yy = 2.35 + i * 0.7;
    if (i % 2 === 0) s.addShape(pres.shapes.RECTANGLE, { x: M, y: yy - 0.05, w: W - 2 * M, h: 0.62, fill: { color: ROWBAND } });
    s.addText(r[0], { x: M, y: yy, w: 3.3, h: 0.5, fontSize: 15, bold: true, color: NAVY, fontFace: CA, margin: 0, valign: "middle" });
    s.addText(r[1], { x: M + 3.4, y: yy, w: W - 2 * M - 3.4, h: 0.5, fontSize: 14, color: INK, fontFace: CA, margin: 0, valign: "middle" });
  });
  footerContent(s, 26);
}

/* ============================== APPENDIX B ============================ */
{
  const s = slide(); bg(s, PAPER); header(s, "Appendix B", "Reporting and Authority Model");
  const rows = [
    ["Spiritual direction and doctrine", "National Directors"],
    ["Regional operations and personnel", "Regional Coordinators"],
    ["Regional budgets", "Regional Coordinators, within approved limits"],
    ["National HR policies", "People & Corporate Services"],
    ["Financial controls", "Finance, Treasury & Asset Management"],
    ["Technology and data standards", "Technology, Data & Business Systems"],
    ["Branding and national communications", "Media & Marketing"],
    ["Academic standards and instructor authorisation", "Academic Affairs"],
    ["Vision 2040 monitoring", "Strategy & Vision 2040"],
    ["Major commitments and expansion approvals", "National Directors, subject to applicable requirements"]
  ];
  s.addText("Decision area", { x: M, y: 1.72, w: 6.4, h: 0.4, fontSize: 12.5, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addText("Accountable authority", { x: M + 6.6, y: 1.72, w: 6, h: 0.4, fontSize: 12.5, bold: true, color: MUTED, fontFace: CA, charSpacing: 1, margin: 0 });
  s.addShape(pres.shapes.LINE, { x: M, y: 2.1, w: W - 2 * M, h: 0, line: { color: LINE, width: 1 } });
  rows.forEach((r, i) => {
    const yy = 2.22 + i * 0.4;
    if (i % 2 === 0) s.addShape(pres.shapes.RECTANGLE, { x: M, y: yy - 0.04, w: W - 2 * M, h: 0.4, fill: { color: ROWBAND } });
    s.addText(r[0], { x: M, y: yy, w: 6.5, h: 0.36, fontSize: 12.5, color: INK, fontFace: CA, margin: 0, valign: "middle" });
    s.addText(r[1], { x: M + 6.6, y: yy, w: W - 2 * M - 6.6, h: 0.36, fontSize: 12.5, bold: true, color: NAVY, fontFace: CA, margin: 0, valign: "middle" });
  });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 6.4, w: W - 2 * M, h: 0.55, fill: { color: NAVY } });
  s.addText("Governing principle: authority must accompany accountability, without compromising national standards or institutional oversight.", { x: M, y: 6.4, w: W - 2 * M, h: 0.55, fontSize: 12.5, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
  footerContent(s, 27);
}

/* ============================== APPENDIX C ============================ */
{
  const s = slide(); bg(s, PAPER); header(s, "Appendix C", "Instructor Development and Academic Quality");
  const steps = [
    ["Identification", "Regional Coordinators recommend potential instructors."],
    ["Preparation", "Academic Affairs delivers instructor training."],
    ["Supervised Teaching", "Candidates receive practical experience and assessment."],
    ["Authorisation", "Academic Affairs approves subject-specific teaching eligibility."],
    ["Continuing Development", "Regions provide opportunities while Academic Affairs monitors quality."]
  ];
  const n = steps.length, cw = (W - 2 * M) / n, x0 = M, y0 = 2.0;
  s.addShape(pres.shapes.LINE, { x: x0 + cw / 2, y: y0 + 0.4, w: (n - 1) * cw, h: 0, line: { color: LINE, width: 2 } });
  steps.forEach((st, i) => {
    const x = x0 + i * cw;
    s.addShape(pres.shapes.OVAL, { x: x + cw / 2 - 0.24, y: y0 + 0.16, w: 0.48, h: 0.48, fill: { color: NAVY } });
    s.addText(String(i + 1), { x: x + cw / 2 - 0.24, y: y0 + 0.16, w: 0.48, h: 0.48, fontSize: 15, bold: true, color: WHITE, fontFace: CA, align: "center", valign: "middle", margin: 0 });
    s.addText(st[0], { x: x + 0.1, y: y0 + 0.8, w: cw - 0.2, h: 0.7, fontSize: 14, bold: true, color: NAVY, fontFace: CA, align: "center", margin: 0 });
    s.addText(st[1], { x: x + 0.14, y: y0 + 1.6, w: cw - 0.28, h: 2.0, fontSize: 12, color: MUTED, fontFace: CA, align: "center", margin: 0 });
  });
  s.addShape(pres.shapes.RECTANGLE, { x: M, y: 5.5, w: W - 2 * M, h: 0.7, fill: { color: WHITE }, line: { color: LINE, width: 1 } });
  s.addText("The national instructor register tracks qualifications, authorised subjects, teaching assignments, evaluations and development needs.", { x: M + 0.3, y: 5.5, w: W - 2 * M - 0.6, h: 0.7, fontSize: 13.5, italic: true, color: NAVY, fontFace: GE, align: "center", valign: "middle", margin: 0 });
  s.addText("Campus expansion plans should demonstrate adequate instructor capacity before approval.", { x: M, y: 6.4, w: W - 2 * M, h: 0.5, fontSize: 14, bold: true, color: GOLD_D, fontFace: CA, align: "center", margin: 0 });
  footerContent(s, 28);
}

pres.writeFile({ fileName: "Rhema_Vision2040_Organising.pptx" }).then(() => console.log("WROTE deck, slides:", N));
