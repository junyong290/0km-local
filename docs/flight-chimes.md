# 한 비행에 세 번 울리는 객실 차임

웹은 client/public/audio/cabin-chime.mp3를 그대로 디코딩한다. 로컬 원본의 SHA-256은 f1ccde725caba3ab60c924fbdb5656339b7cdaf89ac34ff2eead16989a6601d1이다. 권리가 확인되지 않아 개인 GitHub 백업에도 음원과 녹화를 넣지 않는다.

- 이륙과 착륙은 현재 단계에 해당하는 영상의 playing 또는 첫 재생 프레임을 사용한다. 다른 영상에서 늦게 도착한 이벤트는 무시한다.
- 순항은 처음 표시한 영상의 재생 진행량이 1초가 되는 시점에 울린다. 일시정지와 버퍼링 때문에 벽시계 경과 시간은 달라질 수 있다.
- 영상이 없는 기내 전용 시점에서는 준비된 객실과 현재 비행 단계를 사용한다. 공동 탑승 대기 중에는 차임을 울리지 않는다.
- 사용자·여행 ID·단계별로 이 브라우저의 재생 표시를 보관한다. 잠금으로 탭 간 중복을 막고, 잠금을 사용할 수 없으면 IndexedDB를 사용한다. 복원한 단계는 다시 울리지 않는다. 사용자 의사로 음소거한 시점도 지나간 것으로 처리한다. 브라우저가 소리를 차단하면 화면의 소리 켜기를 사용한다. 오래 지난 차임은 뒤늦게 재생하지 않는다.
- 기본 차임은 50%다. 전체 음량 45%일 때 차임 게인은 0.225다. 차임 중 엔진은 기존 레벨의 58%로 부드럽게 내려간 뒤 복귀한다.

## 검증 재실행

개인 DB와 분리된 검증 서버를 사용한다. 테스트는 검증용 회원과 기록을 만든다. Chrome이 실제 앱에서 출력하는 오디오를 분기해 녹음하며 마이크는 사용하지 않는다. 브라우저가 받는 여행 단계 응답만 앞당긴다. 이륙, 두 번의 순항, 착륙은 실제 영상을 1배속 재생한다.

```powershell
./Start-Studio.ps1 -Check -ServeOnly -NoBrowser
node tests/client/chime-controls.cjs
$env:DEPARTURE_OUT = "$pwd/work/chime-$(Get-Date -Format yyyyMMdd-HHmmss)"
node tests/client/departure.cjs chime
node tests/client/verify-three-chimes.cjs $env:DEPARTURE_OUT ffmpeg
```

proof.json에 재생 이벤트와 음량을 기록한다. matches.json은 녹음 전체와 원본 차임을 비교한 결과다. three-chimes.mp4는 Chrome 화면과 같은 실행의 오디오를 시간에 맞게 결합한 파일이다. 실물 스피커 설정은 별도로 확인한다.
