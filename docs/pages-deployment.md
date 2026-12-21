# GitHub Pages 배포 · 개발1 item 7

오너가 `Starlight00-debug/mylife` 공개 저장소 생성과 GitHub Pages 배포를 승인했다. 초기 구현 item 5는 다시 열지 않았다. 서버 코드와 유료 서비스는 사용하지 않는다.

## 공개 전 점검과 이력 분리

- `C:/Program Files/GitHub CLI/gh.exe auth status`로 활성 계정 `Starlight00-debug`와 정상 인증을 확인했다. 토큰 값은 저장하지 않는다.
- GitHub API `GET /user`에서 id `279907018`, login `Starlight00-debug`를 확인했다. 검증한 noreply 주소를 저장소 **로컬** Git 설정에 적용했다. 전역 설정은 바꾸지 않았다.
- 최초 원본 main은 `9f687c4eb1071bfdaa649e787b3e0a0bd6f99a01`이며 기존 7개 커밋 메타데이터의 개인 주소 때문에 공개를 중단해 개발1에게 보고했다. 실제 주소는 문서·로그에 남기지 않는다.
- 개발1의 추가 승인에 따라 원본의 기존 이력·QA 브랜치·Orca 체크포인트 refs를 보존하고, 홈 밖의 새 임시 공개용 Git 복사본에서만 author/committer를 GitHub 계정명과 검증된 noreply로 치환한다.
- `scripts/publication-copy.py`는 fast-export의 `data N` 영역을 그대로 복사하므로 트리·파일·메시지 내용을 치환하지 않는다. 커밋 수·트리 ID·메시지 바이트·부모 순서 및 원본 refs 불변을 검증한다. 서명된 커밋/태그는 임의로 제거하지 않고 중단한다.
- 공개용 복사본에는 `refs/heads/main` 하나만 생성한다. 원본에는 GitHub 원격을 등록하지 않는다. 원본이나 공개용 저장소에서 mirror/all/tags/force push를 사용하지 않는다.
- 전체 이력 blob·메시지·태그·현재 추적 파일·dist를 `scripts/audit-publication.py`로 검사한다. 실제 Google OAuth ID, 토큰, 키, 개인 이메일 등은 값 대신 분류만 기록한다. package-lock의 공개된 서드파티 npm 사용중단 안내 연락처는 소유자 개인 데이터와 구분해 검토했다.
- 이미지와 테스트 문구는 앞선 자동 검증에서 생성한 예시 기록이다. 사용자 IndexedDB, JSON 백업 파일, 브라우저 개인 프로필은 저장소에 포함하지 않았다. `.env.example`은 빈 값이며 실제 `.env` 파일은 없다.

패턴 검사만으로 모든 종류의 비밀 부재를 증명할 수는 없다. 개인 주소 메타데이터는 공개용 복사본의 전체 이력을 다시 검사해 차단한다. 이메일 이외의 사적 데이터가 발견되면 push하지 않는다.

## 설정과 명령

`vite.config.ts`: base `/mylife/`, manifest id/scope/start_url `/mylife/`, 아이콘 `/mylife/...`, SW scope `/mylife/`, 오프라인 navigation fallback `/mylife/index.html`.

로컬 검증은 `VITE_GOOGLE_CLIENT_ID`를 빈 값으로 지정한 뒤 실행한다.

```powershell
$env:VITE_GOOGLE_CLIENT_ID=''
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node scripts/verify-pages-build.mjs
npm.cmd run preview -- --host 127.0.0.1
```

브라우저 전체 회귀 검증 기본 주소는 `http://127.0.0.1:4173/mylife/`다. 실제 배포 URL도 별도의 일회성 프로필로 검증하고 증거를 아래에 남긴다. Google 인증·실물 iPhone·스마트싱스 장면 검증은 별도다.

공개용 복사본 생성 예시 (대상 경로는 매번 새 빈 경로를 사용):

```powershell
python scripts/publication-copy.py --source C:/Claudework/mylife --destination C:/Claudework/mylife-publication-새이름 --account Starlight00-debug --noreply 279907018+Starlight00-debug@users.noreply.github.com --report docs/pages-copy-map.local
python scripts/audit-publication.py --repo C:/Claudework/mylife-publication-새이름 --require-public-identities --output docs/pages-public-audit.local
```

원본 SHA와 공개 SHA는 메타데이터·부모 SHA 차이로 달라진다. 원본에서 공개 main을 pull/merge하거나 공개 저장소에 원본 refs를 push하지 않는다. 향후 변경은 원본에서 정상 커밋한 후 새 공개용 복사본을 같은 도구로 생성하고, 기존 공개 main이 그 조상임을 확인한 뒤 **공개용 main만** fast-forward push한다. 기존 공개 원격에 다른 커밋이 있으면 보존하고 중단한다.

`.github/workflows/pages.yml`은 공식 최신 Actions 릴리스를 API로 확인해 SHA를 고정했다: checkout v7.0.1, setup-node v7.2.0, configure-pages v6.0.0, upload-pages-artifact v5.0.0, deploy-pages v5.0.1. Node 26에서 npm ci·typecheck·18개 테스트·build·경로 검사·전체 공개 이력 감사를 통과해야 dist만 배포한다. Google ID 환경변수는 명시적으로 빈 값이다. 문서만 변경된 push는 같은 산출물의 불필요한 재배포를 생략한다.

## 공식 근거

- [Vite GitHub Pages 배포와 base](https://vite.dev/guide/static-deploy#github-pages)
- [GitHub Pages custom workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [checkout 릴리스](https://github.com/actions/checkout/releases), [setup-node 릴리스](https://github.com/actions/setup-node/releases)
- [configure-pages 릴리스](https://github.com/actions/configure-pages/releases), [upload-pages-artifact 릴리스](https://github.com/actions/upload-pages-artifact/releases), [deploy-pages 릴리스](https://github.com/actions/deploy-pages/releases)

## 배포 결과

- 공개 저장소: https://github.com/Starlight00-debug/mylife
- 배포 URL: https://starlight00-debug.github.io/mylife/
- 승인된 JavaScript 출처: https://starlight00-debug.github.io
- 앱 배포 원본 커밋: `4f399e15d8dfc522d3eee7116c6feef6135bdd3b`
- 앱 배포 공개 커밋: `7452efe2886bd314e794eb29ab7f997797b57dff`
- Actions 실행: https://github.com/Starlight00-debug/mylife/actions/runs/50736389706
- build와 deploy 모두 success, 2026-12-21T05:36:08Z 완료. Pages source는 workflow이며 HTTPS 강제 활성 상태다.
- 공개 원격에는 main 하나만 push했다. 원본의 기존 7개 main 커밋과 다른 refs는 보존했다.

| 검사                                                          | 결과                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------- |
| 빈 VITE_GOOGLE_CLIENT_ID로 로컬 typecheck / build             | 성공                                                                |
| Vitest 기존 18개                                              | 로컬과 Actions 모두 통과                                            |
| /mylife/ 로컬 전체 브라우저 회귀                              | Chromium·WebKit, 375/390/430px 라이트·다크, JSON·오프라인 기록 통과 |
| 공개용 8개 커밋·103개 이력 blob·57개 추적 파일·10개 dist 파일 | 개인정보·비밀값·실제 OAuth ID 검출 0; 트리/메시지/부모 순서 일치    |
| Actions 전체 이력/빌드 재감사·경로 검사                       | 성공                                                                |
| 실제 HTTPS URL                                                | HTTP 200, 4개 탭 390×844 정상                                       |
| 실제 백업 화면                                                | ‘구글 클라이언트 ID가 설정되지 않음’ 표시                           |
| 실제 manifest·192/512 아이콘·활성 SW                          | HTTP 200, scope/start_url/id와 SW 모두 /mylife/                     |
| 온라인 새로고침                                               | 정상; SW controller 확인                                            |
| Chromium 설치 조건                                            | 오류 배열 0개                                                       |
| 로드 후 페이지 닫기 → 오프라인 새 페이지로 재열기             | 정상; 오프라인 기록 저장 후 새로고침 유지                           |
| 실제 URL의 Windows WebKit 모바일 스모크                       | 4탭 정상, 런타임 오류 0                                             |

온라인 홈과 오프라인 재열기 화면 PNG는 바이트가 동일했고, 모두 실제 렌더링된 화면이다. 이후 증거 문서만 추가한 커밋은 앱 산출물이 같아 paths-ignore로 재배포하지 않는다. 아래 매핑은 앱을 배포한 8개 커밋까지의 매핑이며, 후속 증거 문서 커밋의 원본/공개 SHA는 최종 작업 보고에 별도로 제공한다.

### 증거

- [원본 공개 전 사전 검사](pages-publication-audit.json), [원본 내용 감사](pages-source-content-audit.json)
- [공개용 내용/메타데이터 감사](pages-public-content-audit.json), [앱 배포 커밋 매핑](pages-commit-map.json)
- [Actions 실행·각 단계 결과](pages-actions-run.json), [이메일/토큰 값을 가린 Actions 로그](pages-actions-log.txt)
- [실제 URL 브라우저 결과](pages-live-results.json)
- [홈](pages-screenshots/1-home-390x844.png), [운동](pages-screenshots/2-workout-390x844.png), [피아노](pages-screenshots/3-piano-390x844.png), [기기](pages-screenshots/4-devices-390x844.png)
- [Google ID 미설정 안내](pages-screenshots/5-google-id-empty.png), [오프라인 재열기](pages-screenshots/6-offline-reopened.png), [오프라인 저장 유지](pages-screenshots/7-offline-saved-record.png), [실제 URL WebKit](pages-screenshots/8-webkit-live.png)

재현: `DEPLOYED_COMMIT`와 `WORKFLOW_RUN_URL`을 위 공개 앱 커밋/실행 URL로 설정하고 `node scripts/verify-deployment.mjs`를 실행하면 실제 사이트 검증과 스크린샷을 다시 생성한다. 일회성 브라우저 프로필의 예시 기록만 사용하며 서버나 다른 기기로 사용자 기록을 전송하지 않는다.

### 실행 환경의 로그인 안내

별도 Node REPL 실행 환경에서 로그 조회를 시도했을 때 다음 안내가 나와 그 호출을 중단했다. 실제 GitHub 인증이 확인된 기존 PowerShell gh 세션에서 로그 조회는 정상 성공했다. 새 로그인·토큰 발급 또는 환경변수 주입을 하지 않았고, 저장소 생성·설정·push는 확인된 PowerShell 계정으로만 수행했다.

```text
To get started with GitHub CLI, please run:  gh auth login
Alternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.
```

### 남은 외부 확인

실물 iPhone 홈 화면 설치·비행기 모드·Wake Lock·실제 오디오, Google OAuth 연결/Drive 왕복, 스마트싱스 장면/아이폰 단축어 실행은 별도 확인이 필요하다. 이번 공개 빌드는 OAuth ID가 비어 있으므로 Drive 연결을 제공하지 않는다. Google 설정 시 승인 출처를 위 origin으로 등록하고 ID를 빌드 환경에 제공하는 별도 변경이 필요하며 저장소에는 넣지 않는다. 개발 의존성 moderate 4개는 초기 보고와 동일하고 런타임 취약점은 0개다. PR은 만들지 않았다.

OAuth 승인된 JavaScript 출처는 `https://starlight00-debug.github.io`이며 경로 `/mylife/`를 붙이지 않는다. 이번 배포는 Google 클라이언트 ID 미설정 안내를 유지한다.
