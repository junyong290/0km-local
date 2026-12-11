// Build the offline review next to the Chrome evidence. No server or account needed.
const fs = require('node:fs'), path = require('node:path')
const dir = path.resolve(__dirname, '../../../cabin-v8-review')
const read = file => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
const versions = ['before','after'].map(folder => ({
  folder, measure:read(folder+'/measure.json'), photos:read(folder+'/photos.json'),
  reentry:read(folder+'/reentry.json'),
}))
const [a,b] = versions
const candidates = ['flight', ...fs.readdirSync(path.join(dir,'flight'))
  .filter(n=>n.startsWith('run-')).map(n=>'flight/'+n)]
const flightDir = candidates.filter(n=>fs.existsSync(path.join(dir,n,'results.json')))
  .sort((x,y)=>fs.statSync(path.join(dir,y,'results.json')).mtimeMs-fs.statSync(path.join(dir,x,'results.json')).mtimeMs)[0]
const flight = read(flightDir+'/results.json')
if (!flight.pass) throw Error('The latest flight capture needs review')
for (const v of versions) for(const test of [v.measure,v.photos,v.reentry]) {
  if((!test.pass && test!==v.reentry) || test.built!==v.measure.built) throw Error('Check '+v.folder+' evidence')
}
const names = {exterior:'기체 외형',cutaway:'상부 단면',window:'창가',aisle:'객실 쪽',sunset:'노을',night:'밤'}
const seat = {'01A':'퍼스트','03A':'비즈니스','08A':'이코노미'}
const label = n => n.split('-').map(k=>seat[k]?seat[k]+' '+k:names[k]||k).join(' · ')
const num = x => Number(x).toFixed(1)
const mib = x => num(x/1048576)
const photo = (file,alt) => '<figure><a href="'+file+'"><img loading="lazy" src="'+file+'" alt="'+alt+'"></a><figcaption>'+alt+'</figcaption></figure>'
const row = (...cells) => '<tr>'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>'
const table = (head,body) => '<div class="scroll"><table><thead>'+row(...head)+'</thead><tbody>'+body.join('')+'</tbody></table></div>'
const gpu = b.measure.gpu
const stage = n => n.replace('08A-entry-','08A 진입 ').replace('08A-settle-','착석 직후 ').replace('pan-glass-','글래스 관찰 ').replace('pan-plain-','효과 줄이기 관찰 ').replace('stationary-day','낮 정지') .replace('resting-','목록에서 대기 ').replace('unmounted-','객실 나가기 ').replace('reopened-','다시 열기 ').replace('exterior-cold','최초 외형')
let html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>0km 객실 비교</title>
<style>
body{margin:0;background:#f6f4ee;color:#18342f;font:16px/1.65 system-ui,"Malgun Gothic",sans-serif}
main{max-width:1440px;padding:4vw;margin:auto}small{font-weight:700;color:#815726;letter-spacing:.2em}
h1,h2{line-height:1.2;letter-spacing:-.035em}h1{font-size:clamp(32px,5vw,62px);margin:.3em 0}h2{border-top:1px solid #bfc9c1;padding-top:1em;margin-top:2em}
nav{display:flex;gap:1.3em;flex-wrap:wrap}a{color:#176055;text-underline-offset:4px}
p{max-width:76ch}.pair{display:grid;grid-template-columns:1fr 1fr;gap:1rem}figure{margin:0}img{width:100%;display:block;border-radius:12px}
figcaption{font-size:14px;margin:.4em 0 1em}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td{padding:.6em;border-bottom:1px solid #c9d1c8;white-space:nowrap}thead{font-weight:700;background:#e7ece6}
@media(max-width:760px){.pair{grid-template-columns:1fr}}
</style><main><small>0KM　 /　 CABIN STUDIO　　 7.1.1</small><h1>기체에서 창가까지</h1>
<nav><a href="http://127.0.0.1:18388/#/flight">비행 열기</a><a href="#photos">전후 화면</a><a href="#speed">프레임</a><a href="#memory">메모리</a><a href="#sky">비행 중 창밖</a></nav>
<p>같은 PC의 Chrome으로 기존 b976189와 수정본을 비교했습니다. 각 사진을 누르면 원래 크기로 열립니다. 움직임과 메모리는 사진 촬영과 분리해 측정했습니다.</p>
<h2 id="photos">좌석과 창문</h2>`
if(b.photos.photos.includes('windows'))html+='<h3>창문 배열 보기</h3><p>기체 미리보기에서 같은 이름의 버튼을 누르면 날개 위로 시점이 이동합니다. 기본 각도로 돌아가거나 바로 단면을 열 수 있습니다.</p>'+photo('after/windows.png','수정 후 · 측면 창문 배열')
for(const name of b.photos.photos.filter(n=>a.photos.photos.includes(n))) {
  html+='<h3>'+label(name)+'</h3><div class="pair">'+versions.map((v,i)=>photo(v.folder+'/'+name+'.png',i?'수정 후':'수정 전')).join('')+'</div>'
}
html+='<h2 id="speed">Chrome 프레임</h2><p>'+b.measure.chrome+' · '+gpu.gpu+'<br>'+gpu.viewport.join(' × ')+' · 캔버스 '+gpu.width+' × '+gpu.height+' · DPR '+gpu.dpr+' · 안티앨리어싱 '+(gpu.antialias?'켜짐':'꺼짐')+'</p>'
html+='<p>WebGL을 그린 애니메이션 프레임을 셌습니다. 모니터의 실제 화면 제시 횟수는 측정하지 않았습니다. 정지한 미리보기는 다시 그릴 필요가 없으면 쉬므로 정지 구간은 FPS 목표 판정에서 제외합니다. 이동 중 지연이 80ms를 넘으면 카메라의 한 번 이동량을 제한해 실제 전환이 길어질 수 있습니다.</p>'
const rollup=(v,prefix)=>{
  const runs=v.measure.samples.filter(s=>s.name.startsWith(prefix))
  const total=runs.reduce((n,s)=>n+s.ms,0)
  const frames=runs.reduce((n,s)=>n+s.webgl.frames,0)
  const gaps=runs.flatMap(s=>s.webgl.gaps).sort((a,b)=>a-b)
  return [num(1000*frames/total),num(total/runs.length),num(gaps[Math.ceil(gaps.length*.95)-1]),num(gaps.at(-1)),gaps.filter(n=>n>50).length]
}
html+='<h3>동작별 합산</h3><p>전체 그리기 프레임 수를 해당 구간의 총 경과 시간으로 나눴습니다. 좌석 진입은 네 번, 각 관찰은 두 번입니다. 관찰 시간에는 자동 조작 대기도 포함됩니다. 60 FPS에서 한 프레임의 시간은 약 16.7ms입니다.</p>'
html+=table(['동작','버전','합산 FPS','회당 평균 ms','p95 ms','최장 ms','50ms 초과'],
  [['08A-entry-','08A 진입'],['pan-glass-','글래스 관찰'],['pan-plain-','효과 줄이기 관찰']].flatMap(([prefix,label])=>
    versions.map((v,i)=>row(label,i?'후':'전',...rollup(v,prefix)))))
html+='<p>검수 중 Windows 비페이징 풀이 10.7GiB, 여유 메모리가 155MiB였던 시점이 있습니다. 시스템 부하의 영향이 커서 수치 차이 전체를 렌더러 변경의 효과로 해석할 수 없습니다. 측정한 좌석 미리보기에는 동영상 재생이 없습니다.</p><h3>회차별 기록</h3>'
const samples=[]
for(const x of a.measure.samples){
  const y=b.measure.samples.find(s=>s.name===x.name)
  if(!y)continue
  for(const [i,s] of [x,y].entries())samples.push(row(stage(x.name),i?'후':'전',num(s.ms),num(s.webgl.fps),num(s.webgl.p95),num(s.webgl.max),s.webgl.over50,JSON.stringify(x.quality)===JSON.stringify(y.quality)?'예':'확인 필요'))
}
html+=table(['구간','버전','시간 ms','FPS','p95 ms','최장 ms','50ms 초과','설정 일치'],samples)
html+='<h2 id="memory">강제 메모리 수거 후</h2><p>각 칸은 JS 힙과 외부 버퍼의 MiB입니다. 두 값은 전체 PC나 그래픽 메모리를 나타내지 않습니다. 수정 후에는 노선 목록에 있는 동안 미리보기 한 개를 최대 45초 보관합니다. 빠른 복귀 검사에서는 같은 캔버스를 재사용하므로 완전히 해제한 뒤의 메모리는 확인할 수 없습니다. 짧은 재진입 검사로 장기 누수를 배제할 수 없습니다.</p>'
if(!a.reentry.pass||!b.reentry.pass)html+='<p>재진입 검사가 일부 중단됐습니다. 기록된 값만 표시합니다. 이전 실행 '+(a.reentry.pass?'완료':'부분 측정')+', 이후 실행 '+(b.reentry.pass?'완료':'부분 측정')+'.</p>'
const mem=v=>[...v.measure.memory,...v.reentry.memory.filter(m=>m.name!=='exterior-cold')]
const size=m=>m?mib(m.retained.usedSize)+' / '+mib(m.retained.backingStorageSize):'—'
html+=table(['시점','이전 힙 / 버퍼','이후 힙 / 버퍼','이후 리스너'],[...new Set([...mem(a),...mem(b)].map(m=>m.name))].map(name=>{const x=mem(a).find(m=>m.name===name),y=mem(b).find(m=>m.name===name);return row(stage(name),size(x),size(y),y?.dom.jsEventListeners??'—')}))
if(fs.existsSync(path.join(dir,'after/natural.json'))){
  const result=read('after/natural.json')
  if(result.built===b.measure.built){
    html+='<p>강제 수거 없이 08A를 나갔다 다시 앉기 '+(result.cycles?.length||0)+'회 완료. <a href="after/natural.json">별도 조작 기록</a></p>'
  }
}
html+='<h2 id="sky">비행 중 창밖</h2><p>실제 렌더러에 고도와 속도를 넣어 별도로 확인했습니다. 고개를 돌리면 3D 형상을 다시 그리고, 시선이 고정되면 같은 크기로 저장한 실내와 움직이는 창밖을 합성합니다.</p>'
if(flight.timing){
  const t=flight.timing
  html+='<p>01A 순항 중 '+num(t.elapsedMs/1000)+'초간 '+t.drawnFrames+'프레임을 그렸습니다. 전체 시간 기준 '+num(t.framesPerElapsedSecond)+' FPS, p95 '+num(t.p95GapMs)+'ms, 최장 '+num(t.maxGapMs)+'ms입니다. 이동과 고정 시야 모두 안정적인 60 FPS에는 미달했습니다.</p>'
}
html+='<div class="pair">'
for(const n of fs.readdirSync(path.join(dir,flightDir)).filter(n=>n.endsWith('-cached.png')||/^moving-(start|end)\.png$/.test(n)))html+=photo(flightDir+'/'+n,n.replace(/(-cached)?\.png$/,''))
html+='</div><p>실시간 지형과 기상은 사용하지 않습니다. 풍경은 기존 사진과 지면, 구름의 움직임을 합성합니다.</p><h2>검증 원본과 자산</h2><nav><a href="../0km-studio/docs/cabin-studio-audit.json">창 정렬 수치</a><a href="comparison.md">측정표</a><a href="'+flightDir+'/results.json">비행 렌더링 검사</a><a href="../0km-studio/assets/blender/aircraft-cabin-studio.blend">Blender</a><a href="../0km-studio/client/public/models/aircraft-cabin-studio.glb">웹 GLB</a><a href="../0km-studio/client/public/models/aircraft-cabin-studio.json">좌석 좌표</a>'
for(const v of versions)for(const f of ['measure','reentry'])html+='<a href="'+v.folder+'/'+f+'.json">'+v.folder+' · '+f+'</a>'
html+='<a href="../0km-studio/docs/cabin-rendering-71.md">방법과 한계</a></nav></main></html>'
for(const [,file] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
  if(!file.startsWith('http')&&!file.startsWith('#')&&!fs.existsSync(path.join(dir,file)))throw Error(file)
}
fs.writeFileSync(path.join(dir,'index.html'),html)
console.log('Gallery checked. Flight test passed:',flight.pass)
