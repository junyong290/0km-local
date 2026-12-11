// Run from the repository root after the two five-run Chrome series.
const fs=require('node:fs'),assert=require('node:assert/strict')
const dir='../launch-review/'
const read=file=>JSON.parse(fs.readFileSync(dir+file+'.json','utf8'))
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]
const fmt=n=>Number(n).toFixed(1)
const labels=['탑승 API 요청 (ms)','승인 응답 종료 → 첫 영상 콜백 (ms)','절취 완료 입력 → 첫 영상 콜백 (ms)','입력 → 객실 페이드 종료 (ms)','전환 FPS','전환 최대 간격 (ms)','첫 영상 후 550ms 동안 FPS','첫 영상 후 550ms 최대 간격 (ms)','절취 드래그 FPS','입력 이후 관측된 최대 간격 (ms)']
function interval(a,start,end){
  const gaps=a.slice(1).flatMap((t,i)=>t>start && a[i]<end?[t-a[i]]:[])
  assert(gaps.length && a.at(-1)>=end-17)
  return [1000*gaps.length/gaps.reduce((x,y)=>x+y,0),Math.max(...gaps)]
}
function series(version,length=5){
  const runs=Array.from({length},(_,i)=>{
    const path=version+'/sample'+(i+1),s=read(path),detail=read(path+'-detail')
    assert.equal(s.posts,1)
    assert.deepEqual(s.viewport,[1366,768])
    assert.equal(s.dpr,1)
    assert.equal(s.screenMode,'window')
    assert.deepEqual(s.full,[true])
    assert.deepEqual(s.resolution[0],[1280,720,1])
    assert.equal(detail.sounds.filter(([d])=>Math.abs(d-3.144)<.002).length,1)
    const n=s.network[0]
    const values=[s.api[0][1],s.first-n.end,s.first,s.fade,
      ...interval(s.intervals,n.end,s.first+400),...interval(s.intervals,s.first,s.first+550),
      interval(s.intervals,-Infinity,0)[0],interval(s.intervals,0,s.intervals.at(-1))[1]]
    assert(values.every(Number.isFinite))
    return {path,values,server:n.server,ua:s.ua,decoded:s.decoded}
  })
  const requests=fs.existsSync(dir+version+'/requests.json')?read(version+'/requests'):[]
  return {runs,requests,solo:median(requests),values:labels.map((_,i)=>median(runs.map(r=>r.values[i])))}
}
const before=series('before'),after=series('after')
const tx=median(after.runs.map(r=>r.server.find(([k])=>k==='boarding')[1]))
console.log(labels.map((k,i)=>[k,fmt(before.values[i]),fmt(after.values[i])]),"tx",tx)
const proof=read('after/proof'),quality=read('after/original')
assert.equal(proof.bells.length,2)
const reboot=fs.existsSync(dir+'reboot/sample3-detail.json')?series('reboot',3):null
const out={labels,before,after,tx,quality,reboot}

fs.writeFileSync(dir+'summary.json',JSON.stringify(out,null,2))
const table=(heads,rows)=>'<div class="scroll"><table><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>0km · 출발 성능 검증</title>
<style>*{box-sizing:border-box}body{margin:auto;max-width:1060px;background:#f7f5ee;color:#123b36;padding:5vw 4vw 80px;font:16px/1.7 "Malgun Gothic",sans-serif}header{padding:30px 0;border-bottom:2px solid}small{letter-spacing:.12em;color:#986126}h1{font-size:clamp(27px,5vw,46px);letter-spacing:-.05em;margin:.25em 0}h2{margin-top:2.2em}a{color:#11615b}img{max-width:100%;border-radius:12px;display:block;margin-bottom:8px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{white-space:nowrap;text-align:right;padding:10px;border-bottom:1px solid #c8d2ca}td:first-child,th:first-child{text-align:left}th{background:#153e38;color:white}td:last-child{font-weight:bold}p{max-width:78ch}audio{width:100%}@media(max-width:640px){.pair{grid-template-columns:1fr}}</style>
<header><small>0KM　 /　 STUDY FLIGHT　　 2026.12.09</small><h1>탑승권을 찢은 뒤 첫 장면까지</h1>Windows · Google Chrome 158 일반 창 · 1366 × 768 · DPR 1 · 01A · 개인 DB와 분리</header>
<h2>같은 조건에서 각 5회 측정한 중앙값</h2>
${table(['측정 구간','수정 전 · 101d2e8','수정 후'],labels.map((l,i)=>[l,fmt(before.values[i]),fmt(after.values[i])]))}
<p>안정적인 60 FPS에 도달하지 못했습니다. 수정 후 5회의 첫 영상 구간에서 Chrome이 보고한 누락 프레임 수는 ${after.runs.map(r=>r.decoded[0].dropped+'/'+r.decoded[0].frames).join(', ')}입니다. 60 FPS에서는 한 프레임에 약 16.7ms를 쓸 수 있습니다. 전환은 탑승 응답 종료부터 첫 영상 콜백 400ms 뒤까지입니다. 계기판이 나타난 뒤의 끊김도 확인하도록 첫 영상부터 550ms 구간을 함께 집계했습니다. 마지막 행은 각 회차에서 기록된 마지막 프레임까지 포함합니다. 기록이 끝나는 시점은 첫 영상 후 약 0.6~1.1초로 다릅니다.</p>
<p>Chrome의 requestAnimationFrame 간격을 측정했습니다. 경계와 겹치는 간격을 포함해 평균 간격의 역수로 계산했습니다. 영상 고유 프레임률과는 다릅니다. 첫 콜백은 재생 이벤트 후 브라우저가 영상 프레임을 제출한 때의 콜백입니다. 객실이 완전히 사라지는 시점은 페이드 종료로 따로 기록했습니다. 항목별 중앙값의 합은 전체 중앙값과 다를 수 있습니다.</p>
<p>이번 비교에서 서버 승인 후 첫 영상 콜백은 34.7ms 더 걸렸고 절취 중 FPS도 낮아졌습니다. 전체 소요 시간 감소에는 탑승 요청 단축이 크게 기여했습니다. 마지막 기준 회차에는 서버 빌드도 진행해 부하가 달랐을 수 있습니다.</p>
${reboot?'<h2>12월 10일 재부팅 후 추가 측정</h2><p>수정본으로만 3회 실행했습니다. 시스템 상태가 달라 위의 전후 비교와 분리했습니다.</p>'+table(['측정 구간','재부팅 후 중앙값'],labels.map((l,i)=>[l,fmt(reboot.values[i])]))+'<p>'+reboot.runs.map((r,i)=>'<a href="'+r.path+'.json">'+(i+1)+'회 원자료</a>').join(' · ')+'</p>':''}
<h2>실제 Chrome 화면</h2><div class="pair">${['before','after'].map((v,i)=>'<a href="'+v+'/sample1.png"><img src="'+v+'/sample1.png" alt="이륙 영상과 계기">'+['수정 전','수정 후'][i]+' · 첫 회 원본 보기</a>').join('')}</div>
<h2>서버 응답</h2><p>3D 화면을 띄우지 않고 같은 로컬 웹 프록시를 통해 탑승을 7회씩 순차 실행했습니다. 중앙값은 ${before.solo} → ${after.solo}ms입니다. 매번 새 검증 계정으로 같은 탑승권을 다시 제출하고 여행 응답과 공부 기록 연결이 유지되는지 확인했습니다.</p>
${table(['구분','7회 응답 시간 (ms)'],[['수정 전',before.requests.join(' · ')],['수정 후',after.requests.join(' · ')]])}
<p>수정 후 Chrome 5회에서 서버가 직접 기록한 탑승 트랜잭션 중앙값은 ${fmt(tx)}ms입니다. 인증, 웹 프록시, 요청 대기와 응답 전송은 이 값에서 제외됩니다. 이전 버전에는 서버 내부 타이머가 없습니다. 수정 전을 먼저 실행했으며 시스템 부하, 캐시, JVM 준비 상태에 따른 편차가 있습니다.</p>
<h2>차임과 화질</h2><p>비교 중 기본 영상은 양쪽 모두 1280 × 720, 1배속입니다. 별도 검사에서 ${quality.original[0]} × ${quality.original[1]} 원본으로 변경한 후에도 재생이 이어졌습니다. 아래는 실제 앱 출력 녹음입니다. 검증 시간을 줄이기 위해 브라우저에 전달되는 순항·착륙 단계 신호만 앞당겼습니다. 세 영상은 끝까지 1배속으로 재생했습니다.</p>
<audio controls preload="none" src="after/flight.webm"></audio><p><a href="after/proof.json">출발과 착륙 음원 재생 기록</a> · <a href="after/original.png">4K 설정 화면</a> · <a href="after/landing.png">착륙 화면</a></p>
<h2>회차별 측정</h2>${table(['원자료','API ms','첫 영상 ms','페이드 종료 ms','전환 FPS','전환 최대 ms','첫 영상 이후 최대 ms'],[before,after].flatMap((s,i)=>s.runs.map((r,j)=>['<a href="'+r.path+'.json">'+['전','후'][i]+' '+(j+1)+'</a>',...[0,2,3,4,5,7].map(k=>fmt(r.values[k]))])))}
<p><a href="summary.json">전체 요약 데이터</a> · <a href="http://127.0.0.1:18388/#/flight">내 PC에서 비행 열기</a></p></html>`
fs.writeFileSync(dir+'index.html',html)
