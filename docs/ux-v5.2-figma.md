# 기존 Figma 마스터와 탑승 프로토타입

[편집 원본](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC) · [랜딩부터 공부방까지 재생](https://www.figma.com/proto/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=43-56&page-id=4%3A3&starting-point-node-id=43%3A56&scaling=scale-down) · [탑승부터 재생](https://www.figma.com/proto/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=37-68&page-id=4%3A3&starting-point-node-id=37%3A68&scaling=scale-down) · [실제 웹 조작 녹화](../tests/evidence/v52/flight/boarding-final.mp4)

## 원본 마스터

기존 Components 페이지의 [Action 마스터](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=5-2)와 원래 Ready·Unavailable 두 variant를 Figma 편집기에서 수정했다. 기존 Journey 화면의 ‘노선 확인’ 인스턴스에도 버튼 높이 46px가 반영됐다.

| 속성 | 수정 전 | 수정 후 |
|---|---|---|
| 가로·세로 패딩 | 22px · 12px | 20px · 14px |
| 높이 · 모서리 반경 | 42px · 9px | 46px · 8px |
| Ready 배경 · 글자색 | #FAF5E8 · #252B22 | #F9EED3 · #2C261C |
| Unavailable 불투명도 | 100% | 58% |

Ready 배경과 텍스트의 Fill을 각각 `color/action`, `color/action-ink`에 바인딩했다. 양쪽 variant의 모서리 반경에는 같은 `radius/action-control`을 연결했다. Figma 속성 패널에서 세 변수의 이름과 적용 값을 확인했다.

기존 `0km · Interface` 변수 컬렉션은 14개에서 20개가 됐다. 기존 `type/display`는 42에서 64px로 수정했다. 768·390px 제목 변수는 각각 42.4·42.9px, 탑승 피드백 변수는 160ms다. 공통 글래스와 8·16·24px 간격은 실제 웹과 대조했다. 웹은 로컬 Pretendard Variable을 사용한다. Figma 편집기의 글꼴 검색에는 Pretendard가 없어 원본 버튼의 한국어 레이블에는 Noto Sans KR을 유지했다.

## 기존 프로토타입 진입점과 실제 재생

원래 [Journey / 1440의 ‘노선 확인’ 버튼](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=8-224) 목적지였던 Cabin / 1440을 v5.2 목적지 화면으로 변경했다. 아래 일곱 프레임은 기존 Product 페이지에 있다. 화면 이미지는 웹의 05A 탑승 녹화와 함께 캡처했다. Figma는 프레임 전환과 드래그로 재생한다. 개별 좌석의 3D 교차 판정, 카메라 이동, 종이 변형과 서버 출발 처리는 실제 웹 녹화에서 볼 수 있다.

| 프레임 | 다음 장면으로 가는 입력 | 전환 |
|---|---|---|
| [01 목적지](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-68) | 클릭 | Dissolve · 180ms |
| [02 전체 기체](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-62) | 클릭 | Dissolve · 260ms |
| [03 상부 단면](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-66) | 클릭 | Dissolve · 320ms |
| [04 좌석 눈높이](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-64) | 클릭 | Dissolve · 160ms |
| [05 탑승권](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-70) | 아래로 드래그 | Smart animate · 160ms |
| [06 절취](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-72) | 800ms 후 자동 | Dissolve · 180ms |
| [07 비행](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=37-74) | 격납고 대기와 전체 항로 지도 표시 | 도착 화면 |

Figma Present에서 기존 ‘노선 확인’ 버튼을 누르고 LAX, 기체 단면, 좌석, 05A 확정을 차례대로 조작했다. 탑승권 절취선을 아래로 끌자 절취 프레임과 비행 프레임 URL이 순서대로 열렸다. 마지막 화면의 지도와 0km/h 계기를 확인했다.

### 랜딩부터 두 공부방까지

두 번째 진입점인 [랜딩](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=43-56)에서는 같은 탑승 프레임을 공유한다. 출발 뒤에는 [순항과 전체 항로](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=43-58) → [환경음 믹서](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=43-60) → [한강 카페](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=43-62) → [루브르 공부방](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=43-64) 순서로 확인할 수 있다. Present에서 랜딩의 여행 시작 버튼부터 루브르 입구까지 12개 프레임 URL을 순서대로 확인했다. Figma의 공간 간 클릭은 장면을 비교하는 동작이다. 실제 웹에서 비행을 종료하고 공부방에 입장한 기록과 개인 믹서의 음량 측정은 [비행·공부방 검수](../tests/evidence/v52/controls/flight-room-audio.json)에 있다.

## 같은 파일에 추가한 비교 보드

- [탑승·추천·믹서 보드](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=31-2)에는 반응형 화면과 편집 가능한 레이아웃·텍스트, 실제 웹 3D 장면 참조가 있다.
- [공동 공부방과 자세 보드](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC?node-id=32-2)에는 네 공간과 착석 종류를 비교할 수 있는 장면이 있다. [브라우저의 최종 세 자세](../tests/evidence/v52/rooms/toilet-final/three-poses-final.jpg)

전체 노드 ID, 원본 속성의 수정 전후 값, 클릭과 드래그의 연결 대상은 [Figma 검증 기록](../tests/evidence/v52/figma.json)에 수록했다.
