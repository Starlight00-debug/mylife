# mylife

아이폰에서 쓰는 개인 PWA. 운동·골프 연습·피아노 기록은 IndexedDB에 저장하고, 기기는 아이폰 단축어로 실행합니다. 로그인 없이 오프라인으로 기록할 수 있습니다.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1
```

미리보기: http://127.0.0.1:4173/mylife/. PowerShell 실행 정책이 npm.ps1을 차단하는 환경이므로 npm.cmd를 사용합니다. 운영 서버 코드는 없으며 `dist`만 정적으로 호스팅합니다.

브라우저 회귀 검증 (preview를 다른 터미널에서 켠 뒤):

```powershell
npm.cmd exec playwright -- install chromium webkit
npm.cmd run test:browser
```

독립된 임시 브라우저 컨텍스트에 예시 기록을 만들고 검사합니다. 개인 브라우저의 기록은 건드리지 않습니다. 증거는 [브라우저 결과](docs/browser-results.json), [화면 캡처](docs/screenshots), [검증 보고](docs/verification.md)에 있습니다.

홈에서 빠른 기록을 시작하고, 운동에서 헬스/골프를 바꿉니다. 피아노는 타이머 종료 후 기록을 저장합니다. 골프는 ‘문제점 관리’에서 문제와 해결책을 만든 뒤 연습마다 선택하고 결과를 남깁니다. 설정의 JSON 내보내기로 로그인 없이 백업할 수 있습니다. 복원 전 기록은 별도 로컬 안전 백업에 남습니다.

Google Drive 사용은 오너의 OAuth 웹 클라이언트와 승인된 JavaScript 출처가 필요합니다. Google Drive API를 활성화하고 `VITE_GOOGLE_CLIENT_ID`를 **빌드 환경**에 설정한 뒤 다시 빌드하세요. 실제 ID나 비밀값을 커밋하지 마세요. 이 앱은 클라이언트 비밀값을 사용하지 않습니다. 설정이 없으면 Drive 안내만 표시하며 다른 기능은 정상 작동합니다. 자동 백업은 앱 시작·전면 복귀 시 하루 한 번 시도하며, 브라우저 정책에 따라 Google 재연결이 필요합니다.

스마트싱스에서 장면을 만들고 아이폰 단축어에서 연결하세요. 앱 버튼의 단축어 이름과 실제 단축어 이름을 일치시켜야 합니다. 기기 상태 조회와 Apps Script는 구현하지 않았습니다.

아이폰 설치는 오너가 선택한 HTTPS 호스팅에서 Safari 공유 → 홈 화면에 추가로 진행합니다. 오너가 GitHub Pages 배포를 승인했습니다. 배포와 공개 이력 관리 방법은 [배포 보고서](docs/pages-deployment.md)를 확인하세요. 실제 아이폰 설치·Google 인증·장면 실행 확인은 [검증 보고](docs/verification.md)의 오너 확인 항목을 따릅니다.

- [결정 기록](docs/decisions.md)
- [Google Drive 앱 데이터 공식 문서](https://developers.google.com/workspace/drive/api/guides/appdata)
- [Vite PWA 서비스워커 공식 문서](https://vite-pwa-org.netlify.app/guide/service-worker-strategies-and-behaviors)

공개 주소: https://starlight00-debug.github.io/mylife/ · OAuth 승인 JavaScript 출처: https://starlight00-debug.github.io. 현재 배포는 Google 클라이언트 ID를 비워 두므로 JSON 백업을 사용합니다.

원본 작업 저장소와 공개 저장소는 개인정보 보호를 위해 커밋 SHA가 다릅니다. 원본에서 공개 main을 직접 push/pull/merge하지 말고 [공개용 복사본 생성·감사 절차](docs/pages-deployment.md)를 따르세요. 기존 원본 이력과 QA refs는 로컬에 보존합니다.
