# 0km AI 초대 체험 운영

PC의 무료 양식 작성에는 서버가 필요 없다. 이 서비스는 기존 Studio의 세션 쿠키나 각 PC의 메일 인증을 사용하지 않는다. 별도 초대 코드로 인증하며 개인 PC의 회원 DB나 계정을 공개할 필요가 없다. 기존 Studio를 공개 HTTPS로 운영 중이라면 저장소의 deploy/Caddyfile.example에 같은 경로가 있다.

## 발표 전 설정

1. 운영자 소유의 공인 도메인과 HTTPS를 사용할 서버를 준비한다. Node.js 22.13 이상과 Caddy 2.10 이상을 사용한다. 80, 443만 외부로 연다. 서버 내부의 18471 포트와 SQLite는 외부에 공개하지 않는다.
2. OpenAI 플랫폼에서 발표 전용 프로젝트를 만든다. **Project → Limits → Monthly budget**의 월 한도를 정하고 **Enforce a hard limit**를 켠다. 프로젝트 모델을 gpt-4.1-nano로 한정하고 사용률도 낮춘다. 전용 키의 지출 한도를 설정할 수 있으면 동일하게 설정한다. 알림만 켜 놓은 상태에서는 운영을 시작하지 않는다. 제공자 정산에는 지연이 있을 수 있다. [프로젝트 한도 안내](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform)
3. 서버 서비스 관리자의 **비밀 설정**에만 `OPENAI_API_KEY`를 등록한다. 키는 명령줄, 셸 기록, 배포 파일, GitHub, 앱 환경 파일에 쓰지 않는다. 한도를 확인한 운영자만 `PROVIDER_HARD_LIMIT_CONFIRMED=yes`를 등록한다. 이 플래그는 운영자 확인 기록이며 제공자 계정 설정을 대신하지 않는다. 둘 중 하나가 없으면 새 요청은 503으로 차단된다.
4. 서버의 일반 환경 설정에 `MATE_DB=/var/lib/0km-mate/jobs.sqlite`와 `MATE_HOST=발표용도메인`을 등록한다. DB는 소유자만 접근하는 영구 저장소에 둔다. 저장 경로를 바꾸거나 파일을 삭제하면 할당 기록이 끊긴다. 별도의 서버 하나에서 `node mate/service/gateway.mjs`를 실행한다. 프로세스 인수를 기록하는 디버그 로그는 사용하지 않는다.
5. Caddy에 같은 `MATE_HOST`와 `PUBLIC_ROOT`를 설정한다. PUBLIC_ROOT 아래 mate 폴더에는 검증한 MSI와 release.json만 복사한다. `caddy run --config mate/service/Caddyfile --adapter caddyfile`로 서비스한다. 이 구성을 사용할 때 다운로드 주소는 `https://<호스트>/mate/0km-MATE-4.2.0-x64.msi`이다. 다른 네트워크에서 SHA-256을 대조한 뒤 배포한다.
6. 서버의 비공개 터미널에서 같은 MATE_DB와 MATE_HOST로 `node mate/service/gateway.mjs invite`를 한 사람당 한 번 실행한다. 7일간 유효한 개인 코드 전체를 본인에게만 전달한다. 서버에는 코드 해시만 저장한다. 다시 설치한 사람에게는 기존 코드를 사용하게 한다. 새 코드는 별도 사용자로 간주된다. 공용 코드를 게시하지 않는다.
7. 앱에서 인식하지 못한 빈칸이 있는 새 PDF를 연다. **도구 → 무료 체험 시작**을 눌러 코드를 입력하고 발신처, 항목명과 주변 항목 분류를 확인한다. 입력값과 원본 PDF, 자필 이미지는 PC에 남는다. 적용할 항목을 검토하고 저장한다. 서버 장애와 한도 소진 시에는 이 단계를 건너뛰고 직접 입력한다.
8. `node mate/service/gateway.mjs usage`로 상태, 실제 토큰 수와 평균 처리 시간, 토큰 단가 기반 비용 추정치 또는 미확정 예약액을 조회한다. 실제 청구액은 OpenAI 사용량에서 별도로 대조한다. [모델 단가](https://developers.openai.com/api/docs/models/gpt-4.1-nano)

## 운영 한도

| 서버 설정 | 기본값 | 적용 범위 |
|---|---:|---|
| TRIAL_USES | 3 | 초대 코드별 전체 요청 |
| PDF_PAGES | 3 | 문서 쪽 수 |
| PDF_BYTES | 10485760 | 원본 10 MiB |
| BODY_BYTES | 12288 | 실제 요청 본문 바이트 |
| FIELD_COUNT | 24 | 한 요청의 최대 후보 |
| PARALLEL | 2 | DB 전체 동시 요청 |
| BUDGET_MICRO_USD | 1000000 | 누적 1 USD. 0.000001 USD 단위 |
| TIMEOUT_MS | 22000 | 유료 호출 제한 시간 |

PDF 크기와 쪽 수는 PC에서 읽은 메타데이터를 서버에서 다시 검사한다. 원본을 전송하지 않아 임의 클라이언트가 신고한 원본 크기 자체는 독립 검증할 수 없다. 실제 본문 바이트, 허용 단어 조합, 후보 수, 출력 768토큰과 누적 비용은 서버에서 별도로 제한한다.

자동 재시도는 0회다. 개인 코드와 작업 ID에 고유 제약을 두며 같은 작업의 상태와 결과를 돌려준다. 예약과 한도 확인은 하나의 SQLite 쓰기 트랜잭션에서 처리한다. 시간 초과와 비정상 종료는 새 유료 분석으로 재시도하지 않고 횟수와 비용 예약을 보수적으로 유지한다. 금액은 표준 입력 100만 토큰당 $0.10, 캐시 입력 $0.025, 출력 $0.40을 기준으로 계산한다. 가격 변경 시 예약식과 정산식을 함께 검토한다. 결과 중 코드 참여자의 정체, 이름, 실제 입력값은 보관하지 않는다.

연결 전 검사는 `node --test mate/service/test.mjs`로 진행한다. 실제 모델 정확도는 정답을 정한 새 가상 양식으로 모호한 칸별 일치 수를 집계하고 사용량과 같이 기록한다. 로컬 분석과 모의 응답은 이 지표에 포함하지 않는다.

## 선택 사항인 메일과 Drive

로컬 PDF 체험과 초대 코드에는 메일이나 Drive 계정이 필요 없다. 메일을 보낼 때만 사용자가 본인의 메일 주소와 해당 서비스의 앱 비밀번호를 설정한다.

Google Drive의 신규 계정 연결에는 배포자가 관리하는 Google Cloud 프로젝트에서 Drive API와 동의 화면을 설정하고 데스크톱 앱용 OAuth 클라이언트를 등록해야 한다. 이 버전에는 배포자용 클라이언트가 설정되어 있지 않다. 배포자가 재빌드할 때만 공개 클라이언트 ID를 `PawPostGoogleClientId` 빌드 속성에 지정한다. 식별자 및 설치 앱 매개변수의 일치 검사 위치는 `mate/PawPost.Cloud/PawPost.Cloud.csproj`다. 서비스 계정 키, 웹 서버 비밀 키, 개인 계정 토큰은 포함하지 않는다. 새 사용자가 개발자용 JSON을 만들 필요는 없다. 브라우저에서 본인 계정으로 연결하고 본인 전용 업로드를 확인한 후에만 실제 연동 완료로 안내한다.

## 발표용 임시 배포

기존 개인 0km에 설치된 cloudflared가 있을 때 프로젝트 루트에서 `node mate/service/presentation.mjs --publish-for-6h`를 실행한다. 발표자가 별도로 설정한 cloudflared 경로도 CLOUDFLARED로 지정할 수 있다. 임시 HTTPS 주소는 콘솔과 제외 경로인 server/.runtime/mate-demo/address.json에 기록한다. 6시간 뒤 종료되며 PC가 꺼지거나 프로세스를 중단하면 먼저 종료된다. 생성된 주소의 도메인만 MATE_HOST로 지정한다. 기본 DB는 server/.runtime/mate-demo/trial.sqlite다. 운영자 설정이 없으면 로컬 체험용 설치 파일만 다운로드할 수 있고 추가 AI 분석은 거절한다. 공개하는 경로는 전용 소개 페이지, 설치본·해시, 호두 이미지, 인증이 필요한 API로 한정한다. 일반 웹사이트의 회원 DB와 로컬 파일 탐색은 제공하지 않는다.
