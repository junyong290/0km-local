# 0km(로컬) 개인 버전 관리

실행 원본은 로컬 codex/independent-studio다. 개발 이력에는 재배포를 확인하지 않은 동영상과 차임, 과거 수집 페이지의 세션 매개변수와 제삼자 지도 키, 로컬 경로 및 검증 캡처가 있다. 개발 이력 전체를 원격에 보내지 않는다. 원본은 로컬에 보존한다.

개인 GitHub main에는 private-publish의 독립된 이력만 올린다. 각 커밋에 로컬 기준 커밋 ID가 있다. 회원 DB, 비밀 설정, 테스트 증거, 사용 제한 영상·음원과 그 포스터, 내부 경로가 포함될 수 있는 Blender 원본은 로컬에서 별도로 안전하게 백업한다. 웹 GLB와 제작 스크립트, 자체 합성 OGG는 포함한다. 수집 HTML에서는 일시적 세션 파라미터와 지도 키를 제거하고 배포 사본의 검증 해시를 맞춘다. 원본 증빙은 로컬에 남긴다.

새 PC에서는 개인 백업에서 assets/blender, assets/source-media, client/public/media의 원본 영상·포스터, client/public/audio/cabin-chime.mp3를 같은 경로에 복원한다. 로컬 설정과 MySQL은 별도 준비한다. 비밀 설정을 Git에 추가하지 않는다. 개인 GitHub만으로는 원본 비행 영상과 차임이 재생되지 않는다.

## 변경할 때마다

1. 독립 개발 폴더에서 수정하고 실제 웹과 분리된 검증 환경에서 확인한다. 변경 파일과 개인 자료 여부를 검토한 뒤 명시한 파일만 커밋한다.
2. gh repo view junyong290/0km-local --json visibility,nameWithOwner 및 git remote get-url --push personal로 소유자, 비공개 상태와 대상을 확인한다. 원격 main이 직전 private-publish와 다르면 중단하고 차이를 확인한다.
3. node scripts/private-snapshot.cjs 로 후보 트리를 만든다. git ls-tree -rl TREE 및 git diff private-publish TREE로 새 파일, 실제 내용, 대용량 바이너리, 권리와 비밀정보를 검토한다. 첫 게시 때는 부모가 없다. 자동 검사는 전체 안전을 보장하지 않는다.
4. node scripts/private-snapshot.cjs TREE "구체적인 커밋 메시지" 로 검토한 트리만 로컬 게시 브랜치에 커밋한다. 실패한 전송은 같은 커밋으로 재시도한다.
5. git -c push.followTags=false push personal refs/heads/private-publish:refs/heads/main 으로 보내고 git ls-remote personal refs/heads/main 으로 비교한다. 강제 푸시, 전체 브랜치 전송, 팀원 저장소 변경은 하지 않는다.

## Avatar Studio 2.0 모델 복원

로컬의 편집 세션과 구분해 직접 만든 아바타 컬렉션과 액션만 별도 라이브러리로 내보냈다. 2.0 자료로는 `assets/atelier/collection.blend.gz` 한 파일만 허용한다. 검토한 압축 해제본의 SHA-256과 내용 검사를 모두 통과해야 한다. 다시 만들면 파일 경로, 계정 식별자, 외부 링크, 자료 권리, 텍스트 블록과 외부 참조를 재검토한다. 새 해시를 자동 승인하지 않는다.

```sh
node -e "const f=require('node:fs'),p='assets/atelier/collection.blend';f.writeFileSync(p,require('node:zlib').gunzipSync(f.readFileSync(p+'.gz')),{flag:'wx'})"
```

이미 파일이 있으면 덮어쓰지 않는다. Blender에서 File → Append → collection.blend → Collection → 0km Atelier 2.0 순으로 불러온다. 편집 중인 원본과 다른 Blender 작업물은 계속 개인 PC에 보관한다.

## Avatar Studio 2.1 캐릭터별 원본

`assets/atelier/figures/`에 캐릭터별 Blender 라이브러리 9개를 추가했다. 웹의 GLB와 같은 리그·메시·재질 및 18개 동작이다. 시트, 카메라, 검수용 조명과 로컬 편집 환경은 포함하지 않는다. 아래 명령은 새 파일만 복원한다.

```sh
node -e "const fs=require('node:fs'),dir='assets/atelier/figures/';for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.blend.gz'))){const p=dir+f.slice(0,-3);if(!fs.existsSync(p))fs.writeFileSync(p,require('node:zlib').gunzipSync(fs.readFileSync(dir+f)),{flag:'wx'})}"
```

Blender 5.2에서 File → Append → 원하는 파일 → Collection → Silhouette 이름의 컬렉션을 추가한다. 동작은 같은 파일의 Action에서 별도로 추가할 수 있다. 생성, 검수 절차는 [캐릭터 모델 검수](figure-21.md)를 참고한다.

## Avatar Studio 2.2

같은 9개 라이브러리 경로에서 [2.2 제작·검증 절차](figure-22.md)를 사용한다. 이전 모델은 직전 커밋에 남아 있다. 기존에 압축 해제한 라이브러리가 있으면 새 폴더에 별도 복원한다. 로컬 시트를 포함하는 작업용 Blender 파일과 검수 보고서는 게시 대상에서 제외한다.
