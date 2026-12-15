# 손가락 프레임

새 PC에서는 `client` 폴더에서 `npm ci` 후 `npm run setup:hands`를 한 번 실행하고 웹을 빌드한다. 기존 손 인식만 사용했던 PC도 설치 명령을 한 번 더 실행한다. 설치 스크립트는 Google의 [손](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker), [얼굴](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker), [자세](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) 인식 모델(float16 v1)을 `public/models/` 아래에 준비한다. 파일명은 `hand_landmarker.task`, `face_landmarker.task`, `pose_landmarker_lite.task`다. 설치할 때 SHA-256을 확인하고 이미 준비된 파일은 검증만 한다. 모델 원본은 Git에 포함하지 않는다.

실행 라이브러리 `@mediapipe/tasks-vision` 1.4.0은 Apache-2.0이며 설치할 때 패키지에 포함된 라이선스와 고지를 `public/hand-runtime/LICENSE.txt`와 `NOTICE.txt`로 복사한다. 실행 라이브러리의 라이선스와 모델의 이용 조건은 구분한다.

카메라는 HTTPS 또는 로컬 주소에서 사용한다. 촬영 시작 후에만 같은 출처의 모델과 WASM을 불러온다. 원본 비디오, 얼굴과 손의 위치, 표정과 어깨의 기울기는 브라우저 안에서만 처리한다. 눈 중심과 얼굴의 폭은 좌우 반전된 사진의 좌표를 사용한다. 손 추적과 얼굴 추적은 별도의 워커에서 실행하며 어깨 움직임은 얼굴보다 낮은 빈도로 갱신한다. 자세 모델이 실패하면 얼굴 추적을 유지하고 어깨는 중립으로 돌아간다. 손 인식을 사용할 수 없으면 수동 프레임으로 전환한다. 카메라에 접근할 수 없는 경우에는 공간 사진을 사용한다.

저장소 루트에서 `node tests/client/hand-frame.cjs`로 손 좌표와 셔터 판정을, `node tests/client/portrait-track.cjs`로 얼굴과 어깨의 좌표 변환, 측정값 보정과 워커 종료를 검사할 수 있다. 실제 카메라와 사용자 동작은 별도로 확인한다.
