"""Render actual PDF pages and a schematic sidebar using the PDF's bookmark tree."""
from pathlib import Path
import fitz
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/'docs'/'assets'
pdf=fitz.open(ASSETS/'placeholder-output.pdf')
assert len(pdf)==3
toc=pdf.get_toc()
assert len(toc)==11 and [r[2] for r in toc]==[1,1,1,1,2,2,2,3,3,3,3]
assert all('cgp-outline.invalid' not in (l.get('uri') or '') for p in pdf for l in p.get_links())
assert all(len(p.get_text())>30 for p in pdf)
pages=[]
for i,p in enumerate(pdf):
    pix=p.get_pixmap(matrix=fitz.Matrix(1.6,1.6),alpha=False)
    im=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
    pages.append(im)
    if i==0:im.save(ASSETS/'preview-page-1.png',optimize=True)
# Neutral contact sheet; no fictional browser chrome or fake UI.
tw=480; th=round(tw*pages[0].height/pages[0].width)
sheet=Image.new('RGB',(3*tw+4*22,th+44),'#e7ebf0');d=ImageDraw.Draw(sheet)
for i,page in enumerate(pages):
    x=22+i*(tw+22);y=22
    d.rectangle((x-1,y-1,x+tw,y+th),outline='#cbd3dc',width=1)
    sheet.paste(page.resize((tw,th),Image.Resampling.LANCZOS),(x,y))
sheet.save(ASSETS/'preview-overview.png',optimize=True)
# Schematic navigation panel: titles and page numbers are extracted from the
# actual final PDF, not hand-invented. The right side is an actual PDF render.
fontroot=Path('/usr/share/fonts/truetype/dejavu')
try:
    f=ImageFont.truetype(str(fontroot/'DejaVuSans.ttf'),16)
    b=ImageFont.truetype(str(fontroot/'DejaVuSans-Bold.ttf'),21)
    small=ImageFont.truetype(str(fontroot/'DejaVuSans.ttf'),13)
except OSError:
    f=ImageFont.load_default(size=16);b=ImageFont.load_default(size=21);small=ImageFont.load_default(size=13)
w,h=1150,862
side=Image.new('RGB',(w,h),'#e7ebf0');dr=ImageDraw.Draw(side)
dr.rectangle((0,0,322,h),fill='#ffffff')
dr.text((24,25),'Bookmarks',font=b,fill='#18283b')
dr.text((24,61),'Actual PDF outline',font=small,fill='#64748b')
dr.line((24,91,298,91),fill='#dce1e7',width=1)
y=111
for depth,title,pagenum in toc:
    if depth==1:
        dr.rounded_rectangle((14,y-5,306,y+28),radius=4,fill='#edf1f5')
    x=26+(depth-1)*17
    dr.text((x,y),title,font=f,fill='#253449')
    dr.text((292,y),str(pagenum),font=small,fill='#64748b',anchor='rt')
    y+=39
pw=574;ph=round(pw*pages[0].height/pages[0].width)
side.paste(pages[0].resize((pw,ph),Image.Resampling.LANCZOS),(322+(w-322-pw)//2,25))
side.save(ASSETS/'preview-bookmarks.png',optimize=True)
print('Verified PDF, rendered pages and outline tree:',len(toc),'bookmarks')
