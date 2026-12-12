# 0km MATE · 호두의 항공 우편

4.1.1은 탐색기에서 호두에게 건넨 파일을 확인하고, PDF 작성·자필 서명·ZIP·내 메일 전송을 이어서 처리하는 Windows 동반자 앱이다.

[기능 비교와 문서 작성 사용법](guide.md) · [4.1 기능 명세](docs/4.1-design.md) · [4.1 실측과 검증 결과](docs/4.1-verification.md)

## Windows에서 사용하기

개인 0km의 **0km MATE → Windows 앱 다운로드**에서 x64 MSI를 열고 시작 메뉴에서 **0km MATE**를 실행한다. Windows 설정의 설치된 앱에서 제거할 수 있다. 프로그램 파일과 시작 메뉴·프로토콜·자동 시작 항목은 MSI가 관리한다. 제거 후 다시 설치할 때를 위해 사용자 작업 기록은 보존한다. 메일·Drive 연결, 문서 프로필·서명, 급여는 앱 설정에서 삭제할 수 있다.

1. 호두를 클릭해 **환경 설정 → 메일 · Drive**를 연다. Gmail 또는 네이버에 인증하거나, PC에 저장된 **기존 PawPost 내 계정 가져오기**를 선택한다. 인증한 자기 주소만 수신자로 쓴다. Gmail 앱 비밀번호를 사용할 때는 계정에서 2단계 인증과 앱 비밀번호 발급을 먼저 마친다. [Google 계정 도움말](https://support.google.com/accounts/answer/185833?hl=ko)
2. 탐색기에서 일반 파일을 놓거나 메뉴에서 **파일 보내기**을 누른다. 이때의 가방은 로컬 작업이다. 여러 파일은 실제 ZIP으로 만들고 이름 충돌을 구분한다.
3. PDF 한 개를 고른 뒤 **AI로 서류 작성하기** 또는 **본인 서명 넣기**을 누른다. 앱이 빈 입력란과 표를 분석한다. 프로필을 고르고 칸을 눌러 값을 수정하거나 문서 위에 새 칸을 그린다. 스캔 이미지는 Windows OCR로 자동 분석한다. 각 후보를 선택하고 **수정 · 확인**으로 적용한다. 문서별로 본인 서명 칸을 지정한다. 작성한 값은 최종 사본에 한글 글꼴로 넣고 선택된 텍스트 필드는 평면화한다. 다른 파일은 원본으로 보낼 수 있다.
4. **사본 만들고 검토 → 검토한 사본을 가방에 담기**에서 생성된 실제 PDF를 확인한다. 반복 양식에만 매핑을 저장할 수 있다. 전자서명·암호화·복구가 필요한 문서는 원본 전송을 선택한다.
5. 받는 주소와 결과물을 확인하고 **원본 보내기**, **작성한 사본 보내기** 또는 **ZIP으로 묶어 보내기**를 누른다. 최소 5초 동안 취소할 수 있다. 종이비행기는 SMTP 서버가 메일을 접수한 뒤 한 번 출발한다. 결과 불명이면 메일함을 확인한다.
6. 큰 파일은 **PC에 저장**하거나 Drive를 연결한다. Google Cloud의 Drive API와 설치형 데스크톱 OAuth 클라이언트 JSON이 필요하다. 설정에서 JSON을 가져온 후 브라우저에서 자기 계정을 승인한다. 매 전송에 업로드·공유 선택이 필요하고 공유한 자료는 Drive에서 직접 삭제할 때까지 보관된다. [Google Drive 권한](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

## 위젯과 개인 사이트

호두를 끌어 위치를 바꾸고 오른쪽 클릭으로 크기 조정, 접기, 숨기기, 종료를 선택한다. 트레이의 **호두 다시 열기**로 복귀한다. 업무 설정의 접힌 금액을 펼치면 예상 누적액이 보인다. 기본값은 월평균 근무일수 21.73일, 주말 제외, 휴식 12~13시다. 시간·근무일수·휴일을 변경할 수 있다. 계산과 초 단위 카운트다운은 호두랑 1.4.1 공개 체험을 참고해 WPF로 이식했다. 기존 Windows 배포 파일은 공개 조각별 해시와 전체 SHA-256을 대조했다. [호두랑](https://hodurang.pages.dev/) · [계산 코드](https://hodurang.pages.dev/demo.js) · [공개 배포 매니페스트](https://hodurang.pages.dev/releases.json)

개인 사이트의 상단 메뉴와 홈 하단에서 `/#/mate`로 진입한다. 비행 설정과 카페 HUD의 **호두에게 맡기기**는 설치된 앱을 연다. 실제 로컬 파일을 받는 작업은 Windows 앱에서 사용자가 직접 시작한다. 웹은 승인된 호두 WebP와 3개 샘플만 사용한다. 모바일에서는 누르기 체험과 주소 복사를 제공한다.

마이페이지에서 로그인한 뒤 앱의 **PC 연결 → 2분 연결 코드 표시**를 사용한다. 같은 PC의 `http://127.0.0.1:18388` 및 `http://localhost:18388`에서 사용할 수 있다. 앱은 루프백 18469에 바인딩하고 일회용 코드·출처·사용자별 토큰을 확인한다. 웹이 열린 동안 기존 공부 세션의 시간과 장소를 읽는다. 집중 기록을 추가로 생성하지 않는다. 연결 해제는 앱 또는 연결된 웹에서 실행한다.

## 개인 문서 도구

**환경 설정 → 내 정보 · 서명 → 프로필 관리**에서 프로필과 사용자 정의 항목을 관리한다. **내 서명**에서는 투명 PNG나 펜 입력을 등록한다. 매 문서의 본인 서명란을 별도로 확인한다. **가방에 보관하기**로 맡긴 파일은 현재 Windows 계정의 DPAPI로 암호화한 사본이다.

**환경 설정 → PC 연결 → AI 연결 설정**에 본인 OpenAI API 키를 입력한다. 미분류 항목을 분석할 때 앱이 전송할 라벨, 유형, 최대 출력 토큰 수와 예상 비용을 보여 준다. 승인하면 GPT-4.1 mini가 후보 의미를 제안하고 값은 PC에서 채운다. 입력 100만 토큰당 US$0.40, 출력 US$1.60을 기준으로 계산한다. 실제 요금은 계정의 모델 단가에 따른다. [모델과 요금](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

**환경 설정 → 호두**에서 크기, 동작과 위치를 조절한다. 탐색기 파일을 호두에게 놓으면 로컬 접수 후 전송 준비 창이 열린다. 최종 수신자를 확인하고 보내기를 눌러야 접수한다.

## 4.1.1 한글 스캔 검사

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

