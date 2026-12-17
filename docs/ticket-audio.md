# 탑승권 절취와 공동 비행 복원

[Perforated Tear · everythingsounds](https://freesound.org/people/everythingsounds/sounds/198233/)의 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 녹음에서 0.440~1.035초를 발췌했다. 모노 변환, 고역과 저역 정리, 구간별 페이드와 레벨 보정, 속도 변조를 적용했다. 파생 영상에도 이 저작자 표시를 함께 제공한다. 원본 비행 영상과 로컬 차임은 별도 보관한다.

- 수정 전 개인 소스는 1e1ad3c296ac9c47bc2ff8786ceefce961c1a3eb, 개인 게시 백업은 stable/multiplayer-working-2026-12-17의 c934f2cea174eafddfa09a06bc5578be9f77a002다. 기존 웹 빌드는 atlas-beta-20261217.3이다.
- 복구 시 새 폴더에 백업 소스를 풀고 docs/private-versioning.md와 docs/private-beta.md에 따라 개인 미디어, 기존 비밀 설정과 DB에 연결한다. 기존 데이터를 초기화하지 않는다. 당시 API JAR의 SHA256은 7B5F8FB4F05C614EED661245B06B9D8296DD77220144AE5EC045B621A4FC8E0E이다.
- 개인 MySQL 13387, API 18387, 웹 18388을 사용한다. 외부는 고정 HTTPS와 18440 게이트웨이를 유지한다. 외부 변경은 client/dist의 새 해시 자산부터 복사하고 index.html을 마지막에 교체한다. Beta-Status.cmd와 Check-Invite-Address.cmd로 인증 전 차단과 응답을 확인한다.
- Check-Boarding.cmd는 PowerShell 7, 기존 Node 22 도구, Chrome, Java 21, 개발용 MySQL과 server/.runtime/check의 테스트 전용 invite.crt, invite.key를 사용한다. 자체 서명 localhost 인증서는 테스트에만 사용한다. 분리 포트는 13388, 18389, 18390, 18404다. 실행 전 client/dist를 빌드한다. 별도 운영자 설정이 필요한 검사는 일반 계정 테스트에서 생략된다.
