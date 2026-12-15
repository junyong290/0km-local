# 손가락 프레임

새 PC에서는 `client` 폴더에서 `npm ci` 후 `npm run setup:hands`를 한 번 실행하고 웹을 빌드한다. [Google의 Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) float16 v1 파일을 `public/models/hand_landmarker.task`에 준비한다. 설치 스크립트가 고정된 주소에서 받아 SHA-256을 확인한다. 같은 경로에 파일이 있으면 검증만 한다. 모델 원본은 Git에 포함하지 않는다.

실행 라이브러리 `@mediapipe/tasks-vision` 1.4.0은 Apache-2.0이며 설치할 때 패키지에 포함된 라이선스와 고지를 `public/hand-runtime/LICENSE.txt`와 `NOTICE.txt`로 복사한다. 실행 라이브러리의 라이선스와 모델의 이용 조건은 구분한다.

카메라는 HTTPS 또는 로컬 주소에서 사용한다. 촬영 시작 후에만 같은 출처의 모델과 WASM을 불러오며 원본 비디오와 손 좌표는 브라우저 안에서만 처리한다. 손 인식을 사용할 수 없으면 수동 프레임으로 전환한다. 카메라에 접근할 수 없는 경우에는 공간 사진을 사용한다.

저장소 루트에서 `node tests/client/hand-frame.cjs`로 좌표 변환과 카운트다운을 검사할 수 있다. 실제 카메라와 사용자 동작은 별도로 확인한다.
