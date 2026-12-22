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
