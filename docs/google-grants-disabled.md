# Google 누적 권한 요청 해제 (item 15)

별도 변경 QA 수정 회차 0/3. 제품 변경은 GIS TokenClientConfig 타입과 초기화의 `include_granted_scopes: false` 두 줄뿐이다. 요청 scope는 기존 `https://www.googleapis.com/auth/drive.appdata` 하나를 유지한다. 의존성·감사 정책·Actions 변수·그 밖의 OAuth 설정은 변경하지 않는다.

이유: 같은 Google 프로젝트의 기존 승인 권한이 합산되지 않도록 오너가 명시 요청했다. [Google 공식 TokenClientConfig 문서](https://developers.google.com/identity/oauth2/web/reference/js-reference#data-type-tokenclientconfig)의 false 설정을 따른다. 실제 인증 후 반환 토큰의 권한은 이번 비로그인 검사로 확인할 수 없다.

회귀 테스트는 GIS에 전달되는 false 및 단일 scope를 확인한다. 브라우저 검증 도구는 실제 요청 URL 및 로그인 창의 중첩 URL 양쪽에서 false와 단일 scope를 단언한다. 별도 쿠키 없는 컨텍스트를 쓰고 계정 입력·선택·동의 없이 닫는다.

## 명령과 결과

- `npm.cmd test`, `npm.cmd run typecheck`, 승인된 저장소 변수 환경에서 `npm.cmd run build`, `node scripts/verify-pages-build.mjs`.
- `python scripts/audit-publication.py --allow-configured-google-client-id --output docs/grants-source-audit.local`.
- 기존 publication-copy 절차로 별도 공개 저장소의 main만 생성하고 원본 refs 불변 및 트리/메시지/부모 순서 보존 확인 후 `--require-public-identities` 감사. 이전 공개 main의 조상 관계와 원격 SHA 확인 후 main 하나만 fast-forward push. 원본 이력 재작성/refs 공개/force push 없음.
- 배포 후 `DEPLOYED_COMMIT`, `WORKFLOW_RUN_URL`, 승인 ID 환경에서 `node scripts/verify-google-client.mjs --popup-only`.

실제 로그인·계정 선택·동의·토큰 발급 및 인증 후 토큰 권한·Drive 백업/복원은 미확인이다. 실제 ID/개인 세션 정보는 기록하지 않는다.

## 배포 식별 및 로컬 검증

- 원본 기능 커밋 `677315792a26e6eeb5ce9bbfb7820274ea5658f3` → 개인정보 제거 공개/배포 커밋 `d2ef57e4c37e22e0ee70e5a7ff18e57ec31e7e5e`.
- [Actions 실행](https://github.com/Starlight00-debug/mylife/actions/runs/50951068080), [공개 저장소](https://github.com/Starlight00-debug/mylife), [실제 앱](https://starlight00-debug.github.io/mylife/).
- 로컬 3개 테스트 파일 37/37, typecheck, build 및 Pages base/manifest/SW 경로 검사 통과.
- 전체 공개 17개 커밋·소스·빌드 개인정보/비밀값 감사: 탐지 0건, 승인된 빌드 ID 1회만 허용. 기존 감사 정책 diff 없음.
- main의 트리/메시지/부모 순서 보존 및 원본 refs 불변 확인. 기존 공개 main `c3972fd823526725f4cf64dfe0e6f47829bbdf02`에서 main 한 개만 fast-forward push.

Actions build/deploy 모두 success이며 CI의 37개 테스트·typecheck·build·공개 감사도 통과했다. 이번 변경에서는 기존 기록 DB/스키마/다른 기능 코드를 변경하지 않았다.

## 실제 URL 비로그인 검사 결과

- 배포 후 390×844 Chromium의 새 컨텍스트에서 Google 쿠키 0개로 시작했다. 실제 앱의 설정 → Google 연결로 로그인 창을 열었고 입력창은 비어 있었다. origin_mismatch/invalid_client 등 검사 오류 0개, 페이지 오류 0개.
- 실제 OAuth 요청 URL의 `include_granted_scopes=false`, 로그인 창 URL에서 디코딩한 중첩 요청의 해당 값도 `false`였다. 양쪽 모두 true가 없고 scope는 `https://www.googleapis.com/auth/drive.appdata` 하나였다.
- `drive-client-browser.json`의 `popupVerificationDeployment`, `oauthRequests`, `popup`이 이번 배포의 구조화 증거이다. 기존 before/after 기록 보존·오프라인 필드는 이전 배포 증거로 유지되며 이번 최소 변경에서 재검사한 결과로 해석하지 않는다. `initialProbeIssue`도 과거 검사 도구 수정 이력이다.
- 캡처 `drive-client-screenshots/3-google-sign-in-popup.png`를 직접 확인했다 (기존과 같은 로그인 화면으로 바이트 동일). 로그인/계정 입력·선택/동의는 수행하지 않고 창을 닫았다. 실제 인증 성공 및 인증 후 토큰 권한은 미확인이다.

원본/공개 SHA 차이는 개인정보 제거를 위한 별도 공개 저장소의 noreply 메타데이터 변환 때문이다. 최종 문서 커밋도 같은 분리·감사·fast-forward 절차로 반영하며 문서만 변경하므로 workflow paths-ignore에 따라 앱 재배포는 추가로 발생하지 않는다.
