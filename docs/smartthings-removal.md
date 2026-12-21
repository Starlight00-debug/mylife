# 스마트싱스 제거 및 재배포 · item 10 · 수정 회차 0

기준은 `C:/Claudework/docs/mylife/mylife_설계서.md` 맨 위의 2026-12-21 변경 메모다. 이전 기기/단축어 기능은 무효이며 현재 앱은 홈·운동·피아노 3탭이다. 골프 연습·문제점·해결책·결과와 타임라인은 유지한다.

## 변경

- 기기 탭, 홈 즐겨찾기, 단축어 안내·실행 URL·편집 코드와 관련 스타일을 삭제했다.
- DB v3에서 `deviceButtons`를 명시적으로 삭제하고 해당 기능의 `favoriteDeviceIds` 설정만 제거한다. 운동/골프/피아노/나머지 설정·ID·날짜·타임스탬프·소프트 삭제를 보존한다.
- 출시된 v1/v2 스키마를 호환용으로 유지한다. 신규 설치는 곧바로 v3의 10개 테이블을 생성하며 제거된 기능은 초기화하지 않는다.
- 백업 v1/v2/v3을 가져올 수 있다. 과거 `deviceButtons`는 값의 형식과 관계없이 무시하고 관련 즐겨찾기 설정도 제외한다. 새 JSON과 Drive 백업, 복원 전 안전 백업은 현재 테이블만 내보낸다. 기존 외부/로컬 백업 파일은 지우지 않는다.
- PWA 업데이트는 사용자에게 저장 후 적용하도록 안내한다. 승인 후 대기 SW를 활성화하고 재열며, 작성 중인 기록을 자동 새로고침으로 잃게 하지 않는다. 기존 4탭 버전은 이 안내가 없으므로 온라인 갱신 후 열린 mylife 창을 모두 닫고 다시 열면 새 버전이 활성화된다.

## 로컬 검증

| 명령 / 시나리오                                     | 결과                                                              |
| --------------------------------------------------- | ----------------------------------------------------------------- |
| 빈 `VITE_GOOGLE_CLIENT_ID`, `npm.cmd run typecheck` | 오류 0                                                            |
| `npm.cmd test`                                      | 20개 통과                                                         |
| `npm.cmd run build`                                 | 성공; /mylife/ manifest·SW 유지                                   |
| `node scripts/verify-pages-build.mjs`               | 경로·아이콘·SW·제거된 UI 실행 문자열 부재 확인                    |
| `npm.cmd run test:browser`                          | Chromium/WebKit 390×844 3탭, 골프/헬스/피아노/JSON 회귀 통과      |
| 375/390/430px light/dark                            | 3탭 가로 넘침 없음                                                |
| 오프라인 재열기·기록 저장·새로고침                  | IndexedDB 유지                                                    |
| 로컬 SW의 일시적 테스트 revision                    | 업데이트 안내 → 승인 → 재열기 통과, 테스트 후 원래 SW 바이트 복원 |

단위 회귀에는 v1/v2 과거 JSON의 제거 필드 무시·관련 설정 제외·v3 출력, 실제 IndexedDB v1→v3 및 v2→v3 업그레이드, 전체 나머지 테이블/관계/ID/메타데이터 보존 비교, 기존 1RM·주별 집계·소프트 삭제·백업 원자적 롤백·Drive 모의 API를 포함한다.

- [로컬 브라우저 결과](browser-results.json)
- [홈](screenshots/01-home-390x844.png), [운동](screenshots/02-workout-390x844.png), [피아노](screenshots/03-piano-390x844.png)
- [골프 타임라인](screenshots/05-golf-timeline-390x844.png), [설정](screenshots/06-settings-390x844.png), [WebKit](screenshots/07-webkit-390x844.png)

## 실제 설치 업데이트와 배포

재배포 전부터 실제 공개 4탭/v2 앱의 일회성 Chromium 프로필을 유지한다. 이 프로필에는 자동 생성한 예시 운동·피아노·골프와 관계 데이터를 넣었으며 개인 브라우저/실사용 기록을 사용하지 않았다. 재배포 후 `registration.update()` → 대기 중인 SW 확인 → 구버전 창 닫기 → 새 3탭/v3 → 이전 JS 캐시 제거 → 나머지 DB 값 완전 일치 → 오프라인 재열기·새 기록 저장을 비교한다.

배포와 실제 업그레이드 결과는 진행 후 여기에 기록한다. 공개 주소는 https://starlight00-debug.github.io/mylife/ 이며 Google ID는 비운다. 원본 main과 다른 refs는 보존하고, 별도 공개용 main을 기존 공개 이력에 fast-forward로 이어 붙인다. 실제 개인 이메일·비밀값·OAuth ID가 공개본에 없는지 전체 재감사 후 push한다.

## 재현 및 제약

preview를 켜고 `npm.cmd run test:browser`를 실행한다. 공개 사이트는 `node scripts/verify-deployment.mjs`로 3탭·manifest/SW·Google ID 안내·오프라인을 확인한다. `scripts/verify-installed-upgrade.mjs`는 구버전 배포 상태에서 먼저 시작하고 성공한 새 배포 신호를 받아 같은 프로필의 상태를 비교하는 절차다. 이미 업데이트된 사이트에서 무작정 실행하면 구버전 전제 확인에서 중단한다.

실물 iPhone 홈 화면 설치/프로세스 수명·Wake Lock·실제 메트로놈 소리와 Google OAuth/Drive 왕복은 별도 실기기/외부 설정 확인 대상이다. 제거한 스마트싱스 설정은 오너가 더 이상 수행할 항목이 아니다. 기존 개발 의존성 moderate 4개는 유지되며 런타임 취약점은 0개다. 유료 서비스·서버 코드·원본 이력 재작성·force push·PR은 사용하지 않는다. QA1 검사는 개발1이 조율한다.

## 공식 근거

- [Dexie: 새 버전에서 테이블 null로 삭제](<https://dexie.org/docs/Version/Version.stores()>)
- [Dexie: 출시된 업그레이드 보존](https://dexie.org/docs/Tutorial/Design)
- [Vite PWA: 업데이트 대기와 오래된 precache 정리](https://vite-pwa-org.netlify.app/guide/prompt-for-update.html)
