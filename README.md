# 0km(로컬) · 박준용 개인 독립 개발

[비공개 백업 범위와 복원 방법](docs/private-versioning.md)을 먼저 확인하세요. 원본 영상과 차임은 별도로 보관합니다.

# 0km Study Atlas

**독립 개발판 7.5** · [시작·고정 초대·복구](docs/presentation-75.md) · [검수 결과와 제한](docs/verification-7.5.md) · [PRD](docs/PRD-7.5.md) · [FSD](docs/FSD-7.5.md)

[이전 브랜드·홈 재생 정책과 객실 7.3 검증 방법](docs/atlas-73.md)

[스터디 비행 만들기와 내 탑승권](http://127.0.0.1:18388/#/study-flights) · [마이페이지](http://127.0.0.1:18388/#/mypage) · [카카오 및 외부 초대 설정](docs/study-flights.md) · [기내 이동과 검수](docs/shared-experience.md)

실제 랜드마크에서 영감을 받은 네 개의 창작 3D 공간에서 함께 공부하는 로컬 웹 서비스. **[브라우저에서 0km 열기](http://127.0.0.1:18388/)**

홈에서는 8초짜리 비행 소개 영상과 두 개의 시작 버튼을 제공한다. [여행 시작하기](http://127.0.0.1:18388/#/flight)에서 목적지와 좌석을 고르거나 [공간 아틀라스](http://127.0.0.1:18388/#/explore)에서 로그인 없이 네 공간을 살펴볼 수 있다. [v5.1 전후 화면·실측 보고서](docs/ux-v5.1-results.md)에서 실행 증거를 확인할 수 있다. 한강 노을 카페에서 **공간 둘러보기 → 회원가입 또는 로그인 → 입장하기**를 선택한다. 바닥에서 WASD·방향키로 이동하고 자리 근처에서 E를 누른다. 좌석 목록을 선택하면 접근 경로를 따라간다. 착석 후 **집중 시작**을 누른다. 일어나거나 퇴장해도 집중 원장은 이어진다. 공간 미리보기는 회원 입장과 별개의 모드다.

## v5.2 실행 검증

[수정 전후 화면과 조작 녹화](tests/evidence/v52/index.html)에서 전체 기체부터 좌석·탑승권·비행으로 이어지는 화면과 루브르의 27+3칸을 확인할 수 있다. 검수 시점에는 인천 출발 20개 공항의 대표 예정 소요시간으로 희망 공부 시간을 비교한다. 공식 시간표의 유효 기간이 지나면 신규 추천에서 제외한다.

- [실행 결과와 검수 조건](docs/ux-v5.2-results.md)
- [기존 Figma 마스터 수정 내역](docs/ux-v5.2-figma.md) · [Figma 랜딩부터 공부방까지 재생](https://www.figma.com/proto/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=43-56&page-id=4%3A3&starting-point-node-id=43%3A56&scaling=scale-down)
- [노선 원천과 시간 계산](tests/evidence/v52/data/SOURCES.md)
- [Figma 탑승·추천·믹서](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=31-2) · [Figma 공동 공부방](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=32-2)
- [Blender 원본과 GLB 검증](tests/evidence/v52/blender/README.md)

## 독립 개발

[독립 실행 검증 화면 7장](docs/independent-check/index.html)에서 홈, 공간, 추천 노선, 기체와 03A 좌석, 모바일 로그인을 확인할 수 있다.

기준 브랜치는 `codex/independent-studio`다. 이 폴더 안에서만 개발한다. 통합본과 DB, 세션, 포트를 공유하지 않는다. 원격 배포나 재통합은 별도 요청이 있을 때 진행한다. [복원 내역과 모듈 경계](docs/independent.md)를 참고한다.

## 실행

이 PC에서는 바탕화면의 **0km 실행** 또는 프로젝트의 **Start-0km.cmd**를 더블클릭한다. 재부팅 후에도 같은 방법을 쓴다. Windows에 설치된 Node.js로 기존 개인 DB와 API, 웹을 순서대로 확인하고 필요한 서버만 시작한 뒤 Chrome을 연다. Codex를 열 필요는 없다. 개인 DB 파일이나 식별 정보가 없으면 새 DB를 만들지 않고 중단한다.

실행 기록은 `server/.runtime/studio/startup.log`에 쌓인다. 실패한 단계의 `mysql.log`, `api.log`, `web.log` 및 같은 이름의 `.err`도 확인한다. 다른 프로세스가 포트를 차지하면 임의로 종료하지 않는다. Chrome을 열지 않고 점검하려면 프로젝트 폴더에서 `.\Start-0km.cmd --no-browser`를 실행한다. 로컬 주소는 이 PC에서만 접속된다.

새 개발 환경은 별도 개발용 실행기와 PowerShell 7, Java 21, Node.js 22.12 이상, MySQL Community Server 8.4를 준비한다. MySQL 설치 폴더를 `ZKM_V5_MYSQL_HOME`에 지정한다. Maven이 없으면 포함된 Wrapper가 실행된다. 처음 설치할 때는 npm과 Maven 저장소에 연결해야 한다.

```powershell
.\Start-Studio.ps1 -Build
.\Start-Studio.ps1 -Check -NoBrowser
.\Stop-Studio.ps1 -Check
.\Stop-Studio.ps1
```

첫 명령은 설치·빌드 후 앱을 연다. 이후에는 인수 없이 실행한다. 서버 코드를 수정하면 종료한 뒤 다시 빌드한다. 클라이언트 코드는 실행 중 자동 반영된다. 검증 명령은 별도 DB에서 실제 API 테스트를 실행한다. 브라우저 검증은 두 서버를 종료하기 전에 Chrome을 설치하고 `tests/client`에서 `npm ci`, `node independent.cjs`, `node independent-cabin.cjs` 순으로 실행한다. 첫 검사는 검증 DB에 가입하고 두 번째 검사는 개발 서버에서 비회원으로 기체를 둘러본다.

| 용도 | 웹 | API | MySQL | 로컬 데이터 |
| --- | --- | --- | --- | --- |
| 독립 개발 | 18388 | 18387 | 13387 | server/.runtime/studio |
| 자동 검증 | 18390 | 18389 | 13388 | server/.runtime/check |

계정은 이메일과 비밀번호로 가입한다. 처음 표시되는 개인 복구 코드를 안전한 곳에 보관한다. 아이디 찾기와 비밀번호 재설정에 사용한다. 내 기록의 프로필에서 다시 발급하면 이전 코드는 만료된다. 메일 발송은 사용하지 않는다.

로컬 실행에서는 제공 영상을 재생한다. 공개 빌드는 권리 확인이 끝난 미디어만 포함한다. 아래 과거 검수 문서의 포트와 실행 경로는 당시 환경 기준이다.

## 격리와 버전

| 항목 | 이 프로젝트의 설정 |
|---|---|
| Git | 독립 저장소의 `codex/independent-studio` 브랜치 (기준 `cc47e56`) |
| UI / API / DB | 독립 실행기 기준 `127.0.0.1:18388 / 18387 / 13387` |
| DB / 사용자 / 쿠키 | `zkm_v5_studio / zkm_v5_app / STUDIO_PRIVATE_SID` |
| 브라우저 앱 | Node 22.23.5, Vue 3.5.46, TypeScript 5.9.3, Pinia 3.0.4, Three.js 0.179.1, Vite 7.3.8 |
| 서버 | Microsoft OpenJDK 21.0.13.1+2 LTS, Spring Boot 3.5.16, Maven 3.9.16 (wrapper 3.3.4), MySQL 8.4.13 InnoDB |
| 디자인·3D | Figma Design, Blender 5.2.3 LTS, glTF 2.0 GLB |
| 환경변수 | [예시와 변수 이름](.env.example). `ZKM_V5_DB_PASSWORD`는 DB 초기화 스크립트가 생성한다. |

Spring 3.5.16의 Java 지원 범위를 확인하고 Java 21로 빌드했다. Vite 7 환경은 Node 22 계열에서 검증했다. [Spring 시스템 요구사항](https://docs.spring.io/spring-boot/3.5/system-requirements.html) · [Vite 7 가이드](https://v7.vite.dev/guide/)

## 원본, 구현과 증거

M0에서 독립 환경을 만들고 M1 한강 입장·착석·집중, M2 두 회원의 부스 경합·채팅·복구, M3 실제 티켓과 여행, M4 네 공간과 학교 기능 E01~E12까지 실행했다. 기능별 미검증 경계는 검수대장에 표시했다. M5의 단일 서버 부하 검사는 100명을 배치해 30분간 끝까지 측정했고, 연결 두 건과 방 이벤트 지연이 목표를 벗어났다. M6은 실제 친구 AI 연동 대기다. [부하 측정 조건과 결과](tests/evidence/load/REPORT.md) · [도착 라운지 경계 시험](tests/evidence/client/arrival-boundary.json)

| 목적 | 위치 |
|---|---|
| Figma 디자인과 프로토타입 | [v5.1 편집 보드](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=20-2) · [기존 프레임·CSS 대응과 비교](tests/evidence/figma/comparison.md) |
| Blender 원본·웹 모델 | [편집용 .blend](assets/blender/) · [공간 GLB·항공기·아바타·좌석 manifest](client/public/models/) · [실행·검수 로그](tests/evidence/blender/) |
| 비행 미디어 | [파일 검토·권리 상태 및 재생 역할](client/public/media/manifest.json) |
| 국내외 원천 | [수집·검수·재실행 설명](data/README.md) · [검수된 6건](data/catalog.json) · [항공사 노선 근거](data/routes.json) |
| 검증 | [80개 검수 결과](tests/evidence/acceptance.md) · [필수 13개 항목](docs/requirements-trace.md) · [네 공간 PC 30인 FPS](tests/evidence/client/fps-summary.md) · [단일 서버 100인 부하](tests/evidence/load/REPORT.md) · [최종 API 시험](tests/evidence/server/final-api.json) · [깨끗한 빌드 재현](tests/evidence/server/wrapper-build.json) |
| 인계 | [결정 기록](docs/decision-log.md) · [남은 입력과 검수](docs/blockers.md) · [사용자가 제공한 개발 기준](docs/0km-v5/README.md) |

AI는 `FEATURE_AI_SERVICE=false`로 실행한다. 친구 서비스의 계약·테스트 접근·평가 기준을 받으면 [AiServicePort](server/src/main/java/kr/zerokm/studio/AiServicePort.java)에 연결한다. 실제 연동 게이트 E13은 열려 있다.

## 개인 퇴장과 아바타 스튜디오

[조작·기록·Blender 자산](docs/personal-exit.md) · [공개 초대 설정과 검증](docs/public-invites.md)

상단 내 기록 오른쪽에서 아바타 스튜디오를 연다. 실제 비행의 개인 퇴장은 기내 앞쪽 EXIT 또는 HUD의 비행 나가기에서 진행한다. 백엔드 변경 후에는 최신 JAR로 API를 다시 시작한다.
