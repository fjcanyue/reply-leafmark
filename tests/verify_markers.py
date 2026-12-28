from pathlib import Path
import fitz,json
from PIL import Image,ImageChops,ImageDraw
p=Path(__file__).parent/'output'
rects=json.loads((p/'marker-rects.json').read_text())
with fitz.open(p/'marker-input.pdf') as a,fitz.open(p/'marker-output.pdf') as b:
    assert len(a)==len(b)==28
    assert [r[2] for r in b.get_toc()]==[r['page']+1 for r in rects]
    assert len(b.get_toc())==44
    for i,(x,y) in enumerate(zip(a,b)):
        scale=3
        ap=x.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False)
        bp=y.get_pixmap(matrix=fitz.Matrix(scale,scale),alpha=False)
        im1=Image.frombytes('RGB',(ap.width,ap.height),ap.samples)
        im2=Image.frombytes('RGB',(bp.width,bp.height),bp.samples)
        diff=ImageChops.difference(im1,im2)
        draw=ImageDraw.Draw(diff)
        for r in [r for r in rects if r['page']==i]:
            left,top,right,bottom=(r['x']*scale,(x.rect.height-r['y']-r['h'])*scale,(r['x']+r['w'])*scale,(x.rect.height-r['y'])*scale)
            # No residual bars inside the marked white rectangle.
            cropped=im2.crop((round(left+2),round(top+2),round(right-2),round(bottom-2)))
            assert min(min(c) for c in cropped.getextrema())>=250,(i,r['id'],cropped.getextrema())
            draw.rectangle((int(left)-3,int(top)-3,int(right)+3,int(bottom)+3),fill=(0,0,0))
        assert not diff.getbbox(),(i,diff.getbbox())
print('PASS: 44 bookmarks, all bars erased, 28 pages pixel-identical outside tag rectangles.')
