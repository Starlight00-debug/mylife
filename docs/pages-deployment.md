# GitHub Pages 배포와 공개 이력 관리

현재 앱은 홈·운동·피아노 3탭 / DB v3입니다. 최신 변경·배포·실제 업그레이드 증거는 [item 10 제거·재배포 보고](smartthings-removal.md)를 확인하세요. 이전 4탭 배포와 증거는 Git 이력에 보존합니다.

공개 저장소: https://github.com/Starlight00-debug/mylife

앱: https://starlight00-debug.github.io/mylife/

Google OAuth 승인 JavaScript 출처: https://starlight00-debug.github.io. Google ID는 저장소 변수로 전달합니다. [ID 연결 검증](drive-client-id.md)의 로그인 창 관찰과 미확인 범위를 확인하세요.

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

## 현재 배포 절차

원본에서 일반 커밋한 뒤 scripts/publication-copy.py로 `C:/Claudework/mylife_배포사본/<새 고유 폴더>`에 새 공개용 복사본을 생성합니다. 스크립트도 이 루트의 새 직계 하위 폴더만 허용합니다. 이곳으로 이동된 기존 사본은 삭제·수정·이동하지 않습니다. trees/messages/parent order와 원본 refs 보존 검사를 통과해야 합니다. 전체 감사는 scripts/audit-publication.py --require-public-identities로 실행하고, 공개용 main만 기존 공개 main에 fast-forward push합니다. 원본에는 공개 원격을 등록하지 않습니다. 원본에서 공개 main을 pull/merge하지 않고 reset/rebase/filter/force push를 하지 않습니다. SHA 차이는 작성자 메타데이터와 부모 SHA 치환에서 발생합니다.

.github/workflows/pages.yml은 Node 26에서 npm ci·typecheck·단위 테스트·build·경로 검사·전체 공개 이력/산출물 감사를 수행한 뒤 dist만 Pages에 배포합니다. 승인된 공식 Actions의 SHA 고정은 유지합니다. VITE_GOOGLE_CLIENT_ID는 저장소 vars 표현식으로 전달하고 base·manifest id/scope/start_url·SW는 /mylife/입니다. 문서/캡처만 바뀐 후속 push는 같은 앱 산출물을 다시 배포하지 않습니다.

실제 사이트의 Chromium/WebKit·온라인 새로고침·오프라인 재열기·저장 및 이전 설치 캐시 업그레이드 결과, 최신 원본/공개 앱 커밋과 Actions URL은 변경 보고서와 JSON/로그 증거에 기록합니다. 최종 증거 문서 커밋의 SHA는 작업 반환 보고에 별도로 제공합니다.

ID가 포함된 빌드를 감사할 때는 저장소 변수와 동일한 VITE_GOOGLE_CLIENT_ID를 로컬 프로세스 환경에 제공하고 --allow-configured-google-client-id를 명시합니다. 예외는 빌드 파일의 정확히 같은 ID에만 적용하며 실제 값은 소스/문서에 쓰지 않습니다. GitHub Actions에는 해당 옵션과 vars 연결이 반영되어 있습니다.
