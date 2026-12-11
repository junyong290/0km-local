# 0km 독립 객실 개발

개발 기준은 `codex/independent-studio`다. 통합 저장소로 연결하거나 푸시하지 않는다. 시작 전 상태는 `backup/before-premium-6643167`에 남겼다.

## 실행

Windows PowerShell에서 이 저장소의 루트로 이동한다. 기존 설치 환경에서는 `./Start-Studio.ps1 -NoBrowser`로 실행한 뒤 같은 PC의 Chrome에서 [독립 스튜디오](http://127.0.0.1:18388/#/)를 연다. 서버를 정지하면 이 로컬 주소도 닫힌다. Java 또는 모델 검증 코드가 바뀌면 `./Stop-Studio.ps1`로 정상 종료한 뒤 `./Start-Studio.ps1 -Build -NoBrowser`로 다시 시작한다. 설치 전제는 저장소 README에 있다.

## 배치와 기록

- 기존 여행과 이미 좌석을 지정한 초안은 저장된 `trip_draft.layout_version`을 따른다. 이전 JSON, GLB, Blender 파일을 유지했다. 새 선택은 6.0.0을 전송한다. 여행 조회에도 같은 버전을 반환한다. 별도 DB 이전은 없다.
- 예약 코드는 기존 72개를 유지한다. 앞 세 줄은 1+1 스위트, 다음 세 줄은 2+2 비즈니스, 뒤 아홉 줄은 3+3 이코노미다. 예약 번호의 숫자와 물리적인 줄 번호가 다를 수 있다. 위치와 등급은 `physicalRows`, `physicalRow`, `cabinClass`로 판정한다. 18석 시제품은 별도로 유지한다.
- Blender 백그라운드에서 `assets/tools/premium.py`를 실행하면 기존 객실을 읽고 별도 이름으로 저장한다. 원본은 `assets/blender/aircraft-cabin-premium.blend`, 배포물은 `client/public/models/aircraft-cabin-premium.glb`와 같은 이름의 JSON이다. 내보내기 뒤 `node tests/client/cabin-integrity.cjs`로 해시와 좌석 대응을 검증한다.
- [Figma HUD](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=58-71)와 [좌석 토글 마스터](https://www.figma.com/design/34xS59Hyb5ofQmc8M6DWFC/0km?node-id=63-13)는 원래 파일의 Components에 있다. 변수와 전환 시간은 웹에 수동 반영한다. 기존 Product 플로의 이전 화면 이미지가 자동으로 갱신되지는 않는다.

## 웹 동작

기체 단면에서 좌석을 직접 누르거나 확대하고, 키보드와 터치에서는 좌석표도 사용할 수 있다. 내 좌석 메뉴에서 창밖과 책상 방향을 바꾸고 테이블, 가리개, 독서등, 개인 화면을 조작한다. 회전은 좌석 눈높이에 고정된다. 비행 중 시점을 전환해도 같은 플레이어 안에서는 개인 설정을 유지한다.

항로는 공항 좌표를 잇는 예상 대권 경로다. 남은 거리는 구면 거리와 서버 진행률을 사용한다. 현지 시각은 도착 공항의 시간대가 있을 때 표시한다. 속도와 고도는 영상 장면 또는 기내 경과 시간에 맞춘 연출값이다. 창밖은 절차적으로 만든 가상 공항과 구름이다. 실제 지형이나 실시간 항적과 일치하지 않는다. 환경음은 사용자가 선택한 채널만 재생한다.

## 격리 검증

- `./Start-Studio.ps1 -Check -NoBrowser`는 별도 MySQL과 검증용 API, 웹을 시작하고 서버 테스트를 실행한다. 종료도 `./Stop-Studio.ps1 -Check`로 분리한다.
- `node tests/client/premium.cjs preview`, `mobile`, `flight`, `phases`는 각각 미리보기, 터치 크기 모사, 가입부터 실제 절취까지 녹화, 영상 반복 및 착륙 시각 모의를 수행한다. 뒤 두 모드는 검증 DB에만 계정을 만든다. 증거는 `server/.runtime/check/evidence/premium`에 저장된다. 착륙 모의는 해당 탭의 조회 응답만 바꾼다.
- 부하 시험은 검증 서버를 켜고 PowerShell에서 `$env:STUDIO_CHECK='1'`, `$env:ZKM_LOAD_RELEASE='v52'`, `$env:ZKM_LOAD_SECONDS='1800'`을 설정한 뒤 `node tests/load/room-load.mjs`로 실행한다. Python 실행 파일은 필요 시 `ZKM_LOAD_PYTHON`으로 지정한다. 이 모드는 18389와 13388을 사용한다. 결과의 종료 사유와 유지 시간을 함께 확인한다.
- Chrome 측정은 실제 인스턴스 드로 호출이 있었던 애니메이션 프레임만 센다. 기본 검증은 SwiftShader를 사용한다. PowerShell에서 `$env:STUDIO_NATIVE_GPU='1'`을 지정하면 Chrome이 그래픽 장치를 선택하며 별도 native 폴더에 기록한다. 휴대전화 크기 모사는 실기기 성능을 보장하지 않는다.
- `node tests/client/window-phases.cjs`는 18388의 실행 중인 앱에서 실제 모델과 렌더러를 사용하고 장면 시각만 입력한다. 여행이나 공부 기록을 만들지 않는다. 지면 높이는 렌더링 간격과 별도로 경과 시간을 반영하며 접지 후에는 공항 기준 0으로 맞춘다.

## 이번 검증에서 확인한 범위

- Chrome 기본 장치인 Intel Iris Xe에서 좌석 회전 36.60 FPS, 모바일 크기 회전 45.71 FPS, 녹화 중 기내 19.31 FPS였다. 데스크톱 목표에는 못 미친다.
- Chrome 재생 구간이 순항 영상의 0–63.873967초를 덮었고 끝난 뒤 0.265초에서 재생 중이었다. 1배속 설정이었으며 부하로 관측 시간이 길어졌다. 이는 무손실 프레임 재생이나 모든 음원의 청감 검증을 의미하지 않는다.
- 별도 서버 시험 24건 중 23건이 통과했다. 검증용 관리자 설정이 필요한 콘텐츠 공개 범위 시험은 건너뛰었다. 31명 경쟁 시 한 방의 30명 제한은 통과했다.
- 100명 부하 시험은 두 번 모두 호스트 메모리 보호 조건에서 중단됐다. 두 번째는 122.476초 유지했고 초과 입장을 거부했다. 이동 전달 p95는 429ms, 채팅 전달 p95는 492ms였다. 30분 지속과 지연 목표는 미달이다.
