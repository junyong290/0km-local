const fs=require('fs'),dir='../access-sky/'
const read=f=>JSON.parse(fs.readFileSync(dir+f+'/stats.json'))
const a=read('before'),b=read('after')
if(String(a.canvas)!==String(b.canvas)||a.errors.length||b.errors.length)throw Error('Check captures')
const views={exterior:'기체 외관',cutaway:'상부 단면',First:'퍼스트',Business:'비즈니스',Economy:'이코노미',window:'01A 창가',detail:'01A에서 고개 돌리기'}
const metrics={first:'첫 진입',cutaway:'단면 전환',Economy:'이코노미',Business:'비즈니스',First:'퍼스트',seat:'01A 착석',reentry:'재진입'}
const cell=x=>[x.ms,x.fps,x.p95,x.max,x.over50].map((n,i)=>'<td>'+n.toFixed(i===4?0:1)+'</td>').join('')
fs.writeFileSync(dir+'index.html',`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>0km · 객실 7.4</title><style>
body{margin:0 auto;padding:5vw;max-width:1430px;background:#f3f0ea;color:#232329;font:16px/1.75 system-ui}header{letter-spacing:.13em;color:#9c4733}h1{font-size:clamp(32px,5vw,64px);line-height:1.2;letter-spacing:-.045em}h2{margin-top:48px}video{width:100%;max-height:70vh;background:#191922}img,video{border-radius:14px}img{width:100%;display:block}article{display:grid;grid-template-columns:1fr 1fr;gap:15px}a{color:#754131}section{overflow:auto}table{width:100%;min-width:720px;border-collapse:collapse;text-align:right;font-variant-numeric:tabular-nums}td,th{padding:10px;border-bottom:1px solid #ccc}tr:nth-child(even){background:#fff9}p{max-width:880px}@media(max-width:720px){article{grid-template-columns:1fr}}</style>
<header>0km　 /　 CABIN STUDY　 7.3 → 7.4</header><h1>구름 위에서 창가까지</h1>
<p>Windows Google Chrome에서 기존 미리보기 동선을 따라 촬영했습니다. 화면을 누르면 원본을 볼 수 있습니다. 좌석, 카메라 명령, 기본 조명과 해상도를 맞췄습니다. 구름 위치와 전환 프레임은 촬영 시점에 따라 달라집니다.</p>
<video controls preload="metadata" poster="after/exterior.png" src="flight.mp4"></video><p>실제 Chrome 화면을 시간 순서대로 기록한 무음 영상입니다. 미리보기에서 좌석을 살펴보며 예약이나 공부 기록은 만들지 않았습니다.</p>
<h2>전환 시간과 프레임</h2><p>같은 PC, ${a.canvas[0]} × ${a.canvas[1]}, DPR ${a.canvas[4]}. 녹화와 측정은 분리했습니다. 브라우저 requestAnimationFrame 간격을 각 구간에서 한 차례 측정했습니다. GPU가 표시한 고유 프레임 수와 차이가 있을 수 있습니다. 첫 진입에는 자산 대기와 UI 조작이, 단면에는 자동 전환 대기가 포함됩니다. 캐시와 메모리 상태가 달라질 수 있어 작은 차이를 개선 효과로 단정할 수 없습니다.</p>
<section><table><thead><tr><th>구간</th><th>버전</th><th>소요 ms</th><th>평균 FPS</th><th>p95 ms</th><th>최대 ms</th><th>50 ms 초과</th></tr></thead>${Object.entries(metrics).map(([k,v])=>'<tr><td>'+v+'</td><td>7.3</td>'+cell(a[k])+'</tr><tr><td>'+v+'</td><td>7.4</td>'+cell(b[k])+'</tr>').join('')}</table></section>
${Object.entries(views).map(([k,v])=>'<h2>'+v+'</h2><article>'+['before','after'].map((f,i)=>'<a href="'+f+'/'+k+'.png">'+(i?'7.4 수정 후':'7.3 수정 전')+'<img loading="lazy" src="'+f+'/'+k+'.png"></a>').join('')+'</article>').join('')}
<h2>검수 범위</h2><p>72석과 30개 창의 좌표를 유지했습니다. 외부는 고정된 지평선과 서로 다른 거리에 합성한 구름층입니다. 구름 속을 통과하는 체적 시뮬레이션은 없으며 일부 방향에서는 무늬 반복과 기체의 각진 윤곽이 보입니다. 좌석 이동 중 안정적인 60 FPS는 아직 확인되지 않았습니다. 영상과 차임벨은 변경하지 않았습니다.</p>
<a href="before/stats.json">이전 측정값</a> · <a href="after/stats.json">이후 측정값</a> · <a href="audit.json">좌석과 창 정렬 검사</a></html>`)
