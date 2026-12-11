"""Summarize completed runs without converting a failed gate into a pass."""
from pathlib import Path
from datetime import datetime,timezone
from collections import Counter
import json,sys,re
import math

root=Path(__file__).resolve().parents[2]
e=root/'tests/evidence/load'
def load(path):return json.loads(path.read_text(encoding='utf-8-sig'))
runs=[(p.parent,load(p)) for p in sorted(e.glob('run-*/results.json'))]
if not runs:raise SystemExit('No complete load measurements')
folder,r=runs[-1]
m=r['latencies'];t=r['totals'];hours=(r['heldSeconds'] or 0)
get=lambda key: m.get(key,{}).get('p95Ms')
rows=[json.loads(s) for s in (folder/'observations.ndjson').read_text(encoding='utf8').splitlines() if s]
mem=r.get('memory',[])
def peak(name,key):
    return round(max(p[key] for s in mem for p in s['processes'] if p['ProcessName']==name)/1048576,1)
def latency(x,k):
    value=x['latencies'].get(k,{}).get('p95Ms')
    if value is None:return '표본 없음'
    if value>=10000 and x['environment']['driver'].startswith('Node native'):return '≥10,000'
    return f'{value:,}'
snap=next((s for s in rows if s.get('phase')=='hold-start'),{})
lastData=[s for s in rows if 'connected'in s and s.get('phase')!='ramp']
complete=hours>=r['durationTargetSeconds'] and not r['stopReason']
capacity=r['overflowVerified'] and all(s['n']==0 for s in r['occupantsAfterCleanup'])
transport=r['minConnected']==100 and t['unexpectedClose']==0
http=get('http.steady');chat=get('chat.sendToPeer');seat=get('seat.requestToPeerBatch')
timing=all(isinstance(v,(int,float)) for v in (http,chat,seat)) and http<=500 and chat<=300 and seat<=300
db=[]
if (folder/'mysql-metrics.ndjson').exists():
    db=[json.loads(s) for s in (folder/'mysql-metrics.ndjson').read_text(encoding='utf-8-sig').splitlines()]
server={}
if len(sys.argv)>1 and r.get('holdStartedAt'):
    began=datetime.fromisoformat(r['holdStartedAt'].replace('Z','+00:00'))
    end=datetime.fromisoformat(r['holdEndedAt'].replace('Z','+00:00'))
    counts=Counter();causes=Counter();sendLimit=[];inside=False
    for line in Path(sys.argv[1]).read_text(encoding='utf8',errors='replace').splitlines():
        match=re.match(r'^(\S+T\S+)\s+(\w+)\s',line)
        if match:
            try:instant=datetime.fromisoformat(match[1]);inside=began<=instant<=end
            except ValueError:inside=False
            if inside:
                counts[match[2]]+=1
                delay=re.search(r'Send time (\d+) \(ms\).*exceeded the allowed limit (\d+)',line)
                if delay:sendLimit.append(dict(at=instant.isoformat(),sendMs=int(delay[1]),limitMs=int(delay[2])))
        elif inside and (line.startswith('kr.zerokm.studio.Fault:') or line.startswith('java.lang.')):
            causes[line.split(':',1)[0]]+=1
    server=dict(windowStart=r['holdStartedAt'],windowEnd=r['holdEndedAt'],logLevels=counts,exceptionTypes=causes,sendLimitExceeded=sendLimit)
    (folder/'server-log-counts.json').write_text(json.dumps(server,indent=2),encoding='utf8')
status='DONE' if complete and transport and timing and capacity and r['physicallyMovedDuringMax']==100 and t['unexpectedHTTP']==0 else 'FAILED'
lines=[
    '# 단일 Spring 실시간 부하 측정',
    '',
    f'**AT062 {status}.** 마지막 실행은 {hours:,.1f}초를 측정했다. 최초 배치는 한강 30명, 광안리 30명, 에펠 30명, 루브르 10명이다.',
    '',
    '| 항목 | 마지막 실행 |',
    '|---|---:|',
    f'| 유지 구간 | {r["holdStartedAt"]} ~ {r["holdEndedAt"]} (UTC) |',
    f'| 실제 연결 최소 / 최대 | {r["minConnected"]} / {r["maxConnected"]} |',
    f'| 3.5초 내 최근 방송 수신 최소 인원 | {r["minFresh"]} |',
    f'| 전원 이동 구간에서 실제 변위 관찰 | {r["physicallyMovedDuringMax"]} / 100 |',
    f'| 전원 이동 구간 드라이버 입력 시도 주기 | {r["allMovingTicks"]/120:.2f} Hz (100ms 목표, 60초 × 2 구간) |',
    f'| 유지 구간 HTTP p95 | {latency(r,"http.steady")} ms (목표 500ms) |',
    f'| 채팅 송신에서 상대 수신 p95 | {latency(r,"chat.sendToPeer")} ms (목표 300ms) |',
    f'| 채팅 서버 발행에서 상대 수신 p95 | {latency(r,"chat.emitToPeer")} ms |',
    f'| 좌석 요청에서 상대 점유·해제 수신 p95 | {latency(r,"seat.requestToPeerBatch")} ms ({t["seatReceived"]}개 표본) |',
    f'| 이동 배치 수신 간격 p95 | {latency(r,"ws.batchInterval")} ms (설정 200ms) |',
    f'| 이동 이벤트 서버 발행에서 상대 수신 p95 | {latency(r,"ws.emitToDelivery")} ms |',
    f'| HTTP 오류 / 전체 | {t["unexpectedHTTP"]:,} / {t["http"]:,} |',
    f'| 예기치 않은 WS 종료 / 유예 내 복구 | {t["unexpectedClose"]} / {t.get("recovered",0)} |',
    f'| 송신 이동 / 수신 이동 배치 | {t["moveSent"]:,} / {t["batches"]:,} |',
    f'| 상대 수신을 확인한 고유 채팅 / 송신 | {r["uniqueChatEventsAtPeers"]} / {t["chatSent"]} |',
    f'| 정상 정원 초과 / 마지막 정리 | {"ROOM_FULL" if r["overflowVerified"] else "미확인"} / '+', '.join(str(i['n']) for i in r['occupantsAfterCleanup'])+'명 |',
]
if server.get('sendLimitExceeded'):
    delays=', '.join(f'{s["sendMs"]:,}ms' for s in server['sendLimitExceeded'])
    recovered=', '.join(f'{s["elapsedMs"]/1000:.2f}초' for s in rows if s.get('phase')=='same-membership-recovered')
    lines+=['',f'Spring 로그에 송신 제한 10초를 넘긴 세션의 소요 시간이 {delays}로 기록됐다. 같은 멤버십 복구에는 각각 {recovered}가 걸렸다. 서버 발행→수신 통계에는 두 로컬 시계의 차이 때문에 음수로 나타난 표본을 제외했다. 채팅 송신→상대 수신 측정은 드라이버의 동일 시계를 사용했다.']
if mem:lines+=['',f'실제 리스닝 PID 표본 기준 최대 작업 집합은 Spring {peak("java","WorkingSet64")}MiB, MySQL {peak("mysqld","WorkingSet64")}MiB였다. 시험 중 드라이버 RSS 최대값은 {max(s["driverRss"] for s in mem)/1048576:.1f}MiB다.']
if db:
    first,last=db[0],db[-1]
    lines+=['',f'DB 표본은 {first["at"]}에서 {last["at"]}까지다. 이 구간의 InnoDB 행 잠금 대기는 {last["status"]["Innodb_row_lock_waits"]-first["status"]["Innodb_row_lock_waits"]}회, 누적 대기 시간 증가는 {last["status"]["Innodb_row_lock_time"]-first["status"]["Innodb_row_lock_time"]}ms였다. 누적 서버 카운터의 표본 간 차이를 사용했다.']
if (folder/'phase-http.ndjson').exists():
    phaseSamples=[json.loads(s) for s in (folder/'phase-http.ndjson').read_text(encoding='utf8').splitlines()]
    lines+=['','## 독립 공개 목록 측정','','별도 Python 프로세스가 8초 간격으로 공간 목록을 조회하고 네 방 인원을 확인했다. 원시 시간은 Windows monotonic clock 눈금 단위로 양자화될 수 있다. 0ms는 한 눈금보다 짧은 측정이다.','','| 구간 | 성공 / 전체 | p95 (ms) | 예상 인원과 일치한 표본 |','|---|---:|---:|---:|']
    expected=dict(zip(('hangang-sunset','gwangalli-ocean','eiffel-atelier','louvre-secret-study'),(30,30,30,10)))
    for name,label in [('mixed','혼합'),('all-moving','전원 이동')]:
        selected=[s for s in phaseSamples if s['phase']==name];ok=[s for s in selected if s.get('status')==200]
        times=sorted(s['durationMs'] for s in ok)
        p95=times[math.ceil(len(times)*.95)-1] if times else '표본 없음'
        lines.append(f'| {label} | {len(ok)} / {len(selected)} | {p95} | {sum(s.get("population")==expected for s in ok)} |')
    lines+=['',f'[독립 HTTP·인원 원본]({folder.name}/phase-http.ndjson)']
lines+=['','## 세 실행 비교','','| 실행 | 유지 초 | 최소 소켓 | HTTP p95 (ms) | 채팅 송신→상대 p95 (ms) | 중단 사유 |','|---|---:|---:|---:|---:|---|']
for i,(p,v) in enumerate(runs,1):
    lines.append(f'| [{i}차]({p.name}/results.json) | {v["heldSeconds"]:.1f} | {v["minConnected"]} | {latency(v,"http.steady")} | {latency(v,"chat.sendToPeer")} | {v["stopReason"] or "종료 시각 도달"} |')
env=r['environment']
lines+=['','## 측정 환경','',
        f'{env["cpu"]}, Windows 11, 논리 프로세서 {env["logicalCpus"]}개, 물리 메모리 {env["hostMemoryBytes"]/1048576:,.0f}MiB. MySQL 8.4.13 포트 13386 및 Java 21 Spring 포트 18387을 전용 디렉터리에서 실행했다. Java 프로세서는 4개, 힙 상한은 768MiB였다. 최종 JAR SHA-256은 `{env["jarSha256"]}`이다.','',
        '모든 클라이언트와 서버가 같은 PC에서 루프백으로 통신했다. 1·2차는 Node 내장 WebSocket을 사용했다. 마지막 시험은 Node ws 8.23.1에서 압축 협상을 끄고 방별 관찰자가 이동 배치를 해석했다. 혼합 구간에는 약 20%가 이동했고, 5분과 24분부터 전원 이동을 60초씩 측정했다. 드라이버, 압축과 부하 패턴이 달라 단일 변경의 효과를 분리해 계산할 수 없다.','',
        'GPU FPS, 원격망 지연 및 모바일 장치 성능은 이 네트워크 시험의 측정 범위 밖이다. 서버 이벤트 지연은 서버 발행 또는 클라이언트 요청 시점 기준으로 각각 표시했다. 실제 서버 수신 시각을 직접 계측한 값은 별도로 수집하지 않았다.','',
        f'[실행별 원시 관찰]({folder.name}/observations.ndjson) · [최종 결과 JSON]({folder.name}/results.json) · [DB 표본]({folder.name}/mysql-metrics.ndjson) · [호스트 표본](host.json)']
(e/'REPORT.md').write_text('\n'.join(lines)+'\n',encoding='utf8')
print(json.dumps(dict(status=status,heldSeconds=hours,minConnected=r['minConnected'],http= get('http.steady'),chat=get('chat.sendToPeer'),seat=get('seat.requestToPeerBatch'),transport=transport),ensure_ascii=True))
