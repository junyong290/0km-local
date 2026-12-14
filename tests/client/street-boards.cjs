// Local review only. No photos, input sheets or workstation paths in git.
const fs=require('node:fs'),{chromium}=require('playwright-core')
const dir='work/street/'
const rows=JSON.parse(fs.readFileSync('assets/tools/figure-sheet.json')).rows
const get=f=>JSON.parse(fs.readFileSync(dir+f+'.json'))
const exists=f=>fs.existsSync(dir+f)
;(async()=>{
const browser=await chromium.launch({channel:'chrome'})
try {
const page=await browser.newPage()
const deck=[]
for(const id of ['croc','leopard']){
 const s=rows[id],croc=id==='croc',name=croc?'카이  ·  악어':'레오  ·  표범'
 const f=get(id),m=get('after/'+id)
 const info=fs.statSync(dir+'build/'+id+'.glb')
 const data=[]
 for(const v of ['front','side','back']){
   for(const [key,format] of [['refs','png'],['proof','png'],['blender','png'],['after','webp']]){
    const file=key+'/'+id+'-'+v+'.'+format
    data.push('data:image/'+format+';base64,'+fs.readFileSync(dir+file).toString('base64'))
   }
 }
 const views=await page.evaluate(async({data,s,name,croc})=>{
 const images=await Promise.all(data.map(src=>new Promise(r=>{const i=new Image;i.onload=()=>r(i);i.src=src})))
 const cv=document.createElement('canvas'),c=cv.getContext('2d'),u=s[0]/(s[2]-s[1])
 const x0=[s[21],s[22]-(croc?497:592),s[23]-(croc?1258:1208)]
 const labels=['정면','측면','후면']
 const results={}
 function board(id,label,cols,sections,W,H){
   cv.width=cols.length*(W+10)+62;cv.height=sections.length*(H+33)+142
   c.fillStyle='#232329';c.fillRect(0,0,cv.width,cv.height)
   c.font='600 15px Arial';c.fillStyle='#FFB08A';c.fillText('0km    /    ATELIER    +    STREET     02.3',36,34)
   c.fillStyle='#fff8ee';c.font='bold 27px Malgun Gothic';c.fillText(name+'     '+label,36,76)
   cols.forEach(([what,title],i)=>{
     const x=i*(W+10)+36
     c.font='bold 17px Malgun Gothic';c.fillStyle='#fff8ee';c.fillText(title,x,120)
     sections.forEach(([v,zoom,cy,tag],j)=>{
       const y=134+j*(H+33)
       c.save();c.beginPath();c.roundRect(x,y,W,H,12);c.clip()
       c.fillStyle='#fde7d9';c.fillRect(x,y,W,H)
       const scale=zoom*H/(s[2]-s[1])
       for(const a of what){
        const pic=images[4*v+a],r=a===0?scale:(a===3?2.24:2.14)*scale/(pic.height*u)
        const center=a===0?x0[v]:pic.width/2
        const top=a===0?cy:pic.height/2+((a===3?1.05:.89)/u+cy-s[2])*scale/r
        c.globalAlpha=what.length>1&&a===2?.55:1
        c.imageSmoothingQuality='high';c.drawImage(pic,x+W*.5-center*r,y+H*.5-top*r,pic.width*r,pic.height*r)
       }
       c.restore();if(i===0){c.font='13px Malgun Gothic';c.fillStyle='#e6d9d1';c.fillText(tag,x,y+H+20)}
     })
   })
   results[id]=cv.toDataURL('image/jpeg',.962).split(',')[1]
 }
 const all=[[ [0],'01    원본 시트'],[[2],'02    Blender'],[[0,2],'03    55% 중첩'],[[3],'04    Chrome GLB']]
 const sections=labels.map((label,i)=>[i,.88,(s[1]+s[2])/2,label])
 board('compare','실루엣',all,sections,437,424)
 board('turn','Blender',[[[2],'정투영 렌더']],sections,794,768)
 board('detail','얼굴과 재단',all,[[0,croc?2.22:1.86,croc?222:235,'얼굴'],[0,2.21,croc?465:485,'목깃과 소매'],[0,2.34,croc?690:663,'주름과 밑단'],[2,1.73,croc?572:562,'후드와 꼬리']],500,334)
 board('process','1차와 수정본',[[[0],'원본'],[[1],'1차'],[[2],'수정본']],sections,460,443)
 return results
 },{data,s,name,croc})
 for(const [k,v] of Object.entries(views))fs.writeFileSync(dir+id+'-'+k+'.jpg',Buffer.from(v,'base64'))
 const valid=f.rows.filter(([,,x])=>typeof x==='number').length
 const summary=(info.size/1e6).toFixed(2)+' MB　 ·　'+f.stats.fps.toFixed(1)+' FPS　 ·　'+Math.round(f.stats.loadMs)+' ms　 ·　'+f.stats.triangles.toLocaleString()+' triangles　 ·　'+valid+'개 착장 부품'
 console.log(id,summary,'seam',Math.max(...Object.values(m.stats.seams).map(x=>x.peakMM)))
 deck.push(`<section>
 <h2>${name}</h2>
 <p>${summary}</p>
 <nav><a href="../../assets/blender/street/${id}.blend">Blender 원본</a>
 <a href="build/${id}.glb">웹 GLB</a>
 ${exists(id+'-sheet.png')?'<a href="'+id+'-sheet.png">원본 시트</a>':''}
 <a href="${id}-turn.jpg">Blender 3면</a><a href="${id}-process.jpg">1차와 수정본</a></nav>
 ${['compare','detail'].map(k=>'<a href="'+id+'-'+k+'.jpg"><img alt="'+name+' '+k+'" src="'+id+'-'+k+'.jpg"></a>').join('')}
 <h3>Chrome · 아바타 스튜디오</h3><img src="${id}-studio.jpg" alt="${name}">
 ${['studio','walk'].map(k=>'<h3>'+(k==='walk'?'걷기 · 착석 · 필기 · 일어서기':'회전 · 의상 교체 · 확대')+'</h3><video preload="none" controls poster="'+id+'-'+(k==='walk'?'seated':'studio')+'.jpg" src="'+id+'-'+k+'.mp4"></video>').join('')}
 </section>`)
}
const pair=['duo.png',exists('cafe-study.png')?'cafe-study.png':'study-pair.png','cabin.png'].filter(exists)
fs.writeFileSync(dir+'index.html',`<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>0km · Street</title>
<style>
body{background:#19191d;color:#f3f0ea;font:16px/1.7 "Malgun Gothic",sans-serif;max-width:1240px;margin:auto;padding:5vw}
h1,h2{font-size:clamp(28px,5vw,56px);letter-spacing:-.05em;margin:3rem 0 0}
p{color:#d6cfca}a,b{color:#ffb08a}nav{display:flex;gap:1.5rem;flex-wrap:wrap}
img,video{max-width:100%;border-radius:20px;margin:14px auto;display:block}
nav{margin-bottom:18px}section{margin-top:42px;border-top:1px solid #49494f}
</style>
<b>0km　/　AVATAR STUDIO</b><h1>Street Collection</h1>
<p>정투영 렌더와 시트의 키와 발바닥 위치를 맞추고, 원본 위에 Blender 렌더를 55%로 겹쳤습니다. 이미지를 클릭하면 확대할 수 있습니다.</p>
<p>수치는 Chrome 460 × 460 단일 모델의 90프레임과 로컬 GLB 로드·분석 시간입니다. 시트와 비교하면 워싱의 미세한 결, 후드와 무릎의 접힘, 꼬리 각도에 차이가 있습니다.</p>
${deck.join('')}
<h2>같은 공간에서</h2>
<p>카페에서는 두 계정으로 옷을 바꾸고 좌석에 앉았습니다. 공동 비행방에서는 10C에서 10D의 동승자를 바라봤습니다.</p>
${pair.map(f=>'<img src="'+f+'" alt="'+f+'">').join('')}</html>`)
} finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
