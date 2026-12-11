// Generate a local review from one completed run. Exclude account IDs and raw events.
import fs from 'node:fs';
import path from 'node:path';
const dir=process.argv[2];
if(!dir)throw Error('Pass a completed run directory');
const r=JSON.parse(fs.readFileSync(path.join(dir,'results.json'),'utf8'));
const mem=r.memory, metrics=r.latencies;
const low=Math.min(...mem.map(s=>s.freeMiB)),high=Math.max(...mem.map(s=>s.freeMiB));
const fmt=n=>Number.isFinite(n)?n.toLocaleString('ko-KR'):'미측정';
const bounds=Math.max(1024,Math.ceil(high/512)*512);
const x=s=>56+Math.min(1,s.elapsedSeconds/1800)*685;
const y=m=>178-150*m/bounds;
const points=mem.map(s=>x(s)+','+y(s.freeMiB)).join(' ');
const chart=`<svg role="img" aria-label="검증 PC의 가용 메모리. 분별 표본의 최솟값 ${low} MiB, 최댓값 ${high} MiB" viewBox="0 0 780 212"><path d="M56 26V178H743" fill="none" stroke="#84858a"/><line x1="56" x2="743" y1="${y(1024)}" y2="${y(1024)}" stroke="#ffb08a" stroke-dasharray="5 4"/><polyline points="${points}" fill="none" stroke="#92dece" stroke-width="3"/><g fill="currentColor" font-size="13"><text x="4" y="32">${bounds}</text><text x="8" y="${y(1024)+4}">1024</text><text x="37" y="181">0</text><text x="54" y="201">0분</text><text x="385" y="201">15분</text><text x="710" y="201">30분</text></g></svg>`;
const flow=[['위치 방송 → 수신','ws.emitToDelivery'],['좌석 커밋 → 상대 수신','seat.commitToPeer'],['채팅 방송 → 상대 수신','chat.emitToPeer'],['좌석 요청 → 상대 수신','seat.requestToPeerEvent'],['채팅 송신 → 상대 수신','chat.sendToPeer'],['정상 부하 중 HTTP','http.steady']];
const rows=flow.map(([label,key])=>`<tr><th>${label}</th><td>${fmt(metrics[key]?.n)}</td><td>${fmt(metrics[key]?.p95Ms)}</td><td>${fmt(metrics[key]?.maxMs)}</td></tr>`).join('');
const connected=r.heldSeconds>=1800 && r.minConnected===100 && r.minFresh===100 && r.overflowVerified && !r.stopReason && !r.errors.length && !r.totals.unexpectedClose;
const fast=flow.slice(0,3).every(([,k])=>metrics[k]?.n>0 && metrics[k].p95Ms<=300);
fs.writeFileSync(path.join(dir,'review.html'),`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>0km 동시 접속 검증</title><style>body{background:#232329;color:#f3f0ea;font:16px/1.65 system-ui;max-width:860px;margin:5vh auto;padding:0 5vw}small,a{color:#ffb08a}section{background:#ffffff08;border:1px solid #ffffff25;border-radius:20px;padding:1.4rem;margin:1rem 0}h2{margin-top:0}table{border-collapse:collapse;width:100%}th,td{text-align:right;border-bottom:1px solid #ffffff25;padding:.5em}th:first-child{text-align:left}svg{width:100%}</style><small>0km　 /　 CAPACITY</small><h1>100명 공동 공간 검증</h1><p>연결 유지 ${connected?'통과':'미통과'} · 방송 지연 기준 ${fast?'통과':'미통과'}</p><section><h2>연결 상태</h2>측정 ${fmt(r.heldSeconds)}초 · 최소 연결 ${fmt(r.minConnected)}명 · 최근 3.5초 내 위치 방송을 받은 최소 인원 ${fmt(r.minFresh)}명<br>공간별 목표 ${r.distribution.map(Number).join(' / ')}명 · 예기치 않은 연결 종료 ${fmt(r.totals.unexpectedClose)}건</section><section><h2>메모리</h2>가용 RAM ${fmt(low)}~${fmt(high)} MiB. 점선은 중단선(1024 MiB)이다. 최초 준비부터 정리까지의 표본을 포함한다.${chart}</section><section><h2>응답과 방송 지연</h2><table><thead><tr><th>측정 구간</th><th>표본</th><th>p95 (ms)</th><th>최대 (ms)</th></tr></thead><tbody>${rows}</tbody></table></section><p>같은 PC에서 100개의 인증된 WebSocket 클라이언트를 검증 서버에 연결했다. 실물 휴대폰, 인터넷 구간, 100개 영상 스트림 및 화면 FPS는 측정 범위 밖이다.</p><a href="results.json">상세 수치 보기</a></html>`);
