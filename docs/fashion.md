# Avatar Studio · Fashion

캐릭터와 기존 착장은 `atelier` GLB에 그대로 있다. 새 옷은 `client/public/models/fashion`에 따로 저장한다. 캐릭터가 공통으로 쓰는 옷은 하나의 패턴만 전송한다.

## 착용 규칙

- 스튜디오 → 프리셋 → 컬렉션에서 한 벌을 입는다. 원하는 옷은 꾸미기에서 바꾸고 원단색으로 복원할 수 있다. 내 코디 세 벌은 기존 계정의 프리셋이다. 미리보기만으로 저장되지 않는다.
- 상의, 하의, 신발의 서버 키는 `top, bottom, foot`이다. `original`은 그 아이템의 원단색을 뜻한다. 기존 팔레트와 저장 포맷을 유지한다. 새 옷은 무료이고 구매 이력을 만들지 않는다.
- 올인원 062, 065, 084는 상의에 식별자를 보관하고 연결된 하의를 같은 GLB에서 읽는다. 이때 기존 하의는 화면에서만 숨긴다. 다른 상의를 고르면 이전 하의를 복원하고 다른 하의를 고르면 기본 상의로 돌아간다. 신발은 계속 바꿀 수 있다.
- 메인 소재만 염색한다. Trim, Metal, Skin, 체크·줄무늬 실은 별도 처리한다. 옷깃, 이너와 양말은 각 디자인에 포함된다.
- 기준 치수는 `client/src/fashion.ts`의 size다. 미터 단위의 몸통 폭·깊이, 목/허리 높이, 손목 위치, 소매 반경, 발 폭을 독립적으로 사용한다. 첫 번째 UV는 원단, 두 번째 UV는 소매 길이 방향이다. 옷의 관절 순서는 캐릭터와 같아야 한다. 18개 관절 중 해당 부위의 웨이트를 기존 골격에 연결한다. 실시간 천 충돌 시뮬레이션은 사용하지 않는다.
- 서버·사용자 데이터와 무관한 표시 순서는 Wardrobe.vue에서 관리한다. `grid-auto-rows`로 마지막 행도 사진 영역을 확보한다.

## 원본과 경로

`assets/tools/fashion.txt`의 다섯 줄은 한 시트다. 시트 순서는 162631, 162638, 162640, 162650, 162652, 162701, 162709, 162715, 162721, 162729, 162731, 162736이다. 각 줄은 스타일/표시명, 상의 색과 소재 및 패턴, 하의, 신발 순이다. 중간에 행을 삽입하면 저장된 번호가 변하므로 새 시트는 뒤에 붙인다.

`client/src/fashion.json`의 looks가 시트 번호와 시트 내 위치를 아이템에 연결한다. 예를 들어 011은 1번의 왼쪽 첫 번째 코디다. 경로는 `/models/fashion/` 기준으로 상의와 올인원은 `{id}.glb`, 하의와 신발은 `{slot}-{cut}.glb`, 썸네일은 `{id}.webp`이다. 소재별 노멀 맵은 같은 폴더의 PNG다. 전부 프로젝트의 수식으로 만들었다. 레퍼런스 시트나 외부 사진은 웹에 넣지 않는다.

편집용 라이브러리 6개는 `assets/atelier/figures/fashion-*.blend.gz`에 있다. 번호 1~4는 3개 시트씩 묶은 상의 및 올인원이고 bottom, foot은 하의와 신발 원형이다. 압축을 새 경로에 풀고 Blender 5.2에서 File → Append → Collection으로 추가한다. 패턴이 같은 피팅 위치에 포개지므로 원하는 아이템과 Study_rig만 표시한다. 착색과 원단의 최종 미리보기는 웹에서 확인한다.

## 다시 만들기

원래의 로컬 `assets/blender/atelier-20.blend`를 사용하는 경우 저장소 루트에서 아래 명령을 실행한다. 검수용 원본은 work/fashion/library에 쓴다. 일부 키만 시험 출력한 라이브러리는 배포하지 않는다.

```powershell
node assets/tools/fashion-index.cjs
node assets/tools/fashion-weave.cjs
blender -b -t 3 --factory-startup --python-exit-code 1 -P assets/tools/figure.py -- leopard --fashion
node assets/tools/atelier-index.cjs
./Start-Studio.ps1 -Check -ServeOnly -NoBrowser
node tests/client/fashion-fit.cjs cards leopard
node tests/client/fashion-catalog.cjs
node tests/client/fashion-fit.cjs all
node tests/client/fashion-studio.cjs
$env:FASHION='1'
node tests/client/street-room.cjs cafe
node tests/client/street-room.cjs flight
./Stop-Studio.ps1 -Check
```

제품 사진은 Blender에서 제작한 메시를 동일 웹 렌더러에서 분리 촬영한다. all은 각 코디의 대기, 걷기, 회전, 앉기, 공부, 일어서기에서 표본 정점 좌표를 검사하고 대표 코디를 렌더링한다. 모든 프레임의 관통 유무를 판정하는 검사가 아니다. 새 라이브러리는 기존 개인 저장 절차에 따라 경로, 외부 자료, 텍스트, 비밀값을 검토한 후에만 허용 해시를 변경한다.

## 카이와 레오의 공용 의상

빈티지 트랙 재킷과 워시드 후디, 와이드 카고와 데님, 코트 스니커즈는 11종 모두 착용한다. 카이와 레오는 원래 모델의 의상을 쓴다. 나머지는 `figure-sheet.json`의 기준점과 `figure.py`의 몸통·팔다리 치수에 따라 `street_kit.py`에서 공용 패턴을 재단한다. 옷깃과 꼬리 여유를 조절한 뒤 착용할 때만 해당 체형의 GLB를 읽어 원래 뼈대에 연결한다. 기존 아이템 ID와 해금 규칙은 유지한다.

상품 카드는 `productPhoto.ts`에서 Blender 의상과 액세서리 메시만 분리해 투명 WebP로 촬영한다. 선택한 아이템의 색상이 바뀌면 미리보기의 렌더러에서 해당 슬롯만 다시 촬영한다. 새 의상은 몸이나 피부와 다른 그룹에 넣고, 별도 소매가 있으면 촬영 대상에 추가한다.

아래 명령은 프로젝트 루트에서 실행한다. 테스트는 개인 DB와 분리된 검증 서버와 임시 계정을 사용한다.

```powershell
foreach ($kind in 'girl','sheep','hamster','giraffe','beagle','gecko','siam','boy','snow') {
  blender -b -t 2 --factory-startup --python-exit-code 1 -P assets/tools/figure.py -- $kind --street-kit
  if ($LASTEXITCODE) { throw $kind }
}
node assets/tools/atelier-index.cjs
./Start-Studio.ps1 -Check -ServeOnly -NoBrowser
node tests/client/product-photos.cjs
node tests/client/fashion-fit.cjs cards leopard
node assets/tools/atelier-index.cjs --check
node tests/client/street-fit.cjs
node tests/client/street-closet.cjs
$env:FASHION=$null
$env:SHARED_KIT='1'
node tests/client/street-room.cjs cafe
node tests/client/street-room.cjs flight
$env:SHARED_KIT=$null
./Stop-Studio.ps1 -Check
```

`street-fit.cjs`는 두 착장의 정면, 측면, 뒷면, 걷기 및 착석 표본을 남긴다. `street-closet.cjs`는 22회 저장과 기존 보유 내역 및 포인트, 염색과 프리셋, 상품 사진 로딩과 화면 폭을 확인한다.
