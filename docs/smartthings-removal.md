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

| 배포/실제 검증           | 결과                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| 공개 URL                 | https://starlight00-debug.github.io/mylife/ HTTP 200, 3탭과 제거된 UI 부재 확인                          |
| 원본 앱 변경 커밋        | `f94036a368c6da09e6b37235a86015dbbf03ffbf`                                                               |
| 공개 앱 배포 커밋        | `62c135f69539cbc308d534ba7d54f3f62adfebee`                                                               |
| Actions                  | https://github.com/Starlight00-debug/mylife/actions/runs/50750696023 build/deploy success                |
| CI                       | typecheck/build·20개 테스트·전체 공개 이력/산출물 감사·경로 검사 통과                                    |
| 실제 URL Chromium/WebKit | 390×844 3탭, Google ID 미설정 안내, manifest/SW, 온라인 새로고침 통과                                    |
| 실제 설치 가능 조건      | Chromium 오류 배열 0개                                                                                   |
| 기존 프로필 SW 업데이트  | 구버전이 열려 있을 때 새 SW 대기 → 창 닫기 → 새 3탭 활성화                                               |
| 기존 프로필 DB           | native v20(Dexie v2) → native v30(Dexie v3), 11→10 테이블                                                |
| 값 보존                  | deviceButtons와 favoriteDeviceIds만 제외하고 나머지 모든 테이블의 전체 필드 값을 깊은 비교로 동일 확인 |
| 캐시                     | 이전 JS URL이 precache에서 사라지고 새 JS URL이 캐시됨                                                   |
| 기존 프로필 오프라인     | 재열기 → 이전 기록 확인 → 새 운동 기록 저장 → 새로고침 후 2개 세션 유지                                  |
| 런타임 오류              | 새 프로필 9개 검증과 기존 프로필 5개 업그레이드 검증 모두 0                                              |

공개용 앱 이력 10개 커밋·148개 blob·72개 추적 파일·10개 dist 파일에서 개인정보/비밀값/실제 OAuth ID 검출 0건이다. author/committer는 검증된 noreply이며 트리·메시지·부모 순서가 원본과 동일하고 원본 refs를 보존했다. 기존 공개 main에 fast-forward로 이어서 push했으며 원본에는 공개 원격을 등록하지 않았다. 후속 증거 문서만 추가한 커밋은 같은 앱을 다시 배포하지 않는다. 최종 원본/공개 문서 커밋 SHA는 반환 보고에 별도 제공한다.

Google ID는 빈 상태이며 승인된 JavaScript 출처는 https://starlight00-debug.github.io 이다. /mylife/ base·manifest id/scope/start_url·서비스워커 범위를 유지했다.

### 증거

- [원본 내용 감사](removal-source-audit.json), [공개본 전체 감사](removal-public-audit.json), [앱 커밋 SHA 매핑](removal-commit-map.json)
- [Actions 단계/결과](removal-actions-run.json), [이메일/토큰을 가린 실행 로그](removal-actions-log.txt)
- [실제 공개 URL 새 프로필 9개 검사](pages-live-results.json)
- [기존 설치 프로필 업그레이드 5개 검사와 before/after 전체 값](removal-upgrade-results.json) — 자동 생성한 예시만 포함
- [변경 전 4탭](removal-screenshots/upgrade-before-four-tabs.png), [변경 후 3탭](removal-screenshots/upgrade-after-three-tabs.png), [업데이트 후 오프라인 저장](removal-screenshots/upgrade-offline-saved.png)
- [공개 홈](pages-screenshots/1-home-390x844.png), [공개 운동](pages-screenshots/2-workout-390x844.png), [공개 피아노](pages-screenshots/3-piano-390x844.png), [공개 WebKit](pages-screenshots/8-webkit-live.png)

## 재현 및 제약

preview를 켜고 `npm.cmd run test:browser`를 실행한다. 공개 사이트는 `node scripts/verify-deployment.mjs`로 3탭·manifest/SW·Google ID 안내·오프라인을 확인한다. `scripts/verify-installed-upgrade.mjs`는 구버전 배포 상태에서 먼저 시작하고 성공한 새 배포 신호를 받아 같은 프로필의 상태를 비교하는 절차다. 이미 업데이트된 사이트에서 무작정 실행하면 구버전 전제 확인에서 중단한다.

실물 iPhone 홈 화면 설치/프로세스 수명·Wake Lock·실제 메트로놈 소리와 Google OAuth/Drive 왕복은 별도 실기기/외부 설정 확인 대상이다. 제거한 스마트싱스 설정은 오너가 더 이상 수행할 항목이 아니다. 기존 개발 의존성 moderate 4개는 유지되며 런타임 취약점은 0개다. 유료 서비스·서버 코드·원본 이력 재작성·force push·PR은 사용하지 않는다. QA1 검사는 개발1이 조율한다.

## 공식 근거

- [Dexie: 새 버전에서 테이블 null로 삭제](<https://dexie.org/docs/Version/Version.stores()>)
- [Dexie: 출시된 업그레이드 보존](https://dexie.org/docs/Tutorial/Design)
- [Vite PWA: 업데이트 대기와 오래된 precache 정리](https://vite-pwa-org.netlify.app/guide/prompt-for-update.html)
