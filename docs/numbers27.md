# 공통 숫자 입력 1차 (item 27)

작업 시작 원본 main은 `f749d3ab6a110c41e79a7f69414d679bea937827`, 미커밋 변경은 없었습니다. 설계서 3.8 전체를 읽고 공통 숫자 입력만 구현했습니다. 빈칸 처리의 모호한 부분은 개발1을 통해 설계 답변을 받은 뒤 반영했습니다. 2차 유산소 필드·DB/백업 형식·Google 권한·오디오·별도 녹음/AI 작업 공간과 브랜치는 변경하거나 병합하지 않았습니다. 오너가 QA1 생략과 배포를 승인했습니다.

## 원인과 변경

배포 전 실제 URL의 새 숫자칸은 0으로 시작하고 첫 터치 선택 처리가 없었습니다. Chromium과 WebKit 모두 손가락 터치 후 실제 `keyboard.type('20')` 입력이 **020**으로 남는 것을 재현했습니다(`numbers27-evidence/baseline.json`). 기존 입력 핸들러의 `Number('') === 0`도 지운 칸을 즉시 0으로 되돌렸습니다.

`NumberInput`은 text 타입으로 선택 API를 지원하고 numeric/decimal inputmode와 기존 16px 이상 글씨를 유지합니다. 문자열 초안을 분리해 빈칸과 0.5 같은 소수를 유지하며 020은 20으로 정리합니다. 처음 focus 때 선택한 뒤 첫 터치 click과 다음 프레임에서도 보강하되, 같은 칸 재터치는 커서 이동을 따릅니다. 입력·blur·pointercancel·unmount는 예약된 선택을 취소합니다. 비동기 설정 저장의 오래된 숫자 응답이 현재 입력 중인 자릿수를 덮지 않게 합니다.

| 적용 파일 | 공통 입력 정의 |
|---|---|
| Gym | 무게/유산소 시간, 횟수/거리, 종목 휴식 |
| Golf | 연습 시간, 공 개수 |
| Piano | 곡 목표 BPM, 연습 시간, 연습 BPM |
| Settings | 기본 휴식 |
| Metronome | BPM |

총 10개 JSX 입력 정의에 적용했습니다. 범위 슬라이더·숫자 선택 목록·리듬 패턴은 기존 UI를 유지합니다. 새 세트/공 개수의 미입력 0만 빈칸과 placeholder 0으로 표시하며 저장/불러온 실제 0과 의미 있는 기본값은 유지합니다. 저장 후 새 입력 표시 상태도 초기화해 다시 연 0이 비지 않게 합니다.

설계 확정에 따라 빈 무게(맨몸)·미완료 횟수·유산소 시간/거리·골프 공 개수는 0으로 저장합니다. 완료한 근력 세트의 빈/0 횟수는 저장을 막고 **횟수를 입력하세요**를 표시하며 해당 칸으로 이동합니다. 나머지 필수/min/max는 유지합니다. 즉시 저장 설정/종목 휴식은 빈칸 동안 이전 저장값을 유지하고 blur에서 복원합니다. 메트로놈은 기존 빈칸 복원·20~300 보정·스핀과 오디오 동작을 유지합니다.

## 검증과 재현

- `npm.cmd test -- --maxWorkers=1 --testTimeout=30000`: 7파일 93개 통과(새 숫자 정규화/완료 횟수 회귀 9개 포함). 기존 구 DB/구 백업 왕복과 공개 감사 정책 테스트를 포함합니다.
- `npm.cmd run typecheck`, `npm.cmd run build`, `node scripts/verify-pages-build.mjs`: 통과. 배포 빌드는 기존 Actions 변수 ID를 사용합니다. 실제 ID를 소스/문서에 넣지 않습니다.
- `npm.cmd run test:browser`: 기존 11시나리오를 실행했습니다. 3탭/헬스/골프/피아노/JSON 복원/기존 BPM/설치 조건/업데이트 회귀를 확인합니다.
- `node tests/numbers27-browser.mjs`: Chromium/WebKit × 390×844 × 라이트/다크의 실제 touch 포인터·focus·click 순서와 선택 범위를 기록합니다. 키보드로 전체 선택을 흉내 내지 않고, tap 후 selectionStart/End를 검사하고 브라우저의 실제 입력으로 20/0.5/00020/지우기·blur·재터치 커서 이동을 확인합니다. 미완료/완료 0·빈 횟수의 서로 다른 저장 규칙, 저장된 0 재표시, 초안의 탭 이동 보존, 빠른 즉시 저장 숫자 입력, 골프 공 개수, 필수 연습 시간의 빈칸/범위 제한, BPM 빈칸 복원·보정과 피아노 목표 BPM도 검사합니다.
- 테스트 중 저장된 0 재열기가 새 입력처럼 비어 보이는 결함을 찾아 새 세트의 표시 전용 상태를 저장 후 지우도록 수정했습니다. 오류 안내/필드 이동은 React 렌더 뒤 animation frame에서 이루어지므로 브라우저 검사는 실제 focus 완료를 기다립니다.
- 첫 실제 배포 검증의 WebKit 다크에서 빠른 재진입 때 `90 → 90120` 한 건을 관찰했습니다. 별도 반복 10회는 재현되지 않았으므로 이를 일반 원인으로 단정하지 않습니다. 선택의 프레임 타이밍에만 의존하지 않게 첫 keydown/beforeinput에서도 선택을 보강하고, 재터치 시에는 이 보강 상태를 즉시 해제했습니다. 각 엔진/테마에서 빠른 `120 → 90` 10회씩, keydown 없는 실제 텍스트 삽입도 절반 섞어 검증합니다. 첫 시도 결과는 deployed-initial.json에 보존하며 최종 실제 URL 결과와 구분합니다.
- `node docs/verify-numbers27-upgrade.mjs prepare`는 구 배포 자산과 예시 기록을 별도 persistent Chromium 프로필에 보존하고, 배포 후 `verify`는 실제 업데이트·전체 테이블 동일·브라우저 프로세스 종료 후 재시작 보존을 검사합니다.
- 업데이트 검증 중 숨겨진 BPM 입력을 visible로 기다린 테스트 오류는 attached 확인으로 수정했습니다. `EXPECTED_ASSET`을 현재 dist/index.html의 모듈 경로로 지정하면 중간 버전이 아닌 정확한 최신 배포까지 확인합니다.
- 실제 URL 재현은 `PREVIEW_URL=https://starlight00-debug.github.io/mylife/` 및 `EVIDENCE_NAME=deployed` 환경변수로 동일 숫자 시나리오를 실행합니다. 모든 기록은 별도 비로그인 컨텍스트의 예시이며 실제 사용자 데이터/세션을 사용하지 않습니다.

## 관찰과 미확인

Windows WebKit에서 추가 오프라인 새로고침 중 `FetchEvent.respondWith received an error: TypeError: Load failed`를 관찰했습니다. 숫자 입력·저장·온라인 종료/재열기의 보존과 구분해 각 run의 offline 결과에 기록합니다. 오류를 성공으로 처리하지 않고 온라인 복구 후 기록 보존을 다시 확인합니다. Chromium 오프라인 결과와 실제 배포 이후 결과도 별도로 기록합니다. 이번 범위 밖인 서비스 워커 코드는 바꾸지 않았습니다.

실물 iPhone의 터치·소프트 키패드·Safari 및 설치 앱은 미확인입니다. 데스크톱 WebKit 모바일 컨텍스트에서 실제 포인터와 입력을 사용한 검증이며 실물 검증과 구별합니다. 실제 Google 로그인·계정 선택·동의와 시스템 음량 변경은 수행하지 않았습니다. 2차(item 28)는 작업하지 않았습니다.

## 배포·증거

원본/공개 이력 분리와 새 고유 공개 사본 절차는 [Pages 배포 절차](pages-deployment.md)를 유지했습니다. 원본 refs와 기존 배포 사본을 보존했고 main만 fast-forward했습니다. 별도 녹음/AI 브랜치를 읽거나 수정·병합하지 않았으며 2차(item 28)는 착수하지 않았습니다. QA1 요청도 하지 않았습니다.

| 구분 | 원본 main | 공개 main/배포 |
|---|---|---|
| 첫 구현 | `6a4693c1b512dc89b570225c94881c938d5d2bae` | `5f4043f1c37958bec28c8cc9414e6313dc203128` |
| 최종 첫 입력 보강 | `5f8ed1b1691656dd58a51928165d31de33090bd1` | `1156c1691f94d2a87d0d67bef18db612daf7baff` |

첫 Actions [52527829192](https://github.com/Starlight00-debug/mylife/actions/runs/52527829192), 최종 Actions [52529661959](https://github.com/Starlight00-debug/mylife/actions/runs/52529661959) 모두 성공했습니다. 최종 실행의 기본 `npm test` 93개·typecheck·build·Pages 경로 검사·전체 공개 감사·배포 각 단계는 `numbers27-evidence/actions.json`에 보존했습니다. 배포 SHA는 `1156c1691f94d2a87d0d67bef18db612daf7baff`이며 최종 문서 전용 원본/공개 SHA는 개발1 반환 보고에 별도로 제공합니다.

실제 앱 https://starlight00-debug.github.io/mylife/ 에서 최종 입력 검증을 다시 통과했습니다. `deployed.json`의 4 run은 각각 핵심 5시나리오와 빠른 10회 왕복(총 40왕복/80교체)을 통과했습니다. 첫 터치 후 선택 범위는 `[0,2,2]`, `[0,3,3]`, `[0,1,1]`(start/end/length), 포커스 상태의 재터치는 `[0,0,3]`으로 커서만 이동했습니다. 매 run의 실제 pointerType=touch·focus·click·keydown·beforeinput·input 순서와 선택 범위를 함께 남겼습니다. `keyboard.type` 외에 keydown 없는 `keyboard.insertText`도 사용했으며 JS 이벤트를 직접 조작해 선택을 흉내 내지 않았습니다.

최종 실제 URL의 Chromium/WebKit 양테마 **오프라인 재열기도 모두 통과**했습니다. 앞선 로컬/첫 배포 WebKit 오프라인 실패는 삭제하거나 성공으로 바꾸지 않고 이전 결과와 위 관찰 항목에 보존합니다. 한 번의 최종 성공을 실물 iPhone의 보장으로 일반화하지 않습니다. Chromium persistent 프로필은 구 자산 `/mylife/assets/index-BToU_zRN.js`에서 정확한 최신 `/mylife/assets/index-BV2Bd79x.js`로 갱신됐으며 기존 10개 테이블의 모든 행/설정은 바이트 기준 동일했습니다. 프로세스 종료 후 오프라인 재시작도 통과했습니다(`deployed-upgrade.json`). 실제 HTTP 200·manifest·활성 서비스 워커·로컬과 같은 자산 및 온라인 새로고침은 `live-pwa.json`에 기록했습니다.

새 사본은 `C:/Claudework/mylife_배포사본/numbers27-20261229-app`, `numbers27-20261229-touch`의 고유 새 폴더입니다. 기존 사본을 재사용·수정·이동·삭제하지 않았습니다. 공개 35커밋/400 blob/204 추적 파일/10 빌드 파일 감사는 탐지 0건이었고 최종 문서도 push 전에 다시 검사했습니다. 기존 승인 ID의 빌드 전용 정확 일치 예외와 이전 승인 PNG의 정확 구간 예외를 그대로 유지했으며 감사 정책을 바꾸지 않았습니다. 개인정보 감사는 패턴 검사이므로 모든 형태의 비밀 부재를 보장하는 것은 아닙니다.

보고서 전체 경로: `C:/Claudework/mylife/docs/numbers27.md`. 이벤트/검증 JSON과 캡처는 `C:/Claudework/mylife/docs/numbers27-evidence/`에 있습니다.

| 엔진/테마 | 초안·안내 캡처 | 저장·재열기 캡처 |
|---|---|---|
| Chromium 라이트 | `C:/Claudework/mylife/docs/numbers27-evidence/chromium-light-draft-390x844.png` | `C:/Claudework/mylife/docs/numbers27-evidence/chromium-light-saved-390x844.png` |
| Chromium 다크 | `C:/Claudework/mylife/docs/numbers27-evidence/chromium-dark-draft-390x844.png` | `C:/Claudework/mylife/docs/numbers27-evidence/chromium-dark-saved-390x844.png` |
| WebKit 라이트 | `C:/Claudework/mylife/docs/numbers27-evidence/webkit-light-draft-390x844.png` | `C:/Claudework/mylife/docs/numbers27-evidence/webkit-light-saved-390x844.png` |
| WebKit 다크 | `C:/Claudework/mylife/docs/numbers27-evidence/webkit-dark-draft-390x844.png` | `C:/Claudework/mylife/docs/numbers27-evidence/webkit-dark-saved-390x844.png` |
