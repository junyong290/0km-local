# 0km 기능 상세 명세서

### 공동 비행 계약 · 2026-12-08

* 생성 키와 요청 본문을 함께 검사한다. 방, 방장, 초대와 알림을 함께 저장한다. 회원은 `/#/study-flights/:id`로 복귀한다. 수신자는 `GET /api/v1/study-invites/{token}`에서 공유 메타데이터를 읽고 같은 방으로 들어간다. GET은 참가를 확정하지 않는다. 로그인 복귀 주소에 초대를 유지한다. 수락과 좌석 변경은 방 잠금 안에서 처리한다.
* `study_invite`는 방마다 난수 토큰과 별도 이미지 키를 갖는다. 재발급하면 기존 링크와 이미지 키를 폐기한다. 기존 회원의 방 번호와 좌석은 유지한다. 신규 참가 기한은 출발 후 5분과 도착 중 이른 시각이다. 자세한 운영 조건은 [공동 비행](../study-flights.md)에 있다.
* 개인 티켓과 일정 버전을 확인해 준비한다. 서버 예약 시각이 비행의 기준이며 실제 접속한 준비자만 개인 여정과 집중 구간을 연다. 재접속은 기존 여정과 PAUSED 상태를 복원한다. 영상의 반복과 음량은 로컬 상태다.
* 인증된 `POST /api/v1/study-flights/{id}/cabin`은 x, z, yaw, motion, sit을 교환한다. 서버는 같은 방의 예약, 의상과 이동 가능 범위를 검사한다. 위치 표본은 단일 서버 메모리에만 보관하고 8초 후 좌석 자세로 대체한다. 좌석 또는 공부 원장을 수정하지 않는다. 클라이언트는 각도 최단 경로와 시간 보간을 사용한다.
* 객실 외형 7.1.1과 예약 배치 6.0.0을 유지한다. 이동 데이터 1.0의 aisle, aisleZ와 원래 눈높이 좌표를 함께 읽는다. Blender의 기내 전용 CabinWalk, CabinSitDown은 기존 공간 동작과 독립적이다.
* 홈 인트로는 세션당 한 번만 표시한다. 일반 스크롤을 유지하고 화면에서 벗어난 영상은 멈춘다. 헤더 공간은 고정하고 내부 높이만 전환한다. /mypage는 인증 후 복귀하며 /journal은 본인 기록만 조회한다.
## FSD v5.0 · 랜드마크 공동 공부 공간 · 2026.12.02

### 2026-12-08 적용 계약

기존 본문 중 아래와 다른 정책은 이 절을 따른다. 구현·검증 상태와 외부 설정 필요 여부는 각 검수 기록을 참조한다.

- [노선](../route-sources.md) 조회 시 출발지를 생략하면 유효한 GMP 국내선과 ICN 국제선을 함께 반환한다. 편별 현지 날짜와 IANA 시간대를 확인하고 UTC 차이로 예정 시간을 계산한다. 표본·방법·출처와 경로를 여행에 보존한다. 지도 크기와 영상 재생 상태에 관계없이 서버 출발·도착 시각으로 항로 위치와 남은 시간을 계산한다.
- [객실](../cabin-review.md)은 기존 좌석과 등급을 유지하고 자산 버전별 눈높이와 착석 위치를 맞춘다. 필요한 자산을 미리 준비하고 취소된 전환이 새 선택을 덮지 않게 한다. 장면과 HUD의 입력을 분리한다. 같은 화질·화면 크기·DPR로 최초 및 반복 진입의 프레임 시간과 메모리를 비교한다.
- [공동 비행](../study-flights.md)은 서버가 방별 좌석 중복과 중복 출발을 방지한다. 초대 링크 조회만으로 가입하거나 공부를 적립하지 않는다. 방장 연결과 관계없이 예약 시각에 출발하며 기본 지각 허용은 5분이다. 개인 공부 기록은 실제 시작 시점부터 집계한다. 일정 변경 시 이전 알림은 무효화한다.

> 이 문서는 PRD v5의 구현 계약이다. API·테이블·명령 예시는 새로 만들 기능의 계약이며 이미 존재하거나 실행된 서비스가 아니다. 본문과 SPACE_CATALOG.md, DESIGN_3D_MEDIA.md, REALTIME_ARCHITECTURE.md, DATA_INTEGRATION.md, ACCEPTANCE.md를 함께 적용한다. v4의 실제 카페 목록 중심 구조는 v5의 랜드마크와 창작 StudySpace 구조로 대체한다.

## 1. 구현 원칙과 프로젝트 경계

프론트엔드는 Vue 3·TypeScript·Vite·Pinia, 3D는 Three.js를 기본으로 한다. Vue용 래퍼는 필요성이 분명할 때 하나만 선택한다. 백엔드는 Java 21과 호환되는 안정 버전의 Spring Boot·Spring Security, DB는 MySQL InnoDB, 실시간은 Spring WebSocket·STOMP를 사용한다. 개발 시 공식 지원 조건을 확인하고 lockfile·Gradle/Maven wrapper·README에 실제 버전을 고정한다. 특정 “최신” 번호를 문서만 보고 추측하지 않는다.

새 프로젝트는 기존 저장소의 형제 폴더에 만든다. 기존 Git·파일·DB·사용자·.env·Docker volume·실행 프로세스를 수정하지 않는다. 새 쿠키 이름, origin, 개발 포트, DB/schema/user, 저장소 이름을 사용한다. 기존 계정이나 친구 서비스 계정이 자동으로 같다고 가정하지 않는다.

권장 구조는 frontend/, backend/, assets-src/blender/, docs/, ops/, data/manifests/다. 배포용 GLB·영상은 정적 호스트 또는 객체 저장소로 전달하고 API·WebSocket 서버로 스트리밍하지 않는다. 실제 키·쿠키·인증 토큰·대용량 비공개 원천 자료를 Git에 커밋하지 않는다.

첫 서비스는 단일 Spring 인스턴스로 구현한다. 100명 목표를 이유로 Redis·Kafka·Kubernetes를 동시에 도입하지 않는다. 서버를 여러 개로 늘릴 때 필요한 방 상태 소유권·브로커·세션 공유는 확장 기록으로 남긴다. 현재 구조가 다중 인스턴스에서 자동으로 안전하다고 설명하지 않는다.

## 2. 화면 구조와 권한

| 화면 | 경로 예시 | 핵심 동작 |
|---|---|---|
| 홈 | / | 대표 공간 4곳, 여행 시작, 공간 바로 입장, 진행 상태 복귀 |
| 가입·로그인 | /signup, /login | 가입·인증, 성공 후 안전한 내부 경로 복귀 |
| 공간 탐색 | /spaces | 도시·풍경·유형·입장 가능·찜 필터, 목록/지도 |
| 공간 상세 | /spaces/:spaceId | 창작 소개·실제 랜드마크 출처·가상 인원·리뷰·찜·입장 |
| 랜드마크 | /landmarks/:landmarkId | 실제 장소 정보·좌표·출처·연결 공간 |
| 목적지 | /destinations | 검증 노선·대표시간·계획 차이·도착 도시의 공간 |
| 항공 좌석 | /travel/:draftId/seats | 기체·단면·좌석 눈높이·확정 |
| 탑승권 | /travel/:draftId/ticket | 실제 3D 절취·사전 시작 안내·대체 조작 |
| 비행·도착 | /journeys/:journeyId | 서버 단계에 맞는 영상·기내·집중·도착 공간 선택 |
| 공동 공간 | /rooms/:roomId | 이동·착석·개인 칸·참석자·채팅·공부 |
| 게시판 | /community, /community/:postId | 게시글 CRUD·검색·댓글 |
| 프로필 | /members/:userId, /me/profile | 공개 프로필·팔로우·본인 편집 |
| 개인 기록 | /me/plans, /me/favorites, /me/records | 계획·찜·집중 원장 |
| 관리자 | /admin/data, /admin/spaces, /admin/content | 원천 import·공간 발행·연결·신고 관리 |

비회원은 공개 공간·랜드마크·목적지·게시판·프로필을 볼 수 있다. 방 참석자·채팅을 미리 공개하지 않는다. 입장·여행 시작·집중 저장·글/댓글/리뷰 작성·팔로우·찜은 로그인 후 가능하다. 회원은 자신의 비공개 계획·기록·초안·티켓만 접근하고 관리자만 import·발행·콘텐츠 운영을 수행한다. 서버에서 소유권과 역할을 검증한다.

홈에는 이미 제작된 것처럼 보이는 가짜 3D 카드나 인원 수를 넣지 않는다. 네 P0 공간은 구현 상태와 운영 상태를 별도로 갖고 미완성 공간은 준비 중으로 표시한다. 남산·롯데 공간은 P2로 표시하거나 공개 목록에서 제외하며 완료된 것처럼 입장시키지 않는다.

### 2.1 공통 상태와 시작 경험

모든 비동기 화면은 로딩·성공·빈 결과·검증 오류·인증 만료·재시도 가능한 장애를 구분한다. 장애를 빈 목록이나 더미 성공으로 바꾸지 않는다. route 이동 중 집중·여행·방 상태는 서버 조회로 복구하고 전역 화면 상태는 자산 로딩 상태와 분리한다.

입장 후에는 짧은 조작 안내와 가까운 빈자리를 보여준다. 모바일 터치, 키보드, 2D 좌석 선택을 지원한다. 모달을 닫으면 호출 버튼에 포커스를 돌려주고 채팅·폼 입력 중 이동 입력을 멈춘다. WebGL 실패 시 실제 좌석 ID와 서버 상태를 쓰는 대체 UI를 제공하되 3D 게이트를 완료 처리하지 않는다.

공간 카드의 사진/렌더는 실제 장소 사진인지 창작 3D 미리보기인지 구분한다. 공간 상세의 실존 랜드마크 설명과 창작 실내 소개를 분리하고 공식 제휴·현장 혼잡도·실제 카페 내부 재현을 암시하지 않는다.

## 3. 계정·프로필·팔로우

### 3.1 FR-AUTH: 회원가입과 인증

회원가입은 이메일, 비밀번호, 닉네임을 받는다. 초기 정책은 비밀번호 8~128자, 닉네임 2~20자다. 이메일 정규화와 DB 유일 제약을 함께 적용한다. 서버에서 공백·길이·중복을 검증하며 비밀번호는 검증된 적응형 PasswordEncoder로 해시한다. 원문·해시를 응답이나 로그에 노출하지 않는다.

같은 출처의 HttpOnly·Secure 세션 쿠키를 기본으로 하며 개발 환경과 운영 환경의 옵션을 구분한다. 상태 변경 HTTP와 WebSocket CONNECT는 적용한 Spring Security 방식에 맞춰 CSRF·Origin을 검증한다. 인증 실패와 세션 만료는 재로그인 후 현재 상태 조회로 복구한다. 브라우저 저장소에 비밀번호를 저장하지 않는다.

로그아웃은 해당 계정의 클라이언트 캐시·제어 연결을 제거하고 카페 멤버십·좌석을 즉시 반납한다. 서버 집중은 별도 종료 전까지 유지한다. 진행 중이면 “집중 시간은 계속 기록됩니다”와 “집중 종료 후 로그아웃” 선택을 보여준다. 단순 로그아웃이 기록을 삭제하거나 자동 종료시키지 않는다. 여행도 서버 시계에 따라 진행하고 다시 로그인하면 현재 단계로 복구한다.

소셜 로그인·실제 메일 인증/재설정 메일·기존 서비스 계정 통합은 이번 기본 범위에 포함하지 않는다. 이를 제공하려면 실제 외부 연동과 별도 명세가 필요하다.

### 3.2 FR-PROFILE: 프로필

닉네임·소개(200자 이내)·기본 아바타 preset·팔로우 목록 공개·다른 화면에서의 접속 상태 공개를 편집한다. 처음에는 검증된 기본 아바타를 제공해 임의 파일 업로드 처리로 범위를 확대하지 않는다. 이메일·개인 계획·누적 시간 상세는 공개 프로필에서 기본 비공개다.

현재 같은 카페 참가자는 닉네임·아바타·걷기/착석과 공개된 공부/휴식 상태를 볼 수 있다. 다른 카페의 정확한 위치는 전역 목록에 자동 노출하지 않는다. 글로벌 접속/공부 상태 공유는 기본 OFF이고 사용자가 허용한 범위에서만 제공한다.

### 3.3 FR-SOCIAL: 팔로우

팔로우는 방향성 관계다. 자기 자신은 팔로우할 수 없고 UNIQUE(follower_id, following_id)로 중복을 막는다. 팔로우·해제 반복 요청은 같은 결과를 반환한다. 팔로워/팔로잉 수와 목록은 실제 관계에서 계산하며 페이지네이션한다. “친구”를 상호 팔로우 의미로 표시할 수 있지만 별도 친구 요청 제도를 필수로 추가하지 않는다.

## 4. 랜드마크 원천 데이터와 공간 탐색

### 4.1 FR-DATA·FR-ADMIN: 실제 수집

원천 API/공식 파일 → raw/source_record → 검증 staging → Landmark 정규화 → StudySpace 연결 → 서비스 API 순서로 구현한다. 사용자 방문마다 외부 원천을 직접 호출하지 않는다. 서버 batch import를 관리자 명령·화면으로 시작하고 삽입·수정·거절·보류·발행 건수와 실패 이유를 기록한다.

(provider, datasetId, sourceId)는 유일하다. 이름만으로 서로 다른 장소를 합치지 않는다. 수집 목표는 여의도한강공원, 광안리해수욕장, 에펠탑, 루브르 박물관, N서울타워, 롯데월드타워 6건이다. 국내 관광/지자체 공식 자료와 해외 공개 구조화 자료를 사용하고 원문 ID·좌표·도시·출처를 대조한다. 해외 공개 편집 데이터와 공식 운영기관 자료는 sourceKind로 구분한다.

한강의 주 앵커는 여의도한강공원, 광안리의 주 앵커는 광안리해수욕장이다. 광안대교를 보조 조망 대상으로 설명하면 별도 출처를 연결한다. 목록의 위치와 실내 카메라의 로컬 좌표를 혼용하지 않는다. 확인되지 않은 source ID·주소·위경도를 예시 값으로 채워 발행하지 않는다.

sourceId는 공급원의 외부 식별자이고 sourceRecordId는 내부 SourceRecord.id를 가리키는 FK다. 외부 유일키는 (provider, datasetId, sourceId)로 잡아 서로 다른 데이터셋의 같은 숫자 ID를 구분한다. 원천 비노출·삭제·확인 실패는 현재 원천 상태와 마지막 검증 스냅샷을 구분한다. 일시 장애에는 마지막 정상 데이터와 확인일을 표시한다. 동일성·권리 문제가 확인되면 관리자가 연결 공간의 신규 공개/입장을 중지하고 기존 기록·리뷰·찜 참조를 보존한다. 데이터 갱신이 제작한 GLB·좌석·사용자 기록을 덮어쓰지 않는다.

회원은 원천을 직접 수정하지 않는다. 오류 제보와 운영자 override는 별도 저장하며 원문·사유·작성자·시각을 보존한다. 임의의 virtual-only landmark는 원천 검증 6건에 포함하지 않는다. 최초 수집·재수집·변경분 검수·발행·실패 복구를 E07의 완료 조건으로 삼는다. 권리와 공식 다운로드 fallback은 DATA_INTEGRATION.md를 따른다.

### 4.2 FR-EXPLORE: 검색·지도·상세

공간 목록 기본 pageSize=20, 최대100. 검색은 공간명·랜드마크명·도시명으로, 필터는 citySlug, viewTag(RIVER/OCEAN/CITY/LANDMARK), spaceType(VIEW_CAFE/BOOTH_STUDY), availability, favorite로 제공한다. 기본 정렬은 운영자가 설정한 추천 순서이며 랜덤 순서를 AI 추천이라고 부르지 않는다.

지도 마커는 실제 Landmark의 검증 좌표를 사용한다. StudySpace의 가상 위치처럼 별도 랜덤 좌표를 생성하지 않는다. 같은 랜드마크에 여러 공간이 연결되면 마커에서 공간 목록을 고른다. 지도 공급자는 실제 키·조건을 확인한 adapter를 사용하고 미연결은 명시한다. 목록·검색은 지도 공급자 장애와 독립적으로 동작한다.

공간 상세는 이름·분위기·공간유형·창작 안내·최대30명·현재 가상 인원·슬롯 상태·시각 미리보기·리뷰·찜·입장 버튼을 제공한다. ‘실제 장소 알아보기’에는 랜드마크 명칭, 국가·도시, 좌표, 출처, 확인일, 외부 공식 링크와 연결된 정보를 보여준다. 촬영/원천 이미지와 0km 렌더를 혼동시키지 않는다.

네 공간의 slug는 hangang-sunset, gwangalli-ocean, eiffel-atelier, louvre-secret-study로 고정한다. namsan-library와 lotte-sky-lounge는 P2다. slug, 외부 sourceId, 내부 sourceRecordId, landmarkId, spaceId, roomId, seatId는 다른 식별자다. 런타임 숫자/UUID는 서버가 발급하고 slug로 실제 ID를 조회한다.

### 4.3 노선과 실제 대표시간

노선은 실제 ICN 출발 직항 근거가 확인된 경우에만 활성화한다. 공항 좌표나 거리/평균속도 계산으로 실제 노선과 시간을 만들지 않는다. 항공사·공항·승인된 일정 원천의 출처, 확인일, 유효기간, 시간 유형, 표본/산정 방법을 저장한다.

시간표를 사용하면 공항별 IANA 시간대와 날짜를 적용한 UTC 차이로 계산한다. 원천 시간초는 import 경계에서 routeDurationMs로 한 번 변환한다. 미확보는 ROUTE_UNAVAILABLE이며 실제 운항 중단과 자료 미확보 문구를 구분한다. 공부 목표+계획 휴식과 비행시간의 차이를 안내하되 실제 여행시간을 목표에 맞춰 압축하지 않는다.

### 4.4 도시와 도착 공간 연결

City의 seoul, busan, paris는 내부 slug이며 공항 IATA 코드가 아니다. Destination.arrivalCityId와 Landmark.cityId를 검증된 관계로 연결해 그 도시의 PUBLISHED·AVAILABLE 공간을 도착 화면에 제공한다. 단순 이름 부분 일치나 프론트 하드코딩으로 다른 나라의 공간을 연결하지 않는다.

파리 목적지에는 실제 데이터가 검증된 eiffel-atelier와 louvre-secret-study를 보여줄 수 있다. 도착해도 자동 입장하거나 여행 중 좌석을 예약하지 않는다. 후보 spaceId는 선호일 뿐이며 입장 시 최신 room 정원을 다시 검증한다. 공간이 만석·운영 중지이면 도착 라운지와 다른 후보를 제공한다.

한강·남산·롯데는 서울 공간 직접 입장으로 제공하고 가짜 ICN→서울 노선을 생성하지 않는다. 부산도 실제 ICN 노선 자료가 확인되지 않으면 직접 입장만 제공한다. 해외 데이터 미확보는 해당 공간의 데이터 게이트 차단으로 남기며 국내 공간을 해외 목적지에 연결하지 않는다.

## 5. 여행 초안·3D 좌석·탑승권

### 5.1 FR-JOURNEY: 초안

카페 참여 중 “카페에서 나가 여행 준비”를 선택하면 방·자리 반납을 먼저 안내하고 /rooms/{roomId}/leave가 성공한 뒤 초안을 준비한다. 집중은 유지한다. 준비 중 다른 탭에서 다시 카페에 들어온 경우를 포함해 board-and-start 시 활성 멤버십이 남아 있으면 409 ROOM_LEAVE_REQUIRED를 반환한다. 여행 시작이 조용히 카페를 퇴장시키지 않는다.

TripDraft는 userId, routeId와 버전, 목적지 도시, 해당 도시의 선택적 destinationSpaceId, 집중 목표/계획 휴식, layoutVersion, previewSeatId, confirmedSeatId, ticketId, version, expiresAt을 갖는다. 생성 후 24시간 만료를 초기 정책으로 한다. 좌석 미리보기와 확정은 분리한다.

상태는 ROUTE_SELECTED → SEAT_CONFIRMED → TICKET_ISSUED → STARTED다. 시작 전에는 CANCELLED 또는 EXPIRED로 끝낼 수 있다. preview는 화면 상태이며 confirm 전까지 서버 확정 좌석을 바꾸지 않는다. 노선·확정 좌석을 바꾸면 이전 티켓을 REVOKED로 만들고 새 버전을 발급한다.

시작된 여행은 초안을 수정하지 않고 시작 당시 노선·시간·좌석·자산 버전을 스냅샷으로 보존한다. 동일 draftId의 Journey는 최대 하나다. 카탈로그가 갱신되어도 진행 중인 여행의 총 시간을 조용히 변경하지 않는다.

### 5.2 FR-SEAT: 실제 3D 좌석 선택

전체 기체 → 상부 외피 분리 단면 → 좌석 클릭 → 눈높이 미리보기 → 확정 순서다. Blender의 분리 가능한 외피와 객실을 사용한다. 기체 외형 이미지를 평면 배경으로 놓고 좌석 버튼만 겹친 결과는 이 기능의 최종 구현이 아니다.

완성형은 12행×A~F, 72석을 기본으로 한다. 3행 18석은 먼저 클릭·카메라·날개·창문을 검증하는 단계다. logical seatId는 01A 형식, 노드는 Seat_01A, 눈높이 노드는 CameraAnchor_01A, 시선 정보는 manifest에 기록한다. 좌석 ID가 같은 항목끼리 정확히 연결되어야 한다.

창가·통로·앞·날개 부근·뒤 좌석은 앵커와 실제 모델 구조가 만드는 시야가 다르다. 통로 좌석의 카메라를 창문 앞으로 이동시키지 않는다. 외피 표시·카메라 경유·near clipping을 검수해 벽을 관통하거나 외피가 좌석을 가리는 상태를 없앤다.

개인 가상 항공 좌석은 서로 다른 회원이 같은 번호를 선택해도 된다. 다른 회원 때문에 비행기 좌석을 매진시키지 않는다. 공유 점유는 카페 좌석에만 적용한다.

### 5.3 FR-TICKET: 티켓 표시와 절취

티켓에는 0km, 가상 탑승권 표시, ICN→목적지, 확인한 좌석 번호, 대표 비행시간, 집중 목표, 필요 시 계획과의 차이를 표시한다. 실제 운임·결제·예약코드·실항공사 로고는 넣지 않는다.

Blender 티켓의 본권·절취권·점선 경로를 웹에서 로드한다. 이동 포인터를 종이 UV/점선 진행 좌표로 변환해 휨·표면 벌어짐·불규칙 절취 단면·그림자를 연속적으로 제어한다. 본권과 절취권은 최종적으로 분리된 3D 메시여야 한다. CSS clip-path 또는 두 평면 DIV 이동만으로 완료 처리하지 않는다.

경로는 0~31의 32구간이다. 시작부터 0~28의 29구간 이상을 연속적으로 유효하게 따라간 뒤 실제 끝점 중심의 최소 44×44 CSS px 완료 타깃에 도달해야 완료 요청을 보낸다. 29구간 도달만으로 자동 출발하지 않는다. 마지막 최대 3구간만 자연스러운 절취 애니메이션으로 마무리하며 중간 누락 구간을 임의로 허용하지 않는다. 같은 구간 왕복은 중복 계산하지 않고, 시작점 없이 끝점만 누르거나 경로 밖으로 끊긴 입력은 완료로 인정하지 않는다. 빠른 정상 드래그는 실제 입력 샘플 사이가 허용 경로 안에 있을 때 보간한다. 터치 corridor의 화면상 폭도 최소 44px에서 검증한다. pointercancel·손 떼기·리사이즈 시 유효 진행을 보존하고 재개 위치를 안내한다. 세부 판정은 DESIGN_3D_MEDIA.md를 따른다.

“점선 찢고 출발” 버튼은 마우스 한 번, 터치 한 번, 키보드 Enter/Space로도 사용할 수 있다. 대체 버튼은 동일한 3D 완료 연출과 서버 명령을 사용한다. 드래그가 불가능한 사용자를 배제하지 않으면서 기본 3D 품질 기준은 유지한다. [T01][T02]

### 5.4 절취 완료와 출발의 원자성

티켓 전에 focusMode를 확정한다. 활성 집중이 없으면 START_NEW, 활성 FOCUS/PAUSED가 있으면 CONTINUE_CURRENT와 해당 focusSessionId를 사용한다. 기존 PAUSED는 그대로 유지하며 “비행은 시작되고 공부는 일시정지 상태로 유지됩니다”를 보여준다.

완료 요청은 다음 계약을 사용한다.

~~~json
{
  "method": "POST",
  "path": "/api/v1/trip-drafts/{draftId}/board-and-start",
  "headers": { "Idempotency-Key": "client-generated-uuid" },
  "body": {
    "draftVersion": 7,
    "ticketId": "issued-ticket-id",
    "focusMode": "CONTINUE_CURRENT",
    "focusSessionId": "existing-focus-id"
  }
}
~~~

START_NEW는 focusSessionId를 생략한다. 이미 다른 활성 집중이 생겼으면 409 ACTIVE_FOCUS_EXISTS와 최신 상태를 반환한다. 서버가 중복 세션을 만들어 해결하지 않는다.

트랜잭션에서 사용자 소유권·초안 버전·티켓 유효성·활성 노선·layout·활성 여행·카페 멤버십 부재를 확인하고, 티켓 BOARDED, 초안 STARTED, Journey 생성, 새 Focus 생성 또는 기존 연결을 함께 커밋한다. 외부 API·AI·미디어 로딩을 이 DB 트랜잭션 안에서 기다리지 않는다.

인증·요청 본문 해시 확인 후 완료된 멱등 기록을 현재 초안 버전·소비된 티켓 검사보다 먼저 조회한다. 최초 성공으로 버전이 올라도 같은 요청의 재시도는 성공 결과를 복구해야 한다. 같은 멱등키와 같은 본문은 같은 결과를 반환하고, 같은 키의 다른 본문은 409 IDEMPOTENCY_CONFLICT다. 다른 키를 써도 draftId 유일 제약으로 중복 여행을 방지한다. 응답 유실 시 동일 키 재시도/현재 상태 조회로 복구한다.

요청 동안 티켓은 SUBMITTING으로 표시한다. 서버 실패면 여행 시작 성공처럼 전환하지 않고 절취 진행을 보존해 재시도한다. 성공 후에는 추가 시작 버튼 없이 출발한다. 영상 재생만 막힌 경우 “영상 재생” 복구 버튼은 허용하며 새 여행 생성 명령으로 연결하지 않는다.

## 6. 비행 영상과 세 가지 시계

### 6.1 FR-MEDIA: 구성

사용자가 제작한 영상 파일은 실제 업로드 후 manifest에 등록한다. 현재 첨부된 35초 참고 영상은 UI 참고 자료이며 서비스용 이륙·순항·착륙 영상이 아니다. 임의의 다른 비행기를 배경으로 사용해 통일성을 깨지 않는다.

미디어 단계는 DEPARTURE, CRUISE, LANDING으로 정규화한다. 격납고+이륙을 하나로 편집했으면 DEPARTURE 한 파일, 나눴으면 DEPARTURE 안의 ordered clips로 지정한다. 이미 격납고를 포함한 출발 영상 앞에 같은 격납고를 다시 붙이지 않는다. 순항에는 사용자 제작 4개 시점 등을 등록할 수 있지만 사용자가 고른 한 시점 반복이 기본이다.

실제 파일의 길이·해상도·codec·fps·first/last frame·오디오를 검사한다. 자동 무음 재생이 막히는 경우를 처리하고 play()의 Promise 성공 전 “재생 중”이라고 표시하지 않는다. 사용자 조작 이후에도 정책·장치 조건으로 재생이 실패할 수 있다. [T03]

### 6.2 시간 배치

여행 T, 출발 슬롯 A, 착륙 슬롯 B라 할 때 A+B<T인 구성을 사용한다. elapsed = clamp(serverNow−startedAt, 0, T)로 현재 단계를 계산한다.

- 0≤elapsed<A: DEPARTURE.
- A≤elapsed<T−B: CRUISE.
- T−B≤elapsed<T: LANDING.
- elapsed≥T: ARRIVED.

A와 B는 실제 출발·착륙 파일의 검증된 재생 시간을 기본으로 한다. 여행시간 안에 포함되며 순항 영상의 정수 루프 횟수로 T를 바꾸지 않는다. 테스트용 짧은 노선은 개발 환경에만 두고 실제 노선 카탈로그에 섞지 않는다.

파일 로딩이 느려도 여행·집중은 서버 시간대로 진행한다. 해당 단계의 영상을 재생할 시간이 이미 지나면 현재 단계로 바로 복귀한다. 도착 후 재접속했는데 이륙을 처음부터 강제로 재생하지 않는다. 객실과 외부 시점을 바꿔도 여행 시간은 유지한다.

### 6.3 순항·기내 시점·사운드

기본 순항 시점을 유지하고 자동 각도 순환은 OFF다. 각도 변경은 명시적으로 선택하며 페이지 복귀 시 선택값을 복원한다. 반복 경계가 튀면 실제 편집 또는 짧은 검증된 전환으로 다듬는다. 이음새가 확인되지 않았는데 seamless loop라고 완료 보고하지 않는다.

객실은 확정 좌석의 실제 3D 눈높이와 별도의 하늘/구름 자산을 쓴다. 비행기 전체가 들어간 외부 영상을 창밖에 넣어 두 번째 비행기나 날개를 중복 표시하지 않는다. 노을 세트가 기본이고 야간/주간 선택은 실제 대응 자산이 있을 때만 활성화한다.

음소거·음량·UI 숨김·전체화면·저품질을 가장자리 패널에서 제공한다. 공부 중 친구 입장, 채팅, 목표 달성 알림은 중앙을 가리지 않는다. 소리는 기본 음소거 또는 사용자의 명시적 선택을 따른다.

## 7. 집중 원장과 공부 계획

### 7.1 FR-FOCUS: 상태

FocusSession 상태는 FOCUS, PAUSED, ENDED다. 사용자당 끝나지 않은 세션은 하나이며 PAUSED도 포함한다. FOCUS 시작 시 집중 구간을 열고 pause/end 시 서버 시각으로 닫는다. 재개는 새 구간을 만든다.

실제 집중 시간은 닫힌 구간의 UTC 차이 합과 현재 열린 구간의 경과로 계산한다. 매초 DB에 시간을 더하거나 프론트 interval 횟수를 적립하지 않는다. 응답에는 serverNow·version·누적값·열린 구간 시각을 포함해 화면 시계를 보정한다.

목표 도달은 goalReachedAt과 한 번의 조용한 알림이다. 자동 종료하거나 기록을 목표값으로 자르지 않는다. 세션은 시작 후 휴식 포함 24시간에 ENDED/MAX_SESSION_AGE로 종료한다. 연결·공간 이동·재개로 이 기한을 연장하지 않는다.

UTC로 저장하고 세션을 시작한 IANA 시간대의 자정을 기준으로 날짜별 기록을 나눈다. 23:50부터 20분이면 해당 시간대에서 전날 10분, 다음날 10분이다. 단순 날짜 문자열이나 클라이언트 로컬 시계로 원장을 덮어쓰지 않는다. 다른 시간대에서 시작한 세션은 시간대 정보를 함께 표시한다.

### 7.2 독립 상태와 복구

탭 숨김·무입력·네트워크 끊김은 자동 pause 조건이 아니다. 이는 사용자가 켠 집중 세션의 경과 기록이며 실제 주의력이나 학습량을 검증한 수치라고 표현하지 않는다. 사용자가 멈추려면 pause/end를 누른다.

여행이 끝나도 집중은 계속될 수 있다. 집중을 끝내도 여행은 진행될 수 있다. Journey에는 초기 focus 참조와 journey_focus_links를 두어 한 여행 중 여러 집중 세션의 연결 이력을 보존한다. 공부 총계는 focus_segments에서 한 번만 합산한다.

페이지 이동·로그아웃·끊김 뒤 GET /api/v1/me/active-state로 현재 journey, focus, draft, membership을 복구한다. 서버는 응답 전 만료·도착 등 지연된 시간 상태를 정리한다. 클라이언트의 오래된 응답은 ID·version을 비교해 최신 화면을 덮어쓰지 못하게 한다.

### 7.3 FR-PLAN: 계획

Plan은 날짜·제목·목표 집중분·설명, PlanItem은 할 일·순서·완료 여부를 갖는다. 회원은 생성·목록·조회·수정·삭제를 할 수 있고 다른 회원 계획은 보지 못한다. 목표 진행률은 연결된 FocusSession 원장 시간에서 계산한다.

집중 시작 때 planId를 선택할 수 있다. 한 FocusSession은 한 계획에만 연결한다. 진행 중 연결을 바꾸지 않고, 종료 후 수정이 필요하면 이전 계획에서 제외·새 계획에 포함을 한 번에 반영한다. 같은 시간을 두 계획에 중복 적립하지 않는다. 할 일 체크박스와 시간 목표 달성은 별개다.

기록이 붙은 계획은 soft delete/보관으로 처리해 공부 원장을 삭제하지 않는다. 이번 E12는 계획·할 일·실제 기록 연계로 충족하고 경쟁 랭킹·포인트 지급·복잡한 챌린지 엔진은 후속이다.

## 8. 3D 공동 공간과 개인 칸

### 8.1 FR-SPACE: 모델과 상태

Landmark는 실제 원천 장소, StudySpace는 0km의 창작 실내, Room은 현재 접속 공간이다. StudySpace는 하나의 primaryLandmarkId와 cityId를 참조하고 Landmark 하나는 여러 StudySpace와 연결할 수 있다. 첫 버전은 각 StudySpace당 활성 Room 한 개, capacity=30, 좌석30개다. 별도 테마 복제를 자동 채널 증설로 사용하지 않는다.

공간 운영 상태는 DRAFT, PUBLISHED, SUSPENDED, ARCHIVED로 관리한다. 개발 검증 상태 NOT_BUILT/IN_PROGRESS/VERIFIED와 혼용하지 않는다. PUBLISHED라도 assetVersion·좌석 manifest·원천 검증이 준비되지 않았으면 입장 기능은 AVAILABLE로 전환하지 않는다. 서버 운영 상태와 asset readiness를 합쳐 명시적 reasonCode를 반환한다.

좌석 논리 ID는 seat_001~seat_030이며 CafeSeat_01~30, SitAnchor_01~30, InteractAnchor_01~30, StudyCamera_01~30, LookTarget_01~30과 일대일 매핑한다. 네 일반/부스 공간 모두 같은 계약을 쓴다. Spawn_Entry, 안전한 exit anchor, 이동 경계·충돌·nav 경로도 최종 GLB와 manifest에서 추출한다. 공간별 좌표는 실제 제작 결과로 검증한다.

### 8.2 이동·착석·고정 공부 시점

기본 이동 시점은 제한된 3인칭 따라가기이며 무조건 pointer lock을 걸지 않는다. PC는 WASD/방향키·E·Esc, 모바일은 조이스틱·앉기/일어나기 버튼을 제공한다. 폼과 채팅 입력 중 아바타가 움직이지 않게 한다. 벽·테이블 충돌을 적용하고 아바타끼리 복잡한 밀어내기 물리는 제외한다.

사용자는 빈자리의 InteractAnchor 근처에 먼저 도달한다. 서버가 현재 방·제어권·거리·layoutVersion·빈자리 여부를 검증해 좌석 점유와 SEATED를 확정한 뒤 클라이언트가 짧은 착석 연출을 재생한다. SitAnchor까지의 마지막 이동은 서버가 정의한 좌석 경로와 포즈로 제한한다. arbitrary 좌표나 먼 좌석을 클라이언트가 승인할 수 없다.

자리에 앉으면 StudyCamera와 LookTarget의 1인칭 고정 구도로 전환한다. 책상 일부·창틀·풍경이 잘 보이고 아바타 몸이나 벽에 카메라가 끼지 않아야 한다. 자동 팬/줌/각도 순환은 기본 OFF다. 둘러보기는 명시적 조작으로 제한 범위에서 제공하고 원래 공부 구도로 복귀할 수 있다.

2D 좌석 목록을 통한 선택도 서버가 허용한 nav 경로를 따라 해당 InteractAnchor로 이동한 뒤 같은 claim 명령을 사용한다. 경로에 접근할 수 없으면 실패 이유를 보여주고 원거리 점유로 우회하지 않는다. 모바일·reduced motion에서는 마지막 연출을 줄일 수 있으나 좌석 권위와 접근 조건은 같다.

SEATED 중에는 임의 걷기 입력을 적용하지 않는다. 먼 자리로 바꾸려면 먼저 명시적으로 일어나고, 목표 자리 근처로 걸어간 뒤 claim한다. 현재 위치에서 접근 조건을 만족하는 가까운 좌석 교환만 이전 자리 유지와 새 자리 점유를 원자적으로 처리할 수 있다. 일어나기는 좌석만 반환하고 안전한 exit anchor에 STANDING으로 복귀한다. 퇴장은 좌석과 membership을 반환한다. 기존 FOCUS/PAUSED는 유지하고 활성 집중이 없으면 착석 뒤 명시적 ‘집중 시작’을 제공한다. 이동과 공부 상태는 별도이며 SEATED를 FOCUS로 자동 변환하지 않는다.

### 8.3 FR-BOOTH: 루브르 개인 칸

louvre-secret-study만 BOOTH_STUDY다. 공용 로비·복도와30개의 개인 칸은 같은 Room이다. 각 seatId는 Booth_01~30, Door_01~30, Desk_01~30과 extras/manifest로 연결한다. 문밖 안전한 InteractAnchor와 내부 SitAnchor를 분리한다. 실제 루브르 내부·실제 화장실 위치를 재현한 것처럼 표시하지 않는다.

문앞 접근 → 서버 seat claim/SEATED 성공 → 정해진 문열림·짧은 입장·착석·책상펼침·문닫힘 → 고정 공부 화면 순서다. 별도 HELD 예약 상태, 사설 Room, 임의 door-lock API를 만들지 않는다. 문상태와 사용 중 표시는 서버 좌석 점유에서 파생하는 presentation이다.

경합 패자는 칸에 들어가지 않고 최신 사용 중 상태를 받는다. 사용 중 칸의 문을 다른 회원이 열거나 점유를 변경할 수 없다. 서버가 확정한 사용자는 연출 진행 중에도 같은 좌석을 소유한다. 애니메이션 이벤트가 누락돼도 occupation을 해제하거나 중복 claim하지 않는다.

연출 실패·WebGL 복구·재접속 때 snapshot의 seatId와 pose를 기준으로 안정적인 착석 화면으로 복구한다. ‘일어나기’와 ‘퇴장’은 항상 접근 가능하다. 일어나기 성공이면 문/책상/사용 중 표시를 빈칸 초기 상태로 맞추고 exit anchor로 복귀한다. 퇴장·유예 만료·관리자 해제도 동일하게 정리한다.

문 닫힘은 시각적 집중 모드다. 공개 설정에 따른 이름·상태와 참석자 목록은 유지한다. 소리 차단·별도 비밀채팅·개인 서버가 구현됐다고 표시하지 않는다. 공부 중 반복 개그 동작과 효과음은 실행하지 않는다.

### 8.4 입장과 전환

POST /api/v1/rooms/{roomId}/join의 transitionIntent 기본값은 ENTER_ONLY다. 다른 방 또는 활성 여행이 있으면 409 TRANSITION_REQUIRED와 현재 상태를 반환한다. 명시적 SWITCH_ROOM 또는 CANCEL_JOURNEY_AND_ENTER에 현재 리소스 ID/expectedVersion을 보낸다.

신규 방의 유효성·asset/data readiness·정원을 먼저 확인하고 기존 방 해제/여행 취소와 새 membership 생성을 같은 트랜잭션으로 처리한다. 실패하면 기존 자리·여행을 유지한다. 여행 취소는 CANCELLED이며 임의의 빠른 ARRIVED로 바꾸지 않는다. 이미 ARRIVED인 여행은 단순 ENTER_ONLY로 새 공간에 들어갈 수 있다.

정원에는 ONLINE과 RECONNECTING을 포함한다. 서 있는 사람·개인 칸 사용자·관전자도 정원 밖으로 빼지 않는다. 만석이면 다른 공간과 수동 새로고침을 안내한다. 첫 버전에 예약 대기열·자동 방 분할을 만들지 않는다.

### 8.5 FR-REALTIME: 서버 권위와 복구

사용자는 한 방·한 좌석·한 제어 탭만 가진다. 입장·퇴장·방 전환·좌석 변경은 사용자 행 → 영향받는 방ID 정렬 순서로 잠그고 사용자 활성 membership/seat 유일 제약을 함께 적용한다. 걷기 입력10Hz마다 DB행 잠금을 잡지 않는다.

이동 입력 최대10Hz, 서버 갱신10Hz, 방 묶음 방송5Hz를 초기값으로 삼는다. 메모리 방 처리 루프가 입력 벡터·순번·속도·충돌·권한을 검증하고 화면은 보간한다. 매 프레임 좌표를 DB에 저장하지 않는다. seat claim은 그 루프가 인정한 현재 위치와 일치하는 시점에 처리하도록 직렬화한다.

통신 단절 감지 후60초는 자리와 인원을 유지한다. 만료하면 방·좌석을 해제하되 집중 원장은 보존한다. 무입력·탭숨김은 접속 끊김의 근거가 아니다. 탭 제어권 인수 후 이전 controllerVersion의 입력과 늦은 close 이벤트가 새 참여를 지우지 못하게 한다.

서버 재시작·이벤트 누락은 snapshot, 영속 membership/seat, connection epoch로 복구한다. 네 공간의 자산 버전이 바뀌면 신규 입장은 검증된 버전만 사용하고 기존 참여자는 일관된 버전을 유지하거나 안전한 재입장을 안내한다. 상세 계약은 REALTIME_ARCHITECTURE.md를 따른다.

### 8.6 채팅·참석자·공개 상태

현재 방 회원만 최근 채팅과 참석자 목록을 읽고 메시지를 보낸다. 일반 텍스트300자 이내, 초기 rate limit1초1건·짧은 burst5건, 최근50건 조회, 보존30일을 초기 운영값으로 둔다. 실제 정책과 변경값은 README에 기록한다. 저장 성공 후messageId를 방송하고 clientMessageId로 중복을 제거한다.

메시지 삭제·신고·로컬 음소거를 제공한다. 전역 feed에 다른 방의 정확한 자리·개인 목표를 자동 노출하지 않는다. 프로필 공개 설정은 snapshot과 event DTO에 적용하고 이메일·세션·원천 credential은 전송하지 않는다. 이전 탭·퇴장자는 새 메시지를 받을 권한이 없다.

집중 모드는 채팅 패널·말풍선·중앙 알림을 줄이고 모서리 타이머와 필요한 상태만 남긴다. 공용 로비의 교류와 자리에서의 조용한 공부는 같은 방의 두 사용 상태로 구현한다.

## 9. 게시판·댓글·리뷰·찜

### 9.1 FR-COMM

게시글은 category(FREE/STUDY/QUESTION), title(1~100자), body(1~10000자), authorId, createdAt, updatedAt, deletedAt을 갖는다. 작성·목록·검색·상세·본인 수정·삭제를 제공한다. 검색/정렬은 최신순과 제목/본문 키워드를 기본으로 한다.

댓글은 postId·authorId·body(1~1000자)를 갖고 단일 깊이로 구현한다. 수정·삭제는 본인 또는 권한 있는 관리자만 가능하다. 삭제된 게시글은 일반 사용자 상세에서 비노출하고, 연결 댓글도 외부에 우회 조회되지 않게 한다. 원문 감사 목적과 일반 조회를 구분한다.

본문은 plain text 또는 HTML 비허용 Markdown을 택해 일관되게 처리한다. 스크립트·이벤트 속성·임의 HTML을 실행하지 않는다. 첨부 파일 기능은 첫 버전의 필수가 아니며 도입 시 별도 확장한다.

### 9.2 FR-REVIEW

리뷰 대상은 실제 랜드마크 방문이나 매장 평가가 아니라 StudySpace에서의 가상 공부 경험이다. rating 1~5, body 10~2000자, userId·spaceId·작성 시각을 저장한다. 최소 한 번 유효한 방 입장이 있었던 회원이 작성 가능하며 “가상 공간 이용”만 확인한 것으로 표시한다.

UNIQUE(userId,spaceId)로 한 사람의 중복 평점을 막는다. 기존 리뷰 수정·삭제를 지원한다. 평균·개수는 공개 상태 리뷰만으로 계산하고 원천 제공자의 별점과 합산하지 않는다. 실제 랜드마크 현장 방문이나 서비스 품질을 검증한 리뷰라고 표현하지 않는다.

### 9.3 FR-FAVORITE

targetType=DESTINATION 또는 SPACE, targetId와 userId 조합을 유일하게 저장한다. 반복 추가·해제는 멱등하다. 개인 찜 목록에서 제목·지역·가상 입장 가능 상태를 보여준다. 공간·목적지가 비노출되어도 찜 참조를 보존하고 “현재 제공되지 않는 공간/목적지”로 정리할 수 있게 한다.

### 9.4 콘텐츠 운영

회원은 게시글·댓글·리뷰·채팅을 신고할 수 있다. 관리자는 사유와 함께 비노출/복구하고 처리 로그를 남긴다. 일반 회원은 admin API로 접근할 수 없다. 신고 수만으로 작성자를 무조건 자동 삭제하지 않는다. 차단/음소거는 노출 제어 정책을 분리해 명세하고 실시간 방 자체의 정원을 변경하지 않는다.

## 10. 데이터 모델 계약

timestamps는 UTC ISO8601, 도메인 기간은 정수 ms로 통일한다. 원천 대표시간초는 import에서 routeDurationMs로 한 번만 변환하고 화면 분 입력도 API경계에서 ms로 변환한다. 공개 ID는 UUID를 기본으로 하며 slug와 provider의 외부 sourceId와 혼용하지 않는다.

| 묶음 | 주요 엔티티 | 필수 관계와 제약 |
|---|---|---|
| 계정 | users, profiles, follows | 이메일 유일, 팔로우 쌍 유일, 자기 팔로우 금지 |
| 원천 | data_sources, import_runs, source_records, landmark_source_links | (provider, datasetId, sourceId) 유일, 원문/변환/권리/확인일 추적 |
| 지리 | cities, landmarks | 도시·국가 명시, 검증좌표, primary source 연결 |
| 공간 | study_spaces, space_landmark_links, space_asset_versions, space_seat_definitions | slug 유일, primaryLandmarkId, cityId 일치, type·상태·버전 |
| 노선 | destinations, airports, verified_routes | ICN 출발, arrivalCityId, 시간 근거·유효기간·버전 |
| 항공 | trip_drafts, boarding_tickets, journeys | Journey.draftId 유일, 시작 snapshot, 선호 destinationSpaceId |
| 집중 | focus_sessions, focus_segments, active_focus_session_refs | 활성 FOCUS/PAUSED 참조1, 구간 중복 금지 |
| 연결 | journey_focus_links | journey+focus 유일, 합계는focus_segments 기준 |
| 실시간 | rooms, active_room_memberships, room_seat_assignments | StudySpace당 활성Room1, user당방1/좌석1 |
| 사회 | posts, comments, space_reviews, favorites | 리뷰user+space 유일, 찜user+type+target 유일 |
| 계획 | study_plans, study_plan_items | 회원소유, 집중세션은계획1개연결 |
| 운영 | reports, moderation_logs, idempotency_records | 처리자·사유, user+operation+key 유일 |

StudySpace는 sourceRecord의 복사본이 아니다. title·theme·fictionNotice·spaceType·previewAssetId·assetVersion은 창작값, Landmark의 이름·도시·좌표·출처는 검증 원천값이다. StudySpace.primaryLandmarkId는 Landmark.id를 참조하는 주 앵커의 권위 필드다. space_landmark_links는 VIEW_SUBJECT 역할의 보조 조망 대상만 연결한다. 같은 실제 랜드마크에 여러 창작공간이 연결될 수 있다. 이번 출시는 네 공간만 활성화한다.

space_seat_definitions는 seatId, meshNode, interactAnchor, sitAnchor, exitAnchor, cameraAnchor, lookTarget, boothNode/doorNode/deskNode(해당시), assetVersion을 갖는다. 좌석 상태는 room_seat_assignments에 저장하고 원천 데이터나GLB파일에 현재 사용자ID를 넣지 않는다.

StudySpace 운영 상태와 개발 검증 상태, Room의 현재 정원 상태는 다른 값이다. SQL NULL·soft delete로 유일 제약이 무력화되지 않게 활성 참조 테이블/생성컬럼 등 검증된 방법을 선택한다. 원본JSON·내부권한값을 그대로 클라이언트에 반환하지 않고 공개DTO를 사용한다.

## 11. HTTP API 목록

모든 경로는 /api/v1 기준이다. 목록은 cursor 또는 page 방식 하나를 도메인별로 정해 문서화한다. 본문 validation, 권한, error envelope, 테스트를 함께 구현한다.

| 묶음 | 메서드와 경로 | 권한/의미 |
|---|---|---|
| 인증 | POST /auth/signup, /auth/login, /auth/logout | 가입·세션 생성·종료 |
| 내 상태 | GET /me, /me/active-state | 본인·진행 상태 복구 |
| 프로필 | GET /members/{id}, PATCH /me/profile | 공개 조회/본인 수정 |
| 팔로우 | PUT·DELETE /members/{id}/follow | 회원, 자기 대상 금지 |
| 관계 목록 | GET /members/{id}/followers, /following | 공개 범위·페이지 |
| 목적지 | GET /destinations, /destinations/{id} | 공개 |
| 노선 | GET /routes?origin=ICN | 공개, 확인된 활성 후보 |
| 랜드마크 | GET /landmarks, /landmarks/{id} | 실제 정보·출처 |
| 장소 연결·근거 | GET /landmarks/{id}/spaces, /landmarks/{id}/provenance | 공개 공간 목록·공개 가능한 출처 |
| 도착 공간 | GET /destinations/{id}/spaces | arrivalCityId가 일치하는 공간 |
| 공간 | GET /spaces, /spaces/{id} | 공개 공간·room 요약·준비 상태 |
| 데이터 | POST /admin/import-runs; GET /admin/import-runs/{id} | 관리자, 비동기 import |
| 데이터 발행 | POST /admin/import-runs/{id}/publish | 관리자, 검증 완료분 |
| 콘텐츠 운영 | PATCH /admin/landmarks/{id}, /admin/spaces/{id} | 관리자, 노출·연결 관리 |
| 여행 초안 | POST /trip-drafts; GET·PATCH /trip-drafts/{id} | 본인, 버전 검증 |
| 좌석 | PUT /trip-drafts/{id}/seat | 본인, confirmedSeatId·layoutVersion |
| 티켓 | POST /trip-drafts/{id}/ticket; GET /tickets/{id} | 본인, 유효 초안 |
| 탑승/시작 | POST /trip-drafts/{id}/board-and-start | 본인, 멱등·원자적 생성 |
| 여행 | GET /journeys/{id}; POST /journeys/{id}/cancel | 본인, 기록 유지 |
| 집중 시작 | POST /focus-sessions | 본인, 활성 하나 |
| 집중 상태 | GET /focus-sessions/{id}; POST /focus-sessions/{id}/pause, /resume, /end | 본인, 멱등·버전 |
| 기록 | GET /me/focus-records?from=&to= | 본인, timezone·날짜별 집계 |
| 방 조회 | GET /rooms/{id}/summary | 공개 인원·운영 상태, roster 제외 |
| 입장/퇴장 | POST /rooms/{id}/join, /rooms/{id}/leave | 회원, 전환 의도·정원 |
| 좌석 | PUT·DELETE /rooms/{id}/seat | 활성 참여·제어권·InteractAnchor근접 |
| 복구 | GET /rooms/{id}/snapshot | 활성 참여자 |
| 채팅 이력 | GET /rooms/{id}/messages?before= | 활성 참여자 |
| 탭 제어 | POST /session-control/takeover | 본인, 명시적 인수 |
| 게시글 | GET·POST /posts; GET·PATCH·DELETE /posts/{id} | 공개 읽기, 회원 작성, 본인 변경 |
| 댓글 | GET·POST /posts/{id}/comments; PATCH·DELETE /comments/{id} | 동일 소유권 |
| 리뷰 | GET·POST /spaces/{id}/reviews; PATCH·DELETE /reviews/{id} | 가상 입장 이력·본인 |
| 찜 | GET·POST /me/favorites; DELETE /me/favorites/{type}/{id} | 본인 |
| 계획 | GET·POST /me/plans; GET·PATCH·DELETE /me/plans/{id} | 본인 |
| 할 일 | POST /me/plans/{id}/items; PATCH·DELETE /me/plan-items/{id} | 본인 |
| 신고 | POST /reports; GET·PATCH /admin/reports/{id} | 회원 생성·관리자 처리 |

초안 PATCH에서 허용되는 필드만 allowlist로 처리한다. userId·journeyId·서버 상태·누적시간·가격을 클라이언트가 임의 변경할 수 없다. 지도나 AI 공급자 credential을 포함하는 API는 만들지 않는다.

## 12. 공통 명령·오류·실시간 계약

### 12.1 멱등과 버전

시작·종료·pause/resume·입장·좌석 변경·전환에는 Idempotency-Key를 사용한다. 동일 사용자의 동일 작업·키·본문은 최초 결과를 반환한다. 같은 키의 다른 본문은 거부한다. 키 보존은 최소 24시간을 초기 정책으로 하고 DB 도메인 유일 제약은 키 만료 후에도 중복 생성을 막는다.

상태 변경의 expectedVersion과 자산의 layoutVersion/assetVersion, 카탈로그의 routeVersion은 별개다. controllerVersion은 어떤 탭이 조작할 수 있는지의 버전이다. 오류를 피하려고 이 값을 모두 생략하지 않는다. 성공 응답은 최신 version과 serverNow를 반환한다.

### 12.2 오류 형식

~~~json
{
  "code": "SEAT_OCCUPIED",
  "message": "다른 사용자가 먼저 선택한 자리예요.",
  "requestId": "request-id",
  "retryable": false,
  "details": { "seatId": "seat_001" }
}
~~~

| HTTP | 코드 | 사용자 복구 |
|---|---|---|
| 401 | AUTH_REQUIRED | 로그인 후 현재 상태 복구 |
| 403 | FORBIDDEN, NOT_A_MEMBER | 접근 제한, 허용된 화면으로 이동 |
| 404 | NOT_FOUND | 안전한 목록으로 복귀 |
| 409 | VERSION_CONFLICT, CONTROL_REVOKED | 최신 상태/제어권 확인 |
| 409 | ACTIVE_JOURNEY_EXISTS, ACTIVE_FOCUS_EXISTS | 기존 여행/집중 유지 선택 |
| 409 | ROOM_FULL, SEAT_OCCUPIED | 다른 카페/자리 선택 |
| 409 | TRANSITION_REQUIRED, ROOM_LEAVE_REQUIRED | 기존 여행·방 전환 또는 카페 퇴장 의도 확인 |
| 409 | ROUTE_UNAVAILABLE, LAYOUT_CHANGED, TICKET_REVOKED | 목적지/좌석 재확인 |
| 409 | SPACE_UNAVAILABLE, ASSET_NOT_READY, LANDMARK_UNVERIFIED | 공간 준비 상태 확인·다른 공간 선택 |
| 422 | SEAT_TOO_FAR, INVALID_PATH | 상호작용 지점까지 이동·경로 확인 |
| 409 | IDEMPOTENCY_CONFLICT | 새 사용자 의도에 새 키 |
| 410 | DRAFT_EXPIRED | 새 초안 생성 |
| 422 | VALIDATION_FAILED, INVALID_SEAT | 필드·모델 버전 확인 |
| 429 | RATE_LIMITED | 재시도 시각 안내 |
| 503 | SOURCE_UNAVAILABLE, FEATURE_DISABLED | 캐시/직접 선택 경로 |

서버 예외 stack·DB·비밀키를 message에 노출하지 않는다. 정상적인 만석/좌석 경합을 서버 장애율에 섞지 않되 제품 성공률 지표에는 별도로 남긴다.

### 12.3 WebSocket

연결 /ws, 입력 /app/rooms/move 및 /app/rooms/chat, 출력 /user/queue/room-events다. HTTP 인증 Principal을 재사용한다. 본문 userId를 신뢰하지 않는다. CONNECT·SEND·SUBSCRIBE를 검증하고 임의 /topic 발행을 거부한다. [T04]

envelope는 type, requestId, roomId, membershipId, roomVersion, serverTime, payload를 갖는다. 이동에는 별도 seq, 신뢰할 수 있는 상태 변경에는 roomVersion을 사용한다. 상태 누락은 snapshot으로 복구하고 과거 이동 패킷은 폐기한다. 외부 공급원 응답·원천 좌표·비행 영상은 이 채널로 방송하지 않는다.

## 13. Figma·Blender 실제 제작 게이트

Figma에서 Foundations, Components, Explore, Journey, Spaces, Booth, Community, Responsive, Handoff와 계정·관리자 화면을 만든다. 1440·768·390px의 핵심 화면·상태variants·클릭 프로토타입과 색상·타이포·여백·glass·focus·motion 토큰을 실제로 구성한다. 공간 선택→이동→착석과 문앞→개인칸 공부 전환을 포함한다.

편집 가능한 파일URL, frame/componentID, 토큰 매핑, 같은 해상도의 구현 캡처 비교를 제출한다. 디자인만 만들어두고 실제 구현과 간격·상태·모바일을 비교하지 않으면 시각 게이트를 통과하지 않는다.

Blender를 실제 실행해 aircraft-exterior, aircraft-cabin, boarding-pass, cafe-shell, booth-suite, avatar-base의 .blend와.glb를 제작한다. 네P0공간은 각slug의.blend/.glb scene 파일로 내보내고 공통 모델·재질을 재사용한다. 임시 박스나 실행하지 않은 생성 스크립트는 제작 완료가 아니다.

노드·extras·애니메이션·재질·좌석·카메라·nav/충돌정보를 자산manifest와 앱에서 확인한다. 티켓 휨·절취는 glTF지원 데이터와 별도의 런타임변형을 검증해 연결하며 Blender물리시뮬레이션이 브라우저에서 자동재현된다고 가정하지 않는다. [T05]

각 공간의 30개 좌석에서 착석 시야, 가구 가림, 카메라 관통을 검수한다. 부스는 문·책상·좌석 점유·복구가 같은 ID로 연결되는지 확인한다. 한강을 먼저 완주한 뒤 광안리·에펠의 창문·조명·배치·풍경을 변형하고 루브르 부스를 확장한다. 세부 제작 기준은 SPACE_CATALOG.md와 DESIGN_3D_MEDIA.md를 따른다.

실행 환경이 막히면 도구 이름, 구체 제한, 필요한 연결을 보고하고 해당 게이트를 BLOCKED로 유지한다. 가능한 데이터·서버·다른 화면 개발은 계속한다. 실행하지 않은 도구나 확인하지 않은 자산을 완료했다고 기록하지 않는다.

## 14. 성능·접근성·관찰 가능성

30명 카페는 정적 메시 10만~20만 triangles, 아바타당 3천~6천 triangles, 첫 GLB+텍스처 전송 약 10MB, 텍스처 기본 1K·핵심 2K를 초기 예산으로 삼는다. 정확한 예산과 실제 결과는 에셋 manifest/측정 보고서에 남긴다. 입장 로딩은 선언한 네트워크에서 cold/warm을 구분해 측정하며 목표 5초 이내 첫 조작 가능을 시작점으로 검토한다.

DPR을 일반 최대 1.5, 저사양 1.0으로 제한하고 baked 조명·LOD·리소스 공유를 활용한다. 비활성 장면·숨김 탭의 렌더링을 줄이며 route 이탈 때 RAF·listener·geometry·material·texture·decoder 리소스를 정리한다. 메모리가 계속 증가하는지 반복 진입과 장시간 세션으로 확인한다. Three.js loader의 압축 지원은 실제 디코더 연결과 로딩 성공 검증이 필요하다. [T06]

탑승·좌석·카페·계획의 주요 기능은 마우스·터치·키보드 경로가 있다. reduced motion은 긴 카메라 이동·낙하를 줄인다. GLB 로드 불가/WebGL context loss에서는 같은 실제 좌석 ID와 서버 상태를 유지하는 대체 UI가 제공된다. 대체 UI 통과와 실제 3D 게이트 통과는 따로 기록한다.

글래스의 글자는 가장 밝은 노을과 어두운 장면 모두에서 확인한다. 작은 글자의 대비는 WCAG 기준 4.5:1, 큰 글자는 3:1을 목표로 검사한다. 반투명 배경 때문에 부족하면 패널 배경을 보강한다. 핵심 조작 목표 크기는 44px 이상으로 설계하고 모바일 safe area·가로회전을 확인한다. 이 문서만으로 접근성 인증을 주장하지 않는다.

관찰 지표는 요청 latency·오류·active connections·room occupancy·seat conflict·reconnect·server tick 지연·memory·media load error다. 로그에는 requestId와 내부 리소스 ID를 남기되 비밀번호·쿠키·서비스키·채팅/개인 목표 전문은 기본적으로 남기지 않는다.

## 15. AI 후속 통합 경계

이번에는 실제 AI 서비스 기능을 구현하지 않는다. 기능의 종류, 친구 서버 endpoint, 인증 방식, 모델, quota, 데이터 전송 범위는 합의 전까지 미확정이다. AI 자기소개서·목적지 추천 중 어느 하나로 임의 고정하지 않는다.

서버에 AiServicePort와 FEATURE_AI_SERVICE=false 경계를 둔다. 계약에는 schemaVersion, requestId, 명시된 입력 범위, timeout, 오류, 결과 metadata, 콘텐츠 참조 검증을 정한다. 미연결일 때 사용자 UI에 가짜 AI 결과를 노출하지 않고 목적지·카페 직접 선택을 정상 제공한다.

추천으로 합의되면 응답의 routeId/spaceId/landmarkId는 현재 DB 허용 후보에서 검증하며 AI가 노선·공간·랜드마크·비행시간을 만들어 반환하게 하지 않는다. 다른 기능이면 해당 기능의 권한·입출력을 별도 정의한다. 프론트 번들에 외부 AI 키를 넣지 않는다.

E13은 실제 모델/친구 서비스 호출, 결과 사용, 예외 복구, 평가 시나리오의 증거가 생긴 뒤 통과한다. 인터페이스와 feature flag 작성은 준비 완료일 뿐 최종 필수 충족이 아니다.

## 16. 구현 순서와 인수 조건

1. M0: 기존 프로젝트를 보존하고 새 폴더·Git·DB·사용자·쿠키·포트·환경변수를 준비한다. 도구·입력·원천 접근 상태를 기록한다.
2. M1: Figma 핵심 흐름, Blender 한강 공간·아바타, 실제 랜드마크 1건, 인증·입장·이동·착석·고정 공부 시점을 끝까지 구현한다. 실제 3D와 데이터가 없는 placeholder 완주는 중간 단계로 표시한다.
3. M2: 두 회원의 정원·좌석 경합·채팅·재접속을 검증하고 30개 좌석과 카메라를 완성한다. 루브르 개인 칸 1개 시제품으로 문·책상·복구 계약을 검증한다.
4. M3: 실제 18석 검증 후 72석으로 확장하고 기체·단면·좌석·티켓·원자적 출발을 완성한다. 검증된 ICN 노선과 해당 도시의 도착 공간을 연결한다. 실제 서비스 노선을 시연용 짧은 시간으로 바꾸지 않는다.
5. M4: 전망형 3곳과 부스형 1곳, 랜드마크 6건, 모든 E01~E12의 CRUD·검색·관리·원장을 완성한다. 부스 30칸도 실제 seat manifest와 서버에 연결한다.
6. M5: 실제 Kling 영상, 모바일, 접근성, Figma 비교, 장시간 복구, 30명 방과 100명 분산 시험을 수행한다.
7. M6: 친구 AI 서비스 계약이 준비되면 실제 연동, 결과 사용, 실패 복구와 E13 검증을 수행한다.

ACCEPTANCE.md의 AT001~AT080을 실행 증거와 함께 갱신한다. DONE, NOT_RUN, BLOCKED, FAILED를 구분하고 AI는 실제 통합 전까지 후속 필수로 남긴다. 로드하지 않은 영상, 실행하지 않은 Figma·Blender, 미확인 기기, 미수집 원천, 미측정 부하를 완료로 보고하지 않는다.

인계 보고에는 커밋·빌드, 정확한 버전, 실행 명령, 환경변수 이름, Figma URL, .blend/.glb 위치, 자산 manifest, 실제 import 수와 실패, 80개 검수 상태, 부하 조건과 결과, 남은 입력과 AI 작업을 포함한다. 개발 실행 순서와 작업 패킷은 DEVELOPMENT_PLAN.md를 따른다.

## 17. 공식 근거와 부록

- [T01] W3C 드래그 대체 동작: https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
- [T02] MDN Pointer events: https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events
- [T03] MDN play(): https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play
- [T04] Spring WebSocket 보안: https://docs.spring.io/spring-security/reference/servlet/integrations/websocket.html
- [T05] Blender glTF: https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html
- [T06] Three.js GLTFLoader: https://threejs.org/docs/pages/GLTFLoader.html
- [T07] MySQL locking read: https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html
- [T08] W3C 대비: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html

SPACE_CATALOG.md는 네 공간의 제작 기준, DESIGN_3D_MEDIA.md는 Figma·Blender·영상, REALTIME_ARCHITECTURE.md는 원자성·WS·시간·100명 시험, DATA_INTEGRATION.md는 실제 원천·출처·권리, REVIEW_REFERENCE.md는 제공 영상의 관찰 결과다. ACCEPTANCE.md의 80개 시나리오에 실행 증거를 기록한다.

## v5.2 · 구현 계약

| 기능 | 동작 및 검수 기준 |
|---|---|
| 노선 원천 | ICN 출발 현지 운항일, 무기착, 출도착 IATA, 유효 기간, 항공사 공표 시각과 IANA 시간대로 계산한 경과시간을 확인한다. 출발 시점 스냅샷의 대표편·버전·시간을 여행 복구에 사용한다. |
| 희망 시간 추천 | 희망 시간과 대표 예정 분의 절대 차이를 오름차순 비교한다. 초기 적합 범위는 ±max(15분, 희망 시간의 10%)다. 휴식 합산 선택, 적합 후보 없음, 복수 공항, 날짜변경선, 만료 노선을 검수한다. |
| 탑승 | 동일 장면의 외피, 좌석, 눈높이, 탑승권 메시를 단계에 따라 제어한다. 선행 전환을 취소하고 마지막 유효 선택을 표시한다. 좌석별 식별자와 카메라 앵커를 함께 검증한다. |
| 절취 | 32개 중 시작부터 연속 29개 이상 통과하고 44×44 CSS px 이상의 끝점에 도달해야 한다. 대체 버튼은 같은 멱등 출발 명령을 사용한다. 실패한 요청은 기존 초안과 절취 상태로 다시 시도한다. |
| 시계와 계기 | 서버의 시작/도착 시각은 진행률과 ETA에 사용한다. 영상의 실제 표시 프레임 mediaTime은 초 단위로 큐 표를 읽는다. 보조 환경은 timeupdate를 사용한다. 집중 원장은 서버의 세션 상태와 구간 합계를 사용한다. |
| 영상 경계 | 정상 순항은 네이티브 무한 loop를 끄고 ended에서 반복 또는 착륙을 결정한다. 재생 중 착륙 요청을 보류하고 도착 시각은 계속 적용한다. 일정 기준 도착과 남은 영상 연출을 구분하여 표시한다. |
| 지도 | 공항 좌표에서 구면 대권을 표본화하고 경도를 연속화한다. 원본 육지는 Natural Earth 1:110m의 로컬 SVG다. 미니맵과 확대 지도가 같은 경로·진행률·접선 방향을 사용하며 확대·이동 후 전체 항로로 복귀한다. |
| 오디오 | 개인 키로 트랙·음량·프리셋을 저장한다. 실제 샘플은 client/public/audio/manifest.json에 기록하며 활성 트랙만 decode한다. 공유 AudioContext, 버퍼 캐시, 트랙별 gain ramp와 출력 압축을 사용한다. |
| 조작 효과음 | UI·문·종이 절취의 직접 합성한 짧은 소리는 전용 gain을 통해 공유 출력으로 보낸다. 개인별 기본값은 꺼짐이다. 같은 출발 키 재시도, 거절된 부스 조작, 다른 회원의 좌석 알림에는 효과음을 반복하지 않는다. |
| 착석 | 서버 점유 승인 및 snapshot을 기준으로 캐릭터를 정렬한다. poseRoot는 발 기준의 월드 [x,y,z]이고 각 유형은 별도 진입·대기·일어서기 클립을 사용한다. 문·책상은 점유에서 파생한다. |
| 좌석 동기화 | 점유 커밋 후 SEAT_CHANGED를 전송한다. 회원·membershipId·roomVersion으로 적용 대상을 확인하고 버전 공백은 스냅샷으로 복구한다. 스냅샷의 정원·좌석 목록과 방 버전은 같은 DB 읽기 시점에서 구한다. 이전 멤버십 조회는 새 연결의 이동 상태를 교체하지 않는다. |
| 이동과 재접속 | 입력 seq는 WebSocket 연결 단위다. 같은 멤버십으로 재접속한 뒤에도 관찰자는 서버의 movementVersion으로 새 입력·좌표를 판별한다. 좌표가 실제로 바뀐 시뮬레이션 틱에서 버전을 올린다. 기존 메시지는 seq로 처리한다. 늦은 HTTP 응답이 더 최신 좌표를 덮지 않도록 검사한다. 이동 배치와 점유 확정 이벤트의 p95를 따로 기록한다. |
| 렌더링 | 고품질은 접촉 음영과 방향광 그림자를 사용한다. 절전은 접촉 음영을 유지하고 실시간 방향광 그림자를 끈다. 두 모드와 해상도, 장치, 이용자 수, 실제 프레임 시간·메모리를 함께 기록한다. |

검수 연결은 AT002–003(디자인·모델), AT022–023(원천·지역), AT032–045(좌석·티켓·시간·미디어), AT053–064(점유·복구·부하), AT066–067(접근성·독립 동작), AT070–079(공간·부스)를 따른다. 시각 증거·원천·측정 파일은 tests/evidence/v52 아래에 둔다.

## 2026-12-08 추가 명세

- /avatar-studio와 /me/wardrobe를 사용한다. /avatar는 이전 주소 호환용이다.
- POST /api/v1/journeys/{id}/exit는 목적지 도착과 개인 퇴장을 직렬화한다. LEFT와 journey_exit는 중도 종료를 나타낸다. 결과가 불분명하면 같은 여행을 조회한다. 요약 경로는 /flight-summary/:id다.
- [종료 트랜잭션, 연출과 재현 절차](../personal-exit.md) 및 [공개 초대·WebSocket·카카오 앱 설정](../public-invites.md)을 참조한다.
