// Compare only captures with the same CSS viewport, WebGL buffer, GPU, sky and HUD mode.
const fs=require('node:fs'),path=require('node:path')
const root=path.resolve(__dirname,'../../../cabin-v8-review')
const read=tag=>{
  const load=name=>JSON.parse(fs.readFileSync(path.join(root,tag,name+'.json')))
  const data=load('measure'),reentry=load('reentry'),photos=load('photos')
  if(!data.pass||![reentry,photos].every(x=>x.built===data.built&&x.chrome===data.chrome))
    throw Error(tag+' requires successful motion measurement and the same frozen build and Chrome version')
  data.reentryStatus=reentry.pass?'완료':'일부만 측정 · '+(reentry.step||'진입 전')+' 단계에서 중단. '+String(reentry.failure||'검수 오류').split('\n')[0]
  data.photoStatus=photos.pass?'완료':'일부만 촬영 · '+(photos.step||'진입 전')+' 단계에서 중단'
  data.memory.push(...reentry.memory.filter(m=>m.name!=='exterior-cold'))
  data.photos=photos.photos||[]
  return data
}
const a=read('before'),b=read('after')
const quality=r=>JSON.stringify(r.quality)
const rows=a.samples.map(x=>{
  const y=b.samples.find(s=>s.name===x.name)
  if(!y)throw Error('Missing '+x.name)
  return {name:x.name,matched:quality(x)===quality(y),before:x,after:y}
})
const n=x=>Number(x).toFixed(1),mb=x=>n(x/1048576)
const fmt=r=>[n(r.webgl.fps),n(r.webgl.p95),n(r.webgl.max),r.webgl.over50,n(r.raf.fps)].join(' / ')
const lines=['# 객실 Chrome 비교','',a.chrome+' → '+b.chrome,'',a.gpu.gpu,'',
  '이전 빌드 재진입 · '+a.reentryStatus,'','이후 빌드 재진입 · '+b.reentryStatus,'',
  '촬영 상태 · 이전 '+a.photoStatus+' / 이후 '+b.photoStatus,'',
  '이전 측정 당시 PC 여유 메모리가 매우 적었다. 해상도와 렌더링 옵션이 같아도 메모리 압박이나 백그라운드 부하가 다르면 수치 차이를 코드 변경만의 효과로 해석할 수 없다. 재진입이 중단된 경우 반복 후 메모리 안정성도 판정할 수 없다.','',
  '같은 조건 여부는 각 구간의 화면 크기, 캔버스 버퍼, DPR, GPU, 안티앨리어싱, 객실 빛, 정보창 설정과 표시 영상 해상도로 확인한다.',
  '수치는 WebGL을 그린 초당 프레임 수 / 프레임 간격 p95(ms) / 최대 간격(ms) / 50ms 초과 횟수 / 초당 rAF 콜백 수 순이다. 한 rAF 구간에 실제 WebGL 그리기 호출이 있을 때 한 프레임으로 세었다. 디스플레이에 표시된 프레임 수는 따로 측정하지 않았다.',
  '정지 시 요청 기반 렌더러는 그리기를 쉬므로 0은 정지 장면의 프레임 손실을 뜻하지 않는다. 측정 구간 양 끝의 일부 간격도 지연 통계에 포함했다.','',
  '| 구간 | 동일 조건 | 이전 | 이후 |','|---|---|---|---|',
  ...rows.map(r=>'| '+r.name+' | '+(r.matched?'예':'확인 필요')+' | '+fmt(r.before)+' | '+fmt(r.after)+' |'),
  '','## 강제 GC 뒤 메모리','',
  'JS 힙 MiB / ArrayBuffer 외부 메모리 MiB / DOM 노드 / 이벤트 리스너 수 순이다. 프로세스 전체 RAM과 GPU 메모리는 포함하지 않는다. 실제 리소스 카운터는 각 measure.json의 memory.gl을 참조한다.','',
  '| 단계 | 이전 | 이후 |','|---|---|---|']
const mem=m=>m?[mb(m.retained.usedSize),mb(m.retained.backingStorageSize),m.dom.nodes,m.dom.jsEventListeners].join(' / '):'—'
for(const name of new Set([...a.memory,...b.memory].map(x=>x.name)))lines.push('| '+name+' | '+mem(a.memory.find(y=>y.name===name))+' | '+mem(b.memory.find(y=>y.name===name))+' |')
lines.push('','## 같은 조작으로 촬영한 화면','')
for(const name of a.photos.filter(n=>b.photos.includes(n)))lines.push('### '+name,'','![이전](before/'+name+'.png)','![이후](after/'+name+'.png)','')
fs.writeFileSync(path.join(root,'comparison.md'),lines.join('\n'))
console.log('Matched',rows.filter(x=>x.matched).length,'of',rows.length,'segments')
