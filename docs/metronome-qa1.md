# 메트로놈 QA 수정 1회차 (item 18)

최초 QA 보고서의 필수 R-1 및 이후 설계 봇 확정 D-2/D-3를 같은 수정 1/3회차로 반영한다. D-1 원본 SHA 문자열 공개는 허용된 대로 유지한다. 비필수 O-1~O-6은 이번에 변경하지 않는다. 기존 소리 측정·실물 아이폰 미확인 한계도 유지한다.

## 수정

- R-1: 비선택 리듬 글자/막대를 고정 녹색에서 `var(--ink)`, 테두리를 `var(--line)`으로 변경한다. 선택 상태의 흰 글자 규칙은 유지한다.
- D-2: 박자 또는 리듬 ID 변경을 읽는 다음 박 경계에서 카운트와 묶음 위치를 0으로 초기화해 첫 강세로 시작한다. BPM만 바꾸면 위치를 유지한다. 미래 예약을 되감는 checkpoint에도 박자 값을 보존한다. 이미 울리는 박을 자르지 않으며 예정 경계 시각을 유지한다. O-1의 기존 드문 경계 지연은 별도 개선하지 않는다.
- D-3: 다른 탭 재생을 유지한다. 메트로놈 카드가 숨겨지거나 스크롤 밖으로 나가면 현재 BPM과 정지 버튼을 하단 탭 바로 위에 표시한다. 카드가 실제로 보이면 중복 표시하지 않는다. IntersectionObserver로 실제 가시 영역을 검사한다.
- 하단 정지 표시가 입력칸 위에 겹치지 않도록 앱을 세로 flex 구조로 구성해 콘텐츠 스크롤 영역·정지 표시·하단 탭에 각각 실제 공간을 배정한다. 탭 전환의 기존 맨 위 이동은 콘텐츠 스크롤 영역에 적용한다. 하단 탭의 safe-area padding 및 표시의 좌우 safe-area 여백을 유지한다. 정지 표시는 지속 상태를 제어할 뿐 DB/백업 스키마를 변경하지 않는다.

## 재현/검증

`npm.cmd test`, `npm.cmd run typecheck`, 승인된 Actions 변수 ID 환경의 `npm.cmd run build`, `node scripts/verify-pages-build.mjs`, 기존 공개 감사 절차를 실행한다.

`node scripts/verify-metronome-qa1.mjs`로 preview의 Chromium/WebKit, light/dark, 390×844에서 기본 7종과 custom 1종의 선택/비선택 실제 computed text/bar/background를 측정한다. sRGB 선형화 상대 휘도 대비 공식을 적용해 글자≥4.5, 막대≥3을 단언한다. 실제 CSS 색을 쓰므로 고정 색상 회귀를 검출한다. 각 리듬을 실제 선택하며 모든 상태를 측정한다.

같은 스크립트에서 박자 변경 후 다음 박 강세와 예약 간격, 홈·운동·설정·스크롤 밖에서 BPM 표시/정지, 보이는 카드의 중복 표시 부재, 콘텐츠와 표시/탭 영역 분리, 320/375/390/430 세로와 844×390 가로폭을 확인한다. 음량은 별도 익명 프로필의 앱 슬라이더만 0으로 설정하며 시스템 볼륨/무음은 바꾸지 않는다. Windows WebKit은 AudioContext가 없으므로 UI 재생 상태만 명시적 mock으로 검사하고 네이티브 오디오는 확인하지 않는다. Chromium은 실제 AudioContext 예약을 계측한다. Google 도메인은 차단하고 로그인하지 않는다.

배포 후 `PREVIEW_URL=https://starlight00-debug.github.io/mylife/`로 다시 실행한다. 구조화 증거 `metronome-qa1-browser.json`, 캡처 `metronome-qa1-screenshots/`.

## 결과

- `npm.cmd test`: 4개 파일 55/55 통과. 기존 53개 + 박자/리듬 재시작 및 예약 checkpoint 경계 보존 2개 추가. typecheck/build/Pages 경로 검사 통과.
- 기존 전체 브라우저 회귀 통과: 헬스·골프·피아노·백업 왕복·PWA 설치 조건/업데이트·오프라인 저장/재열기·light/dark 반응형·WebKit 3탭. 기존 검사의 ID 미설정 안내 전제에 맞춰 ID 빈 빌드로 검사한 뒤 승인 ID 빌드로 복귀했다.
- 실제 대비 (Chromium/WebKit 동일): 비선택 light **12.513545:1**, dark **11.179929:1**; 선택 light/dark **7.312391:1**. 막대도 currentColor이므로 같은 대비이며 모두 글자 4.5:1 및 막대 3:1 기준을 넘는다. 선택 상태 흰 글자 유지.
- `metronome-qa1-screenshots/{chromium,webkit}-{light,dark}-rhythms.png` 및 home/workout 모바일 캡처를 남겼다. 다크 홈의 작은 표시와 WebKit 다크 리듬 캡처를 직접 확인했다. 홈·운동의 마지막 컨트롤도 표시 위까지 완전히 스크롤할 수 있는지 검사한다.
- 기존 원본/공개 분리·noreply·main만 fast-forward 및 Google ID Actions 변수/include_granted_scopes=false를 유지한다. OAuth/의존성/DB/백업/볼륨·음색·오디오 복귀 정책 변경은 없다. 실제 로그인·시스템 볼륨/무음 변경은 하지 않았다.
