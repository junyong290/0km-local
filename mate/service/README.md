# 0km AI 초대 체험 운영

PC의 무료 양식 작성에는 서버가 필요 없다. 이 서비스는 기존 Studio의 세션 쿠키나 각 PC의 메일 인증을 사용하지 않는다. 별도 초대 코드로 인증하며 개인 PC의 회원 DB나 계정을 공개할 필요가 없다. 기존 Studio를 공개 HTTPS로 운영 중이라면 저장소의 deploy/Caddyfile.example에 같은 경로가 있다.

## 4.3.3 개인 초대 관리

기존 D1에 schema.sql의 누락된 테이블을 먼저 적용한 뒤 Worker를 배포한다. 기존 초대에는 기간 규칙이 추가되지 않는다. 운영자 PC에서 인증된 Wrangler와 로컬 설정 파일을 사용한다. 배포 페이지와 데스크톱 앱에 운영 API나 관리 비밀을 추가하지 않는다.

이 PC에서는 별도 보관된 **0km-MATE-관리.cmd**를 연다. 새 개발 환경에서는 아래 명령에 실제 로컬 경로를 지정한다. 출력 폴더는 저장소와 공유 폴더 밖에 둔다.

    node mate/service/operator.mjs <wrangler.js> <wrangler.local.jsonc> <operator-directory>

1. 개인별 현황은 관리 도구에서 새로 발급한 묶음별로 사용·잔여·시작·종료·폐기를 조회한다. 표 파일은 조회 시점의 사본이다.
2. 한 번에 1~30명, 1인당 1~3회, 한국 시간 기준 시작을 포함하고 종료 시각은 제외한다. 기존 이름을 재사용하지 않는다. 만료 변경은 묶음과 참가자 번호를 지정한다. 폐기는 되돌릴 수 없다. 참가자에게 해당되는 한 줄만 비공개로 전달한다.
3. 오늘 사용량은 D1 집계를 읽는다. 다른 서비스도 사용하는 계정 전체 수치는 Cloudflare의 AI → Workers AI에서 확인한 뒤 메뉴 7번에 입력한다. 저장하는 값은 로컬 확인 시점의 사용량이다. 이전 집계일의 기록은 현재 잔여량으로 간주하지 않는다.
4. 장애가 발생하면 먼저 개인별 현황을 조회한다. 발급 중단 파일은 외부에 보내지 않는다. 기존 작업의 사용량을 초기화하거나 같은 코드를 여러 명이 나눠 쓰지 않는다. 실제 발급 목록, 인증 자료와 운영자 실행 파일은 Git, MSI, 공개 웹 폴더에 두지 않는다.

## 4.3 발표 서버 연결

공개 설치 안내와 MSI를 받는 데 Cloudflare는 필요하지 않다. [고정 다운로드](https://junyong290.github.io/0km-mate-download/)는 무료 GitHub Pages, [설치 파일](https://github.com/junyong290/0km-mate-download/releases)은 GitHub Releases로 분리한다. Studio 회원 서버와 배포자 PC를 경유하지 않는다. 개인 0km 전체가 공개된 것은 아니다.

1. [Cloudflare 대시보드](https://dash.cloudflare.com/)에서 사용할 계정을 확인한다. Workers 및 D1을 **Free**로 유지한다. 유료 전환이나 결제 정보 요구가 나오면 진행하지 않는다. Windows PowerShell에서 저장소 루트로 이동해 아래를 실행한다. 로그인 창에서 본인 계정으로 접근을 허용한다.

       npm.cmd install --prefix ../mate-tools --no-save wrangler@4.173.1 qrcode@1.5.4
       $wrangler = (Resolve-Path ../mate-tools/node_modules/.bin/wrangler.cmd).Path
       $env:WRANGLER_SEND_METRICS="false"
       & $wrangler login
       & $wrangler d1 create mate-trial
       Copy-Item mate/service/wrangler.jsonc mate/service/wrangler.local.jsonc
       notepad mate/service/wrangler.local.jsonc

2. 결과에 표시된 database_id로 0만 있는 ID를 바꾼다. 이미 운영 중인 DB라면 목록에서 기존 ID를 사용한다. 구성 파일의 vars에서 DAILY_NEURONS는 최대 8000이다. DAILY_JOBS 60건과 TRIAL_USES 3회를 더 낮출 수 있다. workers.dev 주소를 처음 생성할 때는 무료 하위 도메인을 먼저 설정한다.

3. 다음 명령으로 초대와 작업 기록 테이블을 생성한다. 기존 사용자와 작업을 삭제하지 않는다.

       $cfg="mate/service/wrangler.local.jsonc"
       & $wrangler d1 execute mate-trial --remote --config $cfg --file mate/service/schema.sql
       & $wrangler deploy --config $cfg

4. Cloudflare의 Workers & Pages → Overview에서 Workers Free임을 확인한다. AI → Workers AI에서 계정 사용량을 확인한다. [공식 가격표](https://developers.cloudflare.com/workers-ai/platform/pricing/) 기준 계정당 매일 10,000 Neurons가 제공되며 한국 시각 오전 9시에 초기화된다. 다른 앱과 공유하는 한도다. 유료 플랜에서는 이 설정을 켜지 않는다. 로컬 구성의 FREE_AI_ENABLED를 yes로 변경하고 다시 배포한다. 일시 정지하려면 no로 바꿔 배포한다. 배포 전에는 예제와 로컬 저장을 이용할 수 있다.

       & $wrangler deploy --config $cfg

5. 아래 명령으로 개인 코드를 한 번에 하나만 발급한다. 출력된 한 줄은 해당 사용자 한 명에게만 전달한다. 코드 자체는 저장소와 DB에 저장하지 않는다. 재설치해도 같은 코드는 7일간 앞서 사용한 횟수를 유지한다. 새 코드는 별도 사용자로 취급한다. 주소를 바꾸면 아래 호스트도 함께 수정한다.

       node mate/service/invite.mjs zero-km-mate-ai.jyp0831.workers.dev ../mate-tools/node_modules/wrangler/bin/wrangler.js $cfg

6. 앱에서 **내 파일로 시작 → 신청서 열기 → 도구 → 무료 체험 시작**을 선택한다. 모호한 항목이 있을 때만 코드 입력창이 뜬다. 항목명과 주변 분류를 확인하고 동의하면 Workers AI가 분류한다. 원본 PDF, 입력값, 좌표, 이미지, 서명은 보내지 않는다. 서버는 쪽 수와 파일 크기, 작업·칸 식별자, 출처 종류도 확인한다. 예제와 이미 알고 있는 칸은 AI를 호출하지 않는다.

7. D1 → mate-trial → Console에서 당일의 작업 수와 예약량을 확인한다. charge는 1/1000 Neuron 단위다. 제공자가 반환한 토큰 수와 공식 단가로 계산하며 사용량이 누락되거나 응답이 불명확한 작업은 예약 상한을 유지한다. Cloudflare 계정 전체 실제 사용량은 대시보드에서 별도로 확인한다.

       SELECT state,count(*),sum(prompt),sum(completion),avg(elapsed),sum(charge)/1000.0 FROM jobs WHERE created >= unixepoch('now','start of day')*1000 GROUP BY state;

### 처리와 한도

작업은 하나의 INSERT로 사용자·전체·동시 한도를 검사하면서 예약한다. 한 작업이 시간 초과되면 unknown으로 남긴다. 동일한 초대와 작업 ID의 재요청은 원래 결과만 반환한다. 제한 초과 시 새 요청을 보류하고 다른 유료 공급자로 전환하지 않는다. 신규 서버는 Free 플랜에서만 운영한다. 허용한 항목과 서버 모델은 cloudflare.mjs에서 관리한다. 일시 정지 후에도 기존 결과는 작업 조회로 확인할 수 있다.

### 선택형 별도 서버

gateway.mjs는 이전 Node 기반 OpenAI 연동을 보존한 파일이다. Workers에서 import하거나 실행하지 않는다. 발표 환경에는 OpenAI 키, 프로젝트나 결제 설정이 필요 없다.

## 독립 Node 서버를 사용할 때

1. 운영자 소유의 공인 도메인과 HTTPS를 사용할 서버를 준비한다. Node.js 22.13 이상과 Caddy 2.10 이상을 사용한다. 80, 443만 외부로 연다. 서버 내부의 18471 포트와 SQLite는 외부에 공개하지 않는다.
2. OpenAI 플랫폼에서 발표 전용 프로젝트를 만든다. **Project → Limits → Monthly budget**의 월 한도를 정하고 **Enforce a hard limit**를 켠다. 프로젝트 모델을 gpt-6-luna로 한정하고 사용률도 낮춘다. 전용 키의 지출 한도를 설정할 수 있으면 동일하게 설정한다. 알림만 켜 놓은 상태에서는 운영을 시작하지 않는다. 제공자 정산에는 지연이 있을 수 있다. [프로젝트 한도 안내](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
3. 서버 서비스 관리자의 **비밀 설정**에만 `OPENAI_API_KEY`를 등록한다. 키는 명령줄, 셸 기록, 배포 파일, GitHub, 앱 환경 파일에 쓰지 않는다. 한도를 확인한 운영자만 `PROVIDER_HARD_LIMIT_CONFIRMED=yes`를 등록한다. 이 플래그는 운영자 확인 기록이며 제공자 계정 설정을 대신하지 않는다. 둘 중 하나가 없으면 새 요청은 503으로 차단된다.
4. 서버의 일반 환경 설정에 `MATE_DB=/var/lib/0km-mate/jobs.sqlite`와 `MATE_HOST=발표용도메인`을 등록한다. DB는 소유자만 접근하는 영구 저장소에 둔다. 저장 경로를 바꾸거나 파일을 삭제하면 할당 기록이 끊긴다. 별도의 서버 하나에서 `node mate/service/gateway.mjs`를 실행한다. 프로세스 인수를 기록하는 디버그 로그는 사용하지 않는다.
5. Caddy에 같은 `MATE_HOST`와 `PUBLIC_ROOT`를 설정한다. PUBLIC_ROOT 아래 mate 폴더에는 검증한 MSI와 release.json만 복사한다. `caddy run --config mate/service/Caddyfile --adapter caddyfile`로 서비스한다. 이 구성을 사용할 때 다운로드 주소는 `https://<호스트>/mate/0km-MATE-4.3.2-x64.msi`이다. 다른 네트워크에서 SHA-256을 대조한 뒤 배포한다.
6. 서버의 비공개 터미널에서 같은 MATE_DB와 MATE_HOST로 `node mate/service/gateway.mjs invite`를 한 사람당 한 번 실행한다. 7일간 유효한 개인 코드 전체를 본인에게만 전달한다. 서버에는 코드 해시만 저장한다. 다시 설치한 사람에게는 기존 코드를 사용하게 한다. 새 코드는 별도 사용자로 간주된다. 공용 코드를 게시하지 않는다.
7. 앱에서 인식하지 못한 빈칸이 있는 새 PDF를 연다. **도구 → 무료 체험 시작**을 눌러 코드를 입력하고 발신처, 항목명과 주변 항목 분류를 확인한다. 입력값과 원본 PDF, 자필 이미지는 PC에 남는다. 적용할 항목을 검토하고 저장한다. 서버 장애와 한도 소진 시에는 이 단계를 건너뛰고 직접 입력한다.
8. `node mate/service/gateway.mjs usage`로 상태, 실제 토큰 수와 평균 처리 시간, 토큰 단가 기반 비용 추정치 또는 미확정 예약액을 조회한다. 실제 청구액은 OpenAI 사용량에서 별도로 대조한다. [모델 단가](https://developers.openai.com/api/docs/models/gpt-6-luna)

## 별도 Node 서버만의 운영 한도

| 서버 설정 | 기본값 | 적용 범위 |
|---|---:|---|
| DAILY_JOBS | 60 | UTC 하루 누적 요청 |
| INPUT_TOKENS | 12000 | 서버의 입력 상한 |
| OUTPUT_TOKENS | 1024 | 응답 토큰 제한 |
| TRIAL_USES | 3 | 초대 코드별 전체 요청 |
| PDF_PAGES | 3 | 문서 쪽 수 |
| PDF_BYTES | 10485760 | 원본 10 MiB |
| BODY_BYTES | 12288 | 실제 요청 본문 바이트 |
| FIELD_COUNT | 24 | 한 요청의 최대 후보 |
| PARALLEL | 2 | DB 전체 동시 요청 |
| BUDGET_MICRO_USD | 1000000 | 누적 1 USD. 0.000001 USD 단위 |
| TIMEOUT_MS | 22000 | 유료 호출 제한 시간 |

PDF 크기와 쪽 수는 PC에서 읽은 메타데이터를 서버에서 다시 검사한다. 원본을 전송하지 않아 임의 클라이언트가 신고한 원본 크기 자체는 독립 검증할 수 없다. 실제 본문 바이트, 허용 단어 조합, 후보 수, 입력 최대 12,000토큰과 출력 최대 1,024토큰과 누적 비용은 서버에서 별도로 제한한다.

자동 재시도는 0회다. 개인 코드와 작업 ID에 고유 제약을 두며 같은 작업의 상태와 결과를 돌려준다. 예약과 한도 확인은 하나의 SQLite 쓰기 트랜잭션에서 처리한다. 시간 초과와 비정상 종료는 새 유료 분석으로 재시도하지 않고 횟수와 비용 예약을 보수적으로 유지한다. 금액은 표준 입력 100만 토큰당 $0.10, 출력 $0.50을 기준으로 계산한다. 가격 변경 시 예약식과 정산식을 함께 검토한다. 결과 중 코드 참여자의 정체, 이름, 실제 입력값은 보관하지 않는다.

연결 전 검사는 `node --test mate/service/test.mjs`로 진행한다. 실제 모델 정확도는 정답을 정한 새 가상 양식으로 모호한 칸별 일치 수를 집계하고 사용량과 같이 기록한다. 로컬 분석과 모의 응답은 이 지표에 포함하지 않는다.

## 선택 사항인 메일과 Drive

로컬 PDF 체험과 초대 코드에는 메일이나 Drive 계정이 필요 없다. 메일을 보낼 때만 사용자가 본인의 메일 주소와 해당 서비스의 앱 비밀번호를 설정한다.

Google Drive의 신규 계정 연결에는 배포자가 관리하는 Google Cloud 프로젝트에서 Drive API와 동의 화면을 설정하고 데스크톱 앱용 OAuth 클라이언트를 등록해야 한다. 이 버전에는 배포자용 클라이언트가 설정되어 있지 않다. 배포자가 재빌드할 때만 공개 클라이언트 ID를 `PawPostGoogleClientId` 빌드 속성에 지정한다. 식별자 및 설치 앱 매개변수의 일치 검사 위치는 `mate/PawPost.Cloud/PawPost.Cloud.csproj`다. 서비스 계정 키, 웹 서버 비밀 키, 개인 계정 토큰은 포함하지 않는다. 새 사용자가 개발자용 JSON을 만들 필요는 없다. 브라우저에서 본인 계정으로 연결하고 본인 전용 업로드를 확인한 후에만 실제 연동 완료로 안내한다.

## 4.2에서 사용한 임시 배포

현재 발표 페이지는 GitHub Pages를 쓴다. 4.2 버전에서만 기존 개인 0km에 설치된 cloudflared가 있을 때 프로젝트 루트에서 `node mate/service/presentation.mjs --publish-for-6h`를 실행한다. 발표자가 별도로 설정한 cloudflared 경로도 CLOUDFLARED로 지정할 수 있다. 임시 HTTPS 주소는 콘솔과 제외 경로인 server/.runtime/mate-demo/address.json에 기록한다. 6시간 뒤 종료되며 PC가 꺼지거나 프로세스를 중단하면 먼저 종료된다. 생성된 주소의 도메인만 MATE_HOST로 지정한다. 기본 DB는 server/.runtime/mate-demo/trial.sqlite다. 운영자 설정이 없으면 로컬 체험용 설치 파일만 다운로드할 수 있고 추가 AI 분석은 거절한다. 공개하는 경로는 전용 소개 페이지, 설치본·해시, 호두 이미지, 인증이 필요한 API로 한정한다. 일반 웹사이트의 회원 DB와 로컬 파일 탐색은 제공하지 않는다.

## 비공개 저장소 Windows 검증

Actions의 MATE clean Windows check를 수동 실행한다. 기본 검사는 공개 설치 파일을 검증하고 Windows에 설치해 GUI 입력·서명·저장을 확인한다. online을 켠 경우 실행기가 32바이트 무작위 임시 코드를 만들고 SHA-256만 mate-fingerprint 아티팩트에 1일 동안 게시한다. 운영자는 현재 실행의 브랜치, 커밋, 출처를 확인한 뒤 파일의 64자리 소문자 16진수만 아래 예시에 넣어 D1 Console에서 실행한다. 새 코드가 인증될 때까지 최대 약 2분 기다린다. 운영자 인증 정보는 실행기로 전달하지 않는다.

    INSERT INTO invites(uid,expires) VALUES ('검사한 64자리 해시', (unixepoch()+720)*1000);

Windows 검사에서 외부 서버에 접속하는 단계는 같은 버전의 PDF 클라이언트 모듈로 수행한다. 실시간 모델 응답을 1회 받아 같은 작업을 다시 열고 잔여 횟수와 합성 서명을 넣은 PDF의 검수를 확인한다. 사용자 정보 등록과 서명·저장 화면은 설치된 앱을 직접 실행해 확인한다.
