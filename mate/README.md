# 0km MATE · 호두의 항공 우편

4.3.3은 Windows x64에 설치해서 PDF를 작성하고 PC에 저장하는 동반자 앱이다. 호두 한 마리가 파일을 받는다.

[처음 사용하는 방법](guide.md) · [4.3.3 한국형 서류와 검증](docs/4.3.3/report.md) · [초대 체험 서버 운영](service/README.md) · [한글 스캔 검사](docs/4.1.1-scans.md)

## 처음 시작하기

개인 0km의 **0km MATE → Windows 앱 다운로드**에서 MSI를 열고 시작 메뉴에서 **0km MATE**를 실행한다. 처음에는 **예제로 바로 체험** 또는 **내 파일로 시작**을 선택한다. 원본을 보존하고 사본을 만든다. PC 저장에 회원가입, 메일, AI 체험이 필요하지 않다.

개인정보와 자필 이미지는 해당 Windows 계정의 로컬 보관함에서 관리한다. 프로필 값과 서명은 사용자가 저장을 선택한 경우에만 기억한다. 기존 사용자 설정은 앱 제거 시에도 유지된다. 본인의 저장 사본과 계정 연결은 필요할 때 직접 관리한다.

## 위젯과 개인 사이트

호두를 끌어 위치를 바꾸고 오른쪽 클릭으로 크기 조정, 접기, 숨기기, 종료를 선택한다. 트레이의 **호두 다시 열기**로 복귀한다. 업무 설정의 접힌 금액을 펼치면 예상 누적액이 보인다. 기본값은 월평균 근무일수 21.73일, 주말 제외, 휴식 12~13시다. 시간·근무일수·휴일을 변경할 수 있다. 계산과 초 단위 카운트다운은 호두랑 1.4.1 공개 체험을 참고해 WPF로 이식했다. 기존 Windows 배포 파일은 공개 조각별 해시와 전체 SHA-256을 대조했다. [호두랑](https://hodurang.pages.dev/) · [계산 코드](https://hodurang.pages.dev/demo.js) · [공개 배포 매니페스트](https://hodurang.pages.dev/releases.json)

개인 사이트의 상단 메뉴와 홈 하단에서 `/#/mate`로 진입한다. 비행 설정과 카페 HUD의 **호두에게 맡기기**는 설치된 앱을 연다. 실제 로컬 파일을 받는 작업은 Windows 앱에서 사용자가 직접 시작한다. 웹은 승인된 호두 WebP와 3개 샘플만 사용한다. 모바일에서는 누르기 체험과 주소 복사를 제공한다.

마이페이지에서 로그인한 뒤 앱의 **설정 → 0km 연결 → 연결 코드 표시**를 사용한다. 같은 PC의 `http://127.0.0.1:18388` 및 `http://localhost:18388`에서 사용할 수 있다. 앱은 루프백 18469에 바인딩하고 일회용 코드·출처·사용자별 토큰을 확인한다. 웹이 열린 동안 기존 공부 세션의 시간과 장소를 읽는다. 집중 기록을 추가로 생성하지 않는다. 연결 해제는 앱 또는 연결된 웹에서 실행한다.

## 한글 스캔 검사

텍스트가 없는 신청서나 페이지의 35% 이상을 차지하는 스캔 이미지가 포함된 PDF를 열면 로컬 Windows OCR로 항목을 찾는다. Windows 한국어 OCR 언어 기능이 필요하다. 스캔에서 찾은 개인정보는 항목별 확인을 받고, 본인 서명은 사본을 만들 때 다시 확인한다. 기존 위치를 기억한 양식은 **스캔 페이지 OCR**을 눌러 새로 분석한다.

검수 스크립트는 이미지 전용 가상 원본과 정답 칸을 만들고, 실제 OCR 후보의 페이지·항목·위치와 결과 PDF를 대조한다. 검수 결과는 매번 새 폴더를 지정한다. [한글 신청서 검증 범위](docs/4.1.1-scans.md)

## 구현 및 빌드

- `desktop/`은 .NET 10 WPF 위젯, 트레이, 파일 가방, 위젯 설정 및 연결 서비스다. `PawPost.Core/`, `PawPost.Cloud/`, `PawPost.Delivery/`는 기존 PawPost 소스에서 재사용했다. SMTP 인증 정보와 Drive 토큰은 별도의 MATE 자격 증명 영역에 저장한다. 앱 설정 및 서류 매핑·서명 이미지는 현재 Windows 계정의 DPAPI로 보호한다.
- `pdf/mate_pdf.py`는 실제 PDF 렌더링·필드 지정·사본 생성을 수행하는 별도 프로세스다. 고정 양식 매핑은 원본 PDF의 SHA-256에 연결한다. 앱 실행에 외부 Python 설치가 필요하지 않다.
- `setup/make_msi.py`는 WiX 4로 현재 사용자용 MSI를 만든다. .NET과 PDF 도구 런타임을 포함한다. `licenses/`에는 번들 구성 요소의 저작권 고지를 포함한다.
- 웹 화면과 연결 클라이언트는 기존 `client/src` 안에 있다. `client/public/mate`에는 샘플 체험과 설치 파일 메타데이터가 있다. 서명·계정·DB를 빌드할 필요가 없다. 앱 실행에 별도 환경변수가 필요하지 않다.

빌드 환경은 Windows x64, .NET SDK 10, .NET Framework 4.8 개발자 팩, Windows 10/11 SDK, Python 3.12, WiX 4.0.6이다. Python의 Tcl/Tk와 한글 맑은 고딕이 필요하다. 저장소 루트에서 실행한다.

```powershell
py -3.12 -m venv mate/build/venv
mate/build/venv/Scripts/python.exe -m pip install -r mate/requirements-build.txt
dotnet tool install wix --version 4.0.6 --tool-path mate/build/wix
$env:DOTNET_ROLL_FORWARD = 'Major'
./mate/build.ps1 -Python ./mate/build/venv/Scripts/python.exe -Wix ./mate/build/wix/wix.exe
mate/build/venv/Scripts/python.exe -m unittest discover -s mate/tests
mate/build/venv/Scripts/python.exe mate/tests/check_scans.py mate/build/MateOcr.exe mate/build/scan-check
dotnet run --project mate/tests/Checks.csproj -c Release
cd client
npm.cmd run build
```

설치 검수 후 MSI를 `client/public/mate/`에 복사하고 같은 폴더의 `release.json`에 실제 파일의 URL·바이트 크기·SHA-256·버전을 기록한다. 다른 PC로 옮길 때는 MSI 파일 하나를 복사한다. 이번 배포는 코드 서명과 자동 업데이트를 제공하지 않는다.
