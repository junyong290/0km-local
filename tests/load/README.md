# 100명 공동 공간 시험

이 드라이버는 로컬 전용 Spring 인스턴스 `127.0.0.1:18387`과 전용 MySQL `127.0.0.1:13386`을 대상으로 한다. 네 방의 순서는 한강·광안리·에펠·루브르다. 기존 회원·쿠키와 분리된 임의의 시험 계정을 가입시키고 가입 후 발급된 CSRF와 각 세션 쿠키로 방에 들어간다.

각 WS 클라이언트가 자기 계정으로 STOMP CONNECT, SUBSCRIBE, 이동·채팅 SEND를 수행한다. 첫 실제 이동 방송까지 수신한 인원이 30/30/30/10명이 된 시점부터 30분을 센다. 101번째 가입 계정은 가득 찬 한강 방에서 ROOM_FULL을 받아야 한다.

v5.1 재시험은 비밀번호 해싱 작업과 실시간 방 입장을 단계별로 수행한다. 먼저 한 번에 1계정을 생성하고 다음 계정까지 100ms 쉬며, 가입을 모두 마친 뒤 최대 2명씩 입장시킨다. 준비·정리 요청의 제한 시간은 90초, 30분 유지 중 HTTP 제한 시간은 15초다. 준비 단계의 요청이 실패하면 이미 시작한 작업의 종료를 기다린 다음 가입된 회원의 현재 방을 퇴장한다. 이전 시험의 소켓이 남아 있을 때는 해당 시험 드라이버를 종료한 뒤 서버의 60초 재접속 유예가 만료되고 네 공간 인원이 0인지 확인한다.

## 재현

전용 MySQL의 런타임 디렉터리를 먼저 확보한다. 18385·18386은 기본 개발 서버와 웹 화면용이다. 아래 명령은 프로젝트 루트를 기준으로 한다. `JAVA_TOOL_OPTIONS`는 서버를 시작하는 프로세스에 적용한다.

```powershell
$env:ZKM_V5_RUNTIME = Join-Path $env:TEMP ('zkm-load-' + [Guid]::NewGuid())
$env:ZKM_V5_DB_PORT = '13386'
$env:ZKM_V5_SERVER_PORT = '18387'
$env:JAVA_TOOL_OPTIONS = '-Xms128m -Xmx768m -XX:ActiveProcessorCount=4'
& ./server/scripts/start-db.ps1 -Port 13386 -MysqlHome $env:ZKM_V5_MYSQL_HOME
& ./server/scripts/start-api.ps1 -Background
Push-Location tests/load
npm ci --ignore-scripts
Pop-Location
$env:ZKM_LOAD_SECONDS = '1800'
node tests/load/room-load.mjs
```

Windows 메모리 표본은 Python 표준 라이브러리와 Win32 API로 측정한다. Python Launcher `py`를 실행할 수 없는 PC에서는 `ZKM_LOAD_PYTHON`에 Python 실행 파일 경로를 넣는다. 드라이버는 실제 두 리스닝 PID를 확인한다. MySQL 감독 프로세스의 메모리는 실제 DB 프로세스와 다를 수 있다.

일반 구간은 약 20%가 걷는다. 5분과 24분부터 각각 60초 동안 100명 모두 100ms 간격으로 이동 입력을 시도한다. 실제 간격은 `driver.inputTickInterval`과 전원 이동 구간의 tick 횟수로 확인한다. 이미 밀린 입력은 쌓아 보내지 않는다. 모든 소켓이 방송을 수신하고, 방별 관찰자가 같은 방송의 전원 좌표를 해석해 실제 이동 여부를 확인한다. 시험 드라이버는 ws 8.23.1을 사용하며 압축 협상을 끈다. 기본 브라우저와 압축·장치·네트워크 조건이 다를 수 있다.

채팅은 6초마다 방별 한 건, HTTP snapshot과 공간 상세는 7초마다 표본을 남긴다. 네 명은 Blender 접근 경로를 따라 움직인 뒤 서버에 좌석을 요청하고 일어난다. 상대 클라이언트가 그 점유/해제를 보게 된 시점까지 잰다. 예기치 않은 연결 종료는 오류로 기록하고 60초 유예 내에서 같은 membership·tabId·controllerVersion으로 복구를 시도한다.

## 결과 해석

- `observations.ndjson`은 입장·연결·메모리·실제 수신의 시간순 원본이고 `results.json`은 실행별 집계다. `host.json`은 공유 호스트의 별도 Windows 사양 표본이다.
- `http.steady`는 유지 구간의 일반 HTTP다. 비밀번호 해시를 생성하는 가입과 사전에 의도한 정원 초과 응답은 별도 항목이다.
- `chat.sendToPeer`는 송신부터 상대 수신, `chat.emitToPeer`는 서버 발행부터 상대 수신이다. `seat.requestToPeerBatch`는 좌석 HTTP 요청부터 상대 클라이언트의 점유 변경 수신이다.
- `unexpectedClose`와 `recovered`를 함께 본다. 유예 복구와 전체 30분 동안 동시 소켓 100개 유지는 서로 다른 측정값이다.
- `memory`는 Spring·MySQL의 작업 집합과 전용 메모리, 드라이버 RSS, 호스트 가용 메모리를 담는다. 정상적인 힙 확장과 누수는 한 번의 작업 집합 증가만으로 구분할 수 없다.
- 44px 조작·GPU FPS·모바일 하드웨어·원격망 성능은 별도 실측 항목이다. GPU 보조 모드는 브라우저 한 명이 먼저 입장하면 29개 서버 부하 클라이언트를 더해 실제 화면 측정을 지원한다.

호스트의 가용 메모리가 연속 두 표본에서 384MiB 아래로 떨어지거나 전체 방송을 5분간 잃으면 수집을 중단한다. 종료 시 참여 계정을 명시적으로 퇴장시키고 네 방 인원을 재조회한다.

## v5.2 좌석과 렌더링 재측정

`ZKM_LOAD_RELEASE=v52`를 설정하면 증거를 `tests/evidence/v52/load`의 실행별 디렉터리에 기록한다. 비밀번호 해싱 후 시험 계정을 한 명씩 입장시킨다. 100명이 모두 준비된 뒤 네 방에서 다섯 차례씩 좌석 점유와 해제를 시도한다. 좌석 HTTP를 보내기 직전부터 다른 참가자의 STOMP 수신까지, 서버 커밋 콜백부터 발행과 수신까지를 같은 루프백 호스트의 밀리초 시계로 잰다. 200ms 주기 위치 배치에서 같은 상태를 발견한 시각도 별도로 집계한다. `driver-event-loop`가 기록한 지연을 함께 보아야 한다.

바쁜 연결에는 이전 전송이 끝날 때까지 위치 배치를 추가하지 않는다. 다음 정상 배치가 최신 좌표·좌석·버전을 다시 보낸다. 좌석 변경·채팅·재접속 검증은 계속 수행한다. Spring 로그의 `Superseded` 집계가 생략한 위치 배치 수를 나타낸다.

렌더링은 부하 전용 API를 가리키는 Vite에서 측정한다. `ZERO_LOAD_ORIGIN`에 그 프런트 주소를 설정하고 `ZERO_FPS_PHASE=after`, `ZERO_FPS_SEQUENCE=1`로 `node tests/client/fps.cjs`를 실행한다. 같은 API로 `ZKM_LOAD_GPU=1`을 준 별도 창에서 `node tests/load/room-load.mjs`를 실행하면 실제 브라우저 한 명 뒤에 29명이 들어온다. 브라우저는 같은 방에서 고품질·무음, 고품질·공간 추천 환경음, 절전·무음을 각각 측정한다. 헤드리스 WebAudio 상태와 실제 스피커의 청음 여부는 결과에서 구별한다.
