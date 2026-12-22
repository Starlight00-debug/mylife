# mylife

아이폰에서 쓰는 개인 PWA입니다. 홈·운동·피아노 3개 탭으로 헬스, 골프 연습과 문제점/해결책, 피아노 연습을 기록합니다. 기록 원본은 IndexedDB이며 로그인 없이 오프라인으로 사용할 수 있습니다.

- [앱 열기](https://starlight00-debug.github.io/mylife/)
- [스마트싱스 제거·재배포 검증](docs/smartthings-removal.md)
- [현재 검증 보고](docs/verification.md) · [결정 기록](docs/decisions.md)
- [공개 이력 분리·Pages 배포 절차](docs/pages-deployment.md)

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run preview -- --host 127.0.0.1
```

미리보기는 http://127.0.0.1:4173/mylife/ 입니다. 다른 터미널에서 `npm.cmd run test:browser`를 실행하면 Chromium/WebKit 3탭·기록·백업·오프라인·업데이트 검증과 캡처가 생성됩니다. 필요하면 먼저 `npm.cmd exec playwright -- install chromium webkit`을 실행하세요. 테스트는 일회성 예시 프로필을 사용합니다.

DB v3는 기존 운동·골프·피아노 기록을 보존합니다. v1/v2 JSON 백업을 가져올 수 있으며 현재 버전에서 제거된 필드는 무시합니다. 새 백업은 현재의 10개 테이블만 포함합니다. 설정에서 JSON을 내보내고 복원할 수 있고, 덮어쓰기 전에는 로컬 안전 백업을 만듭니다.

Google Drive는 OAuth 웹 클라이언트가 필요합니다. 현재 공개 빌드는 저장소 변수 `VITE_GOOGLE_CLIENT_ID`를 사용하며 로그인 창 열림까지 확인했습니다. 실제 인증·동의·Drive 백업/복원은 아직 검증하지 않았습니다. [연결 검증 보고](docs/drive-client-id.md)를 참고하세요. 승인된 JavaScript 출처는 `https://starlight00-debug.github.io`입니다. 실제 ID와 비밀값을 저장소에 넣지 마세요.

Safari의 공유 → 홈 화면에 추가로 설치합니다. 새 버전 안내가 뜨면 작성 중인 기록을 저장하고 ‘앱 업데이트’를 누르세요. 이전 4탭 버전에서 처음 전환할 때는 온라인에서 앱을 한 번 연 뒤 열려 있는 mylife 창을 모두 닫고 다시 열어 업데이트를 적용하세요. 실제 iPhone 설치·Wake Lock·오디오·Google 인증은 실기기 확인이 필요합니다.

원본 작업 저장소와 공개 저장소는 개인정보 보호를 위해 커밋 SHA가 다릅니다. 원본의 기존 이력과 QA refs는 로컬에 보존하고, 원본에서 공개 main을 직접 push/pull/merge하지 않습니다. 공개용 복사본을 생성·감사한 뒤 main 하나만 fast-forward push하는 절차를 따르세요.
