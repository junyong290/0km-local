# 0km v5.2 실행 결과

[기존 서비스](http://127.0.0.1:18386/#/) · [화면·녹화 보기](../tests/evidence/v52/index.html) · [Blender 원본과 웹 모델](../tests/evidence/v52/blender/README.md)

기존 저장소의 `12abd30`을 기준으로 `codex/v5-2-cinematic` 브랜치에 수정했다. 제품 코드의 마지막 커밋은 `06bde61`이다. 개발 UI는 18386, API는 18385, 기존 데이터베이스는 13385에 있다. 아래에서 도착 경계에 사용한 브라우저 시계, 실사용 경로에서 만든 QA 기록, 분리된 부하 시험의 결과를 각각 확인할 수 있다.

## 탑승과 비행

[83.48초 연속 조작 MP4](../tests/evidence/v52/flight/boarding-final.mp4) · [브라우저 녹화 원본](../tests/evidence/v52/flight/boarding-final.webm) · [원본·MP4 프레임 시각 비교](../tests/evidence/v52/flight/video-equivalence.json) · [수정 전후 한 화면](../tests/evidence/v52/flight/boarding-before-after.jpg)

정상 운항 경로에서 ICN–LAX OZ202와 05A를 선택했다. 기체 단면, 착석, 3D 절취와 서버 출발 승인을 지나 실제 이륙 영상의 재생 위치 0.970초와 readyState 4를 확인했다. 최종 녹화 중 네트워크나 앱 소스를 가로채지 않았다. [노선 목록이 비어 있을 때 기존 여행 복구](../tests/evidence/v52/flight/route-snapshot.json)

- 12행 A–F 좌석은 기수·주익·엔진·꼬리와 같은 좌표계에 있다. 외피를 열고 좌석을 클릭하면 카메라가 선택한 앵커로 이동한다. 키보드와 접이식 좌석표에서도 같은 선택을 한다. 대기·클릭 후 시선이 유지되고 드래그 입력은 양축에서 반전된다. [72석 실제 픽셀 검사](../tests/evidence/v52/flight/seat-hit-test.json) · [기체 기준 이미지 대조](../tests/evidence/v52/blender/reference-to-app.jpg)
- 선택 좌석 앞에서 아이보리 본권과 오렌지 헤더가 나타난다. 절취 경로 32구간 중 시작부터 29구간 이상 연속 통과한 뒤 실제 끝점에 도달해야 출발한다. [수정 전](../tests/evidence/v52/flight/before-ticket.png) · [수정 후](../tests/evidence/v52/flight/final-ticket.png) · [브라우저 조작 기록](../tests/evidence/v52/flight/final.json)
- 인천과 목적지 공항 좌표로 대권을 계산한다. 기본 지도와 확대 지도는 같은 기체 위치·방향을 사용한다. 날짜변경선에서는 경도를 연속화한다. MSL 모의 고도와 지상속도는 표시된 영상 프레임의 큐에서 읽고, 지도 진행은 서버 일정, 집중 시간은 집중 구간 원장에서 읽는다. [기하·계기 검사](../tests/evidence/v52/media/geometry-cues.json) · [지도 원본](../tests/evidence/v52/media/visual-sources.json)
- 이륙은 격납고의 0 km/h에서 시작한다. 12.50초에 바퀴가 활주로에서 떨어져 보이는 정면 장면을 확인했고 이후 고도를 올린다. 착륙 영상은 공중에서 지상 장면으로 녹아든다. 7.75초를 지상 활주 큐로 두었다. 제공 영상에는 바퀴가 닿는 정확한 단일 프레임이 없다. [이륙 0.25초 표본](../tests/evidence/v52/media/liftoff-10s-quarter.jpg) · [착륙 0.25초 표본](../tests/evidence/v52/media/arrival-6s-quarter.jpg)

| 브라우저 실제 재생 | 이륙 / 순항 / 착륙 | 순항 드롭 / 전체 프레임 |
|---|---|---:|
| 720p 기본 전송본 | 19.274초 / 63.874초 × 3 / 14.051초 | 29 / 5,751 (0.5%) |
| 3840×2160 원본 | 19.274초 / 63.874초 × 3 / 14.051초 | 1,489 / 5,751 (25.9%) |

모두 1배속 실측이다. 순항 수치는 세 번 재생한 누계다. 독립 검수 시계로 도착을 순항 중간에 요청한 뒤 현재 클립의 자연 종료, 착륙, 시각 연출 완료를 관측했다. 도착 시각과 집중 원장은 이 대기로 연장하지 않는다. [720p 측정](../tests/evidence/v52/media/playback.json) · [4K 측정](../tests/evidence/v52/media/original/playback.json) · [현재 파일 해시와 스트림 규격](../tests/evidence/v52/media/source-audit.json)

제공된 참고 영상 두 파일의 SHA-256이 일치했다. 한 사본을 원래 속도로 끝까지 디코딩해 단면 탐색과 창가 티켓이 이어지는 장면을 확인했다. 0km의 절취 판정은 실제 앱에서 별도로 조작해 검증했다. [참고 영상 재생 기록](../tests/evidence/v52/media/boarding-reference-review.json) · [장면별 관찰](0km-v5/REVIEW_REFERENCE.md)

검수 탭에서 첫 미디어 응답을 지연시켰다. 초기 프레임과 계기는 멈춘 동안 서버 시계 기준 지도는 진행했고 ‘다시 불러오기’로 실제 재생이 재개됐다. 전체화면에서 지도·믹서가 영상과 함께 표시됐고, 지도는 시각을 60초 뒤로 보정해도 역주행하지 않았다. [미디어 복구](../tests/evidence/v52/media/stall-recovery.json) · [전체화면·지도](../tests/evidence/v52/media/playback.json)

## 홈페이지와 디자인 원본

| 화면 폭 | 변경 전 제목 | 변경 후 제목 | 가로 넘침 |
|---:|---|---|---|
| 1440 px | 67.68px · 650 | 64px · 600 | 없음 |
| 768 px | 52px · 650 | 42.4px · 600 | 없음 |
| 390 px | 43px · 650 | 42.9px · 600 | 없음 |

브라우저에서 로컬 Pretendard Variable 1.3.9 파일의 로드 상태와 실제 계산된 제목·본문·버튼 스타일을 확인했다. 스크롤 등장 효과는 모션 줄이기 설정을 따른다. [서체 배포 원본](https://github.com/orioncactus/pretendard/releases/tag/v1.3.9) · [전후 실측](../tests/evidence/v52/runtime-summary.json) · [390px 최종 화면](../tests/evidence/v52/screens/after/home-390.jpg)

원본 Figma 파일의 Action 마스터 두 상태와 기존 변수 컬렉션을 편집했다. 버튼 높이는 46px, 반경은 8px로 맞추고 원본에 배경·글자색·반경 변수를 연결했다. 기존 Journey의 ‘노선 확인’ 버튼에서 LAX 목적지부터 05A 선택, 탑승권 드래그, 절취 후 비행까지 Figma Present로 재생했다. Figma 버튼의 서체는 편집기에서 제공되는 Noto Sans KR이고, 웹의 로컬 서체는 Pretendard Variable이다. [원본 마스터](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=5-2) · [탑승 프로토타입](https://www.figma.com/proto/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=37-68&page-id=4%3A3&starting-point-node-id=37%3A68&scaling=scale-down)

랜딩의 여행 시작 버튼부터 탑승 7단계와 순항 지도·환경음 믹서·한강·루브르를 잇는 두 번째 진입점도 재생했다. 실제 재생 중 12개 프레임의 도착 순서를 확인했다. 같은 파일에 저장한 비교 보드 두 개에는 반응형 레이아웃과 텍스트, 실제 웹 장면 참조가 있다. [랜딩부터 공부방까지 재생](https://www.figma.com/proto/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=43-56&page-id=4%3A3&starting-point-node-id=43%3A56&scaling=scale-down) · [탑승과 디자인 기준](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=31-2) · [공동 공부방과 자세](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=32-2)

[기존 Figma 마스터·변수·프로토타입의 편집 상태](ux-v5.2-figma.md)

## 공동 공간과 소리

- Blender에서 외관, 72석·18석 기내, 종이 탑승권, 스킨 아바타, 네 공간의 실사용 원본 9개를 수정하고 GLB를 내보냈다. 기존 공통 카페·부스 원형은 별도 자료다. 이동 위치는 서버 승인과 보간이 결정하며, 관절 클립은 자신의 루트를 중복 이동시키지 않는다. [원본·GLB·애니메이션 목록](../tests/evidence/v52/blender/README.md)
- 루브르 01–27번은 양변기형, 28–30번은 쪼그림형이다. 30개 피벗, 골반 30개, 발 60개, 손 60개의 접점을 기물과 대조했다. 실제 두 회원으로 의자·양변기·쪼그림의 승인과 해제, 쪼그림 상태 복구를 확인했다. [기물·앵커](../tests/evidence/v52/blender/louvre-anchors.json) · [두 회원 검수](../tests/evidence/v52/rooms/two-account.json) · [공간 녹화와 타임코드](../tests/evidence/v52/rooms/README.md)
- 8개 환경음은 프로젝트에서 합성한 16초 루프다. 전체 및 트랙별 볼륨·뮤트, 개인 저장, 공간 추천, 재생 거절 후 재개를 제공한다. 실제 Ogg 디코드에서 클리핑된 샘플은 0개였고, 8개 루프의 처음·끝 변화량이 각 트랙 일반 변화량의 99.9백분위 이내였다. [개별 음원 명세](../client/public/audio/manifest.json) · [디코드·경계 실측](../tests/evidence/v52/controls/audio-seams.json) · [재진입·시선 검수](../tests/evidence/v52/controls/room-controls.json)

최초 웹 모델에서 양변기 고리가 허벅지에 최대 68.72mm 들어가는 것을 발견했다. 기존 Blender 원본의 양변기 전용 3개 클립과 해당 27개 피벗을 교정했다. 4,704개 표본점을 착석·일어서기 29개 시점에서 검사했다. 최종 안정 자세에서 허벅지와 정강이의 실제 삼각형 교차가 사라졌다. 골반은 좌면과 접촉한다. 표본 사이까지 고리 560개 삼각형 전체를 확인한 연속 기하 검사에서 골반 접촉 깊이는 1.515mm였다. [교정 전](../tests/evidence/v52/blender/toilet-ring-before.json) · [29개 시점](../tests/evidence/v52/blender/toilet-ring-after.json) · [연속 기하 검사](../tests/evidence/v52/blender/toilet-ring-contact-bound.json) · [실제 조작](../tests/evidence/v52/rooms/toilet-final/toilet-action.mp4)

탑승과 방의 조작 효과음은 기본으로 꺼져 있다. 개인별 음량으로 UI·문·절취음을 재생하고 같은 출발 키 재시도나 다른 참가자의 문에는 재생하지 않는다. Chrome의 실시간 가상 오디오 출력으로 끝점만 누르기, 절취 중단과 재개, 부스 승인·거절, 상대방 좌석 변경을 조작했다. 부스 승인과 상대 알림은 브라우저 검수용 응답을 사용했다. [효과음과 조작별 소스 수](../tests/evidence/v52/controls/effects.json) · [직접 합성 음원 명세](../client/src/interaction-audio-manifest.json)

별도의 회원이 ICN–CDG 탑승 뒤 환경음을 켜고, 화면에서 진행 중인 비행을 종료한 다음 한강 방에 들어갔다. 같은 브라우저의 AudioContext는 1개였다. 비행의 기내 저음, 방의 프리셋 전환과 음량 변경, 음소거까지 같은 집중 세션 1개와 열린 구간 1개가 유지됐다. 검수가 끝나 명시적으로 종료한 뒤 열린 구간은 0개였다. [실제 API·격리 DB 원장·음량 측정](../tests/evidence/v52/controls/flight-room-audio.json) · [비행 믹서](../tests/evidence/v52/controls/flight-room-flight.png) · [공부방 믹서](../tests/evidence/v52/controls/flight-room-room.png)

## 노선과 추천

2026년 12월 3일 한국 시각 기준으로 인천 출발 무기착 **20공항·19도시·13개 국가 및 지역**을 확인했다. 아시아나 시간표의 여객 대표편 19건, 에어프랑스 공표편 1건을 수록했다. 시간은 공식 출도착 현지 시각을 IANA 시간대로 해석한 UTC 차이다. 항공편의 당일 실제 지연은 이 값에 포함하지 않는다. [원천·확인일·유효 기간](../tests/evidence/v52/data/SOURCES.md) · [원문 식별자와 노선별 시간](../data/routes.json)

| 희망 공부 시간 | 목적지 | 대표 예정 소요시간 | 차이 |
|---|---|---:|---|
| 90분 | 일본 후쿠오카 FUK · OZ132 | 85분 | 5분 짧음 |
| 90분 | 중국 다롄 DLC · OZ301 | 80분 | 10분 짧음 |
| 90분 | 일본 도쿄 하네다 HND · OZ178 | 115분 | 25분 김 · 적합 범위 밖 |

공부 90분에 사용자가 휴식 25분을 포함하면 115분 노선과 일치한다. 짧은 목표의 적합 후보는 0개였다. 도쿄의 HND·NRT를 따로 처리하며 도착 도시와 연결된 공간만 제안한다. AF267은 12월 6일, 이번 OZ 자료는 12월 17일까지 검증됐다. 신규 추천은 만료 이후 제외하고 기발급 여행은 저장된 노선 버전으로 복구한다. 이 기능은 E13과 독립된 규칙 기반 추천이다. [실 API 결과](../tests/evidence/v52/data/live-contract.json) · [경계 검사](../tests/evidence/v52/data/source-boundaries.json) · [여행·집중 기록](../tests/evidence/v52/data/journey-live.json)

## 성능과 보존

| Windows 루프백 · 100명 | 실제 유지 | 좌석 표본 | 좌석 요청→상대 p95 | 이동 발행→상대 p95 | 정상 상태 HTTP p95 |
| --- | --- | --- | --- | --- | --- |
| v5.2 1차 | 28분 11초 | 38 / 40 | 4,851ms | 14,287ms | 5,247ms |
| 확정 이벤트 분리 후 | 30분 0초 | 40 / 40 | 81ms | 59ms | 119ms |
| 최종 서버 · 동시 입장과 재접속 수정 | 30분 0초 | 40 / 40 | 102ms | 37ms | 86ms |


1차는 호스트 가용 메모리가 214 MiB까지 내려가 중단됐다. 2차는 별도 MySQL과 API에서 신규 QA 회원을 30·30·30·10명으로 나눴다. 좌석 지연에는 사용자 요청, 서버 승인과 커밋, 다른 회원의 실제 이벤트 수신까지 포함한다.

마지막 시험은 좌석 알림 p95 300ms 기준을 충족했다. 커밋→상대 수신 p95는 64ms, 같은 좌석 변경이 주기적 위치 묶음에 보이기까지의 p95는 260ms였다. 이전 v5.1의 538ms와 비교할 값은 후자다. 실제 연결 최저 100명, 예기치 않은 소켓 종료 0건, HTTP 오류 0건, 최종 잔류 인원 0명이다. 3.5초 이내 위치 갱신 기준을 벗어난 표본은 0회, 채팅 최대 지연은 1,565ms였다.

| Iris Xe · 1280×720 · 30명 | 평균 FPS | 프레임 p95 | 프레임 p99 | JS 사용 힙 |
| --- | --- | --- | --- | --- |
| v5.1 한강 · 기본 | 38.78 | 66.8ms | 184.8ms | 26.6 MiB |
| v5.2 한강 · 고품질 · 음소거 | 49.68 | 33.8ms | 83.3ms | 28.6 MiB |
| v5.2 한강 · 고품질 · 환경음 2개 | 56.69 | 25.4ms | 49.4ms | 23.5 MiB |
| v5.2 한강 · 절전 · 음소거 | 57.87 | 18.6ms | 34.0ms | 25.3 MiB |
| 최종 3D 파일 · 한강 | 55.54 | 33.1ms | 50.0ms | 26.0 MiB |
| 최종 3D 파일 · 광안리 | 57.52 | 19.7ms | 33.8ms | 28.6 MiB |
| 최종 3D 파일 · 에펠 | 53.97 | 33.3ms | 50.3ms | 25.6 MiB |
| 최종 3D 파일 · 루브르 | 39.68 | 50.0ms | 67.2ms | 35.9 MiB |
| 최종 서버·웹 재검수 · 한강 | 55.51 | 33.0ms | 49.2ms | 27.6 MiB |
| 최종 서버·웹 재검수 · 루브르 | 35.05 | 66.6ms | 83.6ms | 37.4 MiB |


30명은 실제 Chrome 1개와 WebSocket 참여자 29명으로 구성했다. 각 조건은 같은 PC의 15초 구간이다. 브라우저의 JS 힙은 GPU 전용 메모리를 포함하지 않으며, 음향 ON/OFF의 차이에는 시간대별 부하 변동이 포함된다.

[측정 환경·구간·미달 항목](../tests/evidence/v52/load/REPORT.md) · [집계 원자료](../tests/evidence/v52/load/summary.json)

빈 방 첫 입장에서 방 버전 캐시와 DB 연결 풀의 잠금 역전을 재현했다. DB 조회를 캐시의 임계 구역 밖으로 옮겼다. 연결 종료·좌석 변경의 잠금 순서를 맞추고, 커밋된 상태만 현재 멤버십에 반영한다. 늦은 스냅샷은 새 연결의 좌표를 교체하지 않는다. 최종 6개 모음 23건 중 실패·오류·스킵은 0건이었다. [최종 JUnit 회귀 검증](../tests/evidence/v52/regressions/run-20261202-205638/junit-summary.json) · [31명 빈 방 첫 입장](../tests/evidence/v52/regressions/run-20261202-205638/capacity-race.json)

[두 브라우저의 동일 멤버십 재접속 및 첫 이동 관찰](../tests/evidence/v52/rooms/reconnected-first-move.json)


수정 전 본서비스 기준은 회원 184명, 여행 46건, 집중 세션 80건, 집중 구간 98건이다. 테이블 17개의 기존 행을 원래 열의 SHA-256 다중집합으로 비교한다. QA 가입·세션처럼 새로 추가한 행과 방의 점유 버전 증가를 구분한다. [수정 전](../tests/evidence/v52/preservation-before.json) · [최종 보존 결과](../tests/evidence/v52/preservation-after.json) · [노선 버전 대조](../tests/evidence/v52/data/sql-main.json)

기존 방 4곳을 제외한 16개 테이블에서 원래 행의 전체 열 해시 차이는 **2건**이었다. 두 행은 동일한 집중 세션과 그 마지막 구간이다. 한국 시각 12월 3일 04:34:08에 `USER_ENDED`가 기록되어 세션이 FOCUS에서 ENDED로 바뀌고 구간이 닫혔다. 종료 전 상태를 읽기 전용으로 역산하자 기존 해시와 모두 일치했다. 원래 세션·구간 ID, 소유 회원, 목표, 시작 시각은 보존됐다. 종료 요청을 보낸 기기나 사람은 이 로그만으로 식별할 수 없다. 방은 원래 ID와 공간 ID를 별도로 대조했고 **4/4곳**이 일치했다. [집중 세션 변경 대조](../tests/evidence/v52/preservation-focus-transitions.json)

| 본서비스 테이블 | 변경 전 | 최종 |
|---|---:|---:|
| 회원 | 184 | 193 |
| 원천 기록 | 6 | 6 |
| 원천 버전 | 8 | 8 |
| 여행 | 46 | 53 |
| 집중 세션 | 80 | 87 |
| 집중 구간 | 98 | 105 |

최종 서버 재기동 후 기존 웹 주소에서 홈 HTTP 200, ICN 노선 20개, 공부 공간 4개를 다시 확인했다. [최종 JAR와 본서비스 DB](../tests/evidence/v52/data/main-startup-cold.json) · [최종 노선 API](../tests/evidence/v52/data/cold-live-contract.json)

## 변경 파일과 재검수

주요 프런트엔드는 `Landing.vue`, `Flight.vue`, `ModelView.vue`, `boardingScene.ts`, `boardingTicket.ts`, `FlightPlayer.vue`, `flightCues.ts`, `RouteMap.vue`, `routeGeometry.ts`, `SoundMixer.vue`, `soundMix.ts`, `Room.vue`, `scene.ts`와 `components/DestinationPicker.vue`다. 서버의 `Journeys.java`, `Rooms.java`, `RoomSocket.java`, DB 스키마와 원천 수집물을 함께 갱신했다. [전체 변경 목록](../tests/evidence/v52/changed-files.txt) · [PRD](0km-v5/PRD.md) · [FSD](0km-v5/FSD.md) · [검수 기준](0km-v5/ACCEPTANCE.md)

기존 서비스 실행 후 저장소 루트에서 아래 명령을 실행한다. 브라우저 검증은 이 PC의 Chrome을 사용한다.

```powershell
node tests/client/geometry-v52.cjs
node tests/client/media-v52.cjs
node tests/client/media-v52.cjs --original
node tests/client/media-v52.cjs --stall-recovery
node tests/client/room-controls-v52.cjs
```

공개 빌드는 자산 manifest의 권리 상태를 적용한다. 사용자가 제공한 항공 영상은 로컬 개발 환경에서 검수했다. [실행과 빌드 안내](../README.md)

TypeScript 검사와 Vite 빌드를 실행했다. 배포 폴더의 모델·매니페스트·음원·지도·폰트 38개를 웹 원본과 SHA-256으로 비교했다. [빌드 자산 대조](../tests/evidence/v52/build-assets.json)
