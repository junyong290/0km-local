"""Build an allowlisted Pages directory from one audited MSI and synthetic examples."""
import hashlib,sys,shutil,json,subprocess
from pathlib import Path
import pymupdf as pdf

ROOT=Path(__file__).resolve().parents[2]
media=ROOT/"client/public/mate"
domain="https://junyong290.github.io/0km-mate-download/"
def build(installer,folder,example,filled):
    version=json.loads((media/"release.json").read_text(encoding="utf8"))["version"]
    assert installer.name=="0km-MATE-"+version+"-x64.msi"
    folder.mkdir(exist_ok=True,parents=True)
    meta=dict(version=version,bytes=installer.stat().st_size,sha256=hashlib.sha256(installer.read_bytes()).hexdigest(),
              url=f"https://github.com/junyong290/0km-mate-download/releases/download/v{version}/"+installer.name)
    check=json.loads((media/"release.json").read_text(encoding="utf8"))
    assert (meta["sha256"],meta["bytes"])==(check["sha256"],check["bytes"])
    (folder/"release.json").write_text(json.dumps(meta,indent=2),encoding="utf8")
    meta.update(size=f'{meta["bytes"]/1048576:.1f}',ai="모호한 항목만 Cloudflare Workers AI로 분류해요. 발표자가 나눠 준 개인 초대 코드 한 줄이면 돼요.")
    html=Path(__file__).with_name("index.html").read_text(encoding="utf8")
    for key,val in meta.items():html=html.replace("{{"+key+"}}",str(val))
    (folder/"index.html").write_text(html,encoding="utf8")
    for name in ["hodu-approved.webp","sky.webp","demo-flow.js","experience.html","experience.css","character.css"]:
        if name.endswith('.webp'):shutil.copyfile(media/name,folder/name)
        else:
            content=(media/name).read_text(encoding="utf8").replace("AI로 서류 작성하기","예제 서류 작성하기").replace("AI 분석","예제 확인")
            (folder/name).write_text(content,encoding="utf8")
    for name,src in [("blank",example),("filled",filled)]:
        with pdf.open(src) as doc:
            text=doc[0].get_text()
            assert len(doc)==1 and "여행 스터디 참가 신청서" in text
            assert ("김호두" in text)==(name=="filled")
            doc[0].get_pixmap(matrix=pdf.Matrix(2,2)).save(folder/(name+".png"))
        shutil.copyfile(src,folder/(name+".pdf"))
    sample=Path(__file__).with_name('practice.pdf')
    assert hashlib.sha256(sample.read_bytes()).hexdigest()=='a474aac84f3f2c810be2c7eafdd5754b4b24fb4fe9b4ce76afc4c7b0e2bb721d'
    shutil.copyfile(sample,folder/'practice.pdf')
    (folder/".nojekyll").touch()
    (folder/"README.md").write_text(f"# 0km MATE {version}\n\n[소개와 설치 방법]({domain}) · [Windows x64 설치 파일]({meta['url']})\n\n코드 서명 없음. Windows 보안 설정을 유지하고 SHA-256을 비교하세요.\n\n`{meta['sha256']}`\n",encoding="utf8")
    subprocess.run(['node','-e',"require('qrcode').toFile(process.argv[1],process.argv[2],{width:960,margin:4,errorCorrectionLevel:'M',color:{dark:'#232329',light:'#ffffff'}})",str(folder/'qr.png'),domain],check=True)
    print(version,meta["sha256"],domain)
if __name__=="__main__":build(*map(Path,sys.argv[1:]))
