from pathlib import Path
import fitz
from PIL import Image
import io, os
p=Path(__file__).parent/'output'
p.mkdir(exist_ok=True)
doc=fitz.open()
fontpath=os.getenv('CGP_CJK_FONT_REGULAR','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
bold=os.getenv('CGP_CJK_FONT_BOLD','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc')
image=Image.new('RGB',(160,100),(230,240,255))
for y in range(100):
    for x in range(160):
        if (x//15+y//15)%2:image.putpixel((x,y),(51,88,130))
buf=io.BytesIO();image.save(buf,format='PNG')
def add(pg,y,text,size=11,b=False,x=40):
    pg.insert_text((x,y),text,fontsize=size,fontname='CJKb' if b else 'CJKr',fontfile=bold if b else fontpath)
for i in range(4):
    pg=doc.new_page(width=595,height=842)
    add(pg,35,'Fixture document / page '+str(i+1),9)
    if i==0:
        add(pg,90,'一、占位标题 A',24,True);add(pg,130,'占位文字 AAA BBB。')
        add(pg,180,'同一页子标题',16,True);add(pg,205,'正文。')
        add(pg,245,'重复章节',10)
        add(pg,300,'第一段很长的标题',18,True);add(pg,324,'第二段续行',18,True)
        pg.insert_image(fitz.Rect(40,380,240,505),stream=buf.getvalue())
        pg.insert_link({'kind':fitz.LINK_URI,'from':fitz.Rect(40,530,160,552),'uri':'https://example.com/'})
    elif i==1:
        add(pg,90,'二、占位标题 B',22,True);add(pg,120,'├── config/');add(pg,145,'└── workflows/')
        add(pg,210,'重复章节',17,True);add(pg,245,'占位文字。')
    elif i==2:
        add(pg,105,'重复章节',17,True);add(pg,145,'占位文字。')
        add(pg,190,'精确锚点测试',20,True)
    elif i==3:
        add(pg,90,'四、总结',22,True);add(pg,150,'结束。')
doc.subset_fonts()
doc.save(p/'outline-input.pdf',deflate=True,garbage=4)
print(p/'outline-input.pdf')

encrypted=fitz.open()
encrypted.new_page().insert_text((30,50),'Password fixture')
encrypted.save(p/'encrypted.pdf',encryption=fitz.PDF_ENCRYPT_AES_256,owner_pw='test-owner-password',user_pw='test-user-password')
