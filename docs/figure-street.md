# 0km Avatar Studio · Street Collection

카이(`croc`)와 레오(`leopard`)는 Atlas 골격의 18개 동작을 사용한다. 기존 9종은 이전 모델과 ID를 그대로 쓴다. 두 캐릭터는 트랙 재킷과 워시드 후디, 와이드 카고와 데님, 코트 스니커즈를 서로 교환할 수 있다. 선택한 상의에 따라 `racerArm` 또는 `washedArm`을 함께 표시한다. 호환 여부의 기준은 웹과 API가 함께 읽는 `client/public/models/wardrobe.json`이다.

## 원본과 웹 모델

- `assets/atelier/figures/{croc,leopard}.blend.gz`의 gzip을 해제하고 Blender 5.2의 File → Append → Collection → Silhouette 항목을 불러온다. 메시, 재질, 텍스처, 리그가 포함된다. 동작은 같은 파일의 Action에서 가져온다.
- 로컬 작업용 `assets/blender/street`에는 카메라와 참조 이미지까지 들어 있다. 사용자 시트와 검수 영상은 로컬에만 보관한다.
- `client/public/models/atelier`의 GLB는 교체 의상을 모두 가지므로 웹과 같은 모습은 `dresser.apply(signature(id))`로 확인한다. 뷰어가 모든 의상을 동시에 켜면 기본 착장과 다르다.
- 골격의 좌우 어깨 경계는 몸판과 소매가 정점과 가중치를 공유한다. `Flick`은 걸음 주기와 착석 상태에 따라 회전한다. 원본 3면도의 측면과 후면 꼬리 각도가 달라 실제 모델은 두 방향을 절충했다.

## 로컬에서 다시 제작하기

저장소 루트에서 실행한다. 로컬 작업용 Atlas 원본과 참조 시트가 있는 제작 환경을 기준으로 한다. 기존 9종의 GLB는 재생성할 필요가 없다.

```powershell
blender -b --factory-startup -P assets/tools/street_refs.py -- $crocSheet $leopardSheet
blender -b --factory-startup -P assets/tools/figure.py -- croc
blender -b --factory-startup -P assets/tools/figure.py -- leopard
blender -b --factory-startup -P assets/tools/street_review.py -- croc leopard proof
# 1차 렌더를 비교하고 패턴과 형태를 조정한 뒤 figure.py를 다시 실행한다.
blender -b --factory-startup -P assets/tools/street_review.py -- croc leopard
node assets/tools/street-pack.cjs
node --test tests/client/figure-rig.test.mjs
```

`street-pack.cjs`는 법선에 직교하도록 접선을 보정한 다음 웹 모델과 소켓 해시를 갱신한다. 리그 및 애니메이션 변경 시 편집용 라이브러리의 참조 경로와 비밀값을 검사한 후 검증한 파일의 해시만 개인 배포 목록에 추가한다.

## Chrome 검수

격리 서버 18390에서 실행한다. 스튜디오와 공간 검사는 격리 DB에 임시 사용자를 생성한다. 메모리 여유가 적으면 각 단계를 따로 실행한다.

```powershell
./Start-Studio.ps1 -Check -ServeOnly -NoBrowser
$env:ATELIER_PROOF = 'work/street'
node tests/client/figure-views.cjs croc leopard
node tests/client/atelier-fit.cjs croc leopard
node assets/tools/atelier-index.cjs
node tests/client/atlas-render.cjs collection
node tests/client/street-studio.cjs $ffmpeg
node tests/client/street-room.cjs cafe
node tests/client/street-room.cjs flight
node tests/client/street-boards.cjs
./Stop-Studio.ps1 -Check
```

`figure-views`는 9개 동작의 5개 시점마다 두 어깨의 공통 정점 간 거리를 비교한다. `atelier-fit`은 460 × 460 단일 모델의 90프레임과 각 허용 아이템의 5개 자세를 확인한다. 공간 검사는 카페의 다른 계정 착장과 착석, 공동 비행방의 좌석 및 동승자 로딩을 다룬다. 실제 휴대폰이나 전체 비행 시간의 성능은 이 검사로 판단하지 않는다.
