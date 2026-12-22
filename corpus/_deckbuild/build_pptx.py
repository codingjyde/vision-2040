#!/usr/bin/env python
# Regenerate the Rhema Vision 2040 deck with python-pptx (clean OPC package).
# Mirrors the layout/design of build.js. 13.33 x 7.5 in (16:9).
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn
import copy

# palette
NAVY="0E2A3C"; NAVY2="163A52"; GOLD="C8A24B"; GOLD_D="9E7E35"; PAPER="F5F1E8"
WHITE="FFFFFF"; INK="1C2B36"; MUTED="5E6B76"; LINEC="D8D2C4"; ROWBAND="EFEAE0"
GE="Georgia"; CA="Calibri"

prs=Presentation()
prs.slide_width=Inches(13.333)
prs.slide_height=Inches(7.5)
BLANK=prs.slide_layouts[6]
W=13.333; H=7.5; M=0.6

def C(h):
    if isinstance(h, RGBColor): return h
    return RGBColor.from_string(str(h))

def bg(s,color):
    s.background.fill.solid()
    s.background.fill.fore_color.rgb=C(color)

def no_line(sh):
    sh.line.fill.background()

def solid(sh,color):
    sh.fill.solid(); sh.fill.fore_color.rgb=C(color)

def rect(s,x,y,w,h,color,line=None,round_=False):
    shp=s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if round_ else MSO_SHAPE.RECTANGLE, Inches(x),Inches(y),Inches(w),Inches(h))
    if color: solid(shp,color)
    else: no_line(shp); shp.fill.background()
    if line: shp.line.color.rgb=C(line); shp.line.width=Pt(1)
    else: shp.line.fill.background()
    shp.shadow.inherit=False
    return shp

def hline(s,x,y,w,color=LINEC,wpt=1):
    ln=s.shapes.add_connector(1, Inches(x),Inches(y),Inches(x+w),Inches(y))
    ln.line.color.rgb=C(color); ln.line.width=Pt(wpt)
    return ln

def vline(s,x,y,h,color=LINEC,wpt=1):
    ln=s.shapes.add_connector(1, Inches(x),Inches(y),Inches(x),Inches(y+h))
    ln.line.color.rgb=C(color); ln.line.width=Pt(wpt)
    return ln

def dline(s,x1,y1,x2,y2,color=LINEC,wpt=1):
    ln=s.shapes.add_connector(1, Inches(x1),Inches(y1),Inches(x2),Inches(y2))
    ln.line.color.rgb=C(color); ln.line.width=Pt(wpt)
    return ln

def oval(s,x,y,w,h,color):
    o=s.shapes.add_shape(MSO_SHAPE.OVAL,Inches(x),Inches(y),Inches(w),Inches(h))
    solid(o,color); o.line.fill.background(); o.shadow.inherit=False
    return o

def tx(s,x,y,w,h):
    tb=s.shapes.add_textbox(Inches(x),Inches(y),Inches(w),Inches(h))
    tf=tb.text_frame; tf.word_wrap=True
    tf.margin_left=0; tf.margin_right=0; tf.margin_top=0; tf.margin_bottom=0
    return tb,tf

def para(tf,text,fs,color,font,align=PP_ALIGN.LEFT,bold=False,italic=False,first=False,space_after=None,anchor=None):
    p=tf.paragraphs[0] if first else tf.add_paragraph()
    p.alignment=align
    if space_after is not None: p.space_after=Pt(space_after)
    r=p.add_run(); r.text=text
    f=r.font; f.size=Pt(fs); f.bold=bold; f.italic=italic; f.name=font
    f.color.rgb=C(color)
    return p

def footer(s,num,dark):
    tb,tf=tx(s,M,H-0.42,6,0.3)
    para(tf,"Rhema Nigeria  |  Vision 2040",10,("6E7B86" if dark else MUTED),CA,first=True)
    tb2,tf2=tx(s,W-M-1.2,H-0.42,1.2,0.3)
    para(tf2,str(num),10,("8A97A1" if dark else MUTED),CA,align=PP_ALIGN.RIGHT,first=True)

def header(s,kicker,title):
    tb,tf=tx(s,M,0.4,W-2*M,0.3); para(tf,kicker.upper(),12.5,GOLD_D,CA,bold=True,first=True)
    tb,tf=tx(s,M,0.72,W-2*M,0.95); para(tf,title,29,NAVY,GE,bold=True,first=True)
    hline(s,M,1.74,W-2*M)

def footer_c(s,n): footer(s,n,False)

def bullets(s,arr,x,y,w,h,fs,color=INK):
    tb,tf=tx(s,x,y,w,h)
    for i,t in enumerate(arr):
        p=tf.paragraphs[0] if i==0 else tf.add_paragraph()
        p.space_after=Pt(9)
        r=p.add_run(); r.text=t; f=r.font; f.size=Pt(fs); f.name=CA; f.color.rgb=C(color)
        # bullet
        pPr=p._pPr
        if pPr is None:
            pPr=p._p.get_or_add_pPr()
        bu=copy.deepcopy(_bu_xml()); pPr.append(bu)
    return tf

_BUB=('<a:buFont typeface="Arial" pitchFamily="34" charset="0"/>'
      '<a:buChar char="&#8226;"/>')
def _bu_xml():
    from lxml import etree
    return etree.fromstring('<a:buClr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:srgbClr val="%s"/></a:buClr><a:buSzPct val="90000"/>'%GOLD_D)
# simpler: append buChar + buFont + buSzPct
from lxml import etree
def _bullet(p,color=GOLD_D):
    pPr=p._p.get_or_add_pPr()
    ns="http://schemas.openxmlformats.org/drawingml/2006/main"
    for tag in ("a:buClr","a:buSzPct","a:buFont","a:buChar"):
        e=pPr.find(qn(tag))
        if e is not None: pPr.remove(e)
    buClr=etree.SubElement(pPr,qn("a:buClr")); etree.SubElement(buClr,qn("a:srgbClr")).set("val",color)
    etree.SubElement(pPr,qn("a:buSzPct")).set("val","90000")
    bf=etree.SubElement(pPr,qn("a:buFont")); bf.set("typeface","Arial")
    bc=etree.SubElement(pPr,qn("a:buChar")); bc.set("char","\u2022")

def bullets(s,arr,x,y,w,h,fs,color=INK):
    tb,tf=tx(s,x,y,w,h)
    for i,t in enumerate(arr):
        p=tf.paragraphs[0] if i==0 else tf.add_paragraph()
        p.space_after=Pt(9)
        r=p.add_run(); r.text=t; f=r.font; f.size=Pt(fs); f.name=CA; f.color.rgb=C(color)
        _bullet(p)
    return tf

def rowlist(s,items,x,y,w,rowh,fs=16):
    for i,it in enumerate(items):
        yy=y+i*rowh
        tb,tf=tx(s,x,yy,0.42,0.4); para(tf,it["lead"],19,GOLD_D,GE,bold=True,first=True)
        tb,tf=tx(s,x+0.5,yy-0.02,w-0.5,rowh-0.12)
        para(tf,it["sub"],fs,INK,CA,first=True)
        if i<len(items)-1: hline(s,x,yy+rowh-0.14,w)

def note(s,txt,x,y,w):
    tb,tf=tx(s,x,y,w,0.5); para(tf,txt,14,GOLD_D,GE,italic=True,first=True)

N=[0]
def S():
    N[0]+=1
    return prs.slides.add_slide(BLANK)

# ---------------- SLIDE 1 ----------------
s=S(); bg(s,NAVY)
tb,tf=tx(s,7.0,3.4,6.0,4.0); para(tf,"2040",220,NAVY2,GE,bold=True,align=PP_ALIGN.RIGHT,first=True)
tb,tf=tx(s,M,1.55,9.5,0.4); para(tf,"A PROPOSAL TO THE NATIONAL DIRECTORS",14,GOLD,CA,bold=True,first=True)
tb,tf=tx(s,M,2.15,10.5,2.1); para(tf,"Organising Rhema Nigeria",46,WHITE,GE,bold=True,first=True); para(tf,"for Vision 2040",46,WHITE,GE,bold=True)
hline(s,M,4.5,2.2,GOLD,3)
tb,tf=tx(s,M,4.72,10.5,0.7); para(tf,"From National Departments to Accountable Regional Ministries",20,"C9D2DA",GE,italic=True,first=True)
tb,tf=tx(s,M,6.55,5,0.4); para(tf,"November 2026",14,"93A1AC",CA,first=True)

# ---------------- SLIDE 2 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","The Structure That Brought Us Here")
bullets(s,["National departments have built specialist expertise.","Central coordination has supported consistency.","Dedicated teams have managed training, operations, partnerships and expansion.","Our people have developed valuable institutional knowledge."],M,2.05,7.1,3.6,16.5)
rect(s,8.3,1.95,4.4,3.9,WHITE)
tb,tf=tx(s,8.6,2.25,3.8,1.4); para(tf,"The structure has served us.",21,NAVY,GE,bold=True,first=True)
tb,tf=tx(s,8.6,3.9,3.8,1.7); para(tf,"The question is whether it is the right structure for the next stage of growth.",15.5,MUTED,CA,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 3 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","Vision 2040 Changes the Scale of Our Assignment")
data=[("40","Campuses established"),("100,000","Leaders trained"),("10,000","Churches planted by graduates"),("10,000","Missionaries mobilised")]
cw=2.9; gap=0.22; x0=M+0.05
for i,(num,lab) in enumerate(data):
    x=x0+i*(cw+gap)
    tb,tf=tx(s,x,2.1,cw,1.35); para(tf,num,72,NAVY,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
    hline(s,x+cw/2-0.3,3.6,0.6,GOLD,2.5)
    tb,tf=tx(s,x,3.72,cw,0.7); para(tf,lab,15,MUTED,CA,align=PP_ALIGN.CENTER,first=True)
rect(s,M,5.0,W-2*M,1.35,WHITE)
tb,tf=tx(s,M+0.35,5.15,W-2*M-0.7,1.1); tf.word_wrap=True
para(tf,"These goals require more than additional staff and campuses. They require an organisation capable of developing leaders, making decisions and multiplying ministry across Nigeria.",16,NAVY,GE,italic=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 4 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","Challenge One: Too Many Parallel Geographical Structures")
tb,tf=tx(s,M,1.85,W-2*M,0.5); para(tf,"Several national departments currently manage activities across the same geographical areas.",16,MUTED,CA,first=True)
items=[("01","Campus operations"),("02","Student recruitment"),("03","Business development"),("04","Partner relationships"),("05","Alumni and ministerial relationships"),("06","Outreach and expansion")]
rowlist(s,[{"lead":a,"sub":b} for a,b in items],M,2.5,W-2*M,0.52)
note(s,"This produces overlapping responsibilities and competing priorities.",M,6.0,7.5)
rect(s,M,6.45,W-2*M,0.5,NAVY)
tb,tf=tx(s,M,6.45,W-2*M,0.5); para(tf,"We need one accountable regional leader with a complete view of the ministry in each area.",14.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 5 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","Challenge Two: Relationships Through Separate Departments")
tb,tf=tx(s,M,2.05,7.3,1.0); para(tf,"A Rhema graduate may also be a minister, partner, instructor, prospective campus leader or outreach volunteer.",16.5,INK,CA,first=True)
tb,tf=tx(s,M,3.1,7.3,0.9); para(tf,"Today, different departments may engage that same person for different purposes.",16.5,MUTED,CA,first=True)
cx,cy=9.6,3.0
oval(s,cx-0.95,cy-0.95,1.9,1.9,NAVY)
tb,tf=tx(s,cx-0.95,cy-0.45,1.9,0.9); para(tf,"One person",15,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
hats=["Graduate","Minister","Instructor","Partner","Campus leader"]
pos=[(-2.7,-1.1),(-2.7,1.1),(0,2.5),(2.7,1.1),(2.7,-1.1)]
for i,hh in enumerate(hats):
    px,py=cx+pos[i][0],cy+pos[i][1]
    dline(s,cx,cy,cx+pos[i][0],cy+pos[i][1])
    rect(s,px-0.85,py-0.28,1.7,0.56,WHITE,line=LINEC)
    tb,tf=tx(s,px-0.85,py-0.24,1.7,0.5); para(tf,hh,11.5,NAVY,CA,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,7.7,6.0,5.1,0.9); para(tf,"Different departments engage the same person for different purposes, fragmenting the relationship.",12.5,MUTED,CA,italic=True,align=PP_ALIGN.CENTER,first=True)
note(s,"Regional leadership should provide continuity in our relationships, supported by common national systems.",M,5.9,7.2)
footer_c(s,N[0])

# ---------------- SLIDE 6 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","Challenge Three: Operational Responsibilities Overlap")
tb,tf=tx(s,M,1.85,W-2*M,0.5); para(tf,"As campuses multiply, routine responsibilities become more complex.",16,MUTED,CA,first=True)
qs=["Who owns student recruitment?","Who is accountable for campus performance?","Who develops local partnerships?","Who identifies new campus opportunities?","Who ensures regional activities work together?"]
for i,q in enumerate(qs):
    yy=2.5+i*0.66
    tb,tf=tx(s,M,yy,8.4,0.5); para(tf,q,16,INK,CA,first=True)
    if i<4: hline(s,M,yy+0.58,8.4)
rect(s,M,6.05,W-2*M,0.9,NAVY)
tb,tf=tx(s,M+0.35,6.05,W-2*M-0.7,0.9); para(tf,"When several departments share responsibility, overall accountability becomes unclear. Each region needs one leader accountable for its combined results.",14.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 7 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","Challenge Four: National Leadership Can Become a Bottleneck")
colW=(W-2*M-0.5)/2
rect(s,M,2.0,colW,3.6,WHITE)
tb,tf=tx(s,M+0.35,2.25,colW-0.7,0.5); para(tf,"The risk",13,GOLD_D,CA,bold=True,first=True)
tb,tf=tx(s,M+0.35,2.85,colW-0.7,2.5); para(tf,"Growth increases the number of operational decisions, relationships and exceptions requiring attention. If too many routine decisions depend on national leadership, expansion may outpace management capacity.",16,INK,CA,first=True)
rx=M+colW+0.5
rect(s,rx,2.0,colW,3.6,NAVY)
tb,tf=tx(s,rx+0.35,2.25,colW-0.7,0.5); para(tf,"The response",13,GOLD,CA,bold=True,first=True)
tb,tf=tx(s,rx+0.35,2.85,colW-0.7,2.5); para(tf,"The National Directors retain responsibility for spiritual direction, doctrine, national priorities and major institutional decisions. Routine ministry delivery is managed closer to where the work happens.",16,WHITE,CA,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 8 ----------------
s=S(); bg(s,PAPER); header(s,"Part 1 \u00b7 Why We Need to Change","The Case for a Different Operating Model")
rows=[("Activities coordinated through multiple national departments","Integrated regional responsibility"),
("Several leaders managing different aspects of one location","One Regional Coordinator accountable for regional results"),
("National leadership involved in routine operational decisions","Delegated authority within approved policies"),
("Separate local relationship structures","Coordinated regional engagement"),
("Expansion dependent on a few experienced individuals","Repeatable systems and developed regional leaders")]
xF=M; xT=M+6.05; cw=5.7
tb,tf=tx(s,xF,1.8,cw,0.4); para(tf,"FROM",13,MUTED,CA,bold=True,first=True)
tb,tf=tx(s,xT,1.8,cw,0.4); para(tf,"TO",13,GOLD_D,CA,bold=True,first=True)
hline(s,M,2.25,W-2*M)
for i,(a,b) in enumerate(rows):
    yy=2.5+i*0.72
    tb,tf=tx(s,xF,yy,5.5,0.62); para(tf,a,14.5,MUTED,CA,first=True)
    tb,tf=tx(s,xT,yy,cw,0.62); para(tf,b,14.5,NAVY,CA,bold=True,first=True)
    if i<4: hline(s,M,yy+0.66,W-2*M)
note(s,"Our proposed change is about how we organise responsibility, not whether existing work remains necessary.",M,6.2,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 9 ----------------
s=S(); bg(s,PAPER); header(s,"Part 2 \u00b7 Building on Our Earlier Thinking","Regionalisation Was Already Part of Our Thinking")
tb,tf=tx(s,M,1.9,W-2*M,0.5); para(tf,"At the 2025 Management Retreat, we introduced the distinction between campuses and regions:",15.5,MUTED,CA,first=True)
colW=(W-2*M-0.5)/2
rect(s,M,2.6,colW,2.6,WHITE)
tb,tf=tx(s,M+0.4,2.9,colW-0.8,0.6); para(tf,"Campuses",24,NAVY,GE,bold=True,first=True)
tb,tf=tx(s,M+0.4,3.6,colW-0.8,1.2); para(tf,"stabilise and express our ministry",18,INK,GE,italic=True,first=True)
rx=M+colW+0.5
rect(s,rx,2.6,colW,2.6,NAVY)
tb,tf=tx(s,rx+0.4,2.9,colW-0.8,0.6); para(tf,"Regions",24,WHITE,GE,bold=True,first=True)
tb,tf=tx(s,rx+0.4,3.6,colW-0.8,1.2); para(tf,"mentor and multiply our ministry",18,GOLD,GE,italic=True,first=True)
bullets(s,["The proposal develops that thinking into an organisational structure.","Campuses remain essential centres of training and ministry delivery.","Regions become responsible for developing leaders, strengthening campuses, building relationships and multiplying the work."],M,5.5,W-2*M,1.5,15)
footer_c(s,N[0])

# ---------------- SLIDE 10 ----------------
s=S(); bg(s,PAPER); header(s,"Part 2 \u00b7 Building on Our Earlier Thinking","From Strategic Thinking to Organisational Implementation")
tb,tf=tx(s,M,1.9,7.4,0.9); para(tf,"The 2025 expansion roadmap introduced regional leadership responsibilities, including:",15.5,MUTED,CA,first=True)
bullets(s,["Campus planting targets","Church planting targets","Leadership development pipelines","Regional partnerships","Relationships with ministerial and Christian organisations"],M,2.9,7.4,3.0,16)
rx=8.5; rw=W-M-rx
tb,tf=tx(s,rx,2.0,rw,0.5); para(tf,"Envisaged progression",13,GOLD_D,CA,bold=True,first=True)
steps=["Stabilisation","Role clarity","Leadership development","Multiplication readiness"]
for i,st in enumerate(steps):
    yy=2.6+i*0.92
    last=(i==len(steps)-1)
    rect(s,rx,yy,rw,0.62,NAVY if last else WHITE,line=NAVY if last else LINEC)
    tb,tf=tx(s,rx+0.15,yy,rw-0.3,0.62); para(tf,f"{i+1}.  {st}",13.5,WHITE if last else NAVY,CA,bold=True,first=True)
note(s,"We now need the reporting relationships, delegated authority and operating systems to make this practical.",M,6.2,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 11 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","The Proposed Operating Model")
rect(s,M,1.85,W-2*M,0.7,NAVY)
tb,tf=tx(s,M+0.2,1.85,4.5,0.7); para(tf,"National Directors",16,WHITE,CA,bold=True,first=True)
tb,tf=tx(s,M+4.5,1.85,W-2*M-4.5,0.7); para(tf,"Spiritual leadership \u00b7 doctrine \u00b7 institutional direction \u00b7 final oversight",13.5,"C9D2DA",CA,align=PP_ALIGN.RIGHT,first=True)
hline(s,W/2,2.55,0,GOLD,2)
pill=[("6","Regional Ministries","Ministry delivery and growth"),("4","Shared Services","Systems and specialist support"),("2","National Functions","Academic and strategic oversight")]
colW=(W-2*M-0.6)/3
for i,(num,lab,sub) in enumerate(pill):
    x=M+i*(colW+0.3)
    hline(s,x+colW/2,2.9,0,GOLD,2)
    rect(s,x,3.2,colW,2.3,WHITE)
    tb,tf=tx(s,x,3.35,colW,1.0); para(tf,num,54,GOLD_D,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.2,4.45,colW-0.4,0.6); para(tf,lab,16,NAVY,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.2,5.05,colW-0.4,0.4); para(tf,sub,12.5,MUTED,CA,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,M,5.9,W-2*M,0.5); para(tf,"Twelve leaders report directly to the National Directors. No intermediate management layer.",15,NAVY,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 12 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Preserving Our Strengths, Reorganising for Growth")
tb,tf=tx(s,M,1.85,W-2*M,0.9); para(tf,"We are not proposing that existing departmental responsibilities disappear. We propose redistributing them according to where accountability belongs.",16,INK,CA,first=True)
items=[("01","Regional delivery responsibilities move into Regional Ministries."),("02","Specialist expertise is consolidated into Shared Services."),("03","Academic standards remain nationally governed."),("04","Strategy and Vision 2040 receive dedicated national attention."),("05","Existing staff and institutional knowledge are retained and reassigned appropriately.")]
rowlist(s,[{"lead":a,"sub":b} for a,b in items],M,2.95,W-2*M,0.72)
note(s,"The work continues. The structure through which we deliver it changes.",M,6.5,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 13 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Bringing Ministry Delivery Closer to the Regions")
tb,tf=tx(s,M,1.85,8.2,0.9); para(tf,"Each Regional Ministry coordinates Rhema Nigeria's work within its geographical area. This includes:",15.5,MUTED,CA,first=True)
bullets(s,["Campus operations and training delivery","Student recruitment and local marketing","Business development and partnerships","Alumni, RMAI and partner relationships","REACH, CSSS, outreaches and missions","Campus expansion and leadership development","Regional budgets and performance"],M,2.85,7.6,3.4,15.5)
rx=8.7; rw=W-M-rx
for i,(a,b) in enumerate([("One","region"),("One","accountable leader"),("One","integrated ministry plan")]):
    yy=2.7+i*1.15
    mid=(i==1)
    rect(s,rx,yy,rw,0.95,NAVY if mid else WHITE,line=NAVY if mid else LINEC)
    tb,tf=tx(s,rx,yy+0.25,rw,0.5); 
    p=tf.paragraphs[0]; p.alignment=PP_ALIGN.CENTER
    r1=p.add_run(); r1.text=a+" "; r1.font.size=Pt(17); r1.font.bold=True; r1.font.name=GE; r1.font.color.rgb=C(GOLD if mid else GOLD_D)
    r2=p.add_run(); r2.text=b; r2.font.size=Pt(17); r2.font.bold=True; r2.font.name=GE; r2.font.color.rgb=C(WHITE if mid else NAVY)
footer_c(s,N[0])

# ---------------- SLIDE 14 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Six Regions. Six Substantial Ministry Operations.")
tb,tf=tx(s,M,1.85,W-2*M,1.1); para(tf,"Each Regional Coordinator should develop the capacity to lead a substantial ministry operation, comparable in operational scope to RHEMA country-level operations elsewhere in West Africa. This does not imply equal institutional rank or independent national authority.",15.5,MUTED,CA,first=True)
caps=[("Lead","multiple campuses and ministry initiatives"),("Develop","leaders who can assume greater responsibilities"),("Manage","substantial budgets and teams"),("Build","relationships with churches and other organisations"),("Deliver","measurable progress towards Vision 2040")]
for i,(lead,sub) in enumerate(caps):
    yy=3.1+i*0.62
    tb,tf=tx(s,M,yy,0.6,0.4); para(tf,lead,15,GOLD_D,CA,bold=True,first=True)
    tb,tf=tx(s,M+0.7,yy,9.8,0.4); para(tf,sub,15,INK,CA,first=True)
    if i<4: hline(s,M,yy+0.52,10.5)
note(s,"We are developing leaders who can multiply ministry, rather than merely supervise activities.",M,6.45,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 15 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Six Regional Ministries")
regions=[("North Central","Including the Federal Capital Territory"),("North East",""),("North West",""),("South East",""),("South South",""),("South West","")]
cw=(W-2*M-0.4)/3; ch=1.5; gx=0.2; gy=0.3; x0=M; y0=2.0
for i,(name,sub) in enumerate(regions):
    col=i%3; row=i//3
    x=x0+col*(cw+gx); y=y0+row*(ch+gy)
    rect(s,x,y,cw,ch,WHITE,line=LINEC)
    tb,tf=tx(s,x+0.25,y+0.2,cw-0.5,0.55); para(tf,name,18,NAVY,CA,bold=True,first=True)
    hline(s,x+0.25,y+0.78,0.5,GOLD,2)
    if sub:
        tb,tf=tx(s,x+0.25,y+0.85,cw-0.5,0.5); para(tf,sub,12.5,MUTED,CA,first=True)
tb,tf=tx(s,M,5.6,W-2*M,0.7); para(tf,"Each region follows Nigeria's established geopolitical boundaries. The boundaries define operational accountability, not exclusive territorial rights.",15,INK,CA,first=True)
rect(s,M,6.35,W-2*M,0.5,NAVY)
tb,tf=tx(s,M,6.35,W-2*M,0.5); para(tf,"All six Regional Ministries remain part of one Rhema Nigeria, under the National Directors.   See Appendix A for the state-by-state allocation.",13.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 16 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Shared Services Exist to Serve Regional Ministries")
tb,tf=tx(s,M,1.85,W-2*M,0.9); para(tf,"Regional Ministries must have the authority and resources to deliver results. Shared Services provide the expertise, systems and standards that enable them to do so.",15.5,MUTED,CA,first=True)
items=[("01","Regional Coordinators manage their regional teams."),("02","Shared Services establish national professional standards."),("03","Shared Services support regional operations."),("04","Shared Services do not create parallel reporting lines over regional personnel."),("05","Disagreements are resolved through approved policies and, where necessary, the National Directors.")]
rowlist(s,[{"lead":a,"sub":b} for a,b in items],M,2.9,W-2*M,0.7)
note(s,"Shared Services should strengthen regional accountability, not compete with it.",M,6.5,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 17 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Four Shared Services Groups and Two National Functions")
rows=[("People & Corporate Services","Human resources, administration, employment policies and corporate support",True),
("Technology, Data & Business Systems","Technology platforms, data, automation and business systems",True),
("Finance, Treasury & Asset Management","Accounting, treasury, financial controls, budgets and asset stewardship",True),
("Media & Marketing","Brand standards, national communications, publishing and marketing support",True),
("Academic Affairs","Curriculum, instructor development, academic standards and quality assurance",False),
("Strategy & Vision 2040","Strategic planning, workstream coordination and performance monitoring",False)]
tb,tf=tx(s,M,1.8,4.6,0.4); para(tf,"Unit",13,MUTED,CA,bold=True,first=True)
tb,tf=tx(s,M+4.9,1.8,6,0.4); para(tf,"Principal responsibility",13,MUTED,CA,bold=True,first=True)
hline(s,M,2.2,W-2*M)
for i,(a,b,ss) in enumerate(rows):
    yy=2.35+i*0.66
    tb,tf=tx(s,M,yy,4.7,0.55); para(tf,a,14.5,NAVY if ss else GOLD_D,CA,bold=True,first=True)
    tb,tf=tx(s,M+4.9,yy,W-2*M-4.9,0.55); para(tf,b,13.5,INK,CA,first=True)
    if i<5: hline(s,M,yy+0.6,W-2*M)
note(s,"The first four are Shared Services Groups. The last two are National Functions.",M,6.4,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 18 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","FLP Publishing, Printing and Distribution")
tb,tf=tx(s,M,1.85,W-2*M,0.5); para(tf,"Faith Library Publications illustrates how national and regional responsibilities can be separated.",15,MUTED,CA,first=True)
colW=(W-2*M-0.5)/2
rect(s,M,2.5,colW,2.9,NAVY)
tb,tf=tx(s,M+0.35,2.7,colW-0.7,0.5); para(tf,"National \u00b7 Media & Marketing",15,WHITE,CA,bold=True,first=True)
bullets(s,["Publishing coordination","Printing and production","Brand and publication standards","National campaigns and marketing materials"],M+0.35,3.25,colW-0.7,2.0,13.5,WHITE)
rx=M+colW+0.5
rect(s,rx,2.5,colW,2.9,WHITE)
tb,tf=tx(s,rx+0.35,2.7,colW-0.7,0.5); para(tf,"Regional \u00b7 Regional Ministries",15,NAVY,CA,bold=True,first=True)
bullets(s,["Local sales and distribution","Church and ministry relationships","Regional sales targets","Local market development"],rx+0.35,3.25,colW-0.7,2.0,13.5)
tb,tf=tx(s,M,5.6,W-2*M,0.5); para(tf,"Finance provides financial controls, inventory accountability and reporting standards.",13.5,MUTED,CA,italic=True,align=PP_ALIGN.CENTER,first=True)
rect(s,M,6.25,W-2*M,0.55,GOLD)
tb,tf=tx(s,M,6.25,W-2*M,0.55); para(tf,"National production.  Regional market development.",16,NAVY,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 19 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Our Proposed Leadership Structure")
ndW=5.2; ndX=(W-ndW)/2
rect(s,ndX,1.8,ndW,0.7,NAVY)
tb,tf=tx(s,ndX,1.8,ndW,0.7); para(tf,"National Directors",16,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
hline(s,W/2,2.5,0,GOLD,2)
groups=[("REGIONAL COORDINATORS",["1. North Central","2. North East","3. North West","4. South East","5. South South","6. South West"],NAVY),
("SHARED SERVICES HEADS",["7. People & Corporate Services","8. Technology, Data & Business Systems","9. Finance, Treasury & Asset Management","10. Media & Marketing"],GOLD_D),
("NATIONAL FUNCTIONAL HEADS",["11. Academic Affairs","12. Strategy & Vision 2040"],NAVY)]
gw=(W-2*M-0.6)/3; gy=2.95
for gi,(title,items2,tone) in enumerate(groups):
    x=M+gi*(gw+0.3)
    hline(s,x+gw/2,2.5,0,GOLD,2)
    tb,tf=tx(s,x,gy,gw,0.4); para(tf,title,12.5,tone if tone!=GOLD_D else GOLD_D,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    for i,it in enumerate(items2):
        yy=gy+0.55+i*0.5
        rect(s,x+0.2,yy,gw-0.4,0.42,WHITE,line=LINEC)
        tb,tf=tx(s,x+0.3,yy,gw-0.6,0.42); para(tf,it,12,INK,CA,first=True)
tb,tf=tx(s,M,6.5,W-2*M,0.5); para(tf,"All twelve leaders report directly to the National Directors.  The model does not introduce National Coordinators above the regions.",14,NAVY,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 20 ----------------
s=S(); bg(s,PAPER); header(s,"Part 3 \u00b7 The Proposed Structure","Why Direct Reporting Matters")
adv=[("Clear accountability","Every leader owns a defined area of responsibility."),
("Faster escalation","Regional and national leaders bring significant matters directly to the National Directors."),
("Leadership development","Regional Coordinators participate directly in national leadership discussions."),
("Less organisational complexity","We avoid introducing another management layer between the National Directors and ministry delivery.")]
cw=(W-2*M-0.4)/2; chh=1.7; gx=0.2; gy=0.3; x0=M; y0=2.0
for i,(a,b) in enumerate(adv):
    col=i%2; row=i//2
    x=x0+col*(cw+gx); y=y0+row*(chh+gy)
    rect(s,x,y,cw,chh,WHITE,line=LINEC)
    tb,tf=tx(s,x+0.3,y+0.2,0.7,0.6); para(tf,str(i+1).zfill(2),30,GOLD_D,GE,bold=True,first=True)
    tb,tf=tx(s,x+1.0,y+0.25,cw-1.3,0.5); para(tf,a,16.5,NAVY,CA,bold=True,first=True)
    tb,tf=tx(s,x+0.3,y+0.9,cw-0.6,0.7); para(tf,b,13,MUTED,CA,first=True)
note(s,"Direct reporting must be supported by clear authority limits and disciplined management routines.",M,6.5,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 21 ----------------
s=S(); bg(s,PAPER); header(s,"Part 4 \u00b7 Governance and Implementation","How We Will Manage Twelve Direct Reports")
tb,tf=tx(s,M,1.85,W-2*M,0.5); para(tf,"The proposed model requires a deliberate leadership rhythm.",15.5,MUTED,CA,first=True)
items=[("01","Annual plans and approved budgets for all twelve units."),("02","Monthly performance scorecards."),("03","Regular leadership reviews focused on results, risks and decisions."),("04","Delegated authority for routine operational matters."),("05","Exception-based escalation for significant issues."),("06","Shared systems that make performance visible.")]
rowlist(s,[{"lead":a,"sub":b} for a,b in items],M,2.5,W-2*M,0.62)
rect(s,M,6.35,W-2*M,0.55,NAVY)
tb,tf=tx(s,M,6.35,W-2*M,0.55); para(tf,"Manage through agreed priorities, accountability and oversight, not routine operational intervention.",14.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 22 ----------------
s=S(); bg(s,PAPER); header(s,"Part 4 \u00b7 Governance and Implementation","What Must Remain with the National Directors?")
bullets(s,["Spiritual direction and doctrinal integrity.","National strategy and institutional priorities.","Approval of major policies and significant commitments.","Senior leadership appointments.","Major expansion decisions.","Institutional relationships requiring national representation.","Final resolution of significant organisational disputes."],M,1.95,8.0,4.2,15)
rx=9.0; rw=W-M-rx
rect(s,rx,1.95,rw,1.7,WHITE)
tb,tf=tx(s,rx+0.3,2.08,rw-0.6,0.4); para(tf,"Regional Coordinators",13,GOLD_D,CA,bold=True,first=True)
tb,tf=tx(s,rx+0.3,2.5,rw-0.6,1.05); para(tf,"exercise operational authority within approved policies, budgets and delegated limits.",13,INK,CA,first=True)
rect(s,rx,3.85,rw,1.7,NAVY)
tb,tf=tx(s,rx+0.3,3.98,rw-0.6,0.4); para(tf,"Academic Affairs",13,GOLD,CA,bold=True,first=True)
tb,tf=tx(s,rx+0.3,4.4,rw-0.6,1.05); para(tf,"retains authority over academic standards and teaching eligibility.",13,WHITE,CA,first=True)
note(s,"See Appendix B for the proposed reporting and authority framework.",M,6.4,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 23 ----------------
s=S(); bg(s,PAPER); header(s,"Part 4 \u00b7 Governance and Implementation","Instructor Development: National Standards, Regional Delivery")
colW=(W-2*M-0.5)/2
rect(s,M,1.95,colW,3.5,NAVY)
tb,tf=tx(s,M+0.35,2.15,colW-0.7,0.45); para(tf,"Academic Affairs will",15,GOLD,CA,bold=True,first=True)
bullets(s,["Establish instructor selection and training standards.","Assess and authorise instructors.","Approve subject-specific teaching eligibility.","Monitor academic quality.","Maintain a national instructor development framework."],M+0.35,2.65,colW-0.7,2.7,13.5,WHITE)
rx=M+colW+0.5
rect(s,rx,1.95,colW,3.5,WHITE)
tb,tf=tx(s,rx+0.35,2.15,colW-0.7,0.45); para(tf,"Regional Coordinators will",15,GOLD_D,CA,bold=True,first=True)
bullets(s,["Identify potential instructors.","Facilitate mentoring and supervised teaching.","Deploy authorised instructors.","Manage regional teaching schedules.","Address local staffing requirements."],rx+0.35,2.65,colW-0.7,2.7,13.5)
rect(s,M,5.75,W-2*M,0.7,GOLD)
tb,tf=tx(s,M,5.75,W-2*M,0.7); para(tf,"Regional Ministries manage instructors.  Academic Affairs determines their eligibility to teach.",15,NAVY,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
footer_c(s,N[0])

# ---------------- SLIDE 24 ----------------
s=S(); bg(s,PAPER); header(s,"Part 4 \u00b7 Governance and Implementation","Implementation Priorities")
tb,tf=tx(s,M,1.85,W-2*M,0.5); para(tf,"A managed transition will conclude on 30 March 2027.",15.5,MUTED,CA,first=True)
steps=[("Approve the operating model","Confirm the six regions, four Shared Services Groups and two National Functions."),
("Define authority and accountability","Finalise job descriptions, reporting relationships, delegated authority and performance measures."),
("Prepare the leadership and staffing transition","Determine appointments, staff assignments, budgets and continuity arrangements."),
("Establish operating systems","Introduce reporting dashboards, leadership routines, academic quality controls and regional planning."),
("Complete the transition","Transfer agreed responsibilities and activate the new reporting arrangements by 30 March 2027.")]
n=5; cw=(W-2*M)/n; x0=M; y0=2.6
hline(s,x0+cw/2,y0+0.55,(n-1)*cw,LINEC,2)
for i,(a,b) in enumerate(steps):
    x=x0+i*cw
    last=(i==n-1)
    oval(s,x+cw/2-0.28,y0+0.27,0.56,0.56,GOLD if last else NAVY)
    tb,tf=tx(s,x+cw/2-0.28,y0+0.32,0.56,0.46); para(tf,str(i+1),16,NAVY if last else WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.1,y0+1.0,cw-0.2,0.9); para(tf,a,13.5,NAVY,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.12,y0+1.9,cw-0.24,2.0); para(tf,b,11.5,MUTED,CA,align=PP_ALIGN.CENTER,first=True)
note(s,"Existing departments will continue their responsibilities during the transition to protect ministry continuity.",M,6.5,11.5)
footer_c(s,N[0])

# ---------------- SLIDE 25 ----------------
s=S(); bg(s,NAVY)
tb,tf=tx(s,M,1.1,9,0.4); para(tf,"DECISION REQUIRED",14,GOLD,CA,bold=True,first=True)
tb,tf=tx(s,M,1.65,11,0.6); para(tf,"We request approval in principle to establish:",22,WHITE,GE,first=True)
blocks=[("6","Regional Ministries"),("4","Shared Services Groups"),("2","National Functions")]
cw=3.4; gap=0.4; x0=(W-(3*cw+2*gap))/2
for i,(num,lab) in enumerate(blocks):
    x=x0+i*(cw+gap)
    rect(s,x,2.6,cw,1.9,NAVY2)
    tb,tf=tx(s,x,2.7,cw,1.0); para(tf,num,56,GOLD,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.2,3.75,cw-0.4,0.6); para(tf,lab,15,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,M,4.75,W-2*M,0.5); para(tf,"All twelve leaders will report directly to the National Directors.",15.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,M+1.2,5.35,W-2*M-2.4,0.9); para(tf,"Subject to approval, the Head of AfterGrad Care, Outreaches and Expansion will work with Human Resources to prepare the detailed organisational structure and phased implementation plan.",13.5,"B9C3CC",CA,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,M,6.35,W-2*M,0.5); para(tf,"Transition completion: 30 March 2027.",16,GOLD,GE,bold=True,align=PP_ALIGN.CENTER,first=True)
footer(s,25,True)

# ---------------- APPENDIX A (26) ----------------
s=S(); bg(s,PAPER); header(s,"Appendix A","Geographical Boundaries")
rows=[("North Central","Benue, Kogi, Kwara, Nasarawa, Niger, Plateau, FCT"),
("North East","Adamawa, Bauchi, Borno, Gombe, Taraba, Yobe"),
("North West","Jigawa, Kaduna, Kano, Katsina, Kebbi, Sokoto, Zamfara"),
("South East","Abia, Anambra, Ebonyi, Enugu, Imo"),
("South South","Akwa Ibom, Bayelsa, Cross River, Delta, Edo, Rivers"),
("South West","Ekiti, Lagos, Ogun, Ondo, Osun, Oyo")]
tb,tf=tx(s,M,1.8,3.2,0.4); para(tf,"Region",13,MUTED,CA,bold=True,first=True)
tb,tf=tx(s,M+3.4,1.8,8,0.4); para(tf,"States and Territory",13,MUTED,CA,bold=True,first=True)
hline(s,M,2.2,W-2*M)
for i,(a,b) in enumerate(rows):
    yy=2.35+i*0.7
    if i%2==0: rect(s,M,yy-0.05,W-2*M,0.62,ROWBAND)
    tb,tf=tx(s,M,yy,3.3,0.5); para(tf,a,15,NAVY,CA,bold=True,first=True)
    tb,tf=tx(s,M+3.4,yy,W-2*M-3.4,0.5); para(tf,b,14,INK,CA,first=True)
footer(s,26,False)

# ---------------- APPENDIX B (27) ----------------
s=S(); bg(s,PAPER); header(s,"Appendix B","Reporting and Authority Model")
rows=[("Spiritual direction and doctrine","National Directors"),
("Regional operations and personnel","Regional Coordinators"),
("Regional budgets","Regional Coordinators, within approved limits"),
("National HR policies","People & Corporate Services"),
("Financial controls","Finance, Treasury & Asset Management"),
("Technology and data standards","Technology, Data & Business Systems"),
("Branding and national communications","Media & Marketing"),
("Academic standards and instructor authorisation","Academic Affairs"),
("Vision 2040 monitoring","Strategy & Vision 2040"),
("Major commitments and expansion approvals","National Directors, subject to applicable requirements")]
tb,tf=tx(s,M,1.72,6.4,0.4); para(tf,"Decision area",12.5,MUTED,CA,bold=True,first=True)
tb,tf=tx(s,M+6.6,1.72,6,0.4); para(tf,"Accountable authority",12.5,MUTED,CA,bold=True,first=True)
hline(s,M,2.1,W-2*M)
for i,(a,b) in enumerate(rows):
    yy=2.22+i*0.4
    if i%2==0: rect(s,M,yy-0.04,W-2*M,0.4,ROWBAND)
    tb,tf=tx(s,M,yy,6.5,0.36); para(tf,a,12.5,INK,CA,first=True)
    tb,tf=tx(s,M+6.6,yy,W-2*M-6.6,0.36); para(tf,b,12.5,NAVY,CA,bold=True,first=True)
rect(s,M,6.4,W-2*M,0.55,NAVY)
tb,tf=tx(s,M,6.4,W-2*M,0.55); para(tf,"Governing principle: authority must accompany accountability, without compromising national standards or institutional oversight.",12.5,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer(s,27,False)

# ---------------- APPENDIX C (28) ----------------
s=S(); bg(s,PAPER); header(s,"Appendix C","Instructor Development and Academic Quality")
steps=[("Identification","Regional Coordinators recommend potential instructors."),
("Preparation","Academic Affairs delivers instructor training."),
("Supervised Teaching","Candidates receive practical experience and assessment."),
("Authorisation","Academic Affairs approves subject-specific teaching eligibility."),
("Continuing Development","Regions provide opportunities while Academic Affairs monitors quality.")]
n=5; cw=(W-2*M)/n; x0=M; y0=2.0
hline(s,x0+cw/2,y0+0.4,(n-1)*cw,LINEC,2)
for i,(a,b) in enumerate(steps):
    x=x0+i*cw
    oval(s,x+cw/2-0.24,y0+0.16,0.48,0.48,NAVY)
    tb,tf=tx(s,x+cw/2-0.24,y0+0.2,0.48,0.4); para(tf,str(i+1),15,WHITE,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.1,y0+0.8,cw-0.2,0.7); para(tf,a,14,NAVY,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
    tb,tf=tx(s,x+0.14,y0+1.6,cw-0.28,2.0); para(tf,b,12,MUTED,CA,align=PP_ALIGN.CENTER,first=True)
rect(s,M,5.5,W-2*M,0.7,WHITE,line=LINEC)
tb,tf=tx(s,M+0.3,5.5,W-2*M-0.6,0.7); para(tf,"The national instructor register tracks qualifications, authorised subjects, teaching assignments, evaluations and development needs.",13.5,NAVY,GE,italic=True,align=PP_ALIGN.CENTER,first=True)
tb,tf=tx(s,M,6.4,W-2*M,0.5); para(tf,"Campus expansion plans should demonstrate adequate instructor capacity before approval.",14,GOLD_D,CA,bold=True,align=PP_ALIGN.CENTER,first=True)
footer(s,28,False)

OUT="decks/Rhema_Vision2040_Organising.pptx"
prs.save(OUT)
print("saved",OUT,"slides",len(prs.slides._sldIdLst))
