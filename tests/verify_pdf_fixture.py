from pathlib import Path
import fitz
p=Path(__file__).parent/'output'
with fitz.open(p/'outline-with-dest.pdf') as old, fitz.open(p/'outline-output.pdf') as new:
    assert len(old)==len(new)==4
    for a,b in zip(old,new):
        assert a.rect==b.rect
        assert a.get_text()==b.get_text()
        assert len(a.get_images())==len(b.get_images())
        assert [x.get('uri') for x in a.get_links()]==[x.get('uri') for x in b.get_links()]
        assert a.get_pixmap().samples==b.get_pixmap().samples
    assert new.pagemode=='UseOutlines'
    assert new.get_toc()==[
        [1,'一、占位标题 A',1],[2,'同一页子标题',1],[3,'第一段很长的标题 第二段续行',1],[1,'二、占位标题 B',2],
        [2,'重复章节',2],[2,'重复章节',3],[2,'精确锚点测试',3],[1,'四、总结',4]]
print('PASS: 4 pixel-identical pages; text, images, links, 8 hierarchical bookmarks')
