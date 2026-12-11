# 0km 3D 자산과 비행 영상

Blender **5.2.3 LTS**로 작성했다. `blender/`에 편집용 원본을, `../client/public/models/`에 배포용 GLB와 같은 이름의 JSON을 저장했다. 단위는 m이고 GLB와 서버 좌석 좌표는 Y-up이다. 각 미리보기 JPG는 공간 원본의 `Editorial_camera`로 렌더링했다.

| 파일 이름 | 편집 가능한 내용 |
|---|---|
| hangang-sunset | 한강 노을 수평선, 창가 12석, 긴 테이블 12석, 2인 테이블 3개 |
| gwangalli-ocean | 바다 수평선과 오팔 펜던트, 창가 10석과 4인 테이블 5개 |
| eiffel-atelier | 프랑스식 아치창과 발코니, 창가 8석, 4인 테이블 4개, 벽면 데스크 6개 |
| louvre-secret-study | 대리석 회랑, 여섯 구역의 문·접이식 책상·좌석 각 30개 |
| cafe-shell, booth-suite | 일반 카페와 개인 칸의 공통 템플릿 |
| aircraft-exterior | 상·하부 외피, 두 엔진, 검은 꼬리와 측면 국기, 기체 장식 |
| aircraft-cabin-18, aircraft-cabin | 3행/12행 좌석 프로토타입과 객실, 각 좌석의 카메라와 실제 조준 방향 |
| boarding-pass | 세로 32분할 종이, 본권과 절취권, 두 메시의 Curl 모프, TearPath |
| avatar-base | 스킨 메시, 골격과 Idle·Walk·SitDown·Study·StandUp 클립 |

실내와 창밖 그림은 창작 자산이다. 텍스처와 소품은 프로젝트 안에서 생성했다. 광안리 공간은 바다로 구성했다. 실제 장소 설명은 카탈로그 API에서 조회한다. 장면 JSON은 GLB 해시·삼각형 수·재질·앵커·충돌 범위를 담고, 카탈로그 연결 후에는 실제 공간·도시·랜드마크 ID도 제공한다.

## 재생성

프로젝트 루트에서 다음 순서로 실행한다. 아래의 Python 이미지 도구는 Pillow 13.0 및 NumPy 2.3으로 실행했다. 모델 작성·GLB 내보내기·카메라 검사에는 Blender에 포함된 Python이 쓰인다.

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe'
python assets/tools/palette_textures.py
python assets/tools/cabin_sky.py
& $blender -b --factory-startup --python-exit-code 3 -P assets/tools/author_scenes.py -- hangang-sunset louvre-secret-study gwangalli-ocean eiffel-atelier cafe-shell booth-suite
& $blender -b --factory-startup --python-exit-code 3 -P assets/tools/flight_assets.py
python assets/tools/verify_models.py
& $blender -b --factory-startup --python-exit-code 3 -P assets/tools/check_sightlines.py
```

`tests/evidence/blender/model-checks.json`은 실제 GLB 바이트를 읽어 SHA-256, 앵커와 좌석 매핑, 18cm 여유를 둔 5cm 간격 접근 경로, 티켓 모프와 아바타 애니메이션을 확인한 결과다. `sightline-rays.json`은 Blender에서 120개 착석 카메라의 전방·대각선 5개 광선과 시선 방향을 검사한 기록이다. 실제 브라우저 이미지는 `tests/evidence/client`에 있다.

## 제공 영상

세 원본은 3840×2160, AVC/AAC, 약 30fps다. 브라우저 재생 길이는 이륙 19.274초, 순항 63.874초, 착륙 약 14.05초다. 비행 화면은 같은 전체 구간의 720p 영상을 기본 재생하고 영상 설정에서 4K 원본을 선택할 수 있다. 순항 시점 하나에 원본 촬영의 측면·후방·정면 전환이 포함돼 있다.

이륙과 착륙 원본은 `client/public/media`, 순항 원본은 `assets/source-media/cruise-original.mp4`에 있다. 로컬 개발 서버가 순항 원본을 `/media/cruise.mp4`로 제공한다. 이전 9.2초 편집본은 `assets/source-media/v5`에 보관한다. 홈 도입 영상의 역할은 `LANDING_PAGE_INTRO`다.

720p 변환은 FFmpeg 7.1의 `scale=1280:-2:flags=lanczos`, `-fps_mode passthrough -enc_time_base demux -video_track_timescale 90000`, `-c:v libx264 -preset veryfast -crf 20 -threads 3 -pix_fmt yuv420p -c:a copy -movflags +faststart`를 사용했다. 영상 프레임·오디오 패킷 수와 길이 대조는 [순항](../tests/evidence/v51/flight/diagnostic/rendition.json)과 [이륙·착륙](../tests/evidence/v51/flight/diagnostic/phase-renditions.json)에 있다.

창밖 하늘은 기체가 보이지 않는 자체 제작 이미지 `cabin-sky.jpg`다. 제공 원본에 대한 외부 공개 이용권 확인은 남아 있다. 기술 검수와 출처는 `client/public/media/manifest.json`과 `tests/evidence/blender/media`에서 확인할 수 있다. 원본 오디오를 디코딩해 48kHz 스테레오 파형에서 세 파일 모두 포화 샘플 0개를 확인했다.
