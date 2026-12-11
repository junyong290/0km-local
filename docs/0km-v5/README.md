# 0km v5 개발 인계 패키지

**랜드마크 전망 카페와 루브르 개인 칸에서 함께 공부하는 3D 커뮤니티. 기준일 2026.12.02.**

사용자가 확정한 새 방향을 반영한 통합 개정본이다. v4를 추가로 첨부할 필요 없이 이 패키지로 개발을 시작한다. 기존 프로젝트는 보존하고 독립된 새 프로젝트를 만든다. 실제 웹사이트·Figma·Blender 산출물·원천 import·부하 시험은 코덱스 구현 단계의 작업이며 이번 패키지에서 완료했다고 표시하지 않는다.

## 1. 바로 사용하는 방법

1. ZIP을 새 작업 공간에 풀고 코덱스가 전체 폴더를 읽을 수 있게 제공한다. 원본 보관 위치로 docs/0km-v5/를 사용할 수 있다.
2. **CODEX_START_v5.txt 전체 내용을 첫 요청으로 복사한다.** PDF만 전달하지 말고 상세 Markdown·예시 JSON·참고 assets도 함께 제공한다.
3. 코덱스는 환경 확인 후 M0부터 실제 개발을 시작한다. 한강 하나의 입장·이동·착석·공부를 먼저 완주하고 네 공간과 비행 기능으로 확장한다.
4. 필요한 입력은 실제 Kling 비행 파일, 원천 접근 키/공식 파일, Figma 작업 접근, Blender 실행 환경이다. 확보되지 않은 부분은 차단 상태를 표시하고 가능한 개발을 계속한다.
5. 실제 결과는 ACCEPTANCE.md의 80개 시나리오와 evidence에 기록한다. 친구 AI는 후속 필수로 남겨 실제 연동 후 완료한다.

이 ZIP은 문서와 내부 참고 자료 패키지다. 패키지 전체를 프론트 public/에 복사하거나 그대로 웹 배포하지 않는다. 특히 사용자 제공 UI 참고 MP4는 런타임 배포 대상이 아니다.

## 2. 들어 있는 파일

| 파일 | 읽는 목적 |
|---|---|
| PRD.md / 0km_PRD_v5.pdf / 0km_PRD_v5.docx | 제품 정의, v4 변경점, 공간 범위, 필수 13항목, 완료 조건 |
| FSD.md / 0km_FSD_v5.pdf / 0km_FSD_v5.docx | 화면·상태·데이터·HTTP/WS·시간·개인 칸 구현 계약 |
| CODEX_START_v5.txt | 그대로 붙여 넣는 전체 실행 프롬프트 |
| DEVELOPMENT_PLAN.md | M0~M6 작업 순서와 단계별 증거 |
| SPACE_CATALOG.md | 한강·광안리·에펠·루브르의 좌석·카메라·재질·오디오·공간별 검수 |
| DESIGN_3D_MEDIA.md | 실제 Figma·Blender 작업과 비행·티켓·공간 시각 기준 |
| REALTIME_ARCHITECTURE.md | 30명 정원·좌석 권위·재접속·트랜잭션·100명 시험 |
| DATA_INTEGRATION.md | 국내/해외 원천, 수집·검증·출처·갱신·도시 연결 |
| ACCEPTANCE.md | AT001~AT080, 초기 전부 NOT_RUN, 요구 추적표 |
| REVIEW_REFERENCE.md | 제공된 35초 영상에서 실제 관찰한 흐름과 추가 절취 설계 |
| space-catalog.example.json | 공간·도시·원천·자산 준비 상태를 연결할 예시 |
| media-manifest.example.json | 실제 Kling 파일을 받으면 채울 미디어 계약 |
| assets/required-features.png | 학교 필수 기능 원본 이미지 |
| assets/aircraft-master.png | 확정 항공기 외형 기준 이미지 |
| assets/ticket-tear-reference.mp4 | 내부 UI 참고 영상, 서비스 배경으로 배포 제외 |

PDF와 Word에는 각각 PRD·FSD 본문이 들어 있다. 제작·실시간·데이터·공간 카탈로그·80개 검수는 별도 Markdown 부록으로 포함했다. 개발 중 수정의 기준 원본은 Markdown이다. 이번 PDF/Word는 같은 v5 본문에서 생성했다.

## 3. 이전 문서와 달라진 핵심

- 실제 카페 30건 수집 목표를 폐기하고, 실제 랜드마크 6건 검증과 P0 공간 4곳 연결로 바꿨다.
- P0는 hangang-sunset, gwangalli-ocean, eiffel-atelier, louvre-secret-study다.
- 남산·롯데 원천 정보는 6건에 포함하지만 두 3D 공간 제작은 P2다.
- Landmark는 실제 정보, StudySpace는 창작 공간, Room은 실시간 참여다. 실제 매장 내부 재현을 목표로 하지 않는다.
- 일반 카페는 3인칭 이동 → 자리별 고정 1인칭 공부, 루브르는 공유 방 안의 30개 개인 칸이다.
- 먼저 한강에서 전체 흐름을 완주하고 공통 동작을 나머지 테마로 확장한다.
- 실제 비행기·72석·3D 티켓 절취·즉시 출발·차분한 영상·집중 원장은 유지한다.
- 초기 각 방 30명, 전체 100명 동시 접속은 실제 시험으로 검증할 목표다.
- Figma 편집 파일과 실행한 Blender 원본/GLB가 완료 조건이며 친구 AI는 후속 필수다.

## 4. 혼용하면 안 되는 식별자

외부 원천 키는 (provider, datasetId, sourceId), 내부 sourceRecordId는 SourceRecord.id를 가리킨다. City.slug=seoul/busan/paris는 사람이 읽는 코드이고 City.id와 다르다. Landmark.cityId와 StudySpace.cityId, Destination.arrivalCityId는 City.id를 참조한다.

공간 slug, sourceId, landmarkId, spaceId, roomId, seatId는 별도다. 공간 좌석은 seat_001~030, 항공 좌석은 01A~12F다. 조회는 /api/v1/landmarks와 /api/v1/spaces, 실시간 명령은 /api/v1/rooms를 기준으로 한다. 실제 노선과 도시를 임의의 이름 일치로 연결하지 않는다.

## 5. 준비 상태와 증거 원칙

| 항목 | 현재 상태 |
|---|---|
| 최신 제품 방향·학교 이미지·기존 문서 | 검토 후 v5 반영 |
| 비행기 기준·35초 참고 영상 | 파일 포함 |
| Kling 이륙·순항·착륙 | 제작 완료라는 사용자 설명, 실제 파일은 미제공 |
| 원천 6건 | 후보와 공식 절차 정의, 실제 raw import·DB 발행 미실시 |
| Figma·Blender·웹 구현 | 이번 명세를 기준으로 앞으로 실행 |
| 공간 4곳·30명/100명 성능 | 검증 목표, 구현·시험 미실행 |
| 친구 AI | 후속 계약·통합 필요, E13 미충족 |

DONE은 실행과 증거가 있을 때, NOT_RUN은 미실행, BLOCKED는 필요한 접근·입력으로 실행이 막혔을 때, FAILED는 실행한 검수에 실패했을 때 사용한다. 예시 JSON의 null과 NOT_BUILT를 가짜 URL·좌표·인원·완료 상태로 바꾸지 않는다.
