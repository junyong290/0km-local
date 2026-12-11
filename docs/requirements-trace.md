# 학교 필수 기능과 검수 경로

E01~E12의 사용자 기능을 Vue와 Spring/MySQL에 구현했다. 다음 표의 검증 범위와 [80건 검수대장](../tests/evidence/acceptance.md)을 함께 확인한다. E13은 실제 파트너 연동 전이다.

| ID | 이용 흐름 | 구현 위치 | 실행 증거 또는 남은 검수 |
|---|---|---|---|
| E01 | 로그인·로그아웃·세션 복구 | Auth·Pinia·Spring Security | 실패 로그인, 보호 API, 로그아웃 후 401, 재로그인. [HTTP 계약](../tests/evidence/server/community-contract.json) |
| E02 | 가입·중복 검증 | Auth·SecurityConfig·MySQL member | 같은 이메일 동시 요청 중 1건 성공, 중복 409. [시험](../tests/evidence/server/community-contract.json) |
| E03 | 게시글 작성·검색·수정·삭제 | Community.vue / Community.java | 게시글 31건의 페이지 분리 및 작성자 권한. [시험](../tests/evidence/server/community-contract.json) |
| E04 | 댓글 작성·조회·수정·삭제 | Community.vue / Community.java | 작성자 권한, 부모 글 삭제와 댓글 정리. [시험](../tests/evidence/server/community-contract.json) |
| E05 | 프로필·공개 설정 | Member.vue / Community.java | 재로그인 후 아바타 보존, 팔로워/비공개 공부 상태와 목록 권한을 확인했다. [공개 범위](../tests/evidence/server/profile-visibility.json) |
| E06 | 팔로우·해제·목록 | Member.vue / Community.java | 단방향·중복·해제·자기 팔로우 판정. [시험](../tests/evidence/server/community-contract.json) |
| E07 | 원천 수집·검수·발행·비공개 처리 | data/ · Admin.vue · ContentAdmin.java | 실제 6건. 관리자 검수와 재발행, 기존 리뷰·찜 보존. [DB 증거](../tests/evidence/server/) |
| E08 | 랜드마크·공간 탐색 | Explore.vue / Landmarks.vue / Catalog.java | 서울·부산·파리, 이름 검색·빈 결과·UUID 교집합. [API 결과](../tests/evidence/data/published-api.json) |
| E09 | 실존 위치·출처·가상 공간 상세 | Landmarks.vue / Space.vue / Catalog.java | 지정 세 건의 raw hash·DB UUID·상세·공간 연결. [브라우저](../tests/evidence/client/journey-browser.json) |
| E10 | 이용한 공간의 리뷰 | Space.vue / Community.java | 미이용 작성, 평점·길이 경계, 중복·작성자 권한, 비공개 처리·복원, 재수집 후 동일 리뷰 보존. [리뷰](../tests/evidence/server/review-favorites.json) · [재수집](../tests/evidence/server/second-collection/retention.json) |
| E11 | 공간·목적지 찜 | Vue 공간·항공 탐색 / Community.java | SPACE·DESTINATION 각각 중복 방지, 다른 계정 목록과 분리, 숨겨진 대상의 기존 찜 보존. [DB 검수](../tests/evidence/server/review-favorites.json) |
| E12 | 계획·할 일·집중 기록 | Journal.vue / Community.java / Focus.java | 날짜·체크리스트 순서·목표 변경·계획 삭제 뒤 집중원장 보존과 24시간 상한 확인. [계획](../tests/evidence/server/dated-plan.json) · [집중 경계](../tests/evidence/server/focus-boundaries.json) |
| E13 | 친구 AI | AiServicePort.java, FEATURE_AI_SERVICE=false | BLOCKED. 서비스 계약·테스트 엔드포인트·인증·사용자 제공 데이터 범위·평가 기준이 필요하다. |

제품 고유 기능은 FR-JOURNEY/SEAT/TICKET/MEDIA, FR-SPACE/BOOTH/REALTIME, FR-FOCUS, FR-QUALITY, FR-ISOLATION이다. [원문 FR→AT 대응표](0km-v5/ACCEPTANCE.md)와 실제 검수대장의 AT 번호가 일치한다.
