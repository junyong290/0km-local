# 0km v5.1 실행 검증

이 문서는 당시 검증 기록이다. 현재 홈 제어와 브랜드 기준은 [7.3 정책](atlas-73.md)을 따른다.

[실행 중인 홈](http://127.0.0.1:18386/#/) · [40초 전후 조작 영상](../tests/evidence/v51/interaction-tour.mp4) · [편집 가능한 Figma 시안](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=20-2) · [실행 및 재시작 안내](../README.md)

기존 저장소의 `1285134`에서 `codex/v5-1-ux` 브랜치를 만들었다. 기존 데이터 디렉터리와 인증 쿠키를 계속 사용한다. 홈은 공개 소개 페이지로 열리고, 공간 탐색은 [아틀라스](http://127.0.0.1:18386/#/explore), 여행은 [비행](http://127.0.0.1:18386/#/flight)에서 시작한다. 공간 상세·입장·커뮤니티·내 기록의 기존 직접 주소도 유지했다. [최신 요구사항 원문](0km-v5.1/CODEX_0km_UX_UPGRADE_v5_1.txt)

## 수정 전후의 실제 화면

| 동작 | 수정 전 | 수정 후 |
| --- | --- | --- |
| 공개 홈과 시작 선택 | [기존 홈](../tests/evidence/v51/home/before-1440.jpg) · [조작](../tests/evidence/v51/home/before-home.webm) | [홈 전후 비교](../tests/evidence/v51/home/comparison.jpg) · [390px](../tests/evidence/v51/home/after-390.jpg) · [조작](../tests/evidence/v51/home/after-home.webm) |
| 목적지와 좌석 | [목적지](../tests/evidence/v51/flight/before/01-route-plan.jpg) · [좌석](../tests/evidence/v51/flight/before/02-seat.jpg) | [기체 외관](../tests/evidence/v51/camera/after-exterior.png) · [객실 단면](../tests/evidence/v51/camera/after-cabin-overview.png) |
| 06C 클릭·둘러보기 | [06C](../tests/evidence/v51/camera/before-06C.png) · [튕김 재현](../tests/evidence/v51/camera/before-cabin.webm) | [같은 좌석](../tests/evidence/v51/camera/after-06C.png) · [드래그와 전환](../tests/evidence/v51/camera/after-cabin.webm) |
| 탑승권·비행·전체화면 | [탑승권](../tests/evidence/v51/flight/before/03-ticket.jpg) · [순항](../tests/evidence/v51/flight/before/05-cruise.jpg) · [조작](../tests/evidence/v51/flight/before/flight-flow.webm) | [탑승권](../tests/evidence/v51/flight/after/03-ticket.jpg) · [전체화면 HUD](../tests/evidence/v51/flight/after/07-fullscreen.jpg) · [탑승부터 도착까지 연속 녹화](../tests/evidence/v51/flight/after/flight-flow.webm) |
| 카페 입장·이동·착석 | [한강 착석](../tests/evidence/v51/camera/before-hangang-sunset-seat.png) · [조작](../tests/evidence/v51/camera/before-cafe.webm) | [기체·객실·카페 7쌍](../tests/evidence/v51/blender/web-before-after.jpg) · [조작](../tests/evidence/v51/camera/after-cafe.webm) |

종합 MP4는 브라우저 원본 녹화 8개에서 1배속으로 발췌했다. 홈은 0:00, 객실은 0:10.70, 탑승권과 비행은 0:20.45, 카페는 0:30.50에서 시작한다. [원본별 시간과 해시](../tests/evidence/v51/interaction-tour.json)

종합 영상 편집 후 외관의 꼬리날개 높이와 후퇴각, 태극기 위치, 엔진 흡입구·팬, 조종석 창을 원본에서 한 차례 더 다듬었다. 최종 기체로 외관에서 객실·06C까지 새로 녹화했다. 원본 사진의 세부 반사와 표면은 웹 3D에서 단순화돼 있다. [최종 기체에서 06C로 이동하는 영상](../tests/evidence/v51/camera/final-exterior.webm) · [기준 이미지와 최종 렌더 비교](../tests/evidence/v51/blender/reference-vs-web.jpg)

## 좌석과 순항 문제의 재현

**좌석 튕김**. 기준 버전에서는 06C 착석 후 캔버스의 가로 50%, 세로 55%를 클릭하자 03D로, 다음 클릭에 01B로 바뀌었다. 객실 캔버스의 포인터 해제 코드가 착석 중에도 광선으로 다른 좌석을 골라 부모 컴포넌트에 전달했다. 카메라를 갱신하는 모드와 입력 처리를 분리했다. 이제 좌석 선택 화면에서만 좌석을 고르고, 착석 중 드래그는 선택 좌석 눈높이에서 시선 회전에만 적용한다. 좌석 확정과 출발은 기존 서버 명령을 따른다. 티켓을 열 때도 확정 좌석을 유지한다. [카메라·터치·전환 검증](../tests/evidence/v51/camera/REPORT.md) · [카메라 구현](../client/src/ModelView.vue)

**순항 조기 반복과 구도**. 기존 URL은 63.873967초 원본의 9.2초 편집본을 가리켰다. 390px 세로 화면에서는 이전 채우기 방식이 원본 가로의 약 60%를 잘랐다. 새 플레이어는 이륙·착륙을 한 번씩 재생하고 순항 파일 전체에 네이티브 반복을 적용한다. 기본 전체 보기는 16:9 프레임을 보존한다. 화면 채우기는 기체 양쪽 날개가 남도록 가장자리 배경을 확장한다. 순항 촬영본에 들어 있는 앵글 전환과 페이드는 원본 그대로다. [파일·시간·구도 진단](../tests/evidence/v51/flight/REPORT.md) · [플레이어](../client/src/FlightPlayer.vue) · [미디어 연결](../client/public/media/manifest.json)

| 영상 | Chrome 길이 | 이번 실행에서 확인한 결과 |
| --- | ---: | --- |
| 공개 홈 소개 | 8.000초 | 제공 순항 원본의 4~12초를 별도 파일로 편집했다. 음소거로 시작하고 소리·일시정지·재생을 조작했다. |
| 이륙 | 19.274322초 | 실제 여행 화면에서 한 번 재생하고 `ended`로 순항에 진입했다. |
| 순항 720p | 63.873967초 | 실제 여행에서 같은 영상 요소로 배속 1배, 191.694초 관찰 중 세 번 끝을 통과했다. |
| 순항 4K 원본 | 63.873967초 | 독립 브라우저에서 1배 세 바퀴를 확인했다. 437.862초 소요, 누적 5,751프레임 중 1,607프레임 드롭을 관측했다. 같은 방식의 720p는 193.890초, 5,755프레임 중 5프레임 드롭이었다. |
| 착륙 | 14.050800초 | 서버 시간에 맞춰 착륙에 진입했고 한 번 끝까지 재생했다. 도착 후에도 집중 세션이 유지됐다. |

전체 여행 녹화에는 순항 3회와 새로고침 복구가 들어 있다. 착륙 경계 시험에서는 새로 만든 검수 계정 한 건의 여행 시작·도착 시각을 함께 옮겨 14시간 25분 노선의 도착을 재현했다. 실제 기존 회원 여행은 조정하지 않았다. 4K의 디코더 종류는 계측하지 않았다. [앱의 재생 이벤트와 루프 경계](../tests/evidence/v51/flight/after/browser.json) · [4K 원본](../tests/evidence/v51/flight/loops/original.json) · [720p](../tests/evidence/v51/flight/loops/web.json)

## 홈, HUD와 공동 공간

홈의 영상과 여행 플레이어는 각각 독립적으로 해제된다. 세 화면 너비에서 로그인 전 홈과 시작 버튼을 조작했을 때 서버에 쓰기 요청이 없었다. 검수 계정으로 진행 중인 집중과 여행을 각각 시작한 뒤 홈에서 이어가기를 눌러 같은 서버 ID가 복원되는 것도 확인했다. [비회원 기록](../tests/evidence/v51/home/after.json) · [회원 이어가기](../tests/evidence/v51/home/resume.json) · [소개 MP4 차단 후 재생 복구](../tests/evidence/v51/home/recovery.json) · [홈 구현](../client/src/Landing.vue)

비행 HUD는 목적지·단계·집중·남은 시간을 영상 가장자리에 표시한다. 경로와 진행은 서버 여행 시계로 계산하고, 고도와 속도에는 가상 비행 표시를 붙였다. 영상·HUD·종료 버튼이 같은 컨테이너에서 전체화면에 들어간다. 좁은 화면의 보조 수치 접기, UI 숨기기·복구, 재생 거절 후 직접 재생, 실제 미디어 요청 차단 후 재시도, 전체화면 미지원 모드를 확인했다. 자동재생 거절은 검수 브라우저가 정상 재생을 허용해 테스트에서 거절 응답을 주입했다. [컨트롤 조작 기록](../tests/evidence/v51/flight/controls/controls.json)

한강·광안리·에펠·루브르에서 실제 두 계정으로 이동·둘러보기·좌석 승인·채팅·재접속·일어서기·퇴장을 확인했다. 착석 후 둘러보기 중 좌석 위치 변화는 네 곳 모두 0m였다. 네 곳의 데스크톱 표본에서 키 입력 후 본인 화면 반응은 12.2~19.2ms였다. 데스크톱 Chrome의 390px 터치 에뮬레이션에서 네 공간을 조작했고, 첫 루브르 시선 테스트의 경합은 별도 재실행으로 확인했다. 실물 모바일은 미측정이다. [공간별 실측과 수명주기](../tests/evidence/v51/camera/REPORT.md) · [이동·보간 구현](../client/src/scene.ts)

## Figma와 Blender

기존 Figma 파일에 공개 랜딩, 목적지, 좌석, 착석 1인칭, 탑승권, 비행 HUD, 카페 HUD를 1440·768·390px로 배치한 v5.1 편집 보드를 추가했다. Figma가 공식 가져오기의 완료와 새 노드 `20:2`를 반환했다. 텍스트·프레임·이미지 레이어를 편집할 수 있다. 기존 컴포넌트 마스터에 다시 연결하는 편집과 하위 노드 ID 재조회에는 Starter MCP 호출 한도가 걸렸다. [Figma 편집 파일](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=20-2) · [변경 범위](../tests/evidence/v51/figma.json)

Blender 5.2.3에서 기존 외부 기체와 18·72석 객실, 카페 네 곳의 원본 7개를 편집했다. 기준 이미지에 맞춰 기수·조종석 창·엔진·날개 끝·태극기 꼬리를 다듬고, 실제 웹 좌석에서 천장·격벽과 창밖 날개를 확인했다. 카페에는 공간별 재질·조명·가구 및 창작 전경을 적용했다. 카페 120개 좌석의 시선 600개, 객실 90석의 상부 시선과 양끝 격벽을 검사했다. 웹으로 받은 GLB 7개의 해시가 내보낸 파일과 모두 일치했다. 추가 카카오톡 참고 영상과 기존 티켓 참고 영상은 직접 열어 같은 해시·내용을 확인했다. [편집 원본](../assets/blender/) · [GLB와 좌석별 manifest](../client/public/models/) · [실제 웹 적용과 검수](../tests/evidence/v51/blender/README.md) · [사용자 기준 이미지와 최종 웹 기체 비교](../tests/evidence/v51/blender/reference-vs-web.jpg) · [기체 기준 이미지](0km-v5/assets/aircraft-master.png)

## 성능, 데이터와 검수 범위

Windows 11, i5-1235U, Iris Xe, Chrome 158.0.8127.88, 1280×720, DPR 1에서 한강의 인증 회원 30명 중 한 명을 실제 브라우저로 렌더했다. 15초씩 비교한 결과는 다음과 같다. [이전 측정](../tests/evidence/v51/camera/before-fps-30.json) · [개선 후 측정](../tests/evidence/v51/camera/after-fps-30.json)

| 한강 30명 | 평균 FPS | 프레임 시간 p95 | p99 | 최장 |
| --- | ---: | ---: | ---: | ---: |
| 기존 | 55.00 | 31.8ms | 48.4ms | 233.7ms |
| v5.1 | 54.03 | 33.4ms | 50.1ms | 72.0ms |

최장 프레임은 줄었고 평균 FPS와 p95·p99는 소폭 악화됐다. 좌석·티켓·카페를 10회 왕복한 안정 시점에는 매회 문서 1개, 캔버스 1개, 창 리스너 20개를 확인했다. 영구적인 GPU 메모리 상한은 이 검사로 확인하지 않았다. [반복 진입 원시 기록](../tests/evidence/v51/camera/lifecycle.json)

**100명 30분 실측**. 한강·광안리·에펠·루브르에 30·30·30·10명을 배치해 1,800.009초 동안 100개 연결을 유지했다. HTTP 2,538건의 예기치 않은 오류와 WebSocket 종료는 0건이었다. 이동 방송의 서버 발행→상대 수신 p95는 133ms, 채팅 요청→상대 수신은 182ms였다. 좌석 요청→상대 점유 알림 p95는 표본 8개에서 538ms로 300ms 목표를 넘었다. 3.5초 내 새 방송을 받은 사용자가 0명인 표본도 있었다. AT062 전체는 미달이다. 종료 후 네 방 모두 API와 DB에서 0명을 확인했다. 이전의 이동 393ms와 이번 133ms는 같은 PC의 서로 다른 실행이며, 호스트 경합과 준비 단계가 달랐다. [측정 조건·실패 항목·원시 기록](../tests/evidence/v51/load/REPORT.md)

검수 범위는 기존 AT032~045의 좌석·탑승·재생, AT052~064의 방·동기화·성능을 중심으로 잡았다. 인증·카탈로그·커뮤니티·기록은 기존 서비스를 사용한다. 이번 실행에서 재검사한 항목은 위 증거와 아래 실측에 연결하고, 나머지 v5 검수는 기존 기록으로 유지한다. [기존 검수 기준](0km-v5/ACCEPTANCE.md)

본서비스 MySQL 13385의 17개 테이블을 읽기 전용으로 비교했다. 비교 기준에 있던 회원 172명, 원천 6건·개정 이력 8건, 랜드마크 6곳, 집중 세션 66건과 시간 구간 81건, 여행 36건의 모든 열이 일치했다. 네 방은 ID와 공간 ID가 모두 같았고 입장·퇴장에 쓰는 버전 번호만 증가했다. 비교 기준은 초기 브라우저 검수가 시작된 뒤에 확보했다. 이번 검수용 계정과 기록은 추가 행으로 남겼다. [기준 시각과 개수](../tests/evidence/v51/preservation-before.json) · [행 해시 대조와 방 버전 검증](../tests/evidence/v51/preservation-after.json)

분리된 DB에서 탑승 요청을 동시에 보낸 뒤 다시 시도해도 여행과 집중이 각각 1건이었다. 집중 20분·휴식 10분·집중 15분에 중복 일시정지·재개·종료를 섞어도 원장에는 집중 2,100초가 기록됐다. 한 방에 31명이 동시에 입장을 시도했을 때 30명 승인, 1명 정원 초과 거절을 확인했다. 한강 01번에 두 회원이 동시에 착석했을 때는 한 요청이 승인되고 다른 요청은 좌석 점유로 거절됐다. 서버 스냅샷과 MySQL 모두 점유자가 한 명이었다. [중복 출발](../tests/evidence/v51/integrity/boarding-race.json) · [집중 원장](../tests/evidence/v51/integrity/focus-goal-pause.json) · [정원 경합](../tests/evidence/v51/integrity/capacity-race.json) · [좌석 경합](../tests/evidence/v51/integrity/seat-race.json)

같은 서버 JAR의 독립 진단에서 실제 변위가 일어난 80개 입력을 추적했다. p95는 메시지 디코딩부터 입력 승인까지 5.322ms, 승인부터 첫 이동 틱까지 102.989ms, 그 뒤 다음 배치 인코딩 시작까지 155.079ms였다. 전체 입력부터 30개 세션의 메시지 채널에 상대 변위를 넘기기까지는 p95 247.164ms였다. 100인 시험의 발행→수신 수치와는 다른 측정 경계다. 각 구간의 p95는 합산하지 않았다. [서버 측 구간별 진단과 재현 방법](../tests/evidence/v51/performance/room-server-components.md) · [두 브라우저의 렌더 측정](../tests/evidence/v51/camera/desktop-1440-timing-rooms.json)

개발 주소에서는 제공한 비행 세 편과 소개 편집본을 실제로 재생한다. 외부 공개 사용 권리가 확인되면 배포용 manifest에 승인 상태를 반영할 수 있다. 현재 프로덕션 빌드에서는 권리 확인된 자산만 복사한다. [배포 빌드와 HTTP Range 검증](../tests/evidence/v51/flight/release.json)

최종 Vue 타입 검사와 프로덕션 빌드가 통과했다. 개발 서버와 빌드 산출물의 기체 파일이 일치하고, 운영 중인 앱 프록시에서 공간 4곳·랜드마크 6곳을 조회했다. [최종 빌드·서비스 대조](../tests/evidence/v51/runtime.json)
