# 0km Studio API

Java 21 · Spring Boot 3.5.16 · Spring Security · Spring Messaging/STOMP · MySQL Community Server 8.4.13 InnoDB · Maven Wrapper 3.3.4 / Maven 3.9.16. 개발 PC에서 Microsoft OpenJDK 21.0.13.1 및 Connector/J 9.7.0으로 시험했다. [Spring Boot 3.5 지원 환경](https://docs.spring.io/spring-boot/3.5/system-requirements.html)

## Windows 실행

PowerShell 7에서 이 `server` 폴더를 현재 디렉터리로 연다. 독립 실행에는 Java 21과 MySQL **서버 바이너리**가 필요하다. 기존 MySQL 서비스에 접속하거나 기존 데이터 파일을 가져오지 않는다. MySQL 8.4 압축판의 설치 경로만 지정한다.

```powershell
$env:ZKM_V5_MYSQL_HOME = 'C:\tools\mysql-8.4.13-winx64'
.\scripts\start-db.ps1
.\mvnw.cmd package
.\scripts\start-api.ps1
```

`start-db.ps1`는 별도 `.runtime/mysql`을 초기화하고 해당 디렉터리로 실행 중인 서버만 재사용한다. 새 암호는 `.runtime/app.pass`에 저장한다. 선택한 작업 위치를 바꾸려면 최초 기동 전 `ZKM_V5_RUNTIME`에 절대경로를 지정한다. 로컬 네이티브 실행은 루프백 전용으로 바인딩하고 전용 MySQL의 RSA 공개키로 앱 암호를 보호한다.

Docker 사용 시 다음과 같이 전용 named volume을 생성한다. 아래 두 암호에는 서로 다른 새 난수를 사용한다.

```powershell
$env:ZKM_V5_DB_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$env:ZKM_V5_DB_ROOT_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
docker compose up -d
.\mvnw.cmd package
.\scripts\start-api.ps1
```

서버 기본 주소는 `http://127.0.0.1:18385`이고 상태 확인은 `GET /api/v1/health`다. API 서버, MySQL 포트는 `ZKM_V5_SERVER_PORT`, `ZKM_V5_DB_PORT`로 각각 변경한다. 네이티브 MySQL을 다른 포트로 처음 띄울 때 `start-db.ps1 -Port 13386`처럼 같은 값을 명시한다. DB 이름 `zkm_v5_studio`, 앱 계정 `zkm_v5_app`, 쿠키 `ZKM_V5_SID`를 사용한다. 프로젝트/볼륨/런타임 디렉터리는 하나의 독립 실행 환경에만 배정한다.

## 네이티브 서버 종료와 재시작

네이티브 DB의 종료·복구에는 같은 `ZKM_V5_RUNTIME`과 MySQL 설치 경로를 사용한다. 먼저 foreground API를 Ctrl+C로 종료한다. 이어서 `.\scripts\stop-db.ps1`을 실행한다. 이 스크립트는 리스너 PID·바이너리·실제 DB 데이터 디렉터리를 검증한 뒤 해당 인스턴스에만 MySQL의 Windows 정상 종료 이벤트를 보낸다. 확인만 하려면 `-VerifyOnly`를 추가한다. 같은 `.\scripts\start-db.ps1`과 `.\scripts\start-api.ps1`로 저장된 데이터를 다시 연다. Docker에서는 `docker compose stop`과 `docker compose start`를 사용한다. [MySQL 8.4 종료 처리](https://dev.mysql.com/doc/refman/8.4/en/server-shutdown.html) · [MySQL 8.4 Windows 이벤트 구현](https://github.com/mysql/mysql-server/blob/8.4/sql/mysqld.cc)

## 실제 데이터 갱신과 관리자

기동 시 `../data/catalog.json`과 `../data/routes.json`을 읽는다. 랜드마크 원천의 내부 UUID와 외부 키는 별도이며, SHA-256을 검증한 원본에서 정규화한다. `source_revision`에 내부 원천 UUID와 해시를 복합 키로 취득시각·메타데이터를 보존한다. `data/raw/`와 `data/releases/<64자리 SHA-256>/raw/`를 지원하며, 다른 경로에서 카탈로그만 읽는 경우 `ZKM_V5_DATA_ROOT`로 해당 원천 루트를 지정할 수 있다. 좌석·카메라 좌표를 `../client/public/models/{slug}.json`에서 읽고 같은 slug의 GLB, 30석, 랜드마크 연결이 있어야 입장된다.

```powershell
.\scripts\import-catalog.ps1
```

위 명령은 가동 중인 API와 방을 유지하며 원천을 다시 반영한다. `ZKM_V5_CATALOG`는 카탈로그 경로, `ZKM_V5_MODELS`는 Blender 웹 자산 디렉터리다. 서버 운영자가 지정한 회원 UUID를 `ZKM_V5_ADMIN_ID`로 제공하고 서버를 기동하면 해당 계정에서 관리자 API를 사용할 수 있다. 회원 UUID는 본인의 `GET /api/v1/me`에서 확인한다. 환경변수가 비어 있으면 관리자 기능을 사용할 수 있는 계정이 없다. 관리자 `POST /admin/import-runs`는 고정된 원천 파일로 비동기 검증을 시작하고, 조회 결과가 VALIDATED인 실행을 `POST /admin/import-runs/{id}/publish`로 게시한다. `PATCH /admin/landmarks/{id}`·`/admin/spaces/{id}`의 `visible`로 노출을 바꾼다.

## 분리 인스턴스 검수

별도 인스턴스에서 실시간 회귀를 돌릴 때는 실행 중인 API와 같은 `ZKM_V5_SERVER_PORT`, `ZKM_V5_DB_PORT`, `ZKM_V5_RUNTIME`을 테스트에도 지정한다. HTTP와 WebSocket 모두 이 루프백 API 포트를 사용한다. `ZKM_V5_TEST_EVIDENCE`에 새 폴더의 절대 경로를 지정하면 앞선 검수 결과를 보존할 수 있다. [v5.1 분리 검수](../tests/evidence/v51/integrity/REPORT.md)

## 클라이언트 계약

모든 HTTP 경로 앞에 `/api/v1`을 붙인다. GET `/auth/csrf`에서 얻은 `token`을 상태 변경 요청의 `X-CSRF-TOKEN`으로 보내고, 인증이 바뀐 직후 다시 받는다. 가입과 로그인은 HttpOnly 세션 쿠키를 설정한다. 방·집중·여행 명령에는 사용자 의도 단위 UUID `Idempotency-Key`를 보낸다. `/me/active-state`로 여행·초안·집중·방 참여를 복구한다.

방 직접 입장은 `/spaces` → `/rooms/{roomId}/join` → STOMP `/ws` 순서다. 연결 헤더에 로그인 쿠키와 `tabId`, `controllerVersion`을 사용한다. 구독은 `/user/queue/room-events`이며 이동은 `/app/rooms/move`, 채팅은 `/app/rooms/chat`으로 보낸다. 이동값 `dx,dz`는 최대 길이 1의 방향이고 10Hz 입력·10Hz 갱신·5Hz 묶음 방송을 사용한다. 착석에는 현재 InteractAnchor까지 실제 이동, 자산 버전, 빈 좌석, 최신 회원 제어가 필요하다. 채팅과 저장된 리뷰는 출력 시 텍스트로 렌더링한다.

탑승은 초안·좌석·티켓을 생성한 뒤 `/trip-drafts/{id}/board-and-start`로 확정한다. 집중과 티켓 사용·여행을 같은 DB 트랜잭션으로 처리한다. 검증된 날짜 범위에 한해 ICN 출발 노선을 활성화한다. 친구 AI는 `FEATURE_AI_SERVICE=false`와 `AiServicePort`까지만 제공한다.

## 실제 통합 검증

서버와 DB가 기동되고 4공간과 검증 노선이 게시된 환경을 사용한다. 아래 라이브 시험은 임의 QA 회원을 이 독립 DB에 생성한다. 노선의 유효기간이 지난 후에는 실노선 의존 항목에 새 자료가 필요하다.

```powershell
.\scripts\verify-live.ps1 -Capacity
.\scripts\verify-reimport.ps1 -EvidenceDir ..\tests\evidence\server
```

`verify-live.ps1`은 HTTP·STOMP부터 실제 60초 단절, 고정된 QA 원장으로 자정·서머타임·24시간 상한까지 검증한다. `-Capacity`는 에펠 방이 비어 있을 때 31개 QA 계정의 동시 경합을 실행한다. 관리자 포함 사례를 실행하려면 새 테스트 계정의 `email`·`password` JSON을 Git 밖의 개인 경로에 두고 `-AdminCredentialsFile`로 넘긴다. 서버에 지정된 `ZKM_V5_ADMIN_ID`와 일치해야 한다. 테스트 출력과 재수집 전후 키·해시는 `../tests/evidence/server`에서 확인한다. 일반 `package` 시 외부 서버를 호출하는 시험은 생략된다.

DB 연결의 포트·로컬 비밀값은 `ZKM_V5_*` 설정을 사용한다. 전역 `SPRING_DATASOURCE_URL`이나 `SPRING_DATASOURCE_USERNAME`을 설정해도 HTTP 서비스와 import CLI는 127.0.0.1의 `zkm_v5_studio`와 자체 계정 `zkm_v5_app`을 사용한다.

리뷰 운영자는 `PATCH /api/v1/admin/reviews/{id}`에 `visible`과 `reason`을 보내 개별 리뷰를 숨기거나 복구한다. 변경 이력은 `GET /api/v1/admin/reviews/{id}/moderation`에서 확인한다. 비공개 리뷰는 공간의 공개 목록·평균·개수에서 제외된다.

여행 계획은 `POST /api/v1/trip-drafts`에서 만들고 `PATCH /api/v1/trip-drafts/{id}`로 수정한다. 목표 `targetMinutes`는 1–1440분, 휴식 `plannedBreakMinutes`는 0–1440분이다. 초기 목표는 25분, 휴식은 0분이다. 선택적 `destinationSpaceId`는 도착 도시의 공개된 공간이어야 한다. 계획 수정에는 `draftVersion`과 `Idempotency-Key`가 필요하며 이미 발행된 티켓은 다시 발행해야 한다. 발행 응답의 `focusMode`와 `focusSessionId`로 탑승을 요청한다. 다른 탭에서 새 집중을 먼저 시작하면 HTTP 409와 `currentFocus`를 받는다. 선호 공간과 계획을 변경해도 시작된 여행의 소요시간은 그대로 보존된다.

## v5.2 운항 정보

서버 시작 시 기본 `../data/routes.json`과 같은 폴더의 `route-geography.json`을 읽는다. 검토한 노선의 유효 기간을 인천 현지 날짜로 적용한다. `GET /api/v1/routes`에는 시간표 출처, 운영사 공개 시각, 도착 공항과 도시의 서로 다른 좌표 및 IANA 시간대가 포함된다. 출발 후 `GET /api/v1/journeys/{id}`의 `routeSnapshot`으로 출발 당시 노선 버전과 예정 소요시간을 복원할 수 있다.

목적지 추천의 일치 범위는 Spring 환경변수 `STUDIO_MATCH_MINIMUM_MINUTES`와 `STUDIO_MATCH_PERCENT`로 조정한다. 기본값은 15분과 10%다. 원천 자료, 사용 조건과 읽기 전용 재생성 과정은 [운항 시간표 출처](../tests/evidence/v52/data/SOURCES.md)에 있다.

## v5.2 실시간 위치와 제어권

클라이언트는 각 소켓의 이동 명령에 증가하는 `seq`를 보낸다. 서버는 실제 좌표가 바뀌거나 제어권·좌석 상태가 바뀔 때 `movementVersion`을 증가시킨다. 다른 참여자의 화면은 서버가 보낸 이 값을 기준으로 위치 이벤트와 스냅샷을 병합한다. 좌석 확정은 별도 `SEAT_CHANGED`와 `seatVersion`으로 전달한다. 방 스냅샷의 좌석 목록과 방 버전은 같은 반복 읽기 트랜잭션에서 조회한다.

세션 종료와 재연결이 경합하는 경우 DB에 확정된 회원 제어권을 사용한다. 일시적으로 DB가 응답하지 않으면 해당 소켓의 종료 유예 갱신을 다시 시도한다. 새 연결이 이미 맺어졌으면 오래된 종료 통지는 그 연결의 임대를 변경하지 않는다. [100인 및 30인 측정](../tests/evidence/v52/load/REPORT.md)
