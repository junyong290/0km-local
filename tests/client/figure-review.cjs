// Regenerate the local review after the orthographic captures and garment checks.
// Never commit the user-supplied model sheets or the rendered report.
const fs=require('node:fs')
const dir='work/figure22/'
const rows=require('../../assets/tools/figure-sheet.json').rows
const names={hamster:'콩이 · 햄스터',giraffe:'기린',sheep:'모리 · 양',gecko:'레오파드 게코',snow:'백호',siam:'샴고양이',beagle:'비글',boy:'고글 소년',girl:'고글 소녀'}
const note={
 hamster:'볼의 정점과 입선을 위로 올리고 후드와 짧은 소매를 둥근 몸통에 맞췄습니다. 시트보다 후드 접힘이 얕고 손이 배에 더 붙습니다.',
 snow:'양쪽 볼의 세 갈래 털과 주둥이를 얼굴 곡면에 통합하고 곡면을 따라 검은 띠를 놓았습니다. 눈꺼풀과 재킷 깃을 낮췄습니다. 원본보다 볼 끝이 뾰족하고 턱이 평평합니다.',
 beagle:'귀의 뿌리와 아래쪽 두께를 따로 정하고 이마의 크림색 선을 콧등으로 넓혔습니다. 눈동자를 안쪽으로 옮기고 볼과 주둥이를 한 곡면으로 만들었습니다. 옆에서 눈의 볼록함과 귀 앞쪽 각도가 남습니다.',
 gecko:'넓은 관자놀이 아래 낮은 주둥이를 만들고 눈꺼풀, 세로 동공, 반팔 아래 팔과 꼬리를 다듬었습니다. 얼룩 배치와 꼬리 고리 간격은 표본과 다릅니다.',
 siam:'볼을 넓히고 마스크 경계를 부드럽게 바꿨습니다. 푸른 홍채와 양 끝이 올라간 미소를 넣었습니다. 눈매가 시트보다 날카롭습니다.',
 giraffe:'목과 코 사이의 곡면을 길게 잡고 입선과 아래 안경테의 깊이를 보정했습니다. 모자는 두 뿔 사이 폭을 사용합니다. 목의 무늬 가장자리와 작은 모자의 비례는 시트와 차이가 있습니다.',
 sheep:'얼굴 둘레의 양털부터 뒤통수까지 이어지는 바탕에 큰 컬을 겹쳤습니다. 눈과 입을 드러내고 소매에 부피를 더했습니다. 턱과 귀 주변 털이 원본보다 촘촘합니다.',
 boy:'밴드가 앞머리를 가로지르지 않게 고글 버클에서 끊고 머리카락과 이중 소매선을 다시 맞췄습니다. 고글 두께와 팔 길이는 시트와 조금 다릅니다.',
 girl:'단발 끝의 굴곡과 옆머리, 눈동자 위치를 조정하고 크림색 소매를 몸통과 이었습니다. 뒷머리 끝이 원본보다 더 잘게 나뉩니다.'}
const load=f=>JSON.parse(fs.readFileSync(dir+f))
const image=(path,caption)=>'<figure><a href="'+path+'"><img src="'+path+'" alt="'+caption+'"></a><figcaption>'+caption+'</figcaption></figure>'
const pct=x=>(100*x).toFixed(1)+'%'
const total=(row,body)=>'<table><thead><tr>'+row.split('|').map(d=>'<th>'+d+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map(n=>'<td>'+n+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
// Raw glTF accessor extrema in bind pose, excluding inventory and hidden hats.
function extent(glb,id){
 const b=fs.readFileSync(glb),g=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)))
 const bounds=key=>{
  const attrs=g.nodes.filter(n=>n.extras?.part===key&&n.mesh!=null).flatMap(n=>g.meshes[n.mesh].primitives.map(p=>g.accessors[p.attributes.POSITION]))
  if(!attrs.length)return null
  const low=[0,1,2].map(i=>Math.min(...attrs.map(a=>a.min[i]))),high=[0,1,2].map(i=>Math.max(...attrs.map(a=>a.max[i])))
  return {low,high,width:high[0]-low[0],depth:high[2]-low[2]}
 }
 // Select the actual nose pigment vertices in the GLB, so these measures
 // can disagree with authored targets. Humans share a dye with the cheeks.
 function noseY(){
    const tint=({beagle:'4a3024',snow:'4a3024',siam:'4a3024',hamster:'e88959',giraffe:'43281c',gecko:'623821'})[id]
    if(!tint)return null
    const linear=Array.from(Buffer.from(tint,'hex'),n=>((n/255+.055)/1.055)**2.4)
    const base=28+b.readUInt32LE(12)
    function vec(i,n){
      const a=g.accessors[i],v=g.bufferViews[a.bufferView]
      const size=({5121:1,5123:2,5126:4})[a.componentType],stride=v.byteStride??size*Number(a.type.at(-1))
      return [0,1,2].map(j=>{
        const k=base+(v.byteOffset||0)+(a.byteOffset||0)+stride*n+size*j
        return size===4?b.readFloatLE(k):b.readUIntLE(k,size)/(size===1?255:65535)
      })
    }
    let lo=Infinity,hi=-Infinity
    for(const n of g.nodes.filter(o=>o.extras?.part==='face'&&o.mesh!=null))
      for(const {attributes:a,material} of g.meshes[n.mesh].primitives){
        if(!g.materials[material].name.includes('Detail')||a.COLOR_0==null)continue
        for(let i=0;i<g.accessors[a.POSITION].count;i++){
          const [x,y,z]=vec(a.POSITION,i)
          if(Math.abs(x)>.095||z>-.30)continue
          if(vec(a.COLOR_0,i).some((v,j)=>Math.abs(v-linear[j])>.003))continue
          lo=Math.min(lo,y);hi=Math.max(hi,y)
        }
      }
    return lo<=hi && hi-lo<.13?(hi+lo)/2:null
 }
 return {noseY:noseY(),size:b.length,tail:bounds('tail'),puff:bounds('puff'),face:bounds('face'),shell:bounds('shell'),shoe:bounds(['gecko','beagle'].includes(id)?'trainer':id==='girl'?'high':'classic')}
}
const keys=['front','side','back'],captions=['정면','측면','후면']
function overlay(id,key,row,view,baseline){
 const i=keys.indexOf(key),cx=row[21+i],top=row[1],h=row[2]-top
 function outline(v,color){
  const d=v===baseline?'before':'after',uid=id+key+d,s=h/v.height
  return '<defs><filter id="'+uid+'" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="dilate" radius="2" result="outer"/><feMorphology in="SourceAlpha" operator="erode" radius="2" result="inner"/><feComposite in="outer" in2="inner" operator="out" result="outline"/><feFlood flood-color="'+color+'"/><feComposite in2="outline" operator="in"/></filter></defs><image filter="url(#'+uid+')" href="'+d+'/'+id+'-'+key+'.webp" x="'+(cx-320*s)+'" y="'+(row[2]-(640-v.low)*s)+'" width="'+(640*s)+'" height="'+(640*s)+'"/>'
 }
 return '<figure><svg viewBox="'+(cx-306)+' 0 612 887"><image href="refs/'+id+'.png" width="1774" height="887"/><g class="old">'+outline(baseline,'#b04633')+'</g><g class="now">'+outline(view,'#006c65')+'</g></svg><figcaption>'+captions[i]+' 외곽선</figcaption></figure>'
}
const outlines=load('outline.json')
function profile(id,r,v) {
 const steps=[]
 const sheet=outlines[id][0],H=r[2]-r[1]
 const at=(y,d)=>Math.round((r[2]-y)*d.height/H)
 // Avoid the top of the collar and ears.
 for(let i=2;i<=8;i++){
    const y=Math.round(r[11]+(r[13]-r[11])*i/8)
    const measure=(frames)=>{
       const [l,t]=frames[at(y,v)-1];return Math.round((t-l+1)*H/v.height)
    }
    const [left,right]=sheet[y-r[1]]
    steps.push([y,(right-left+1),measure(v.spans)])
 }
 return steps
}

function block(id){
 const r=rows[id],h=r[2]-r[1],before=load('before/'+id+'.json'),after=load('after/'+id+'.json')
 const old=extent(dir+'old/'+id+'.glb',id),live=extent('client/public/models/atelier/'+id+'.glb',id)
 const shots=(d,n,k)=>image(d+'/'+id+'-'+k+(d==='blender'?'.png':'.webp'),n)
 const sideBySide=(k,n)=>'<div class="pair">'+shots('before','수정 전 · '+n,k)+shots('after','수정 후 · '+n,k)+'</div>'
 const fit=fs.existsSync(dir+id+'.json')?load(id+'.json'):null
 const first=before.views.front,last=after.views.front
 const ratios=[['정면 최대 폭 ÷ 키',pct(Math.max(r[4],r[12])/h),pct(first.width/first.height),pct(last.width/last.height)]]
 if(id==='hamster'){
  const metrics=[old,live].map(a=>{
   const height=a.face.high[1]-a.shoe.low[1]
   return [a.face.width/height,a.puff.width/height,a.puff.depth/height,(a.puff.low[1]-a.shoe.low[1])/height,(a.shell.low[1]-a.shoe.low[1])/height]
  })
  ;['얼굴 메시 너비','배 너비','배 앞뒤 깊이','밑창 → 배 아랫면','밑창 → 후드 밑단'].forEach((label,i)=>ratios.push([label+' ÷ 키',pct([r[4],424,342,r[2]-r[15],r[2]-r[14]][i]/h),...metrics.map(m=>pct(m[i]))]))
 }
 const sockets=load('build/'+id+'.json').sockets
 const Y=k=>sockets[k].position[1],X=k=>Math.abs(sockets[k].position[0])
 const armWidth=(v)=>{
  const start=Math.round(v.height*(r[2]-r[13])/h),end=Math.round(v.height*(r[2]-r[11])/h)
  return Math.max(...v.spans.slice(start,end).map(([l,t])=>t-l+1))/v.height
 }
 const headWidth=v=>Math.max(...v.spans.slice(Math.floor(v.height*(r[2]-r[3])/h)).map(([l,t])=>t-l+1))/v.height
 ratios.push(['머리 부분 최대 폭 ÷ 키',pct(r[4]/h),pct(headWidth(first)),pct(headWidth(last))],
    ['소매 포함 상체 최대 폭 ÷ 키',pct(r[12]/h),pct(armWidth(first)),pct(armWidth(last))])
 const oldR=profile(id,r,first),newR=profile(id,r,last)
 const seams=Object.values(after.stats.seams)
 const topology=load('blender/'+id+'-quads.json')
 const atShoulder=total('시트 y |시트 폭 px|이전 폭 px|새 폭 px',newR.map(([y,px,w],i)=>[y,px,oldR[i][2],w]))
 const glb=live,silhouetteH=last.height*2.24/640
 const lengths=[
  ['몸통 높이',r[14]-r[11],glb.shell.high[1]-glb.shell.low[1]],
  ['몸통 너비',r[18],glb.shell.width],
  ['몸통 깊이',r[24],glb.shell.depth],
  ['머리 너비 ÷ 몸통 너비',null,(headWidth(last)*silhouetteH/glb.shell.width)],
  ['양쪽 신발의 총 너비',r[17]*2,glb.shoe.width],
  ['눈 중심 간격',r[6],2*X('eyeL')],
  ['눈 중심 높이',r[2]-r[5],Y('eyeL')],
  ['귀 기준점 간격',r[10],2*X('earL')],
  ['어깨 기준점 간격',undefined,2*X('shoulderL')],
  ['어깨 → 손 기준점',undefined,Math.hypot(X('shoulderL')-X('handL'),Y('shoulderL')-Y('handL'),sockets.handL.position[2])],
  ['밑창 → 허리',r[2]-r[14],Y('waist')],
  ['꼬리 메시에 포함된 앞뒤 폭',undefined,live.tail?.depth],
  ['꼬리 메시에 포함된 좌우 폭',undefined,live.tail?.width]
 ]
 lengths.push(['발바닥 → 턱 기준 높이',r[2]-r[3],glb.face.low[1]],['머리 너비 ÷ 머리 높이',null,headWidth(last)/(1-glb.face.low[1]/r[0])])
 lengths.push(['눈 앵커와 코 메시 중심 간격',r[7]-r[5],glb.noseY==null?null:Math.abs(Y('eyeL')-glb.noseY)],['하의 기준선과 신발 윗면 간격',r[16]-r[15],glb.shoe.high[1]>0?Math.abs(load('build/'+id+'.json').body[5]-glb.shoe.high[1]):0])
 const table=total('기준점 / 메시|시트 추정|2.2 모델',lengths.filter(a=>a[2]!=null).map(([l,v,x])=>[l,v===undefined?'—':v===null?(r[4]/(l.startsWith('머리 너비 ÷ 머리')?(r[3]-r[1]):r[18])).toFixed(2):pct(v/h),v===null?x.toFixed(2):pct(x/r[0])]))
 const extra='<details><summary>측정값 더 보기</summary>'+table+'<p>키 대비 비율입니다. 머리와 몸통의 너비 비는 배수로 표시합니다. 시트 외곽에서 직접 볼 수 없는 뼈대와 꼬리의 입체 범위는 모델 값만 표시합니다. 귀 기준점은 장식 고정 위치이며 귀 끝과 다릅니다.</p></details>'
 const gallery=keys.map((k,i)=>'<div class="grid">'+shots('before','2.1 · '+captions[i],k)+shots('blender','Blender · '+captions[i],k)+shots('after','Chrome · '+captions[i],k)+'</div>').join('')
 const labels=['턱','눈','코','입','귀','어깨선','손목','옷단','하체 밑단','신발 위']
 const detail=labels.map((label,i)=>label+' '+pct((r[2]-r[[3,5,7,8,9,11,13,14,15,16][i]])/h)).join('　')
 return '<section id="'+id+'"><div class="small">FIGURE 0'+(Object.keys(rows).indexOf(id)+1)+'</div><h2>'+names[id]+'</h2><p>'+note[id]+'</p><p><a href="../../assets/blender/figures-22/'+id+'.blend">Blender 원본</a> · <a href="../../client/public/models/atelier/'+id+'.glb">웹 모델</a> · <a href="build/'+id+'.json">장착 좌표</a></p>'+
 '<img class="sheet" src="refs/'+id+'.png" alt="원본 시트">'+
 '<div class="grid">'+keys.map(k=>overlay(id,k,r,after.views[k],before.views[k])).join('')+'</div>'+
 '<p><b style="color:#b04633">이전</b>　<b style="color:#006c65">수정 후</b>　발바닥과 키를 맞춘 외곽선입니다. 일시적으로 한 선만 보려면 페이지 상단에서 다른 선을 숨길 수 있습니다.</p>'+total('항목|원본 추정|2.1|2.2',ratios)+extra+
 '<p class="meta">시트상 발바닥에서 각 지점까지의 높이　'+detail+'</p>'+gallery+
 '<div class="pair">'+shots('blender','Blender · 45°','quarter')+shots('blender','편집 메시 · 주황색은 소매와 몸통의 접합선','quads')+'</div>'+
 '<p>몸통과 소매의 사각 면 '+Object.values(topology).reduce((a,t)=>a+t.quads,0).toLocaleString()+'개 · 소매 '+seams.length+'종 × 45개 자세 · 양쪽 접합점 '+Math.min(...seams.map(s=>s.common))+'개 · 최대 이격 '+Math.max(...seams.map(s=>s.peakMM)).toFixed(4)+' mm</p>'+
 '<details><summary>목 아래에서 손목까지의 외곽 너비</summary>'+atShoulder+'<p>각 높이의 양 끝점 사이 거리입니다. 시트 높이에 맞춰 환산한 추정치로, 귀와 밝은 소매 및 배경 그림자도 경계 검출에 영향을 줍니다.</p></details>'+
 '<div class="pairs">'+Object.entries({quarter:'45°',head:'얼굴',joint:'어깨와 소매',travel:'스터디',cap:'에어웨이즈',walk:'걷기',sit:'착석'}).map(([k,n])=>sideBySide(k,n)).join('')+'<div class="pair">'+shots('after','기본 표정','head')+shots('after','미소','smile')+'</div></div>'+
 '<div class="pairs">'+shots('after','팔을 앞으로 내미는 순간','armSwing')+shots('after','스터디 착장의 어깨','stitch')+shots('after','공부 중','study')+shots('after','일어서는 중','stand')+'</div>'+
 (['snow','beagle'].includes(id)?'<div class="pair">'+shots('blender','Blender · 얼굴','head')+shots('blender','Blender · 어깨','joint')+'</div>':'')+
 '<p class="meta">기본 복장 삼각형 '+before.stats.triangles.toLocaleString()+' → '+after.stats.triangles.toLocaleString()+' · 모델 '+(old.size/1e6).toFixed(2)+' → '+(live.size/1e6).toFixed(2)+' MB'+(fit?' · 단품 '+fit.rows.filter(x=>x[2]===5).length+'종 × 5동작 · 착용 제한 '+fit.rows.filter(x=>x[2]==='restricted').length+'종':'')+'</p></section>'
}
const checks=Object.entries(rows).map(([id,r])=>{
 const before=load('before/'+id+'.json'),after=load('after/'+id+'.json')
 const deviation=v=>profile(id,r,v.views.front).reduce((n,[y,t,w])=>n+Math.abs(w-t),0)/7
 const pieces=Object.values(after.stats.seams)
 return {id,before:deviation(before),after:deviation(after),poses:pieces.reduce((n,x)=>n+x.samples,0),gap:Math.max(...pieces.map(x=>x.peakMM))}
})
const mean=k=>checks.reduce((n,v)=>n+v[k],0)/checks.length
const summary=total('캐릭터|이전 차이(px)|수정 후(px)|동작 표본|최대 이격(mm)',checks.map(s=>[names[s.id],s.before.toFixed(1),s.after.toFixed(1),s.poses,s.gap.toFixed(4)]))
fs.writeFileSync(dir+'seams.json',JSON.stringify({meanBefore:mean('before'),meanAfter:mean('after'),samples:checks.reduce((n,v)=>n+v.poses,0),checks},null,2))
const flight=fs.existsSync(dir+'flight/walk.json')?load('flight/walk.json'):null
const previous=['attempt1','attempt2'].filter(k=>fs.existsSync(dir+'flight/'+k+'/walk.json')&&load('flight/'+k+'/walk.json').passed===false)
const flightNote=previous.length?'<p>이전 두 창 검사에서 위치 응답이 늦어져 자동으로 좌석으로 돌아갔습니다. 이때 수동 복귀 검사는 완료하지 못했습니다. <a href="flight/attempt1/walk.json">첫 검사</a>'+(previous.includes('attempt2')?' · <a href="flight/attempt2/walk.json">두 번째 검사</a>':'')+'</p>':''
const cabin=flight?'<h3>공동 비행 · 백호와 비글</h3>'+flightNote+'<p>'+ (flight.viewport?flight.viewport.width+' × '+flight.viewport.height+' 두 창에서 ':'')+(flight.passed?'두 계정이 교대로 통로를 걷고 각자 원래 좌석으로 돌아왔습니다. 위치 응답 '+flight.samples+'개를 검사했습니다.':'두 계정의 통로 이동과 복귀 전 과정을 확인하지 못했습니다.')+' <a href="flight/walk.json">검사 기록</a></p>':''
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>0km · Figure Studies</title><style>
*{box-sizing:border-box}body{margin:auto;padding:0 4vw 6rem;font:16px/1.72 "Malgun Gothic",sans-serif;background:#f7f5f1;color:#27272d;max-width:1460px}header{display:flex;justify-content:space-between;align-items:center;padding:24px 0}a{color:#205953;text-decoration-thickness:1px;text-underline-offset:4px}strong{font:italic bold 42px Georgia}nav{position:sticky;top:0;display:flex;overflow:auto;gap:1.2rem;padding:14px 0;background:#f7f5f1ed;backdrop-filter:blur(16px);z-index:3;border-block:1px solid #d2cfc6}nav a{white-space:nowrap;font-size:14px;color:#232329;text-decoration:none;font-weight:bold}nav a:hover{color:#ab482b}
section,article{scroll-margin-top:72px;margin-top:3rem;padding:3rem 0;border-top:1px solid #c5bbad}.small{font:bold 13px monospace;color:#984121;letter-spacing:.18em}h1,h2{line-height:1.17;letter-spacing:-.07em;margin:10px 0 20px}h1{font-size:clamp(32px,5.1vw,72px)}h2{font-size:clamp(28px,3.8vw,54px)}img,video,svg{display:block;width:100%;border-radius:16px}img,svg{background:radial-gradient(ellipse at 53% 39%,#fffdf8,#ebe3d9)}figure{min-width:0;margin:0}figcaption{font-size:13px;text-align:center;margin:4px 0 8px}p{max-width:870px;word-break:keep-all}p.meta{font-size:14px;color:#605850}table{width:100%;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums}td,th{padding:10px;border-bottom:1px solid #d6d3cc}td:first-child,th:first-child{text-align:left}th{background:#232329;color:#f3f0ea}td:last-child{color:#0c5950;font-weight:bold}
.grid,.pair,.pairs{display:grid;gap:9px;margin:18px 0;grid-template-columns:repeat(3,minmax(0,1fr))}.pair,.pairs{grid-template-columns:repeat(2,minmax(0,1fr))}.pair{margin:0}.pairs .pair{padding:8px;background:white;border-radius:18px}.sheet{margin-top:2rem}
video{max-height:70vh;background:#242429}input{accent-color:#ab482b}label{font-size:14px;margin-right:15px}body:has(#old:checked) .old,body:has(#now:checked) .now{display:none}.small a{color:inherit} .hero{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:3vw;margin:42px auto}.hero img{max-height:62vh;object-fit:contain}
@media(max-width:760px){.pairs,.hero{grid-template-columns:1fr}figure,figcaption,td,th{font-size:12px}td,th{padding:5px}.grid{gap:3px}img,svg{border-radius:6px}header strong{font-size:32px}header a{font-size:13px}}
</style><header><strong>0km</strong><a href="http://127.0.0.1:18388/#/avatar-studio">아바타 스튜디오 열기 ↗</a></header><nav>${Object.keys(rows).map(id=>'<a href="#'+id+'">'+names[id].split(' · ')[0]+'</a>').join('')}<a href="#motion">조작 영상</a><a href="#performance">성능</a></nav>
<div class="hero"><div><div class="small">AVATAR STUDIO &nbsp; / &nbsp; 2.2</div><h1>아홉 여행자의<br>얼굴과 어깨</h1><p>같은 발 위치와 키에 맞춘 윤곽선, 실제 모델 크기를 유지한 세 방향 정투영, 표정과 동작을 차례로 비교합니다. 이미지를 누르면 원본 크기로 볼 수 있습니다.</p>
<label><input type="checkbox" id="old">이전 윤곽 숨기기</label><label><input type="checkbox" id="now">새 윤곽 숨기기</label></div><img src="board-front.jpg" alt="Chrome에서 렌더링한 아홉 캐릭터"></div>
<article class="fit"><div class="small">01　/　SHOULDER FIT</div><h2>어깨와 팔의 윤곽</h2>
<p>정면에서 옷깃과 손목 사이 일곱 높이의 전체 폭을 측정했습니다. 각 캐릭터를 원본 키로 맞춘 뒤 절대 오차를 평균하면 ${mean('before').toFixed(1)}px에서 ${mean('after').toFixed(1)}px로 바뀝니다. 귀나 털이 어깨를 가리는 곳은 가장 바깥쪽 윤곽이 측정됩니다. 이 숫자는 얼굴의 유사도 점수가 아닙니다.</p>
${summary}<p>동작 하나당 5시점에서 소매와 몸통의 접합선 64점을 비교했습니다. 접합선 밖의 주름이나 옷과 소품 사이의 겹침은 별도의 시각 검수 대상입니다.</p></article>
${Object.keys(rows).map(block).join('')}
<article id="motion"><div class="small">IN MOTION</div><h2>옷을 입고, 걷고, 앉기</h2>
<video controls muted playsinline preload="metadata" src="walk.mp4"></video><p>Chrome 스튜디오 화면을 녹화했습니다. 정면·측면·후면과 착장, 걷기, 방향 전환, 착석과 기립 동작을 확인할 수 있습니다. 화면 녹화 속도와 렌더링 성능은 별도입니다.</p>
<div class="pair">${image('light.jpg','라이트 모드')}${image('dark.jpg','다크 모드')}</div>
<div class="grid">${image('mobile-hamster.jpg','모바일 화면 · 콩이')}${image('cafe-hamster.jpg','카페 이동')}${image('chair-hamster.jpg','카페 착석')}</div>
${cabin}${flight?.passed?'<div class="pair">'+image('flight/walker-0.png','공동 비행 · 첫 번째 통로 진입')+image('flight/walker-1.png','공동 비행 · 두 번째 통로 진입')+'</div>':''}
</article><article id="performance"><div class="small">PERFORMANCE</div><h2>동시 렌더링 측정</h2><p>Chrome 1366 × 768, 동일한 카메라와 다섯 종류의 걷기 모델, 안경과 가방. 같은 렌더러에 이전 GLB와 새 GLB를 번갈아 적용했습니다. 워밍업 후 60개 프레임 간격을 측정했습니다. P95는 프레임 간격의 95번째 백분위로 작을수록 좋습니다. 그리기 횟수와 삼각형 수는 2.2 기준입니다. 짧은 측정으로 장시간의 성능을 단정할 수는 없습니다. 카페와 항공기 전체 장면, 서버 접속자 수와는 별개의 수치입니다.</p>
<div style="overflow-x:auto">${total('인원|2.1 FPS|2.2 FPS|2.1 P95 ms|2.2 P95 ms|그리기|삼각형',load('perf.json').map((p,i)=>[p.actors,load('baseline.json')[i].fps.toFixed(1),p.fps.toFixed(1),load('baseline.json')[i].p95.toFixed(1),p.p95.toFixed(1),p.calls,p.triangles.toLocaleString()]))}</div>
<p>Blender 이미지는 형태 검사용 Workbench 조명, Chrome 이미지는 실제 스튜디오 재질과 조명을 씁니다. 색과 그림자가 서로 다릅니다. 코는 색이 구분되는 모델만 메시 색상 범위의 중심을 측정합니다. 기린과 게코는 콧구멍 중심을 기준으로 합니다. 원본은 완전한 정투영 시트가 아니어서 얼굴 돌출부, 꼬리와 후드의 깊이는 세 각도를 함께 보고 보정했습니다. 외곽선은 Chrome에서 출력한 대기 자세의 투명도 경계를 따르며 너비는 알파 140을 넘는 각 행의 양 끝점으로 측정했습니다. 콩이의 배와 의상 수치는 GLB 기본 자세의 메시 경계값 기준입니다. 의상 단품 검사는 장착과 좌표의 유효성을 검사하며 모든 조합의 미세한 관통을 판정하지는 않습니다.</p></article></html>`
fs.writeFileSync(dir+'index.html',html)
