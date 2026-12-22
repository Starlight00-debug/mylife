# 메트로놈 BPM·소리·리듬 (item 18)

설계서 3.4의 2026-12-22 보완에 맞춘 변경이며 QA 수정 0/3회이다. 메트로놈 외 기능·의존성·DB 스키마·백업 형식·OAuth·감사 정책은 변경하지 않는다.

## 원인과 확인 범위

- **BPM 확정 원인:** 기존 controlled number input이 onChange마다 30~240만 반영해 빈 문자열(숫자 변환 시 0)을 거부했다. 기존 공개 배포 390×844에서도 80을 지우면 80으로 돌아오는 현상을 재현했다 (`metronome-before.json`). 새 입력은 draft 문자열을 유지하고 완료/blur에서 20~300 보정, 빈 칸은 이전 확정 BPM으로 복귀한다.
- **소리의 코드상 확인 사실:** 기존 gain 최대 0.18, 강박 1100Hz/일반 740Hz의 짧은 사인파였으며 playback 세션/무음 media fallback 및 중단·화면 복귀 후 resume 처리가 없었다. 기존에도 시작 클릭에서 AudioContext 생성/resume은 했다. 따라서 사용자 제스처가 전혀 없었다고 단정할 수 없다. BPM 변경 시 효과 cleanup의 suspend/노드 중단 후 새 시계가 시작되어 재생 위상도 초기화되었다.
- **아이폰 무음의 확정 원인:** 미확인이다. 무음 스위치와 오디오 세션 경로, interrupted 상태, 물리 출력 환경은 가설이며 오너 실물 소리 검증 전에는 단정하지 않는다. 시스템 볼륨/무음 설정은 변경하지 않았다.

## 구현과 저장

시작 클릭에서 Context를 만들고 동기적으로 playback 세션을 설정한 뒤 resume을 호출한다. API가 없거나 playback 설정 실패 시 생성한 무음 PCM WAV를 audio loop로 재생한다. suspended/interrupted 및 화면/focus 복귀를 처리하며 정지/언마운트에서 타이머·노드·media·Context를 정리한다. 설정 변경은 단일 BeatClock이 다음 박부터 읽는다. 앞 박의 리듬을 중간에 잘라 새 리듬과 겹치지 않는다.

클릭은 2400/1800/1200Hz, peak gain 0.98/0.86/0.74, 30ms이다. 300BPM·박당 6음의 최소 간격 약 33.33ms보다 짧다. UI 음량 0~100과 기본 100을 지원한다. 모든 리듬은 스케줄링과 시각 막대가 같은 비율 정의를 사용한다. 여러 박 묶음은 첫 음만 강세로 반복한다.

기존 settings의 `metronome` 값 한 개에 BPM/박자/리듬/음량/직접 만든 리듬을 JSON으로 저장한다. 기존 백업 처리의 settings 포함을 그대로 사용하며 예전 백업에 값이 없으면 기본값으로 동작한다. DB/백업 스키마 변경은 없다. 원본/공개 Git 분리, noreply 변환, 전체 공개 감사, main만 fast-forward push 절차를 유지한다.

## 검증 방법

- `npm.cmd test`, `npm.cmd run typecheck`, 승인 Actions 변수 ID 환경의 `npm.cmd run build`, `node scripts/verify-pages-build.mjs` 및 기존 publication audit.
- `node scripts/verify-metronome.mjs --before`: 변경 전 실제 배포의 빈 칸 거부 재현 (업데이트 후 재현용이 아닌 당시 증거).
- `node scripts/verify-metronome.mjs`: preview 390×844 Chromium/WebKit의 입력·홀드·리듬·저장·기존 합성 데이터 보존 검사. 실제 배포는 `PREVIEW_URL=https://starlight00-debug.github.io/mylife/`로 같은 스크립트를 실행한다. 인증이나 개인 프로필을 사용하지 않는다.
- 실제 소스의 클릭 생성 함수를 Node 내장 type stripper로 읽어 Chromium OfflineAudioContext의 mono float PCM을 44.1/48kHz에서 각 3초 렌더링한다. 300BPM, 박당 6음, 3박 반복, 강박/일반/사이 음 및 음량 100/0을 검사한다. 각 샘플 절대값 최댓값과 abs≥1 샘플 수를 측정한다. 스피커/OS 믹서/아이폰 하드웨어 파형 측정과 구별한다.

공식 참고: [W3C Audio Session](https://www.w3.org/TR/audio-session/), [W3C Web Audio](https://www.w3.org/TR/webaudio/). playback 경로와 사용자 활성화 후 resume을 따른다. 무음 media fallback은 설계서의 지정 방식이며 실물 무음 스위치 효과는 별도 확인이 필요하다.

## 결과

- 최종 로컬 `npm.cmd test`: 4개 파일 53/53 통과 (기존 37개 + 메트로놈 16개). typecheck/build 및 Pages 경로 검사 통과.
- 단위 회귀: 빈 칸·범위 보정, 1.5초 가속 경계, playback/fallback과 interrupted 복귀 mock, 모든 기본 리듬의 시각 길이/음 시작 비율, 1-3-1 묶음 강세, 6/8 한 박, 다음 박/박 직전 미래 예약 교체, custom 유효성, 설정 백업 왕복 및 설정 없는 예전 백업.
- `metronome-browser.json`과 `metronome-screenshots/{chromium,webkit}-390x844.png`: 실제 터치 입력과 단일 ±1, 반복/가속, release/leave/cancel/blur/pagehide/hidden 중단, 음수/빈 칸/범위 보정, 편집 후 스핀, custom 저장/삭제, 설정 재로드, 기존 10개 저장소 합성 기록 14개 보존을 검사한다. 홀드의 마지막 렌더가 반영된 뒤 반복이 멈추는지 확인하며 약 100ms 반복 간격은 브라우저 이벤트 루프 지연의 영향을 받는다.

- 기존 전체 브라우저 회귀 통과: 헬스·골프·피아노·백업 왕복·반응형·3탭·PWA 설치 조건/업데이트·오프라인 생성/재열기·WebKit UI (`browser-results.json`). 이 기존 검사는 ID 미설정 안내를 검사하므로 ID 빈 빌드로 실행한 뒤 승인 ID 빌드로 복귀했다. 처음 ID 설정 빌드에서 안내를 기다린 실패는 이 테스트 전제 차이이며 숨기지 않는다.
- Chromium의 클릭 소프트웨어 파형: 44.1kHz peak `0.9799439907073975`, 48kHz peak `0.9800000190734863`, abs≥1 샘플 각각 0. 음량 0의 peak는 양쪽 모두 0. 최대치 약 98%이며 디지털 클리핑 없음. 물리 음압/장치별 리미터/아이폰 실제 출력은 측정하지 않았다.
- Windows에 설치된 Playwright WebKit은 AudioContext/OfflineAudioContext를 노출하지 않는다. 입력·스핀·저장·기존 기록 보존 UI는 검사하고 네이티브 오디오/파형은 미확인으로 표시한다. Chromium은 오디오 Context 한 개, 사용자 제스처 resume, media fallback 재생 호출, 일정한 재생 시각·중단 후 focus/visibility 복귀를 검사한다. playback API 분기와 interrupted 상태는 별도 단위 mock 검증으로 구분한다.

실물 아이폰에서 무음 스위치 on/off, 피아노 옆 청취 음량, 전화·앱 전환 후 복귀는 오너 확인이 필요하며 미확인이다. 실제 로그인/계정 선택/동의는 수행하지 않는다. 배포 커밋과 실제 URL 재검증은 아래에 기록한다.

## 배포

- 원본 기능 커밋 `d262453f8cecde659030d113236e03c972f56311` → 공개/배포 커밋 `a3cc798fb66f629d53ee6f1c9fb2459bbc453040`.
- [Actions 실행](https://github.com/Starlight00-debug/mylife/actions/runs/50971791210), [공개 저장소](https://github.com/Starlight00-debug/mylife), [실제 앱](https://starlight00-debug.github.io/mylife/).
- 공개 main 19개 커밋/소스/빌드 사전 감사 탐지 0건. 승인 ID 예외 1회만 빌드에 허용. 원본 refs 불변, 트리/메시지/부모 순서 보존 및 기존 공개 main의 fast-forward 확인.
- 업데이트/데이터 보존 재현: 배포 전에 `node docs/verify-metronome-upgrade.mjs`로 기존 실제 SW·합성 기록을 준비하고 배포 성공 후 `docs/metronome-deploy-ready.local`에 deployed=true와 성공 커밋/실행 URL JSON을 기록한다. 사용자 확인 업데이트 후 전체 레코드 일치와 오프라인 BPM 저장/재열기를 검사한다. 개인 프로필은 사용하지 않는다.

### 실제 배포 확인

- Actions build/deploy 모두 success. CI의 53개 테스트/typecheck/build/전체 공개 감사/Pages 경로 검사 성공 (`metronome-actions.json`).
- `PREVIEW_URL=https://starlight00-debug.github.io/mylife/ node scripts/verify-metronome.mjs` 실행으로 실제 배포의 Chromium/WebKit 390×844 입력·스핀·리듬 UI·설정 저장·기존 합성 기록 보존을 다시 확인했다. Chromium 실제 오디오 일정/복귀 및 OfflineAudioContext peak는 위 값과 같았다. WebKit 네이티브 오디오 미지원 제약은 그대로이다. 구조화 결과 `metronome-browser.json`, 캡처 `metronome-screenshots/`.
- **실제 기존 SW 업그레이드:** 이전 배포를 열어 두었던 별도 Chromium 컨텍스트에서 사용자 확인 업데이트를 적용했다. 이전 10개 저장소의 14개 합성 레코드 전체가 정확히 보존되었다. 오프라인으로 페이지를 닫고 새로 열어 새 메트로놈 BPM 137을 저장한 후 다시 닫고 열어 137 유지 및 기존 데이터 일치를 확인했다 (`metronome-upgrade.json`, `deployed-upgrade-offline-390x844.png`). 오류 0개. 사용자 개인 데이터나 로그인 세션은 사용하지 않았다.
- Google 변수·include_granted_scopes=false·단일 Drive scope, 원본/공개 분리 절차는 유지했다. 새 문서/증거만 추가하는 최종 커밋은 배포 커밋과 구별한다. 문서 전용 변경은 workflow paths-ignore로 추가 배포를 하지 않는다.

오너 확인 항목: 아이폰 홈 화면 PWA에서 앱 업데이트 후 무음 스위치 on/off 실제 클릭 소리, 음량 100의 피아노 옆 청취, 전화·앱 전환 복귀. 이 물리 장치 결과는 자동 검사로 확인하지 않았으며 소리 무음의 실물 원인은 여전히 가설이다.
