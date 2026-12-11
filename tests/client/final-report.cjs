// Local-only evidence. Never include credentials, signed links or private DB rows.
const fs=require('node:fs'),path=require('node:path')
const dir=path.resolve(__dirname,'../../../final-review')
const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8').replace(/^\uFEFF/,''))
const has=f=>fs.existsSync(path.join(dir,f))
const repeat=has('repeat-baseline/stats.json')&&has('repeat-after/stats.json')
const original=repeat?'repeat-baseline':'paired-baseline'
const revision=repeat?'repeat-after':has('tuned-after/stats.json')?'tuned-after':has('final-after/stats.json')?'final-after':'paired-after'
const [a,b]=[original,revision].map(k=>read(k+'/stats.json'))
if(JSON.stringify(a.canvas)!==JSON.stringify(b.canvas)||a.gpu!==b.gpu||a.chrome!==b.chrome)throw Error('Different test conditions')
const audio='audio8'
const proof=read(audio+'/proof.json'),signal=read(audio+'/delivered.json')
const take=fs.readdirSync(path.join(dir,audio)).find(n=>n.startsWith('take-'))
const alignment=audio+'/'+take+'/alignment.json'
const bellTimes=signal.events.map(e=>Math.floor(e.observed/60)+'분 '+(e.observed%60).toFixed(1)+'초')
const cue=[proof.bells[0].at-proof.films.find(f=>f.src.includes('cruise')).at,proof.films.find(f=>f.src.includes('landing')).at-proof.bells[1].at]
const images={exterior:'전체 기체',cutaway:'상부 단면과 날개','zone-hover':'이코노미 구역 강조','First-hover':'퍼스트 좌석','Business-hover':'비즈니스 좌석','Economy-hover':'이코노미 좌석',window:'01A 창가',detail:'01A 주변','window-02A':'02A 창가','aisle-02A':'02A 시선 이동','window-08A':'08A 창가','aisle-08A':'08A 시선 이동'}
const stats={first:'첫 진입',cutaway:'단면 전환',Economy:'이코노미',Business:'비즈니스',First:'퍼스트',seat:'01A 진입',look:'마우스 관찰',reentry:'재진입'}
const rows=Object.entries(stats).map(([k,label])=>'<tr><th>'+label+'</th>'+['fps','low1','mean','p95','max','ms','draws','heap'].map(key=>'<td>'+[a,b].map(r=>(r[k][key]/(key==='heap'?1048576:1)).toFixed(1)).join(' → ')+'</td>').join('')+'</tr>').join('')
const names={'aircraft-cabin-studio.glb':'항공기','atlas-party.glb':'아바타','hangang-sunset.glb':'한강','gwangalli-ocean.glb':'광안리','eiffel-atelier.glb':'에펠','louvre-secret-study.glb':'루브르','cafe-shell.glb':'카페 기본 공간'}
const models=has('models.json')?read('models.json').filter(r=>names[r.name]):[]
const mobile=['baseline','after'].map(k=>has('mobile-'+k+'/stats.json')?read('mobile-'+k+'/stats.json'):{})
const transfer=has('qa/invite/transfer.json')?read('qa/invite/transfer.json'):[]
const times=enc=>transfer.filter(x=>x.encoding===enc).map(x=>(x.ms/1000).toFixed(2)).join(' / ')||'미측정'
const pair=(k,v)=>mobile.map(r=>r[k]?.[v]?.toFixed(1)??'미측정').join(' → ')
const runs=has('load.json')?read('load.json'):[]
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>0km · 객실 검수</title>
<style>body{margin:0 auto;padding:5vw;max-width:1450px;background:#232329;color:#f3f0ea;font:16px/1.65 system-ui,sans-serif;word-break:keep-all}h1{font-size:clamp(32px,5vw,68px);line-height:1.1}h2{margin-top:52px}small,a,b{color:#ffb08a}img,video{width:100%;border-radius:14px}section{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0}article{overflow:auto}table{width:100%;white-space:nowrap;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}td,th{padding:12px;border-bottom:1px solid #ffffff25;text-align:right}th:first-child{text-align:left}p{max-width:80ch}video{max-height:72vh;background:#151518}@media(max-width:760px){section{grid-template-columns:1fr}}</style>
<small>0km　 /　 STUDY ATLAS　　 2026.12.11</small><h1>같은 좌석에서 다시 본 하늘</h1>
<p>Chrome ${a.chrome} · ${a.canvas[0]} × ${a.canvas[1]} · DPR ${a.canvas[4]} · ${a.headless?'창 없는 Chrome':'일반 창'}<br>${a.gpu}</p>
<p><a href="http://127.0.0.1:18388/#/flight">내 PC에서 비행 열기</a> · <a href="https://invite.example.org/invite-health">초대 연결 확인</a> · <a href="../0km-studio/docs/verification-7.5.md">필수 기능 검수표</a> · <a href="../0km-studio/docs/presentation-75.md">실행과 복구</a></p>
<h2>휴대폰으로 다시 입장하기</h2>
<p>사용자가 고정 주소의 기존 카카오 초대로 같은 방에 다시 들어갔다. 아래 수치는 PC에서 실행한 Chrome 터치 에뮬레이션이다. 실제 휴대폰의 속도와 배터리 사용량은 별도 측정이 필요하다.</p>
<article><table><tr><th>모델</th><th>원본 MB</th><th>전송 MB</th><th>감소</th></tr>${models.map(x=>'<tr><th>'+names[x.name]+'</th><td>'+(x.original/1e6).toFixed(2)+'</td><td>'+(x.gzip/1e6).toFixed(2)+'</td><td>'+x.savedPercent+'%</td></tr>').join('')}</table></article>
<p>무손실 전송은 압축 해제 후 원본과 동일하다. GPU 메모리와 삼각형 수는 전송 압축만으로 줄지 않는다. <a href="models.json">모델별 크기와 SHA-256</a></p>
<p>10 Mbps, 지연 80 ms로 제한한 격리 HTTPS에서 기체 파일을 받아 압축 해제하기까지 원본 ${times('identity')}초, 압축 ${times('gzip')}초였다. 렌더링은 이 시간에 포함되지 않는다. <a href="qa/invite/transfer.json">전송 측정</a> · <a href="https-transfer.json">고정 주소 단일 PC 측정</a></p>
<p><a href="https-parallel.json">고정 주소에서 두 요청씩 전송한 결과</a>도 원본과 일치했다. 같은 PC에서 해당 호스트를 호출했으므로 이동통신망이나 Funnel의 외부 대역폭으로 환산할 수 없다. 초대 없이 루트 주소가 차단되는 것은 정상이다.</p>
<h2>세로 화면에서 시야 확보</h2>
<p>벽 때문에 카메라가 가까워지면 자신의 머리가 화면을 덮던 장면이다. 화면 폭과 거리를 함께 보고, 가까울 때만 내 캐릭터를 숨긴다. 충분히 멀어지면 다시 보인다. 아래 두 이미지는 같은 카페 입장 위치를 축소한 화면이다.</p>
<section style="max-width:580px"><figure><small>수정 전</small><img src="m-room.jpg" alt="시야를 가린 머리"></figure><figure><small>수정 후</small><img src="new-room.jpg" alt="확보한 창가 시야"></figure></section>
<h2>터치 조작 비교</h2><p>390 × 844, DPR 2. 카페 진입만 위와 같은 속도 제한을 적용하고 조작 시 해제했다. 최초 진입의 프레임 수에는 로딩 화면도 포함된다. 두 시험 모두 이 PC의 GPU를 사용했다.</p>
<article><table><tr><th>동작</th><th>구간 ms</th><th>평균 FPS</th><th>하위 1%</th><th>p95 ms</th><th>최대 ms</th></tr>${Object.entries({room:'한강 진입',walk:'조이스틱 이동',chair:'카페 착석',cutaway:'항공 단면',seat:'01A 착석',look:'터치 관찰'}).map(([k,n])=>'<tr><th>'+n+'</th>'+['ms','fps','low1','p95','max'].map(v=>'<td>'+pair(k,v)+'</td>').join('')+'</tr>').join('')}</table></article>
<p><a href="mobile-baseline/stats.json">이전 터치 측정</a> · <a href="mobile-after/stats.json">변경 후 터치 측정</a></p>
<section>${['room','walk','chair','seat','look'].filter(k=>has('mobile-after/'+k+'.png')).map(k=>'<figure><img loading="lazy" src="mobile-after/'+k+'.png" alt="'+k+'"></figure>').join('')}</section>
<p>진입 시간에는 첫 그리기를 포함했다. 중간 수정안의 이동 중 최대 프레임은 967ms였다. 벽 뒤에서 캐릭터가 다시 보일 때를 대비해 재질을 미리 준비한 뒤 66.6ms로 측정됐다. 이전판의 50ms보다 여전히 길다. 한 구간당 한 번의 측정으로, 기기 상태에 따라 달라질 수 있다.</p>
<h2>데스크톱 전환 성능</h2><p>각 칸은 ${a.asset} → ${b.asset} 순서다. 두 버전을 같은 PC에서 순차 실행했다. 각 구간 한 번의 관측값이므로 작은 차이는 반복 검증이 필요하다. 프레임은 브라우저 애니메이션 콜백 간격으로 측정했다. 정지 화면의 유휴 콜백은 제외했다. 하위 1%는 가장 느린 1% 프레임의 평균 시간으로 환산했다. 짧은 전환에서는 한 프레임의 영향이 크다.</p>
<article><table><tr><th>장면</th><th>평균 FPS</th><th>하위 1%</th><th>평균 ms</th><th>p95 ms</th><th>최대 ms</th><th>구간 ms</th><th>호출/프레임</th><th>JS MiB</th></tr>${rows}</table></article>
<p><a href="${original}/stats.json">이전 수치</a> · <a href="${revision}/stats.json">수정 후 수치</a> · <a href="${revision}/trace-summary.json">Chrome 추적 이벤트 집계</a></p>
<p>프로파일의 애니메이션 콜백은 메인 스레드 작업을, GPU 채널 이벤트는 그래픽 명령 처리를 포함한다. 양쪽 시간이 겹치며 GPU 칩 자체의 실행 시간은 분리하지 못했다. JS 힙은 GPU 메모리를 포함하지 않는다. <a href="paired-baseline/stats.json">첫 비교의 이전판</a> · <a href="paired-after/stats.json">첫 개선안</a> · <a href="tuned-after/stats.json">최종 조명 첫 측정</a>. 실행마다 차이가 있어 가장 빠른 구간만 합산하지 않았다.</p>
<h2>여럿이 함께 공부할 때</h2>
<p>아래는 별도 DB와 API를 사용한 같은 PC의 가상 사용자다. 실제 휴대폰 100대나 동시 영상 100개를 의미하지 않는다. 메모리가 1 GiB 아래로 내려가면 중단한다. <a href="load.json">부하 측정 상세</a></p>
<article><table><tr><th>검사</th><th>유지 초</th><th>최소 접속</th><th>HTTP p95 ms</th><th>위치 방송 p95 ms</th><th>좌석 요청→수신 p95 ms</th><th>종료</th></tr>${runs.map((r,i)=>'<tr><th>'+(i+1)+'</th><td>'+r.seconds+'</td><td>'+r.minimum+'</td><td>'+r.latency['http.steady']?.p95Ms+'</td><td>'+r.latency['ws.emitToDelivery']?.p95Ms+'</td><td>'+r.latency['seat.requestToPeerEvent']?.p95Ms+'</td><td>'+(r.reason?'중단':'종료')+'</td></tr>').join('')}</table></article>
<p>30분 재검사에서 100명의 연결을 유지했다. 좌석 점유 스냅샷은 요청 후 p95 239ms였다. 별도의 로컬 Chrome 두 세션에서 순항 영상 600프레임씩을 동시에 재생했고 11개와 7개가 누락됐다. 외부 영상 동시 접속은 미검증이다.</p>
<p><a href="qa/party/result.json">두 계정의 예약 출발과 개인 기록 복구</a> · <a href="qa/invite/checks.json">격리 HTTPS 초대 검사</a></p>
<h2>통로 이동과 중도 퇴장</h2><video controls preload="metadata" src="qa/exit-flight/exit.mp4"></video>
<h2>티켓 절취와 실제 차임</h2><video controls preload="metadata" src="flight-verified.mp4"></video>
<p>영상 약 ${bellTimes[0]}와 ${bellTimes[1]}에 차임이 들린다. 재생기에서 소리를 켜고 확인할 수 있다. 중간 검사에서는 순항 시작음이 1.042초 뒤에 울려 기준을 벗어났다. 실제 재생 이벤트와 첫 표시 프레임 중 먼저 확인되는 시점부터 미디어 진행량을 센다. 격리 계정의 비행 단계 응답만 앞당겼다. 세 영상은 1배속으로 끝까지 재생했다. Chrome 믹서에서 연속 녹음한 트랙 전체를 화면 시계에 맞추고 최종 MP4에서도 원본 차임과 파형을 대조했다. 녹화 중의 멈춤도 포함했다.</p>
<p>순항 시작 ${(cue[0]/1000).toFixed(3)}초 뒤와 착륙 ${(cue[1]/1000).toFixed(3)}초 전. 원본과의 파형 상관도 ${signal.events.map(e=>e.correlation.toFixed(3)).join(' / ')}. <a href="${audio}/proof.json">재생 이벤트</a> · <a href="${audio}/delivered.json">최종 영상 파형</a> · <a href="${alignment}">녹화 시각 대조</a></p>
${fs.existsSync(path.join(dir,'cabin.mp4'))?'<h2>객실 조작</h2><video controls preload="metadata" src="cabin.mp4"></video>':''}
${Object.entries(images).map(([key,label])=>'<h2>'+label+'</h2><section>'+[original,revision].map((folder,i)=>'<figure><small>'+(i?b.asset:a.asset)+'</small><a href="'+folder+'/'+key+'.png"><img loading="lazy" alt="'+label+'" src="'+folder+'/'+key+'.png"></a></figure>').join('')+'</section>').join('')}</html>`
fs.writeFileSync(path.join(dir,'index.html'),html)
