# Avatar Studio 2.1 · 캐릭터 모델 검수

2026년 12월 13일. 기존 계정·카탈로그·소유권 형식은 2.0으로 유지하고 모델만 2.1.0으로 갱신했다. 기존 kind와 장착 ID를 그대로 읽는다. 별도 DB 마이그레이션은 없다. 개인 서버의 저장값을 바꾸는 테스트는 하지 않는다.

## 비율과 제작

- `assets/tools/figure-sheet.json`은 원본 1774 × 887 시트를 보고 직접 추정한 기준점이다. 픽셀은 좌측 상단 원점이고 첫 열의 키는 3D 공간에 적용한 미터 단위다. 눈·귀·손목·턱·옷단·밑창을 기준으로 체형을 잡았다. 머리카락이나 털에 가려진 부분과 꼬리의 깊이는 세 시점을 종합해 해석했다. 원본 시트가 엄밀한 정투영은 아니다.
- `assets/tools/figure.py`는 기존 Atlas 리그의 관절 원점을 다시 잡고 각 캐릭터에 맞는 곡면, 소매, 옷과 표정 메시, 양다리 역운동학, 18개 동작을 만든다. 콩이는 두 개의 허벅지 대신 골반에 이어진 둥근 배와 발목을 쓴다. 팔과 소매는 팔꿈치 양쪽으로 가중치를 나눴다. 얼굴의 털 경계와 무늬는 정점색과 별도 곡면으로 표현했다. 시트 이미지를 3D 표면에 붙이지 않는다.
- GLB의 Study_rig에 키, 종, 보폭과 착석 기준을 담았다. 스튜디오에서는 전체 메시와 접촉 그림자, 의상의 미세한 직물 결을 사용한다. 카페에서는 거리의 제곱이 72를 넘을 때 단순화하고 49 안으로 돌아오면 원본을 쓴다. 동일 부품의 결합 버퍼는 참조 수로 관리한다. 캐릭터마다 별도 클립을 재생한다. 수동 이동은 키와 보폭에 맞춰 시점과 속도를 조정하고, 체형에 따라 가구 방향의 속도를 먼저 줄인다. 기존 서버의 최종 충돌 반경과 좌석 경로는 공통이다.
- 기내는 귀까지 포함한 폭에 맞춰 균일하게 축소하고 보폭과 쿠션 높이를 해당 리그에 맞춘다. 카메라와 예약 좌표는 변경하지 않는다.

## 다시 만들기

로컬 편집 백업에 있는 `assets/blender/atelier-20.blend`와 Blender 5.2가 필요하다. 시트는 개인 PC의 `work/figure/refs/<kind>.png`에만 둔다. 명령은 프로젝트 루트 기준이다. 첫 명령은 캐릭터별로 실행한다. 2.0에서 비교할 때는 모델 폴더를 먼저 work/figure/old에 복사하고 교체 전 버전에서 BASELINE=1로 figure-views 검사를 실행한다.

```sh
blender -b -t 2 --factory-startup --python-exit-code 1 -P assets/tools/figure.py -- hamster
blender -b -t 2 --factory-startup --python-exit-code 1 -P assets/tools/figure_review.py -- hamster
blender -b -t 2 --factory-startup --python-exit-code 1 -P assets/tools/figure_verify.py
```

첫 번째 명령은 work/figure/build에 모델·작업 파일·장착 좌표를 만든다. 두 번째 명령은 로컬의 assets/blender/figures-21에 시트, 카메라와 조명을 포함해 저장한다. Outliner에서 Sheet front, Sheet side, Sheet back 중 해당되는 하나를 보이게 하고 같은 이름의 카메라로 비교한다. 마지막 명령은 아홉 종류를 모두 준비한 뒤 실행한다. 시트를 넣기 전에 추출한 work/figure/library의 컬렉션은 개인 저장소용이다. [별도 복원 방법](private-versioning.md)을 참고한다.

검수한 GLB를 client/public/models/atelier로 복사하고 캐릭터별 JSON을 kind로 묶어 sockets.json에 넣는다. 기존 18390 검증 서버와 Chrome이 필요하다. 서버가 분리된 상태에서만 계정 기반 테스트를 실행한다.

```sh
node --experimental-strip-types --test tests/client/figure-rig.test.mjs tests/client/cabin-walk.test.mjs
node tests/client/figure-views.cjs
node tests/client/figure-boards.cjs
node tests/client/atelier-fit.cjs
node assets/tools/atelier-index.cjs
node tests/client/atelier-studio.cjs <ffmpeg>
node tests/client/atelier-perf.cjs
```

ATELIER=1로 crew-rooms.cjs, AISLE_TEST=1로 shared-cabin.cjs work/figure/flight <ffmpeg>를 실행한다. 이전 work/avatars/perf.json과 시트, 전후 캡처가 있을 때 `node tests/client/figure-review.cjs`로 로컬 전용 보고서를 만든다.

## Chrome 158 측정

| 화면에 그린 캐릭터 | 2.0 FPS | 2.1 FPS | 2.1 프레임 시간 p95 | 그리기 횟수 |
|---|---:|---:|---:|---:|
| 1 | 60.0 | 60.0 | 17.7 ms | 17 |
| 10 | 31.1 | 42.5 | 34.7 ms | 142 |
| 30 | 10.4 | 17.7 | 72.8 ms | 426 |

기존 2.0 측정 기록과 같은 1366 × 768 군중 장면이다. 5종의 캐릭터가 안경·가방을 착용하고 걷는 화면에서 워밍업 후 60개 프레임 간격을 비교했다. 전체 방의 FPS나 30명 네트워크 부하 시험 결과로 해석할 수 없다. 30명에서 삼각형이 약 107만에서 109만으로, 측정된 JS 힙이 약 79 MB에서 102 MB로 늘었다. 단일 표본만으로 장기 메모리 누수 여부는 판단할 수 없다.

아홉 GLB의 총량은 32.90 MB에서 58.61 MB로 늘었다. 한 파일은 6.04~7.08 MB다. 로컬 단품 검사에서는 파일 요청부터 파싱까지 137~446 ms가 걸렸다. 실제 휴대폰 회선에서의 다운로드 시간과 다르다. 카메라 가까이에서 쓰는 모델을 단순화하지 않았다.

- 기본 ID 9개 저장 및 재조회, 마지막 착장 새로고침, 320~1366px 너비와 두 테마를 검사했다. 비글 기본 신발의 색상 코드가 허용 목록을 벗어나던 오류를 복구했다.
- 의상·액세서리 46종 중 캐릭터에 허용된 단품 389건 × 5동작을 렌더링했다. 표시 여부와 유한한 변환을 검사했다. 모든 복합 착장의 각 프레임에서 미세한 겹침까지 측정한 것은 아니다.
- 모바일 크기 Chrome 터치 에뮬레이션에서 콩이와 비글의 카페 이동, 착석, 복귀와 루브르 출입을 검사했다. 별도 두 계정에서 공동 비행 출발, 백호와 비글의 착장 수신, 통로 교대 진입과 귀환을 확인했다.
- 차이가 남는 곳은 콩이 후드 앞섶과 손가락, 양털 크기, 게코 꼬리 띠, 고글과 모자의 곡선이다. 지퍼와 봉제선은 확대와 성능을 고려해 일부만 모델링했다.
