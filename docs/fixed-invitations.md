# 0km 친구 초대와 로그인

## 7.5 운영 상태

고정 주소는 https://invite.example.org 이다. 카카오 제품 링크 웹 도메인과 JavaScript SDK 도메인에 이 주소를, REST 로그인 리다이렉트에는 https://invite.example.org/api/v1/auth/kakao/callback 을 등록한다. 기존 로컬 값도 유지한다. 실제 시작·중지·장애 조치는 [발표 실행 문서](presentation-75.md)를 따른다. 검증에 성공할 때마다 29초 유효한 주소를 갱신한다. 게이트웨이를 재시작하면 기존 초대 링크와 같은 계정으로 다시 들어간다. 방과 좌석은 서버에서 복구한다.

## 주소가 사라졌던 이유

개인 서버는 18388, API는 18387, MySQL은 13387에서 동작한다. 임시 Cloudflare 연결은 별도로 열어야 했고 최대 6시간 후 종료된다. 직전 로그에는 만료 전 EPERM 종료가 남았다. 어떤 Windows 파일 작업이 거부됐는지는 로그만으로 특정할 수 없다. 종료 후 API가 유효한 공개 주소를 반환하지 않아 StudyShare의 URL 조건에서 공유가 중지됐다. 이 단계에서는 카카오 키 검증까지 도달하지 않는다.

기존 임시 방식도 주소 파일 갱신 실패 시 재시도한다. 방 ID와 초대 토큰은 호스트와 별도로 보관한다. 과거 임시 주소로 보낸 메시지는 고정 주소에서 다시 보내야 한다. 토큰을 재발급하면 이전 토큰은 폐기된다. 링크를 여는 것만으로 좌석이 예약되지 않는다.

## 공개하지 않고 먼저 할 수 있는 일

1. [카카오 앱 관리](https://developers.kakao.com/console/app)에서 기존 0km 앱을 선택한다. 제품 설정의 카카오 로그인 사용을 켠다.
2. 앱의 플랫폼 키에서 아래 로컬 값을 등록한다. REST API 키의 카카오 로그인 Client Secret 설정도 확인한다. 활성화 상태라면 함께 입력한다.
3. 프로젝트 루트의 Set-Kakao-Login.cmd를 더블클릭한다. 입력값은 표시되지 않는다. REST API 키와 로그인용 Client Secret은 서버 전용 파일에 저장된다. 기존 공유용 JavaScript 키와 구별한다. 키를 채팅이나 Git에 올리지 않는다. 서버 업데이트 후 로그인 페이지를 새로고침한다.
4. 기존 회원은 이메일로 로그인한 뒤 마이페이지에서 암호를 다시 확인하고 연결한다. 처음부터 간편 가입을 완료하면 별도 계정이 생긴다. 같은 이메일로 자동 병합하지 않는다.
5. 개인 테스트용 [Tailscale Windows](https://tailscale.com/download/windows)를 설치하고 개인 무료 계정으로 로그인한다. 기기 이름에 실명이나 민감한 정보가 있다면 HTTPS 인증서 발급 전에 변경한다. Check-Invite-Address.cmd를 열어 실제 주소와 콜백을 확인한다. 이 단계는 공개하지 않는다. 호스트 이름만 공유하면 된다.

| 카카오 앱 메뉴 | 로컬 | 공개 승인 후 추가할 값 |
|---|---|---|
| 앱 → 플랫폼 키 → JavaScript 키 → JavaScript SDK 도메인 | http://127.0.0.1:18388 | 도구 첫 줄의 HTTPS 주소 |
| 앱 → 제품 링크 관리 → 웹 도메인 | 외부 초대에 로컬 주소 사용 금지 | 같은 HTTPS 주소 |
| 앱 → 플랫폼 키 → REST API 키 → 카카오 로그인 Redirect URI | http://127.0.0.1:18388/api/v1/auth/kakao/callback | 도구의 REST callback 전체 |
| 제품 설정 → 카카오 로그인 | 사용 ON | 같은 앱 유지 |

공유용 키를 바꿀 때만 Set-Kakao.cmd와 client 빌드를 다시 진행한다. 로그인 키 파일은 API가 요청마다 읽는다. 공개 경로에 해시나 18387을 덧붙이지 않는다.

## 공개 승인 후에만 진행

[Tailscale Funnel](https://tailscale.com/kb/1223/funnel)은 개인 테스트에서 별도 도메인 구매 없이 기기의 ts.net 주소를 쓸 수 있다. HTTPS 인증서 이름은 공개 기록에 남는다. 기기와 네트워크 이름, 등록 상태를 유지하고 Windows에서 로그인 전에도 사용할 경우 Run unattended를 검토한다. 기기 인증 만료, 절전, 인터넷 단절, 대역폭 제한이 있다. PC가 꺼져 있으면 접속할 수 없다. 정식 서비스 전 이용 플랜과 개인정보 처리 조건을 다시 검토한다. [ngrok 무료](https://ngrok.com/docs/pricing-limits/free-plan-limits)는 개발 도메인을 제공하지만 브라우저 경고 페이지와 전송량 제한이 있다.

공개 범위는 추측하기 어려운 초대 링크와 카드 주소를 가진 사람에게 보이는 방 이름·노선·시각·인원, 초대받은 참가자의 가입·허용 계정 로그인·해당 방 API와 WSS·검토된 정적 자산이다. 초대를 전달받은 사람도 접근할 수 있다. 기존 로컬 회원은 외부 로그인 허용 목록에 등록된 경우만 이용 가능하다. 관리자·개발 서버·DB 포트·권리 미확인 원본 영상은 연결하지 않는다. 외부 화면에서는 일부 영상이 제한된다. 공개 전 개인정보 고지, 가입 처리 및 운영자 연락처를 실제 운영 조건에 맞게 검토한다.

1. 관리자와 공개 범위를 확인하고 명시적으로 승인한 뒤에만 진행한다. Tailscale의 MagicDNS, HTTPS와 Funnel 권한을 확인한다. 기존 Serve/Funnel 매핑이 있으면 덮어쓰지 않는다. 이 절차는 전용 443 매핑을 전제로 한다.
2. 프로젝트 폴더에서 PowerShell을 열고 아래 명령의 주소 부분을 도구가 표시한 실제 값으로 바꾼다. 일반 실행 바로가기로 먼저 로컬 서버를 실행한다. 18440이 다른 앱에 사용 중이면 중단한다.
```powershell
tailscale serve status
tailscale funnel status
node scripts/fixed-invite.mjs enable --allow-public-invitations "도구에 표시된 HTTPS 주소"
node scripts/start-desktop.cjs --no-browser
tailscale funnel --bg http://127.0.0.1:18440
```
3. 안내되는 Tailscale 권한을 검토한다. 18388, 18387, 13387을 직접 연결하지 않는다. 공개 포트는 HTTPS 443이다. 인증서와 DNS가 준비되면 server/.runtime/studio/fixed-invite.log에서 HTTPS and API verified를 확인한다. 게이트웨이는 로컬 API와 자신의 공개 응답을 주기적으로 검증한 뒤에만 ZKM_STUDY_PUBLIC_ORIGIN 유효 시간을 갱신한다. 끊어지면 갱신이 멈추고 재연결을 시도한다.
4. 위 표의 공개 값을 카카오에 추가한다. 기존 로컬 등록은 유지한다. 방을 열고 초대 링크, QR과 카카오 선택창을 확인한다. 휴대폰 데이터망에서 카드 수신, 로그인 후 같은 방으로 복귀, 수락, 인원 변경, 좌석과 공동 출발을 따로 확인한다. 공유창 표시만으로 전송 여부를 판단할 수 없다.
5. 재부팅 후 기존 0km 실행 바로가기를 연다. [Funnel --bg](https://tailscale.com/kb/1311/tailscale-funnel)는 설정을 유지하고 바로가기는 승인된 로컬 게이트웨이를 다시 시작한다. 호스트 이름이 변경되면 기존 연결을 중지하고 새 주소를 승인·등록한 뒤 초대를 다시 보낸다.
6. 중지할 때 전용 매핑임을 확인한 뒤 두 명령을 모두 실행한다. 다른 서비스가 사용하는 포트를 변경하지 않는다.
```powershell
tailscale funnel --https=443 off
node scripts/fixed-invite.mjs disable
```

## 인증 수명

### Windows에서 설정 파일 확인

설정 도구는 현재 사용자의 파일 접근 목록만 기록한다. 감사 목록이나 소유자를 변경하지 않는다. 비어 있는 임시 파일의 상속을 끊고 사용자 전용 권한을 검증한 뒤 값을 기록한다. 같은 폴더에서 교체하며 기존 파일이 있으면 해당 파일의 권한도 먼저 제한한다. 일반 PowerShell에서 아래 명령으로 값의 존재 여부와 권한만 확인할 수 있다. 기존 값이 있으면 다시 입력할 필요가 없다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/set-kakao-login.ps1 -Verify
```

이 PC에는 작업 세션이 끝나도 서비스가 유지되도록 Windows 작업 스케줄러에 `0km Studio - local launcher`를 등록했다. 현재 사용자 일반 권한의 수동 실행 작업이며 반복 일정과 자동 로그인은 없다. 평소에는 바탕화면의 기존 실행 바로가기를 사용한다. 터미널에서 복구하려면 `Start-ScheduledTask -TaskName '0km Studio - local launcher'`를 실행한다. 이 작업은 브라우저를 열지 않는다.

### 로그인 유지

기본은 세션 쿠키다. 선택하면 ZKM_REMEMBER_DAYS(기본 30, 범위 1~30) 동안 기기별 임의 토큰을 발급한다. 서버는 해시만 저장하며 복원 때 교체하고 최초 만료 시각은 연장하지 않는다. 공개 쿠키에는 Secure, HttpOnly, SameSite=Lax를 적용한다. 로그아웃·계정 전환 시 해당 기기의 자격을 폐기하고 비밀번호 재설정 시 모든 기기의 자격을 폐기한다. 공개 게이트웨이가 재시작되면 유효한 초대 링크로 다시 들어갈 수 있다. 초대가 만료됐으면 방장에게 새 초대를 요청한다. 카카오 자체 로그인 세션은 별도다.

외부 운영 전 카카오 앱 변경, 기기 분실, 연결 해제와 탈퇴에 대한 운영 절차를 정한다. 참고 문서는 [카카오 로그인](https://developers.kakao.com/docs/ko/kakaologin/rest-api)과 [카카오톡 공유](https://developers.kakao.com/docs/ko/tutorial/js-share)다.
