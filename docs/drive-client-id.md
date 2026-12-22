# Drive 백업 클라이언트 ID 연결 · item 13 · 수정 0회

오너가 Drive API와 웹 OAuth 클라이언트 설정을 완료하고 저장소 변수 `VITE_GOOGLE_CLIENT_ID`를 등록했다. 승인된 JavaScript 출처는 `https://starlight00-debug.github.io`다. 실제 ID를 이 문서나 소스에 복사하지 않으며 클라이언트 보안 비밀은 사용하지 않는다.

## 최소 변경

- `.github/workflows/pages.yml`의 빈 값을 `${{ vars.VITE_GOOGLE_CLIENT_ID }}`로 연결했다.
- 공개 감사에 `--allow-configured-google-client-id` 옵션을 추가했다. 옵션을 명시하고 올바른 환경변수가 있을 때만 **빌드 파일**에서 정확히 같은 ID를 허용한다. 소스/전체 이력의 해당 ID, 다른 ID와 기존 토큰·키·개인 데이터 탐지는 계속 차단한다. 실제 허용값은 보고하지 않고 발생 건수만 남긴다.
- 앱 소스·DB 스키마·기존 기록 처리·요청 scope·3탭·PWA 경로는 변경하지 않았다. 원본 refs와 공개 main을 분리하는 절차를 유지하고 공개용 main만 fast-forward push한다.

## 로컬 검증

| 검사                                          | 결과                                                              |
| --------------------------------------------- | ----------------------------------------------------------------- |
| GitHub 인증/변수                              | Starlight00-debug 계정과 저장소 변수 존재/형식 확인; 값 출력 없음 |
| `npm.cmd run typecheck`                       | 통과                                                              |
| `npm.cmd test`                                | 기존 20개 + 감사 예외 회귀 6개 = 26개 통과                        |
| 승인된 변수를 환경에 넣고 `npm.cmd run build` | 통과                                                              |
| `node scripts/verify-pages-build.mjs`         | /mylife/ manifest·SW·3탭 관련 기존 빌드 조건 유지                 |
| 원본 소스/이력/빌드 감사                      | 승인된 ID는 빌드에서만 1건 허용, 나머지 검출 0                    |

감사 회귀는 명시 옵션 없는 ID 차단, 정확한 빌드 ID만 허용, 다른 ID 차단, 같은 ID의 소스/이력 포함 차단, 토큰 탐지 유지, 빈 설정 fail-closed를 확인한다. 테스트는 실제 ID 대신 런타임에 만든 예시 값과 격리된 임시 저장소를 사용한다.

## 배포 및 브라우저 검증

초기 변수 연결 배포의 원본 커밋은 `70cfa3400f4ebe6cd8453dcee9ece4165373be7f`, 공개 커밋은 `ed1b410d82ca301a793eb3fe821acf8fa315ee45`다. [Actions 실행 50939116827](https://github.com/Starlight00-debug/mylife/actions/runs/50939116827)의 build/deploy와 26개 테스트·전체 공개 이력/산출물 감사가 성공했다. 검증 선택자 보완 후 원본 `a84cca1917ca4968b2c6b389680406cc94d73087` / 공개 `3e33e65700998888ba9d4fc91530304ea4ef6ed9`를 배포했고 [최종 Actions 50940598287](https://github.com/Starlight00-debug/mylife/actions/runs/50940598287)도 build/deploy success다. 최종 배포 후 별도 비로그인 팝업 검증을 다시 통과했다. 후속 증거 문서 커밋의 SHA는 작업 반환 보고에 별도로 제공한다. `scripts/verify-google-client.mjs`는 배포 전 별도 예시 기록 프로필을 유지하고, 배포 후 승인된 PWA 업데이트에서 모든 기록의 완전 일치와 오프라인 재열기를 확인한다. Google 로그인 관찰은 추가로 생성한 별도 비로그인 컨텍스트에서 수행한다.

실제 OAuth 요청 URL에서는 ID를 가리고 scope·origin 등 필요한 파라미터만 증거로 보존한다. 실제 창에서는 로그인 폼과 오류 유무만 확인하며, 계정 입력/선택·동의·토큰 수신·Drive 백업/복원을 진행하지 않는다. 창이 열리는 것은 실제 인증 성공을 의미하지 않는다. 인증 후 권한 목록이나 반환 토큰 scope는 그 단계까지 진행하지 않으므로 미확인이다.

## 근거

- [GitHub vars 컨텍스트](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#vars-context)
- [Google Identity Services 토큰 모델](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

### 관찰된 결과

- 설정의 ID 미설정 안내가 사라지고 Google 연결 버튼이 표시됐다.
- 이전 v3 프로필의 10개 테이블 전체 값이 PWA 업데이트 전후 완전히 동일했고, 3탭·/mylife/ manifest/SW·오프라인 재열기가 유지됐다. 기록은 기존 격리 검증에서 만든 예시이며 사용자 데이터가 아니다.
- Google 쿠키가 0개인 새 컨텍스트에서 실제 accounts.google.com 로그인 창을 열었다. 빈 ‘Email or phone’ 식별자 입력란을 확인했으며 값을 입력하지 않았다.
- 실제 OAuth 요청 URL의 scope와 로그인 창 URL의 중첩 scope 모두 `https://www.googleapis.com/auth/drive.appdata` 하나였다. client_id는 승인된 변수와 정확히 일치했으며 증거에서는 값을 가렸다. 관찰한 창에서 origin_mismatch/invalid_client 등 설정 오류는 없었다.
- 첫 자동 검증은 입력란을 type=email로만 찾아 탐지 실패했지만 실제 창은 정상 로그인 폼이었다. Google 식별자 입력은 type=text였으며 name/id 기반 선택자로 고친 후 별도 비로그인 컨텍스트에서 재검증했다. 앱 코드나 OAuth 설정을 바꾸지 않았다.
- 실제 로그인·계정 선택·동의·토큰 반환·Drive 백업/복원은 수행하지 않았으며 인증 성공은 미확인이다. 권한 동의 화면의 목록과 반환 토큰 scope도 미확인이다.

### 증거

- [익명 프로필 기록 보존과 실제 요청/창 관찰 JSON](drive-client-browser.json)
- [ID가 설정된 백업 화면](drive-client-screenshots/1-configured-settings.png)
- [오프라인 기록 유지](drive-client-screenshots/2-offline-records-preserved.png)
- [입력하지 않은 실제 Google 로그인 창](drive-client-screenshots/3-google-sign-in-popup.png)
- [Actions 단계](drive-client-actions-run.json), [ID/이메일/토큰을 가린 Actions 로그](drive-client-actions-log.txt)
- [공개본 감사](drive-client-public-audit.json), [원본 내용 감사](drive-client-source-audit.json), [원본/공개 매핑](drive-client-commit-map.json)

현재 사이트의 로그인 창만 다시 확인하려면 승인된 ID를 로컬 프로세스 환경변수에 전달하고 `node scripts/verify-google-client.mjs --popup-only`를 실행한다. 이는 기존 상태 보존 기록은 유지하고 새 익명 컨텍스트의 팝업 관찰만 다시 기록하며, Google 입력·계정 선택·동의는 하지 않는다. 원본/공개 이력 분리·noreply·main만 fast-forward push 절차는 유지한다. 수정 회차는 0이며 QA1은 개발1이 조율한다.

### 최종 확인 범위

| 항목                                              | 결과                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| 앱 src 변경                                       | 0; 실제 기능 변경은 기존 ID 환경변수 활성화뿐                           |
| 최종 CI                                           | typecheck/build, 기존20+감사6=26개, 공개 이력/빌드 감사 통과            |
| 승인된 공개 ID                                    | 빌드 내 정확히 일치하는 1건만 허용; 소스/다른 ID/비밀값 탐지 유지       |
| 익명 프로필 기록                                  | 10개 테이블 전체 값/ID/타임스탬프 동일, DB native version 30 유지       |
| PWA                                               | 승인 업데이트, /mylife/ manifest/SW, 3탭과 오프라인 재열기 통과         |
| 설정 안내                                         | 미설정 문구 없음, Google 연결 버튼 표시                                 |
| Google 창                                         | accounts.google.com/v3/signin/identifier, 빈 식별자 입력란, 시작 쿠키 0 |
| 요청 URL scope                                    | drive.appdata 1개; ID는 승인 변수와 일치                                |
| 실제 창 URL의 scope                               | 중첩 URL에서 동일한 drive.appdata 1개 확인                              |
| origin_mismatch / invalid_client                  | 관찰한 로그인 창에서 없음                                               |
| 실로그인·계정 선택·동의                           | 수행하지 않음                                                           |
| 실제 인증 성공·반환 토큰 권한·동의 화면 권한 목록 | 미확인                                                                  |
| 실제 Drive 백업/복원                              | 수행하지 않음 / 미확인                                                  |

검증은 Windows Chromium의 격리 컨텍스트에서 수행했다. 실제 iPhone 인증이나 Google 계정별 허용/동의 이후 동작을 확인한 것으로 해석하면 안 된다.
