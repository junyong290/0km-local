// Run from the repository after departure.cjs sample1..3 in each output directory.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.resolve(process.argv[2] || '../departure-fps')
const read = file => JSON.parse(fs.readFileSync(path.join(root, file),'utf8'))
const median = a => [...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]
const round = n => +n.toFixed(1)
function stats(d) {
  const ordered = [...d].sort((a,b)=>a-b)
  return {fps:round(1000*d.length/d.reduce((x,y)=>x+y,0)),
    p95:round(ordered[Math.ceil(d.length*.95)-1]),max:round(ordered.at(-1)),
    slow:d.filter(x=>x>50).length}
}
function run(group,i) {
  const id=group+'/sample'+i, r=read(id+'.json'), audio=read(id+'-detail.json')
  assert.deepEqual(r.viewport,[1366,768])
  assert.equal(r.ua.includes('HeadlessChrome'),!group.startsWith('desktop/'))
  assert.equal(r.dpr,1)
  assert.deepEqual(r.resolution,[[1280,720,1]])
  assert.equal(r.posts,1)
  assert.equal(r.plays,1)
  assert.deepEqual(r.full,[true])
  assert(audio.sounds.some(s=>s[1]))
  // Historical b0b6f6f performance captures used the previous sound set.
  const expected=audio.sounds.some(([d])=>Math.abs(d-3.144)<.002)
    ? [.19,3.144,16] : [.19,1.95,12.5325,16]
  for(const duration of expected)
    assert.equal(audio.sounds.filter(([d])=>Math.abs(d-duration)<.01).length,1)
  const t=r.intervals, dt=t.slice(1).map((x,j)=>x-t[j])
  const apiEnd=r.api[0][0]+r.api[0][1]
  const during=(a,b)=>stats(dt.filter((_,j)=>t[j+1]>a&&t[j]<b))
  return {id,drag:during(-Infinity,0),transition:during(apiEnd,r.first+400),
    total:stats(dt),api:r.api[0][1],first:round(r.first),afterApi:round(r.first-apiEnd)}
}
const groups=['base','tuned'].map(g=>[1,2,3].map(i=>run(g,i)))
const fields=[
 ['절취 평균 FPS',r=>r.drag.fps],['절취 p95 (ms)',r=>r.drag.p95],
 ['절취 최대 (ms)',r=>r.drag.max],['전환 평균 FPS',r=>r.transition.fps],
 ['전환 최대 (ms)',r=>r.transition.max],['전체 50ms 초과 횟수',r=>r.total.slow],
 ['탑승 API (ms)',r=>r.api],['응답 종료 → 첫 영상 프레임 (ms)',r=>r.afterApi],
 ['손 놓기 → 첫 영상 프레임 (ms)',r=>r.first]]
const summarize=data=>fields.map(([label,fn])=>[label,...data.map(rows=>median(rows.map(fn)))])
const table=summarize(groups)
const desktop=['desktop/base','desktop/tuned'].map(g=>[1,2,3].map(i=>run(g,i)))
const visible=summarize(desktop)
console.table(table)
console.table(visible)
fs.writeFileSync(path.join(root,'summary.json'),JSON.stringify({groups,table,desktop,visible},null,2))
const rows=data=>data.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')
// One dot per frame interval. Both columns share the same time and duration scale.
function plot(r){
  const {intervals:t}=read(r.id+'.json')
  const x=v=>48+v*.32, y=v=>154-Math.min(700,v)*.2
  const points=t.slice(1).map((v,i)=>{
    const dt=v-t[i], at=t[i]-(r.first-r.afterApi)
    return at < -100 || at > 1250 ? '' :
      '<circle cx="'+x(at)+'" cy="'+y(dt)+'" r="'+(dt>50?3:1.7)+'" fill="'+(dt>50?'#b24d24':'#206962')+'"><title>'+round(at)+' ms · '+round(dt)+' ms</title></circle>'
  }).join('')
  return '<svg role="img" aria-label="응답 전후 프레임 간격" viewBox="0 0 470 184" style="background:white;width:100%">'+
    '<path d="M48 10V154H450 M16 144H450" fill="none" stroke="#a6aaa4"/>'+
    '<g font-size="11" fill="#45504a"><text x="6" y="17">700</text><text x="6" y="139">50</text><text x="47" y="172">응답</text><text x="350" y="172">+1초</text></g>'+points+'</svg>'
}
fs.writeFileSync(path.join(root,'index.html'),`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>0km · 탑승 성능 비교</title>
<style>body{max-width:950px;margin:auto;padding:4vw;background:#f7f6f0;color:#193937;font:16px/1.65 system-ui}h1{font-size:clamp(27px,4vw,48px);letter-spacing:-.05em;margin:.3em 0}h2{margin-top:2em}b{color:#935335;letter-spacing:.1em}table{width:100%;border-collapse:collapse;background:white}td,th{text-align:right;padding:10px;border-bottom:1px solid #ddd}td:first-child,th:first-child{text-align:left}a{color:#086058}div{overflow:auto}img,video{display:block;width:100%;border-radius:12px;margin:.6em 0}section{display:grid;grid-template-columns:1fr 1fr;gap:15px}@media(max-width:600px){section{display:block}}small{color:#586464}</style>
<b>0km &nbsp; / &nbsp; STUDY FLIGHT</b><h1>탑승권에서 이륙까지</h1>
<p>Windows · Google Chrome 158 · 1366 × 768 · DPR 1 · 01A · 720p · 1배속</p>
<h2>일반 Chrome 창에서 비교한 결과</h2>
<p>수정 전 b0b6f6f와 현재 코드를 같은 검증 서버에서 실행했다. 중간 버전과 교대로 측정한 기준값을 보존하고 최종 수정 후 세 번 다시 측정했다. 표는 각 세 번의 중앙값이다. 두 조건 모두 녹화를 껐다.</p>
<table><tr><th>항목</th><th>수정 전</th><th>수정 후</th></tr>${rows(visible)}</table>
<h2>탑승 응답 전후의 프레임 간격</h2>
<p>왼쪽은 수정 전, 오른쪽은 수정 후다. 점이 높을수록 더 오래 멈췄다. 주황색은 50ms를 넘은 프레임이다. 점 위에 마우스를 올리면 시점과 간격을 볼 수 있다.</p>
${desktop[0].map((r,i)=>'<section><div>수정 전 · '+(i+1)+plot(r)+'</div><div>수정 후 · '+(i+1)+plot(desktop[1][i])+'</div></section>').join('')}
<h2>창을 띄우지 않은 Chrome 비교</h2>
<p>동일한 크기에서 이전 버전 세 번, 수정 버전 세 번을 별도로 측정했다. 서버 응답 시간 차이가 커서 클라이언트 개선 폭은 응답 이후 시간도 함께 봐야 한다.</p>
<table><tr><th>항목</th><th>수정 전</th><th>수정 후</th></tr>${rows(table)}</table>
<p>절취는 마우스를 움직이기 시작해서 놓을 때까지, 전환은 탑승 응답이 끝난 시점부터 영상 프레임 콜백 후 400ms까지다. 경계에 걸친 프레임도 포함했다. FPS는 Chrome 화면 갱신 콜백 간격의 평균으로 계산했다. 영상 원본 프레임 수나 모니터에 표시된 서로 다른 프레임 수를 뜻하지 않는다. 60 FPS의 한 프레임 예산은 약 16.7ms다.</p>
<p>첫 영상은 playing 이벤트 후 영상 프레임 콜백을 받은 시점이다. 티켓이 완전히 사라지는 시각과 다르다. 전체 구간은 절취부터 첫 프레임 후 약 800ms까지이며 자동화 왕복 시간에 따라 달라진다. 실행마다 새 Chrome과 검증용 계정을 사용했다. 서버 캐시와 PC 부하는 달라질 수 있다.</p>
<h2>개별 측정</h2><div><table><tr><th>원자료</th><th>절취 FPS</th><th>전환 FPS</th><th>전체 최대 ms</th><th>50ms 초과</th><th>API ms</th><th>첫 영상 ms</th></tr>
${rows([...desktop,...groups].flat().map(r=>['<a href="'+r.id+'.json">'+r.id+'</a>',r.drag.fps,r.transition.fps,r.total.max,r.total.slow,r.api,r.first]))}</table></div>
<p><a href="summary.json">전체 집계</a> · <a href="tuned/sample2-detail.json">재생 및 오디오 이벤트</a></p>
<h2>Chrome 화면</h2><section><div>수정 전<img src="desktop/base/sample2.png" alt="기존 비행"></div><div>수정 후<img src="desktop/tuned/sample2.png" alt="개선한 비행"></div></section>
<small>각 실행에서 이륙 초반을 캡처했다. 촬영된 영상 시점은 조금씩 다르다.</small>
${fs.existsSync(path.join(root,'tuned/original.json'))?'<p><a href="tuned/original.png">4K 원본 선택 화면</a> · <a href="tuned/original.json">실제 재생 해상도</a></p>':''}
${fs.existsSync(path.join(root,'final-film/partial.png'))?'<h2>절취와 사운드</h2><section><img src="final-film/partial.png" alt="절취 도중"><img src="final-film/mix.png" alt="비행 음량 조절"></section>':''}
${fs.existsSync(path.join(root,'final-film/boarding.mp4'))?'<h2>소리 포함 조작 녹화</h2><p>측정과 별도로 수집한 Chrome 화면과 앱 오디오다. 녹화본은 30 FPS로 인코딩했다.</p><video controls preload="metadata" src="final-film/boarding.mp4"></video>':''}
</html>`)
