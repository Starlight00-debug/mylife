# Drive 클라이언트 연결 QA 수정 1회차

최대 3회 중 1회차. 감사 도구와 검증만 변경하며 앱 소스와 OAuth 동작은 변경하지 않는다.

## 수정

Google OAuth client secret 접두사와 비어 있지 않은 JSON client secret 값의 탐지를 추가했다. 권장 사항인 refresh token 후보 탐지도 추가했다. 각 형태에 대해 빌드, 추적 소스, 삭제 후에도 남는 커밋 이력에서 비정상 종료 및 정확한 탐지 범위를 확인한다. 값은 런타임에 합성하며 실제 비밀값은 사용하지 않는다. 공개 ID 예외의 옵션/빌드 경로/정확한 값 일치 제한 및 기존 다른 탐지는 유지한다.

## 재현 명령

`npm.cmd test`, `npm.cmd run typecheck`, 승인된 저장소 변수를 환경에 전달한 `npm.cmd run build`, `node scripts/verify-pages-build.mjs`, `python scripts/audit-publication.py --allow-configured-google-client-id --output docs/qa1-source-audit.json`.

공개 복사본은 기존 publication-copy 절차로 main만 내보내고 noreply 메타데이터로 변환한다. 원본 refs는 보존한다. 공개 복사본에 빌드를 복사한 후 `--require-public-identities --allow-configured-google-client-id` 감사가 통과해야 push한다. force push는 사용하지 않는다.

브라우저는 `node scripts/verify-google-client.mjs --configured-baseline`으로 익명 모바일 컨텍스트에 합성 기록을 저장하고 배포 완료 신호 후 기록 일치, 3탭, 설정, manifest/SW, 오프라인 재열기를 검사한다. 별도 쿠키 없는 컨텍스트에서 연결 버튼을 눌러 로그인 창만 관찰하고 닫는다. 실제 로그인·계정 선택·동의·토큰·Drive 백업/복원은 수행하지 않는다.

## 결과

검증 및 배포 결과는 아래에 기록한다.
