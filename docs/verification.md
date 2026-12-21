# 구현 및 검증 보고 · QA 수정 회차 0

> 이 문서는 초기 로컬 구현 시점의 기록입니다. 이후 승인된 공개 배포는 [GitHub Pages 배포 보고](pages-deployment.md)를 확인하세요.

작업 위치는 `C:/Claudework/mylife`만 사용했다. 새 Git 저장소의 브랜치는 `main`이며 Orca 프로젝트도 folder에서 git으로 등록 전환했다. 원격 저장소·외부 배포·PR은 만들지 않았다. MRP는 수정하지 않았다.

기준 문서 전체를 읽고 구현했다.

- `C:/Claudework/docs/mylife/mylife_설계서.md` (2026-12-21 골프 변경본을 다시 읽음)
- `C:/Claudework/docs/mylife/mylife_개발지시서.md`
- 오너의 최신 골프 변경 지시를 우선 반영했다. 라운드 UI·현재 DB의 golfRounds 테이블은 없으며, 구형 v1 마이그레이션에서만 제거 대상으로 등장한다.

## 단계별 완료

| 단계 | 구현 결과                                                                                                                        | 커밋      |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 1    | Vite React TS, PWA·아이콘·safe area·다크 모드, 4탭, Dexie, JSON 내보내기/원자적 가져오기·복원 전 안전 백업                       | `985e73b` |
| 2    | 헬스 세션 편집·삭제, 종목 검색/생성, 근력·유산소 세트, 이전 세트 복사, 종목별 휴식, kg/lb, 1RM 및 기간별 그래프                  | `0169db9` |
| 3    | 곡 관리, 다중 곡 연습 기록, 타이머·일시정지·종료·Wake Lock 시도, Web Audio 메트로놈, 주별·곡별·연속 연습 통계                    | `9d8cef4` |
| 4    | 골프 연습·타이머·클럽별 공 수, 문제점 상태/분류, 해결책·출처·효과, 연습 결과 연결·타임라인, 주별/월별/문제 통계                  | `5fb4bcc` |
| 5    | 기본 단축어 7개, 이름·아이콘·분류·연결명 편집·순서 변경·삭제·추가, 홈 즐겨찾기 4개, 설정 안내                                    | `184b319` |
| 6    | GIS 토큰, drive.appdata만 요청, multipart/related 전체 백업, 페이지네이션·최근 10개 보관, 복원 전 Drive 백업, 하루 1회 자동 시도 | `b07b925` |

후속 검증 커밋에는 접근성 라벨, 복원 후 오래된 폼 초기화, 빠른 시작의 세트 초기화, 동시 설정 변경 직렬화, 실제 마이그레이션 테스트, API 모의 테스트와 캡처가 포함된다. 전체 범위는 최초 `985e73b`부터 최종 `main` HEAD까지이며 `git log --oneline --reverse`로 확인할 수 있다.

## 수행한 검증

| 명령/검사                                                              | 결과                                                                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `npm.cmd run typecheck`                                                | TypeScript 오류 0                                                                      |
| `npm.cmd run build`                                                    | 프로덕션 빌드 성공, manifest·registerSW·sw.js·workbox 생성                             |
| `npm.cmd test`                                                         | Vitest 18개 통과 (핵심 로직·마이그레이션·동시 설정 변경·Drive 모의 테스트)             |
| `npm.cmd run lint`                                                     | 종료 코드 0, 동기화 effect 등 비차단 경고만 있음                                       |
| `npm.cmd audit --omit=dev`                                             | 취약점 0                                                                               |
| `npm.cmd audit fix`                                                    | 개발용 Workbox/glob/minimatch 경로의 moderate 4개는 남음. 강제 major 하향은 하지 않음  |
| `npm.cmd run preview -- --host 127.0.0.1` + `npm.cmd run test:browser` | Chromium 390×844 시나리오와 WebKit 모바일 스모크 통과                                  |
| Chromium CDP `Page.getInstallabilityErrors`                            | 오류 배열 0개; manifest, standalone, scope, 192/512 PNG 실크기, 활성 SW, precache 확인 |
| 네트워크 강제 offline                                                  | 캐시에서 새로 열기 → 유산소 기록 저장 → 다시 새로 열어 IndexedDB 기록 유지 확인        |
| 375/390/430px × light/dark × 4탭                                       | 가로 넘침 없음                                                                         |

단위 검증은 Epley 1RM과 잘못된 값, 월/일 시작 주별 집계와 연말 경계·소프트 삭제, 11개 테이블의 한글·ID·관계·삭제 레코드 JSON 왕복, 복원 전 스냅샷, 실패 시 원자적 롤백, v1 JSON 및 실제 IndexedDB v1→v2 업그레이드를 포함한다. Drive는 **GIS/HTTP 모의 환경**에서 scope, 토큰 미저장, 페이지네이션, multipart/related, 10개 보관, 복원 순서, 동시 자동 백업 중복 방지와 401 처리를 검사했다.

브라우저 검증은 헬스 저장·세트 복사·폼 유지/초기화·그래프, 피아노 곡/타이머/연습 저장/메트로놈 제어, 골프 문제→해결책→연습 결과→상세 타임라인, 기기 편집/순서, JSON 다운로드/가져오기, 클라이언트 ID 미설정 안내를 포함한다. 라벨 연결과 기기 순서 변경 시 최신 연결명 보존, 복원 시 메트로놈 오디오 컨텍스트 정리 경합을 발견해 고치고 전체 시나리오를 다시 검증했다. 브라우저 설치 중 일시적인 EBUSY도 설치 완료 후 해소했다.

설치 가능 조건은 CDP와 생성물로 검사했다. 별도의 Lighthouse 점수나 실물 iPhone 인증 결과를 주장하지 않는다.

## 증거와 재현

- [최종 브라우저 결과 JSON](browser-results.json)
- [홈 390×844](screenshots/01-home-390x844.png)
- [운동 390×844](screenshots/02-workout-390x844.png)
- [피아노 390×844](screenshots/03-piano-390x844.png)
- [기기 390×844](screenshots/04-devices-390x844.png)
- [골프 문제 타임라인](screenshots/05-golf-timeline-390x844.png)
- [설정/백업](screenshots/06-settings-390x844.png)
- [WebKit 모바일](screenshots/07-webkit-390x844.png)
- 같은 폴더에 폭별 light/dark 캡처도 저장했다. 모든 캡처의 데이터는 검증용 예시다.
- [결정 기록](decisions.md)

QA는 `npm.cmd ci`, `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build`를 실행한다. 별도 터미널에서 preview를 켜고 `npm.cmd exec playwright -- install chromium webkit`, `npm.cmd run test:browser`를 실행하면 캡처와 JSON 증거가 재생성된다. 기본 URL은 `http://127.0.0.1:4173`; 다른 포트는 `PREVIEW_URL` 환경변수로 지정한다. 테스트는 임시 브라우저 프로필을 사용하므로 사용자 데이터에 영향이 없다.

## 외부 환경에서 남은 확인 / 오너가 할 일

1. 무료 정적 HTTPS 호스팅을 선택하고 `dist`를 배포한다. 이 작업에서는 배포하지 않았다. 루트/하위 경로용 상대 base를 사용한다.
2. Google Drive API를 활성화하고 OAuth **웹 애플리케이션** 클라이언트와 승인된 JavaScript 출처(호스팅 origin, 로컬 검증 시 실제 사용 중인 http://127.0.0.1:4173 origin)를 만든다. 필요 시 동의 화면/테스트 사용자를 설정한다. `VITE_GOOGLE_CLIENT_ID`는 빌드 환경에만 제공하고 비밀값은 사용하지 않는다.
3. 실제 Google 연결 → 백업 → JSON 별도 보관 → 앱 데이터 지우기 → 다시 연결 → Drive 복원을 확인한다. 토큰이 메모리에만 있으므로 새 실행/만료/팝업 정책에 따라 재연결이 필요하다. 자동 백업은 운영체제 백그라운드 작업이 아니라 앱 실행·전면 복귀 때의 시도다.
4. 스마트싱스 장면과 이름이 같은 아이폰 단축어를 만든다. 버튼에서 `shortcuts://run-shortcut?name=<인코딩된 이름>&x-success=<인코딩된 앱 주소>`를 연다. 실제 장면 실행·단축어 권한·자동 복귀는 실물 아이폰에서 확인해야 한다. 자동 복귀가 지원되지 않으면 단축어 마지막에 앱 URL 열기를 추가한다.
5. 실물 iPhone Safari에서 홈 화면에 추가 → 아이콘/standalone/safe area → 비행기 모드 재실행·저장 → 앱 재실행 후 유지, Wake Lock 지원과 실제 메트로놈 소리를 확인한다. Windows WebKit 스모크가 이 검증을 대신하지 않는다.

실제 iPhone/Google/스마트싱스 검증 전이므로 설계서 8장의 외부 환경 의존 완료 기준은 **확인 대기**다. 구현·로컬 자동검증을 완료한 결과로 개발1에게 반환하며, QA1 배정과 최대 3회 수정 조율은 개발1이 진행한다.
