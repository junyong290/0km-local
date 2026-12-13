// Regenerate the local review after the orthographic captures and garment checks.
// Never commit the user-supplied model sheets or the rendered report.
const fs=require('node:fs')
const dir='work/figure/'
const rows=require('../../assets/tools/figure-sheet.json').rows
const names={hamster:'콩이 · 햄스터',giraffe:'기린',sheep:'모리 · 양',gecko:'레오파드 게코',snow:'백호',siam:'샴고양이',beagle:'비글',boy:'고글 소년',girl:'고글 소녀'}
const note={
 hamster:'등과 배가 이어지는 하나의 둥근 하체를 만들고 짧은 손을 앞으로 옮겼습니다. 입선이 원본보다 가늘고 후드의 V자가 덜 깊습니다.',
 snow:'머리 뒤의 갈매기 무늬와 볼의 세 줄 털, 줄무늬 꼬리를 구분했습니다. 볼과 턱의 경계는 원본보다 또렷합니다.',
 gecko:'머리를 좌우로 넓히고 세로 동공과 긴 웃음선을 넣었습니다. 점박이 개수와 꼬리 고리 방향은 곡면에 맞춰 해석했습니다.',
 siam:'어두운 얼굴 그라데이션과 뾰족한 귀, 눈꼬리와 소맷단을 조정했습니다. 눈의 파란 영역과 볼의 경계는 시트와 조금 다릅니다.',
 beagle:'처진 귀는 보행 시 독립적으로 흔들립니다. 흰 이마에서 코로 이어지는 무늬의 폭과 신발 앞코에 차이가 있습니다.',
 giraffe:'목과 얼굴, 뿔 사이 간격을 분리하고 아래 안경테가 주둥이 앞을 지나가도록 했습니다. 목 무늬의 가장자리와 재킷의 여밈 방식은 다릅니다.',
 sheep:'꼬불한 양털과 턱을 따라 이어지는 양털, 짧은 팔다리를 따로 조형했습니다. 시트보다 얼굴을 감싸는 털의 덩어리가 작고 많습니다.',
 boy:'짧은 뒷머리와 사선 앞머리, 볼의 밴드, 소매 줄무늬를 넣었습니다. 앞머리와 고글 사이 간격은 움직일 때의 형태를 고려했습니다.',
 girl:'뒤로 뻗은 단발, 주근깨와 두꺼운 운동화로 구별합니다. 옆머리 끝과 재킷 여밈은 시트보다 단순합니다.'}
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
 return {size:b.length,tail:bounds('tail'),puff:bounds('puff'),face:bounds('face'),shell:bounds('shell'),shoe:bounds(['gecko','beagle'].includes(id)?'trainer':id==='girl'?'high':'classic')}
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
 const table=total('기준점 / 메시|시트 추정|2.1 모델',lengths.filter(a=>a[2]!=null).map(([l,v,x])=>[l,v===undefined?'—':v===null?(r[4]/r[18]).toFixed(2):pct(v/h),v===null?x.toFixed(2):pct(x/r[0])]))
 const extra='<details><summary>측정값 더 보기</summary>'+table+'<p>키 대비 비율입니다. 머리와 몸통의 너비 비는 배수로 표시합니다. 시트 외곽에서 직접 볼 수 없는 뼈대와 꼬리의 입체 범위는 모델 값만 표시합니다. 귀 기준점은 장식 고정 위치이며 귀 끝과 다릅니다.</p></details>'
 const gallery=keys.map((k,i)=>'<div class="grid">'+shots('before','2.0 · '+captions[i],k)+shots('blender','Blender · '+captions[i],k)+shots('after','Chrome · '+captions[i],k)+'</div>').join('')
 const labels=['턱','눈','코','입','귀','어깨선','손목','옷단','하체 밑단','신발 위']
 const detail=labels.map((label,i)=>label+' '+pct((r[2]-r[[3,5,7,8,9,11,13,14,15,16][i]])/h)).join('　')
 return '<section id="'+id+'"><div class="small">FIGURE 0'+(Object.keys(rows).indexOf(id)+1)+'</div><h2>'+names[id]+'</h2><p>'+note[id]+'</p><p><a href="../../assets/blender/figures-21/'+id+'.blend">Blender 원본</a> · <a href="../../client/public/models/atelier/'+id+'.glb">웹 모델</a> · <a href="build/'+id+'.json">장착 좌표</a></p>'+
 '<img class="sheet" src="refs/'+id+'.png" alt="원본 시트">'+
 '<div class="grid">'+keys.map(k=>overlay(id,k,r,after.views[k],before.views[k])).join('')+'</div>'+
 '<p><b style="color:#b04633">이전</b>　<b style="color:#006c65">수정 후</b>　발바닥과 키를 맞춘 외곽선입니다. 일시적으로 한 선만 보려면 페이지 상단에서 다른 선을 숨길 수 있습니다.</p>'+total('항목|원본 추정|2.0|2.1',ratios)+extra+
 '<p class="meta">시트상 발바닥에서 각 지점까지의 높이　'+detail+'</p>'+gallery+
 '<div class="pairs">'+Object.entries({quarter:'45°',head:'얼굴',joint:'어깨와 소매',travel:'스터디',cap:'에어웨이즈',walk:'걷기',sit:'착석'}).map(([k,n])=>sideBySide(k,n)).join('')+'<div class="pair">'+shots('after','기본 표정','head')+shots('after','미소','smile')+'</div></div>'+
 '<p class="meta">기본 복장 삼각형 '+before.stats.triangles.toLocaleString()+' → '+after.stats.triangles.toLocaleString()+' · 모델 '+(old.size/1e6).toFixed(2)+' → '+(live.size/1e6).toFixed(2)+' MB'+(fit?' · 단품 '+fit.rows.filter(x=>x[2]===5).length+'종 × 5동작 · 착용 제한 '+fit.rows.filter(x=>x[2]==='restricted').length+'종':'')+'</p></section>'
}
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>0km · Figure Studies</title><style>
*{box-sizing:border-box}body{margin:auto;padding:0 4vw 6rem;font:16px/1.72 "Malgun Gothic",sans-serif;background:#f7f5f1;color:#27272d;max-width:1460px}header{display:flex;justify-content:space-between;align-items:center;padding:24px 0}a{color:#205953;text-decoration-thickness:1px;text-underline-offset:4px}strong{font:italic bold 42px Georgia}nav{position:sticky;top:0;display:flex;overflow:auto;gap:1.2rem;padding:14px 0;background:#f7f5f1ed;backdrop-filter:blur(16px);z-index:3;border-block:1px solid #d2cfc6}nav a{white-space:nowrap;font-size:14px;color:#232329;text-decoration:none;font-weight:bold}nav a:hover{color:#ab482b}
section,article{scroll-margin-top:72px;margin-top:3rem;padding:3rem 0;border-top:1px solid #c5bbad}.small{font:bold 13px monospace;color:#984121;letter-spacing:.18em}h1,h2{line-height:1.17;letter-spacing:-.07em;margin:10px 0 20px}h1{font-size:clamp(32px,5.1vw,72px)}h2{font-size:clamp(28px,3.8vw,54px)}img,video,svg{display:block;width:100%;border-radius:16px}img,svg{background:radial-gradient(ellipse at 53% 39%,#fffdf8,#ebe3d9)}figure{min-width:0;margin:0}figcaption{font-size:13px;text-align:center;margin:4px 0 8px}p{max-width:870px;word-break:keep-all}p.meta{font-size:14px;color:#605850}table{width:100%;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums}td,th{padding:10px;border-bottom:1px solid #d6d3cc}td:first-child,th:first-child{text-align:left}th{background:#232329;color:#f3f0ea}td:last-child{color:#0c5950;font-weight:bold}
.grid,.pair,.pairs{display:grid;gap:9px;margin:18px 0;grid-template-columns:repeat(3,minmax(0,1fr))}.pair,.pairs{grid-template-columns:repeat(2,minmax(0,1fr))}.pair{margin:0}.pairs .pair{padding:8px;background:white;border-radius:18px}.sheet{margin-top:2rem}
video{max-height:70vh;background:#242429}input{accent-color:#ab482b}label{font-size:14px;margin-right:15px}body:has(#old:checked) .old,body:has(#now:checked) .now{display:none}.small a{color:inherit} .hero{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:3vw;margin:42px auto}.hero img{max-height:62vh;object-fit:contain}
@media(max-width:760px){.pairs,.hero{grid-template-columns:1fr}figure,figcaption,td,th{font-size:12px}td,th{padding:5px}.grid{gap:3px}img,svg{border-radius:6px}header strong{font-size:32px}header a{font-size:13px}}
</style><header><strong>0km</strong><a href="http://127.0.0.1:18388/#/avatar-studio">아바타 스튜디오 열기 ↗</a></header><nav>${Object.keys(rows).map(id=>'<a href="#'+id+'">'+names[id].split(' · ')[0]+'</a>').join('')}<a href="#motion">조작 영상</a><a href="#performance">성능</a></nav>
<div class="hero"><div><div class="small">AVATAR STUDIO &nbsp; / &nbsp; 2.1</div><h1>아홉 가지<br>여행자의 모습</h1><p>같은 발 위치와 키에 맞춘 윤곽선, 실제 모델 크기를 유지한 세 방향 정투영, 표정과 동작을 차례로 비교합니다. 이미지를 누르면 원본 크기로 볼 수 있습니다.</p>
<label><input type="checkbox" id="old">이전 윤곽 숨기기</label><label><input type="checkbox" id="now">새 윤곽 숨기기</label></div><img src="board-front.jpg" alt="Chrome에서 렌더링한 아홉 캐릭터"></div>
${Object.keys(rows).map(block).join('')}
<article id="motion"><div class="small">IN MOTION</div><h2>옷을 입고, 걷고, 앉기</h2>
<video controls muted playsinline preload="metadata" src="walk.mp4"></video><p>Chrome 스튜디오 화면을 녹화했습니다. 정면·측면·후면과 착장, 걷기, 방향 전환, 착석과 기립 동작을 확인할 수 있습니다. 화면 녹화 속도와 렌더링 성능은 별도입니다.</p>
<div class="pair">${image('light.jpg','라이트 모드')}${image('dark.jpg','다크 모드')}</div>
<div class="grid">${image('mobile-hamster.jpg','모바일 화면 · 콩이')}${image('cafe-hamster.jpg','카페 이동')}${image('chair-hamster.jpg','카페 착석')}</div>
<div class="pair">${image('flight/walker-0.png','공동 비행 · 첫 번째 통로 진입')}${image('flight/walker-1.png','공동 비행 · 두 번째 통로 진입')}</div>
</article><article id="performance"><div class="small">PERFORMANCE</div><h2>동시 렌더링 측정</h2><p>Chrome 1366 × 768, 동일한 카메라와 다섯 종류의 걷기 모델, 안경과 가방. 워밍업 후 60개 프레임 간격을 측정했습니다. 카페와 항공기 전체 장면, 서버 접속자 수와는 별개의 수치입니다.</p>
${total('인원|이전 FPS|새 FPS|P95 ms|그리기|삼각형',load('perf.json').map((p,i)=>[p.actors,load('../avatars/perf.json')[i].fps.toFixed(1),p.fps.toFixed(1),p.p95.toFixed(1),p.calls,p.triangles.toLocaleString()]))}
<p>원본은 완전한 정투영 시트가 아니어서 얼굴 돌출부, 꼬리와 후드의 깊이는 세 각도를 함께 보고 보정했습니다. 외곽선은 Chrome에서 출력한 대기 자세의 투명도 경계를 따르며 너비는 알파 140을 넘는 각 행의 양 끝점으로 측정했습니다. 콩이의 배와 의상 수치는 GLB 기본 자세의 메시 경계값 기준입니다. 의상 단품 검사는 장착과 좌표의 유효성을 검사하며 모든 조합의 미세한 관통을 판정하지는 않습니다.</p></article></html>`
fs.writeFileSync(dir+'index.html',html)
