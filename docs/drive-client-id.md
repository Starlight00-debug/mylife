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

진행 후 원본/공개/배포 커밋과 Actions URL을 기록한다. `scripts/verify-google-client.mjs`는 배포 전 별도 예시 기록 프로필을 유지하고, 배포 후 승인된 PWA 업데이트에서 모든 기록의 완전 일치와 오프라인 재열기를 확인한다. Google 로그인 관찰은 추가로 생성한 별도 비로그인 컨텍스트에서 수행한다.

실제 OAuth 요청 URL에서는 ID를 가리고 scope·origin 등 필요한 파라미터만 증거로 보존한다. 실제 창에서는 로그인 폼과 오류 유무만 확인하며, 계정 입력/선택·동의·토큰 수신·Drive 백업/복원을 진행하지 않는다. 창이 열리는 것은 실제 인증 성공을 의미하지 않는다. 인증 후 권한 목록이나 반환 토큰 scope는 그 단계까지 진행하지 않으므로 미확인이다.

## 근거

- [GitHub vars 컨텍스트](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#vars-context)
- [Google Identity Services 토큰 모델](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
