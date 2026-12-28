"""Generate a synthetic A4 layout sample, not a browser-export capture.

All content is invented placeholder text, labels and numbers. The temporary
tags use the same format as the userscript; add-outline.cjs applies the actual
project's PDF analysis and bookmark writer.
"""
from pathlib import Path
import json
import math
from io import BytesIO
from PIL import Image, ImageDraw
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor, white
from reportlab.lib.utils import ImageReader
from reportlab.lib.units import mm

HERE = Path(__file__).resolve().parent
WORK = HERE / ".work"
WORK.mkdir(exist_ok=True)
TOKEN = "a19b72c4"  # deterministic synthetic fixture, never actual user data
W, H = A4
M = 16 * mm
CW = W - 2 * M
INK = "#202832"
HEAD = "#18283b"
MUTED = "#53606e"
LINE = "#dce1e7"
C = canvas.Canvas(str(WORK / "placeholder-tagged.pdf"), pagesize=A4, pageCompression=1, invariant=1)
C.setTitle("Placeholder PDF")
C.setAuthor("Synthetic example")
C.setSubject("Generated placeholder layout and bookmark test")
headings = []
page = 0


def color(s):
    return HexColor(s)


def rect(x, top, w, h, fill="#ffffff", stroke=None, radius=0):
    C.setFillColor(color(fill))
    C.setStrokeColor(color(stroke or fill))
    C.setLineWidth(.7)
    if radius:
        C.roundRect(x, H-top-h, w, h, radius, stroke=int(bool(stroke)), fill=1)
    else:
        C.rect(x, H-top-h, w, h, stroke=int(bool(stroke)), fill=1)


def text(x, top, value, size=11, font="Helvetica", fill=INK):
    C.setFont(font, size)
    C.setFillColor(color(fill))
    C.drawString(x, H-top-size*.82, value)


def center(x, top, value, size=11, font="Helvetica", fill=INK):
    C.setFont(font, size)
    C.setFillColor(color(fill))
    C.drawCentredString(x, H-top-size*.82, value)


def line(x1, t1, x2, t2, stroke=LINE, width=.8):
    C.setStrokeColor(color(stroke))
    C.setLineWidth(width)
    C.line(x1, H-t1, x2, H-t2)


def tag_bits(i):
    raw = TOKEN + f"{i:04x}"
    crc = 0xA7
    for b in bytes.fromhex(raw):
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ (0x07 if crc & 128 else 0)) & 255
    return "11101011" + "".join(f"{int(c, 16):04b}" for c in raw+f"{crc:02x}") + "11010111"


def heading(top, title, rank):
    size = {1: 19.25, 2: 15.4, 3: 13.2}[rank]
    text(M, top, title, size, "Helvetica-Bold", HEAD)
    i = len(headings)
    headings.append({"rank": rank, "title": title, "markerToken": TOKEN, "expectedPage": page})
    width, height = 26*mm, 2.4*mm
    x, y = W-M-width, top+2
    rect(x, y, width, height)
    unit = width/76
    for j, b in enumerate(tag_bits(i)):
        if b == "1":
            rect(x+(j+2)*unit, y+1, unit+.001, height-2, "#000000")
    # Exact link annotation spans a deliberate white quiet zone.
    C.linkURL(f"https://cgp-outline.invalid/v37/{TOKEN}/{i}", (x,H-y-height,x+width,H-y), relative=0, thickness=0)


def para(top, lines):
    for n, value in enumerate(lines):
        text(M, top+n*17.6, value)


def arrow(x1, t1, x2, t2, stroke="#8495a8"):
    line(x1,t1,x2,t2,stroke,1.4)
    a=math.atan2(t2-t1,x2-x1)
    for angle in (a+2.6,a-2.6):
        line(x2,t2,x2+6*math.cos(angle),t2+6*math.sin(angle),stroke,1.4)


def code(top, items):
    row_h=13.3
    height=24+len(items)*row_h+10
    rect(M,top,CW,height,"#f8fafc","#d8dfe7",5)
    rect(M+1,top+1,CW-2,21,"#f0f3f6",radius=3)
    text(M+10,top+7,"text",8.5,"Helvetica-Bold",MUTED)
    for n,item in enumerate(items):
        text(M+10,top+28+n*row_h,item,9,"Courier", "#285c93" if n%5==0 else "#24292f")
    return height


heading(46, "A. Placeholder", 1)
para(78, ["Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
          "Nunc vitae lorem ipsum, AAA BBB CCC DDD EEE FFF.",
          "Lorem ipsum dolor sit amet, AAA BBB CCC."])
for i,v in enumerate(["AAA / BBB / CCC", "DDD / EEE / FFF", "GGG / HHH / III"]):
    text(M+8,142+i*19,"•",11,fill=MUTED)
    text(M+22,142+i*19,v)
heading(215,"A.1  Placeholder table",2)
cols=[.18,.27,.2,.2,.15]; xs=[M]
for w in cols:xs.append(xs[-1]+CW*w)
rows=[["ID","AAA","BBB","CCC","DDD"]]+[[f"A-{i:02}",f"XXX-{i:02}",f"{i*12:03}",f"{i*8:03}",f"{i*3:02}"] for i in range(1,8)]
for i,row in enumerate(rows):
    for j,value in enumerate(row):
        rect(xs[j],247+i*26,xs[j+1]-xs[j],26,"#edf1f5" if i==0 else ("#ffffff" if i%2 else "#f8fafc"),LINE)
        text(xs[j]+8,255+i*26,value,9.8,"Helvetica-Bold" if i==0 else "Helvetica")
heading(482,"A.2  Placeholder formula",2)
rect(M,513,CW,55,"#f7f9fb",LINE,5)
center(W/2,521,"x + y",12)
line(W/2-25,538,W/2+25,538,INK,1)
center(W/2,543,"2",11)
heading(595,"A.3  Placeholder list",2)
for i in range(4):
    text(M+8,624+24*i,f"{i+1}.")
    text(M+26,624+24*i,"Lorem ipsum " + ("AAA BBB CCC DDD " if i%2==0 else "XXX YYY ZZZ ") + "...")
rect(M,733,CW,44,"#f4f6f8",radius=4)
text(M+12,745,"Lorem ipsum · AAA / BBB / CCC",10.5,fill=MUTED)
C.linkURL("https://example.com",(M+12,H-767,M+205,H-744),relative=0,thickness=0)
C.showPage()
page += 1

heading(46,"B. Placeholder code",1)
para(78,["Lorem ipsum dolor sit amet, AAA BBB CCC."])
heading(113,"B.1  Placeholder block",2)
items=["demo/","|-- aaa/"]
for i in range(1,15):
    items.append(f"|   |-- item_{i:02}.txt")
items.extend(["|-- bbb/"]+[f"|   |-- item_{i:02}.txt" for i in range(15,29)]+["|-- ccc/","|   |-- xxx.txt","|   |-- yyy.txt","|   `-- zzz.txt","`-- end.txt  # END"])
code(145,items)
heading(680,"B.2  Placeholder cells",2)
for n in range(3):
    x=M+n*(CW/3)
    rect(x,711,CW/3-8,54,"#f5f7fa",LINE,5)
    center(x+(CW/3-8)/2,723,f"{chr(65+n)}-0{n+1}",10.5,"Helvetica-Bold")
    center(x+(CW/3-8)/2,742,f"000{n+1}",11,fill=MUTED)
C.showPage()
page += 1

heading(46,"C. Placeholder visuals",1)
heading(85,"C.1  Placeholder diagram",2)
nodes=[(M+18,145,130,48,"AAA"),(W/2-65,145,130,48,"BBB"),(W-M-148,145,130,48,"CCC"),(W/2-65,236,130,48,"DDD")]
rect(M,117,CW,184,"#fbfcfd",LINE,7)
for x,y,w,h,label in nodes:
    rect(x,y,w,h,"#e7eff8" if label!="DDD" else "#e8f4ed","#b4c5d7",6)
    center(x+w/2,y+18,label,11,"Helvetica-Bold")
arrow(nodes[0][0]+130,169,nodes[1][0]-2,169)
arrow(nodes[1][0]+130,169,nodes[2][0]-2,169)
arrow(W/2,193,W/2,234)
heading(324,"C.2  Placeholder image",2)
# Pure synthetic PNG; charts are geometric shapes, not real data.
im=Image.new("RGB",(1500,410),"#ffffff")
d=ImageDraw.Draw(im)
d.rounded_rectangle((8,8,1492,402),radius=22,fill="#f9fafc",outline="#c9d0d8",width=3)
for i in range(5):
    d.line((92,60+i*70,1435,60+i*70),fill="#dce1e7",width=2)
for i,val in enumerate([51,76,43,85,59,68]):
    x=135+i*218
    d.rounded_rectangle((x,344-val*3,x+119,344),radius=9,fill="#7a9dbf" if i%2==0 else "#b6cde2")
raw=BytesIO();im.save(raw,format="PNG")
raw.seek(0)
C.drawImage(ImageReader(raw),M,H-355-CW*410/1500,width=CW,height=CW*410/1500)
text(M,502,"AAA - 01 / 02 / 03 / 04 / 05 / 06",9.5,fill=MUTED)
heading(533,"C.3  Placeholder form",2)
rect(M,565,CW,132,"#fbfcfd",LINE,7)
for n,(label,val) in enumerate([("AAA","0123"),("BBB","0456")]):
    x=M+14+n*(CW/2)
    text(x,577,label,10.5,"Helvetica-Bold")
    rect(x,596,CW/2-29,29,"#ffffff","#c9d0d8",5)
    text(x+10,605,val,11)
for n,label in enumerate(["XXX","YYY","ZZZ"]):
    x=M+18+n*145
    if n==0:
        C.setFillColor(color("#285c93"));C.circle(x+6,H-651,6,stroke=0,fill=1)
        C.setFillColor(white);C.circle(x+6,H-651,2.6,stroke=0,fill=1)
    else:
        C.setStrokeColor(color("#8495a8"));C.setLineWidth(.9);C.circle(x+6,H-651,6,stroke=1,fill=0)
    text(x+19,646,label,10.5)
text(M+14,671,"Lorem ipsum / AAA BBB CCC",10,fill=MUTED)
rect(M,716,CW,52,"#f7f9fb",LINE,6)
rect(M+12,728,27,28,"#e2e8f0",radius=4)
center(M+25.5,738,"PDF",7.5,"Helvetica-Bold",MUTED)
text(M+50,729,"placeholder.pdf",11,"Helvetica-Bold",HEAD)
text(M+50,746,"PDF",9,fill=MUTED)
C.showPage()
C.save()
(WORK/"headings.json").write_text(json.dumps(headings,indent=2), encoding="utf-8")
print(f"Prepared {page+1} pages, {len(headings)} placeholder headings")
