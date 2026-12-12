# 0km AI 초대 체험 운영

PC의 무료 양식 작성에는 서버가 필요 없다. 이 서비스는 기존 Studio의 세션 쿠키나 각 PC의 메일 인증을 사용하지 않는다. 별도 초대 코드로 인증하며 개인 PC의 회원 DB나 계정을 공개할 필요가 없다. 기존 Studio를 공개 HTTPS로 운영 중이라면 저장소의 deploy/Caddyfile.example에 같은 경로가 있다.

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

2. 결과에 표시된 database_id로 0만 있는 ID를 바꾼다. 이미 운영 중인 DB라면 목록에서 기존 ID를 사용한다. 구성 파일의 vars에서 일일 요청 수와 전체 비용을 설정한다. 1달러는 1000000이다. 최초 한 건만 검수할 때는 BUDGET_MICRO_USD를 1712로 낮추고 DAILY_JOBS를 1로 설정한다. 공개 체험을 시작하기 전 운영자가 한도를 결정한다.
3. 아래 명령으로 DB 테이블과 사용량 집계 트리거를 만들고 차단 상태의 서버를 게시한다. 출력된 HTTPS 주소에서 https://와 마지막 /를 제외한 호스트 이름을 기록한다.

       $cfg="mate/service/wrangler.local.jsonc"
       & $wrangler d1 execute mate-trial --remote --config $cfg --file mate/service/schema.sql
       & $wrangler deploy --config $cfg

4. [OpenAI 프로젝트](https://platform.openai.com/settings/organization/projects)에서 발표 전용 프로젝트를 만들고 **Limits → Monthly budget → Enforce a hard limit**를 켠다. 모델은 [gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)로 한정한다. 강제 차단을 사용할 수 없다면 서버를 켜지 않는다. 자동 충전, 결제 변경은 필요 없다. 사용 가능한 잔액이 없으면 로컬 기능만 사용한다. API Keys에서 전용 키를 만든 뒤 **아래 명령을 먼저 실행하고 숨겨진 입력창에만** 붙여 넣는다. 두 번째 명령의 입력값은 한도를 직접 확인했을 때만 yes다.

       & $wrangler secret put OPENAI_API_KEY --config $cfg
       & $wrangler secret put PROVIDER_HARD_LIMIT_CONFIRMED --config $cfg

5. 터미널 기록이나 화면 공유가 없는 창에서 아래 예의 호스트를 실제 호스트로 바꾼다. 출력된 개인 코드는 한 사람에게만 전달한다. 7일간 유효하며 재설치해도 같은 코드를 쓰면 기존 횟수가 유지된다. 코드를 다시 발급하면 새 사용자로 계산된다.

       node mate/service/invite.mjs zero-km-mate-ai.example.workers.dev ../mate-tools/node_modules/wrangler/bin/wrangler.js $cfg

6. 실행 중인 앱에서 가상 양식의 미확정 칸을 선택하고 **도구 → 무료 체험 시작**으로 인증한 뒤 전송할 항목명과 주변 분류를 본다. 첫 실사용 검증은 사전 승인된 1건만 진행한다. 자동 재시도는 없으며 같은 작업은 기존 결과로 연결한다. D1 → mate-trial → Console에서 아래 SQL로 실제 요청 수, 토큰, 시간, 예약·정산 금액을 본다.

       SELECT state,count(*),sum(prompt),sum(completion),avg(elapsed),sum(charge) FROM jobs GROUP BY state;
       SELECT reserved FROM ledger;

7. 청구액은 OpenAI Usage와 대조한다. 추정액은 캐시 할인을 가정하지 않는다. 입력은 제한된 단어 조합과 JSON의 UTF-8 길이에 4096을 더해 보수적으로 제한한다. 제공자가 내부적으로 만드는 토큰을 사전에 정확히 계측하지는 못한다. 응답 불명 또는 사용량 오류는 예약을 해제하지 않는다. 중단은 아래 명령으로 한다. 무료 한도 초과·인증 실패·장애에서 앱은 수동 작성과 PC 저장을 계속 제공한다.

       & $wrangler secret delete PROVIDER_HARD_LIMIT_CONFIRMED --config $cfg

Cloudflare D1에서는 한 INSERT SELECT 문의 조건에서 사용자·일일·동시·전체 비용을 검사한다. 고유 키는 사용자 해시와 작업 ID 조합이다. INSERT 트리거로 누적 금액을 예약하고 RETURNING으로 실제 삽입한 단 한 요청만 모델에 전달한다. 데이터베이스를 복제해 별개의 서버를 동시에 운영하면 전체 한도를 공유하지 못한다. 하나의 운영 DB만 사용한다. 로컬 회귀 검사는 NODE_PATH에 도구의 node_modules 절대 경로를 지정하고 node --test mate/service/test.mjs mate/service/worker.test.mjs로 실행한다.

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/)는 하루 10만 요청과 호출당 CPU 10ms, [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/)는 하루 읽기 500만 행, 쓰기 10만 행과 계정 저장공간 5GB다. [Pages](https://developers.cloudflare.com/pages/platform/limits/)의 파일 한도는 25MiB다. 다른 앱과 사용량을 공유할 수 있다. 이 한도는 운영 시 다시 확인한다.

## 독립 Node 서버를 사용할 때

1. 운영자 소유의 공인 도메인과 HTTPS를 사용할 서버를 준비한다. Node.js 22.13 이상과 Caddy 2.10 이상을 사용한다. 80, 443만 외부로 연다. 서버 내부의 18471 포트와 SQLite는 외부에 공개하지 않는다.
2. OpenAI 플랫폼에서 발표 전용 프로젝트를 만든다. **Project → Limits → Monthly budget**의 월 한도를 정하고 **Enforce a hard limit**를 켠다. 프로젝트 모델을 gpt-6-luna로 한정하고 사용률도 낮춘다. 전용 키의 지출 한도를 설정할 수 있으면 동일하게 설정한다. 알림만 켜 놓은 상태에서는 운영을 시작하지 않는다. 제공자 정산에는 지연이 있을 수 있다. [프로젝트 한도 안내](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
3. 서버 서비스 관리자의 **비밀 설정**에만 `OPENAI_API_KEY`를 등록한다. 키는 명령줄, 셸 기록, 배포 파일, GitHub, 앱 환경 파일에 쓰지 않는다. 한도를 확인한 운영자만 `PROVIDER_HARD_LIMIT_CONFIRMED=yes`를 등록한다. 이 플래그는 운영자 확인 기록이며 제공자 계정 설정을 대신하지 않는다. 둘 중 하나가 없으면 새 요청은 503으로 차단된다.
4. 서버의 일반 환경 설정에 `MATE_DB=/var/lib/0km-mate/jobs.sqlite`와 `MATE_HOST=발표용도메인`을 등록한다. DB는 소유자만 접근하는 영구 저장소에 둔다. 저장 경로를 바꾸거나 파일을 삭제하면 할당 기록이 끊긴다. 별도의 서버 하나에서 `node mate/service/gateway.mjs`를 실행한다. 프로세스 인수를 기록하는 디버그 로그는 사용하지 않는다.
5. Caddy에 같은 `MATE_HOST`와 `PUBLIC_ROOT`를 설정한다. PUBLIC_ROOT 아래 mate 폴더에는 검증한 MSI와 release.json만 복사한다. `caddy run --config mate/service/Caddyfile --adapter caddyfile`로 서비스한다. 이 구성을 사용할 때 다운로드 주소는 `https://<호스트>/mate/0km-MATE-4.3.0-x64.msi`이다. 다른 네트워크에서 SHA-256을 대조한 뒤 배포한다.
6. 서버의 비공개 터미널에서 같은 MATE_DB와 MATE_HOST로 `node mate/service/gateway.mjs invite`를 한 사람당 한 번 실행한다. 7일간 유효한 개인 코드 전체를 본인에게만 전달한다. 서버에는 코드 해시만 저장한다. 다시 설치한 사람에게는 기존 코드를 사용하게 한다. 새 코드는 별도 사용자로 간주된다. 공용 코드를 게시하지 않는다.
7. 앱에서 인식하지 못한 빈칸이 있는 새 PDF를 연다. **도구 → 무료 체험 시작**을 눌러 코드를 입력하고 발신처, 항목명과 주변 항목 분류를 확인한다. 입력값과 원본 PDF, 자필 이미지는 PC에 남는다. 적용할 항목을 검토하고 저장한다. 서버 장애와 한도 소진 시에는 이 단계를 건너뛰고 직접 입력한다.
8. `node mate/service/gateway.mjs usage`로 상태, 실제 토큰 수와 평균 처리 시간, 토큰 단가 기반 비용 추정치 또는 미확정 예약액을 조회한다. 실제 청구액은 OpenAI 사용량에서 별도로 대조한다. [모델 단가](https://developers.openai.com/api/docs/models/gpt-6-luna)

## 운영 한도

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
