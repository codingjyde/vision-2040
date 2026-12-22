#!/usr/bin/env python
# Render pptx slides to PNG via SVG + reportlab (rootless, no LibreOffice).
import sys, os, colorsys, math
from pptx import Presentation
from pptx.util import Emu
from pptx.enum.shapes import MSO_SHAPE_TYPE, MSO_SHAPE
from pptx.dml.color import RGBColor

EMU = 914400.0
SCALE = 1.6667  # 1in -> 120px

def inch(v):
    return (v or 0) / EMU

def hexrgb(c):
    if c is None: return "888888"
    if isinstance(c, str): return c.lstrip("#").upper()
    try:
        return c.rgb.__str__()  # 'RRGGBB'
    except Exception:
        return "888888"

def fill_color(sh):
    try:
        f = sh.fill
        if f.type is None: return None
        from pptx.enum.dml import MSO_FILL
        if f.type == MSO_FILL.SOLID:
            return hexrgb(f.fore_color)
    except Exception:
        pass
    return None

def line_color(sh):
    try:
        ln = sh.line
        if ln.fill.type is None: return None
        from pptx.enum.dml import MSO_FILL
        if ln.fill.type == MSO_FILL.SOLID:
            return hexrgb(ln.color.rgb)
    except Exception:
        pass
    return None

def shape_svg(sh, x, y, w, h):
    """Return svg string for a simple shape."""
    parts = []
    fill = fill_color(sh)
    ln = line_color(sh)
    lnw = 1.5
    try:
        if sh.line.width: lnw = sh.line.width.pt
    except Exception:
        pass
    st = ln or "none"
    fc = f' fill="#{fill}"' if fill else " fill=\"none\""
    lc = f' stroke="#{ln}" stroke-width="{lnw}"' if ln else ""
    stype = sh.shape_type
    # auto-shape geometry (best effort)
    try:
        auto = sh.auto_shape_type
    except Exception:
        auto = None
    is_line = (auto is None and stype == MSO_SHAPE_TYPE.LINE)
    is_oval = (auto == MSO_SHAPE.OVAL) if auto is not None else False
    is_round = (auto == MSO_SHAPE.ROUNDED_RECTANGLE) if auto is not None else False
    # text-bearing shape: draw bg if filled, text handled separately
    if hasattr(sh, "has_text_frame") and sh.has_text_frame:
        if fill:
            rx = 6 if is_round else 0
            if is_oval:
                parts.append(f'<ellipse cx="{x+w/2}" cy="{y+h/2}" rx="{w/2}" ry="{h/2}"{fc}{lc}/>')
            else:
                parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"{fc}{lc}/>')
        return "".join(parts)
    # non-text shapes
    if is_line:
        parts.append(f'<line x1="{x}" y1="{y}" x2="{x+w}" y2="{y+h}" stroke="#{st}" stroke-width="{lnw or 1.5}"/>')
    elif is_oval:
        parts.append(f'<ellipse cx="{x+w/2}" cy="{y+h/2}" rx="{w/2}" ry="{h/2}"{fc}{lc}/>')
    else:
        rx = 6 if is_round else 0
        parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}"{fc}{lc}/>')
    return "".join(parts)

FONT_MAP = {"calibri": "Helvetica", "georgia": "Times-Roman", "arial": "Helvetica", "times new roman": "Times-Roman"}
def font_name(name):
    if not name: return "Helvetica"
    n = name.lower()
    for k, v in FONT_MAP.items():
        if k in n: return v
    return "Helvetica"

def wrap_text(text, fs, w_in):
    """Estimate wrapped lines given width in inches and font pt."""
    # px per char ~ 0.5*pt at 72dpi -> at SCALE, 1pt=SCALE px
    cpl = max(6, int(w_in * 72.0 / (0.52 * fs)))
    out = []
    for seg in text.split("\n"):
        if not seg:
            out.append("")
            continue
        while len(seg) > cpl:
            cut = seg.rfind(" ", 0, cpl)
            if cut <= 0: cut = cpl
            out.append(seg[:cut])
            seg = seg[cut:].lstrip()
        out.append(seg)
    return out

def text_svg(tf, x, y, w, h):
    out = []
    # margins
    from pptx.util import Emu as _E
    ml = inch(tf.margin_left or 0); mt = inch(tf.margin_top or 0)
    from pptx.enum.text import PP_ALIGN
    cy = y + mt + 4
    for p in tf.paragraphs:
        # pick run size/bold/color from first run else default
        fs = 18; bold = False; color = "1C2B36"; fnt = "Helvetica"
        for r in p.runs:
            if r.font.size: fs = r.font.size.pt; break
        for r in p.runs:
            if r.font.bold: bold = True; break
        for r in p.runs:
            try:
                if r.font.color and r.font.color.type is not None:
                    color = hexrgb(r.font.color.rgb); break
            except Exception:
                pass
        for r in p.runs:
            fnt = font_name(r.font.name); break
        txt = "".join(r.text for r in p.runs)
        if not txt:
            cy += fs * 1.1
            continue
        lines = wrap_text(txt, fs, max(0.4, w - ml))
        align = p.alignment
        for ln in lines:
            esc = ln.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            xoff = x + ml + 2
            if align == PP_ALIGN.CENTER:
                est_w = len(ln) * fs * 0.5
                xoff = x + (w - est_w) / 2
            elif align == PP_ALIGN.RIGHT:
                est_w = len(ln) * fs * 0.5
                xoff = x + w - est_w
            fw = "bold" if bold else "normal"
            out.append(f'<text x="{xoff:.1f}" y="{cy:.1f}" font-family="{fnt}" font-size="{fs:.0f}" font-weight="{fw}" fill="#{color}">{esc}</text>')
            cy += fs * 1.22
    return "".join(out)

def walk(shapes):
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from walk(sh.shapes)
        else:
            yield sh

def render_slide(slide, idx, outdir, SW, SH):
    # background
    bg = "FFFFFF"
    try:
        if slide.background.fill.type is not None:
            from pptx.enum.dml import MSO_FILL
            if slide.background.fill.type == MSO_FILL.SOLID:
                bg = hexrgb(slide.background.fill.fore_color)
    except Exception:
        pass
    body = [f'<rect x="0" y="0" width="{SW:.0f}" height="{SH:.0f}" fill="#{bg}"/>']
    for sh in walk(slide.shapes):
        x, y = inch(sh.left) * SCALE, inch(sh.top) * SCALE
        w, h = inch(sh.width) * SCALE, inch(sh.height) * SCALE
        body.append(shape_svg(sh, x, y, w, h))
        if sh.has_text_frame and sh.text_frame.text.strip():
            body.append(text_svg(sh.text_frame, x, y, w, h))
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{SW:.0f}" height="{SH:.0f}" '
           f'viewBox="0 0 {SW:.0f} {SH:.0f}">{"".join(body)}</svg>')
    sp = os.path.join(outdir, f"slide-{idx}.svg")
    with open(sp, "w") as f:
        f.write(svg)
    return sp

import cairocffi as cairo
from PIL import Image

FONT_MAP2 = {"Helvetica": "sans-serif", "Times-Roman": "serif"}
def rgb_hex_to_tuple(h):
    h = h.lstrip("#")
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)

def draw_slide(slide, SW, SH, outpng):
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, int(SW), int(SH))
    cr = cairo.Context(surface)
    # bg
    bg = "FFFFFF"
    try:
        if slide.background.fill.type is not None:
            from pptx.enum.dml import MSO_FILL
            if slide.background.fill.type == MSO_FILL.SOLID:
                bg = hexrgb(slide.background.fill.fore_color)
    except Exception:
        pass
    r, g, b = rgb_hex_to_tuple(bg)
    cr.set_source_rgb(r, g, b)
    cr.paint()
    for sh in walk(slide.shapes):
        x, y = inch(sh.left) * SCALE, inch(sh.top) * SCALE
        w, h = inch(sh.width) * SCALE, inch(sh.height) * SCALE
        fill = fill_color(sh); ln = line_color(sh)
        lnw = 1.5
        try:
            if sh.line.width: lnw = sh.line.width.pt
        except Exception:
            pass
        try:
            auto = sh.auto_shape_type
        except Exception:
            auto = None
        is_oval = (auto == MSO_SHAPE.OVAL) if auto is not None else False
        is_line = (auto is None and sh.shape_type == MSO_SHAPE_TYPE.LINE)
        if not is_line:
            if fill:
                cr.set_source_rgb(*rgb_hex_to_tuple(fill))
            else:
                cr.set_source_rgba(0, 0, 0, 0)
            if is_oval:
                cr.save(); cr.translate(x + w/2, y + h/2); cr.scale(w/2, h/2)
                cr.arc(0, 0, 1.0, 0, 2*3.14159265); cr.fill(); cr.restore()
            else:
                cr.rectangle(x, y, w, h); cr.fill()
            if ln:
                cr.set_source_rgb(*rgb_hex_to_tuple(ln)); cr.set_line_width(lnw)
                if is_oval:
                    cr.save(); cr.translate(x + w/2, y + h/2); cr.scale(w/2, h/2)
                    cr.arc(0, 0, 1.0, 0, 2*3.14159265); cr.stroke(); cr.restore()
                else:
                    cr.rectangle(x, y, w, h); cr.stroke()
        else:
            cr.set_source_rgb(*rgb_hex_to_tuple(ln or "000000")); cr.set_line_width(lnw)
            cr.move_to(x, y); cr.line_to(x + w, y + h); cr.stroke()
        # text
        if sh.has_text_frame and sh.text_frame.text.strip():
            draw_text(cr, sh.text_frame, x, y, w, h)
    surface.write_to_png(outpng)

from pptx.enum.text import PP_ALIGN
def draw_text(cr, tf, x, y, w, h):
    ml = inch(tf.margin_left or 0) * SCALE; mt = inch(tf.margin_top or 0) * SCALE
    cy = y + mt + 6
    for p in tf.paragraphs:
        fs = 18; bold = False; color = "1C2B36"; fnt = "Helvetica"
        for r in p.runs:
            if r.font.size: fs = r.font.size.pt; break
        for r in p.runs:
            if r.font.bold: bold = True; break
        for r in p.runs:
            try:
                if r.font.color and r.font.color.type is not None:
                    color = hexrgb(r.font.color.rgb); break
            except Exception:
                pass
        for r in p.runs:
            fnt = font_name(r.font.name); break
        txt = "".join(r.text for r in p.runs)
        if not txt:
            cy += fs * 1.15; continue
        cr.select_font_face(FONT_MAP2.get(fnt, "sans-serif"), 0, cairo.FONT_WEIGHT_BOLD if bold else cairo.FONT_WEIGHT_NORMAL)
        cr.set_font_size(fs)
        # wrapping
        cpl = max(6, int((w - ml) / (fs * 0.55)))
        lines = []
        for seg in txt.split("\n"):
            if not seg: lines.append(""); continue
            while len(seg) > cpl:
                cut = seg.rfind(" ", 0, cpl)
                if cut <= 0: cut = cpl
                lines.append(seg[:cut]); seg = seg[cut:].lstrip()
            lines.append(seg)
        for ln in lines:
            if ln:
                tb = cr.text_extents(ln)
                tw = tb[2]
                xoff = x + ml + 2
                if p.alignment == PP_ALIGN.CENTER:
                    xoff = x + (w - tw) / 2
                elif p.alignment == PP_ALIGN.RIGHT:
                    xoff = x + w - tw
                cr.set_source_rgb(*rgb_hex_to_tuple(color))
                cr.move_to(xoff, cy)
                cr.show_text(ln)
            cy += fs * 1.25
    return

def main():
    path, outdir = sys.argv[1], sys.argv[2]
    os.makedirs(outdir, exist_ok=True)
    prs = Presentation(path)
    SW = inch(prs.slide_width) * SCALE
    SH = inch(prs.slide_height) * SCALE
    n = 0
    for i, slide in enumerate(prs.slides, 1):
        try:
            draw_slide(slide, SW, SH, os.path.join(outdir, f"slide-{i}.png"))
            n += 1
        except Exception as e:
            print(f"render slide {i} FAILED: {e}")
    print(f"rendered {n} slides to {outdir}")

if __name__ == "__main__":
    main()
