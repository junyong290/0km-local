# 0km 브라우저 검수

기본 Chrome에서 Vue 화면을 조작해 Spring·MySQL 응답과 glTF 자산을 함께 확인합니다. 검수 스크립트는 격리한 개발용 서비스에서 실행합니다. 회원가입이 필요한 검사는 매번 `example.invalid` 이메일과 난수 비밀번호로 새 시험 계정을 만듭니다. 쿠키와 비밀번호는 증거 파일에 쓰지 않습니다.

## Windows에서 실행

서버와 클라이언트를 먼저 실행하고 이 디렉터리에서 다음 명령을 사용합니다. Node 22.23.5, Playwright Core 1.65.1과 Chrome 158 환경에서 사용한 스크립트입니다.

```powershell
npm.cmd ci
npm.cmd run explore
npm.cmd run live
npm.cmd run spaces
npm.cmd run journey
npm.cmd run ticket-focus
npm.cmd run booth
```

탑승권의 빠른 입력, 29구간 정지, 경로 이탈·재개와 짧은 화면의 끝점은 `node --experimental-strip-types --test tear.test.mjs`로 검사한다. [6개 입력 경계 결과](../evidence/client/tear-contract.txt)

착륙·도착 경계 시험은 `node arrival.cjs`로 실행한다. 로컬 전용 DB를 실행할 때와 같은 `ZKM_V5_MYSQL_HOME`과 `ZKM_V5_RUNTIME`을 설정한다. 이 검사는 새로 만든 검수 계정 한 명의 여행 시작·종료 시각을 같은 양만큼 이동한다. 실제 노선 길이 865분을 보존한 채 착륙, 라운지, 새로고침, 파리 공간 선택지와 집중 유지 여부를 확인한다. [실행 결과](../evidence/client/arrival-boundary.json)

기본 앱 주소는 `http://127.0.0.1:18386`입니다. 다른 주소는 `ZERO_TEST_ORIGIN`으로 지정합니다. 기본 브라우저 채널은 `chrome`입니다. Edge는 `ZERO_BROWSER_CHANNEL=msedge`, 별도 Chrome 실행 파일은 `ZERO_BROWSER_PATH`를 사용합니다.

| 검사 | 조작 및 증거 |
| --- | --- |
| explore | 1440·768·390px, 도시와 이름 검색, 한강 GLB·아바타 로드, 30석 중 한 자리의 시점 |
| live | 가입, 게시글·댓글, 계획·할 일 저장, 실제 입장·접근·좌석 승인, 집중과 퇴장 |
| spaces | 네 공간의 1440px 상세·입장·고정 시점, 터치 에뮬레이션에서 루브르 좌석 선택 |
| journey | 지정한 세 랜드마크의 원천 ID→공간 상세, 18·72석, 대체 절취, 실제 노선 절취와 출발·취소 |
| ticket-focus | 목표·휴식·도착 선호 공간 변경 후 탑승권 재로딩, 두 탭 집중 변경 충돌 및 일시정지 상태 탑승 |
| booth | 별도 회원 둘의 같은 부스 접근과 점유 결과, 방 채팅과 점유 복원 |
| fps | 별도 부하 인스턴스에서 실제 브라우저 1명과 부하 클라이언트 29명이 참여한 동안 프레임 간격 측정 |

결과 JSON과 PNG는 `tests/evidence/client/`에 저장합니다. Journey의 실제 출발에는 검수일에 유효한 노선이 필요합니다. 390px 검사는 Chrome 터치 에뮬레이션을 사용합니다.

## v5.1 비행 영상 검수

개발 서버 18386, API 18385와 전용 MySQL 13385를 실행합니다. `tests/client`에서 아래 검사를 차례로 실행합니다. Chrome 채널과 Playwright의 녹화용 FFmpeg가 필요합니다. `ZKM_V5_MYSQL_HOME`은 MySQL 설치 폴더, `ZKM_V5_RUNTIME`은 해당 전용 인스턴스가 생성한 `app.pass` 폴더로 설정합니다.

```powershell
node flight-source-v51.cjs
node flight-loop-v51.cjs original
node flight-loop-v51.cjs web
node flight-v51.cjs showcase
node flight-v51.cjs after
node flight-controls-v51.cjs
```

`showcase`는 새 회원의 티켓부터 라운지까지 녹화합니다. `after`는 같은 경로에서 순항 전체 구간 3회 재생을 추가합니다. 마지막 착륙 검사는 이 실행이 생성한 QA 회원과 여행 행 하나를 앞당겨 865분 계약을 확인합니다. `flight-controls-v51.cjs`는 화면비별 구도, 전체화면·몰입 모드, 화질·기내 전환, 실패·복구를 측정합니다. 브라우저가 로컬 자동재생을 허용하면 재생 거절 분기 시험에 한해 `NotAllowedError`를 주입합니다.

클라이언트에서 `npm.cmd run build`를 마친 뒤 `node flight-release-v51.cjs`를 실행하면 배포 파일의 공개 권리와 로컬 영상 Range 응답을 확인할 수 있습니다. [결과와 녹화](../evidence/v51/flight/REPORT.md)

## v5.1 카메라와 입력

`npm.cmd run camera-v51`은 1440px 기내와 네 공간 카메라를 읽고 390px 터치 취소를 확인합니다. 녹화에는 FFmpeg의 libvpx 인코더가 필요합니다. PATH에 설치하거나 `ZERO_TEST_FFMPEG`로 실행 파일을 지정합니다. 원래 버전을 비교하려면 별도 서버에서 커밋 `1285134`를 실행하고 `ZERO_TEST_ORIGIN`에 그 주소, `ZERO_CAMERA_BASELINE=1`을 지정합니다. 검사에서만 WebGL 렌더 직전의 Three 카메라를 관찰합니다.

`npm.cmd run room-v51`은 네 공간에 가입한 시험 회원으로 이동·채팅·좌석·재접속·퇴장을 확인합니다. 데스크톱은 별도 회원이 받는 이동 방송·아바타도 확인합니다. `ZERO_TOUCH=1`이면 390×844에서 CDP 터치 이벤트로 조이스틱과 시선 드래그를 함께 조작합니다. `ZERO_ROOM_SLUGS`로 특정 공간을 지정할 수 있습니다. `npm.cmd run lifecycle-v51`은 화면 재진입 열 회의 Chrome 힙·리스너·대기 중인 RAF·캔버스 수를 기록합니다. v5.1 결과는 `tests/evidence/v51/camera/`에 저장합니다.

## 홈과 이어가기

홈의 세 화면 너비, 무음 배경과 두 가지 진입 경로는 이 디렉터리에서 `node home-v51.cjs after`로 검증한다. `node home-resume-v51.cjs`는 검수용 계정을 한 개 만들고 진행 중인 집중과 여행을 각각 홈에서 이어간 뒤 종료한다. `node home-v51.cjs recovery`는 소개 영상 요청을 차단한 뒤 포스터와 공간 이동을 확인한다. 새 등장 연출과 실패 경로는 atlas-brand.cjs로 검사한다. 두 스크립트는 `ZERO_TEST_ORIGIN`을 지원한다. 이 PC에서 Playwright 녹화 도구를 다시 사용할 때는 `$env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path '../../../../work/v51-browser-tools').Path`로 설정할 수 있다. [홈 화면과 원시 기록](../evidence/v51/home/)

외관만 다시 촬영하려면 `ZERO_EXTERIOR_ONLY=1`로 `npm.cmd run camera-v51`을 실행합니다. 기본 외관과 검수용 정면을 1440×900에서 촬영하고, 브라우저가 받은 실제 GLB와 manifest의 SHA-256을 대조합니다. `ZERO_EXTERIOR_VIDEO=1`을 함께 지정하면 외관에서 객실을 열고 06C에 앉는 과정을 `final-exterior.webm`에 녹화합니다. 입력→WS 송신→서버 이벤트→상대 수신→상대 렌더 경계를 새 회원 둘로 측정하려면 `ZERO_ROOM_TIMING=1`로 `npm.cmd run room-v51`을 실행합니다. 두 검사는 별도 결과 파일을 만듭니다.

## v5.2 연속 탑승과 카메라

개발용 Vite와 Spring 서버가 동작하는 상태에서 이 디렉터리의 검사를 하나씩 실행합니다. Chrome과 `npm ci`가 필요합니다. 기본 주소는 `http://127.0.0.1:18386`이며 `ZERO_TEST_ORIGIN`으로 바꿀 수 있습니다. `trip` 녹화는 PATH의 FFmpeg 또는 `ZERO_TEST_FFMPEG` 실행 파일을 사용합니다.

```powershell
npm.cmd run boarding-v52 -- guest
npm.cmd run boarding-v52 -- tablet
npm.cmd run boarding-v52 -- mobile
npm.cmd run boarding-v52 -- trip
npm.cmd run boarding-v52 -- touch-trip
npm.cmd run boarding-v52 -- retry
npm.cmd run boarding-cycles
npm.cmd run boarding-final
```

`guest`와 `tablet`은 1440×900과 768×1024에서 실제 GLB의 좌석을 눌러 눈높이・마우스 반전・전체화면・키보드 선택・절취를 확인합니다. `mobile`은 390×844의 Chrome 터치 에뮬레이션과 모션 감소를 사용합니다. `trip`과 `touch-trip`은 새 합성 회원으로 실제 발권 시각, 선택한 좌석, 출발지와 목적지 현지 시각, 영상 재생 및 서버의 여행・집중 기록을 확인합니다. `retry`는 실제 서버가 첫 탑승을 승인한 직후 응답만 잃게 만들고, 키보드로 동일 작업을 재시도해 여행 ID와 멱등 키를 대조합니다. 각 인증 검사는 생성한 여행과 집중 세션을 서버 API로 마무리합니다. `boarding-cycles`는 18·72석, 브라우저 뒤로/앞으로, 페이지 새로고침과 다섯 번의 재진입을 검사합니다. [화면과 관찰 기록](../evidence/v52/flight/)

`boarding-final`은 네트워크와 앱 소스를 가로채지 않고 Chrome에 내장된 페이지 녹화 경로로 1440×900에서 LAX 탑승을 수행합니다. Playwright용 FFmpeg가 설치돼 있어야 합니다. 이 워크스페이스에서는 `PLAYWRIGHT_BROWSERS_PATH`를 기존 `work/v51-browser-tools`로 지정할 수 있습니다. 녹화 탭을 닫은 뒤 같은 합성 회원 세션으로 별도의 768px 탭을 엽니다. 진행 중인 여행은 서버에서 그대로 읽으며, 현재 노선 목록이 비었을 때와 이미 도착했을 때의 화면은 그 탭의 GET 응답에만 조건을 주입합니다. 운영 DB의 시간과 항공 노선 데이터는 수정하지 않습니다.

최종 촬영의 H.264 파일은 `node encode-boarding-v52.cjs`로 만들 수 있습니다. FFmpeg의 전체 디코딩과 원본 WebM의 프레임별 시각 비교를 통과한 뒤 출력 파일을 저장합니다. [최종 MP4](../evidence/v52/flight/boarding-final.mp4) · [녹화 원본](../evidence/v52/flight/boarding-final.webm) · [실제 탑승과 재생 기록](../evidence/v52/flight/final.json) · [프레임 대조](../evidence/v52/flight/video-equivalence.json)

## 전용 인스턴스에서 FPS 측정

두 회원의 소켓 재접속은 전용 Vite가 테스트 API를 바라보도록 설정한 뒤 `node room-reconnect-v52.cjs`로 검사합니다. 기본 주소는 `http://127.0.0.1:18390`이고 `ZERO_RECONNECT_ORIGIN`으로 바꿀 수 있습니다. A의 기존 입력 순번을 올린 뒤 A만 새로고침합니다. 새 소켓의 첫 키 입력 한 개가 서버로 전송되면 그 뒤의 반복 입력을 A의 검수 탭 안에서 잠시 보류해 B에 들어온 첫 위치 배치와 실제 Three.js 아바타의 표시 시각을 비교합니다. 이후 같은 두 회원으로 의자 착석과 해제, 잔류 점유 수를 확인합니다. 실행 결과는 `tests/evidence/v52/rooms/reconnected-first-move.json`에 저장합니다.

비행의 환경음을 켜고 같은 회원으로 한강 공간에 입장하는 검수는 `node flight-room-sound-v52.cjs`입니다. 전용 프록시 주소 `ZERO_RECONNECT_ORIGIN`, API 주소 `ZERO_RECONNECT_API`, 포트 `ZERO_RECONNECT_DB_PORT=13386`, 전용 DB 런타임 `ZKM_V5_RUNTIME`, MySQL 설치 경로 `ZKM_V5_MYSQL_HOME`을 지정합니다. 새 회원이 정상 발권·출발한 뒤 비행 중 공간을 전환하는 UI를 사용합니다. 오디오 출력의 RMS와 활성 루프 수, AudioContext 수, 해당 회원의 집중 세션과 구간 수를 관찰합니다. DB 검산은 읽기 전용이며 `@@datadir`가 전용 런타임과 일치해야 합니다.

전용 부하 서버와 이 서버에 연결한 Vite 프록시를 사용합니다. 기본 프록시는 `127.0.0.1:18388`이며 `ZERO_LOAD_ORIGIN`으로 변경할 수 있습니다. `ZERO_FPS_SLUG`에 공간의 slug를 지정합니다. 기본값은 `hangang-sunset`이며 `eiffel-atelier`, `gwangalli-ocean`, `louvre-secret-study`도 같은 절차로 측정합니다.

먼저 `npm.cmd run fps`를 실행합니다. `BROWSER_JOINED_READY`와 공간 slug가 출력되면 같은 방에 부하 클라이언트 29명을 추가합니다. 실제 브라우저는 방 화면에 30/30이 표시될 때까지 기다린 뒤 15초간 프레임 간격을 기록합니다. 시작·종료 서버 인원, 평균 FPS, 프레임 시간 중앙값·95백분위, WebGL 렌더러와 화면 캡처를 저장합니다. 소프트웨어 렌더러를 지정하려면 `ZERO_SOFTWARE_GPU=1`을 설정합니다.
