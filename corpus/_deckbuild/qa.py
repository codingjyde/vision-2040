import sys, re
from pptx import Presentation
from pptx.util import Emu

EMU = 914400.0
def inch(v): return v / EMU

path = sys.argv[1]
prs = Presentation(path)
SW, SH = inch(prs.slide_width), inch(prs.slide_height)
print(f"Slide size: {SW:.2f} x {SH:.2f} in, {len(prs.slides.__iter__.__self__._sldIdLst)} slides")

def est_height_in(text, pt, w_in):
    # avg char advance ~0.5*pt; lines * lineheight(1.18*pt)
    if not text: return 0.0
    cpl = max(8, int(w_in * 72.0 / (0.5 * pt)))
    lines = sum(max(1, -(-len(seg) // cpl)) for seg in text.split("\n"))
    return lines * 1.18 * pt / 72.0

def walk(shapes):
    for sh in shapes:
        if sh.shape_type == 6:
            yield from walk(sh.shapes)
        else:
            yield sh

issues = 0
for idx, slide in enumerate(prs.slides, 1):
    texts = []
    for sh in walk(slide.shapes):
        if not sh.has_text_frame: continue
        tf = sh.text_frame
        t = tf.text.strip()
        if not t: continue
        x, y = inch(sh.left), inch(sh.top)
        w, h = inch(sh.width), inch(sh.height)
        # font size: use real run size (min 11pt for estimation); fall back to 18 only if none declared
        fs = None
        for p in tf.paragraphs:
            for r in p.runs:
                if r.font.size: fs = r.font.size.pt if fs is None else min(fs, r.font.size.pt)
        fs = fs or 18
        # overflow vertical
        need = est_height_in(t, fs, max(0.5, w))
        over = need - (h + 0.15)
        if over > 0.05:
            print(f"[OVERTEXT] slide {idx}: '{t[:38]}' needs ~{need:.2f}in, box {h:.2f}in (fs {fs})")
            issues += 1
        # out of bounds
        if x < -0.02 or y < -0.02 or x + w > SW + 0.02 or y + h > SH + 0.02:
            print(f"[OOB] slide {idx}: '{t[:30]}' box ({x:.2f},{y:.2f})+({w:.2f}x{h:.2f}) exceeds slide")
            issues += 1
        texts.append((x, y, w, h, t[:24]))
    # overlap of text boxes (only flag if substantial & both non-tiny)
    for i in range(len(texts)):
        for j in range(i+1, len(texts)):
            a, b = texts[i], texts[j]
            ax1, ay1 = a[0]+a[2], a[1]+a[3]; bx1, by1 = b[0]+b[2], b[1]+b[3]
            ox = min(ax1, bx1) - max(a[0], b[0])
            oy = min(ay1, by1) - max(a[1], b[1])
            if ox > 0.15 and oy > 0.15:
                # ignore tiny caption overlaps
                if a[3] > 0.3 and b[3] > 0.3:
                    print(f"[OVERLAP] slide {idx}: '{a[4]}' <-> '{b[4]}' overlap {ox:.2f}x{oy:.2f}")
                    issues += 1

# placeholder grep across all text
bad = re.compile(r"lorem|TODO|xxx|\[insert|Click to add", re.I)
ph = 0
for idx, slide in enumerate(prs.slides, 1):
    for sh in walk(slide.shapes):
        if sh.has_text_frame and bad.search(sh.text_frame.text):
            print(f"[PLACEHOLDER] slide {idx}: {sh.text_frame.text[:40]!r}")
            ph += 1

print(f"\nDONE issues={issues} placeholders={ph}")
