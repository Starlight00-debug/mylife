# Drive 클라이언트 연결 QA 수정 1회차

최대 3회 중 1회차. 감사 도구와 검증만 변경하며 앱 소스와 OAuth 동작은 변경하지 않는다.

## 수정

Google OAuth client secret 접두사와 비어 있지 않은 JSON client secret 값의 탐지를 추가했다. 권장 사항인 refresh token 후보 탐지도 추가했다. 각 형태에 대해 빌드, 추적 소스, 삭제 후에도 남는 커밋 이력에서 비정상 종료 및 정확한 탐지 범위를 확인한다. 값은 런타임에 합성하며 실제 비밀값은 사용하지 않는다. 공개 ID 예외의 옵션/빌드 경로/정확한 값 일치 제한 및 기존 다른 탐지는 유지한다.

## 재현 명령

`npm.cmd test`, `npm.cmd run typecheck`, 승인된 저장소 변수를 환경에 전달한 `npm.cmd run build`, `node scripts/verify-pages-build.mjs`, `python scripts/audit-publication.py --allow-configured-google-client-id --output docs/qa1-source-audit.json`.

공개 복사본은 기존 publication-copy 절차로 main만 내보내고 noreply 메타데이터로 변환한다. 원본 refs는 보존한다. 공개 복사본에 빌드를 복사한 후 `--require-public-identities --allow-configured-google-client-id` 감사가 통과해야 push한다. force push는 사용하지 않는다.

브라우저는 `node scripts/verify-google-client.mjs --configured-baseline`으로 익명 모바일 컨텍스트에 합성 기록을 저장하고 배포 완료 신호 후 기록 일치, 3탭, 설정, manifest/SW, 오프라인 재열기를 검사한다. 별도 쿠키 없는 컨텍스트에서 연결 버튼을 눌러 로그인 창만 관찰하고 닫는다. 실제 로그인·계정 선택·동의·토큰·Drive 백업/복원은 수행하지 않는다.

## 결과

- 로컬 `npm.cmd test`: 3개 파일, 36/36 통과. 기존 26개에 경로별 비밀값 차단 9개와 빈 템플릿/짧은 접두사 허용 1개 추가.
- 로컬 typecheck/build와 Pages 경로 검사 통과. 원본 감사 `qa1-source-audit.json`, 개인정보 제거 공개 감사 `qa1-public-audit.json`: 탐지 0건, 승인 빌드 ID 1회만 허용.
- 앱 소스, Vite 설정, Actions 설정은 이전 승인 배포와 diff 없음. Actions 저장소 변수 연결 및 단일 drive.appdata 요청 설정을 유지한다.
- 원본 수정 커밋: `bae1bf60d16fe39fd7094acb82618ff2d912d11e`. 대응 공개/배포 커밋: `e271958bbf247254a4fdf31a9240de136379d8d0`.
- Actions: https://github.com/Starlight00-debug/mylife/actions/runs/50947691890
- 공개 저장소: https://github.com/Starlight00-debug/mylife ; 실제 URL: https://starlight00-debug.github.io/mylife/ ; 승인 JavaScript 출처: `https://starlight00-debug.github.io`.

원본과 공개 SHA 차이는 기존 개인 메타데이터를 공개용 별도 저장소에서만 noreply로 치환하기 때문이다. main 15개 커밋의 트리/메시지/부모 순서 보존과 원본 refs 불변을 확인했다. 이전 공개 main에서 fast-forward로 공개 main 하나만 push했다. 이후에도 원본에서 정상 커밋하고 새 공개 복사본을 만들어 감사/조상 확인 후 main만 push한다. 원본 refs와 공개 이력을 합치거나 force push하지 않는다.

패턴 감사는 모든 가능한 인코딩/변형/비밀값 부재를 증명하지 않는다. refresh token 후보는 형태만 검사하며 실제 토큰 유효성은 확인하지 않는다. 실제 로그인·계정 선택·동의·토큰 발급·Drive 백업/복원은 미확인이다.

## 배포 후 확인

- Actions build/deploy 모두 success. CI에서도 36개 테스트·typecheck·build·Pages 경로·전체 공개 이력/산출물 감사가 통과했다. 메타데이터 `qa1-actions.json`, 값 제거 로그 `qa1-actions-redacted.log`.
- 실제 URL의 390×844 익명 Chromium에서 설정의 Google 연결 버튼 표시, ID 미설정 안내 0개를 확인했다. manifest scope/start_url `/mylife/`, SW controller 및 update 확인 후 새로고침, 3탭, 오프라인 페이지를 닫고 다시 열기 통과.
- 배포 전 준비한 10개 저장소의 합성 기록 14개가 배포 후와 오프라인 재열기 후 모두 정확히 같았다. 사용자 프로필/개인 기록은 열지 않았다.
- 앱 번들이 같으므로 새로운 캐시 버전 전환은 발생하지 않았다. 이번 검증은 기존 SW의 update 확인·재로드·오프라인 유지 확인이며 새 앱 코드의 캐시 전환 시험과 구별한다.
- Google 쿠키 0개인 별도 컨텍스트에서 로그인 입력창이 열리고 입력값이 비어 있음을 확인했다. origin_mismatch/invalid_client 등 검사 대상 오류 0개. 실제 OAuth 요청과 로그인 창의 중첩 URL에 포함된 scope는 각각 drive.appdata 하나였다. include_granted_scopes 등 기존 동작은 변경하지 않았다.
- 로그인/계정 선택/동의/토큰 발급/실제 권한 동의 화면 및 Drive 백업·복원은 미확인이다. 로그인 창이 뜬 결과는 실제 인증 성공을 뜻하지 않는다.
- 구조화 증거: `drive-client-browser.json`. 직접 확인한 캡처: `drive-client-screenshots/1-configured-settings.png`, `2-offline-records-preserved.png`, `3-google-sign-in-popup.png` (동일 화면 파일은 기존 이미지와 바이트 동일).

QA 재현: publication-audit 테스트를 실행하면 runtime fixture를 임시 저장소에 생성해 3개 위치를 독립적으로 검사하고 삭제된 과거 blob만으로도 실패하는지 확인한다. 실제 URL 확인은 새 비로그인 컨텍스트에서 위 스크립트를 사용하고 배포 신호 파일에 성공 커밋/실행 URL을 전달한다. OAuth 창에서는 입력이나 버튼 진행 없이 관찰 후 닫는다. 실제 iPhone 설치/Google 인증 이후 동작은 이번 회차의 검증 범위 밖이다.
