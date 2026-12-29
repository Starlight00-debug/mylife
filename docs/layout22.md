# 화면 밀도·헬스 기록 개선 및 설정 제작 문구 (item 22)

오너가 QA1 생략과 GitHub Pages 배포를 승인한 변경입니다. 시작 시 원본 main은 `11a0e0c44638b083b53632b94a95906b5c387f15`였고 미커밋 변경은 없었습니다. 기존 사본은 수정하지 않고 새 위치의 고유 사본을 사용합니다.

## 바뀐 화면과 데이터 보존

- 공통 헤더·제목·카드·입력 간격을 축소했습니다. 홈 제목은 한 줄이며 main의 110px 중복 하단 여백을 없앴습니다. safe-area는 하단 탭에서 유지하며 작은 메트로놈 정지 표시와 탭은 스크롤 영역 밖의 기존 flex 흐름으로 공간을 차지합니다.
- 피아노 타이머의 시간/시작을 한 줄로 배치하고, 메트로놈 시작/정지와 오류를 BPM 바로 아래로 옮겼습니다. 소리·박자 엔진, Google 설정, 의존성은 바꾸지 않았습니다.
- 헬스 기록에 종목별 모든 세트의 무게×횟수 또는 시간·거리와 미완료 상태를 표시합니다. 현지 오늘 기록은 최신 시작 순으로 모두 펼치고 과거 기록은 접습니다. 저장 후 방금 기록으로 이동합니다. 입력 위 오늘 한 줄 요약은 독립적으로 펼쳐 초안을 보존합니다. 홈의 오늘 운동 버튼은 헬스 우선, 골프만 있으면 골프로 갑니다.
- 추가 목록·성장 선택·기록은 가슴/등/하체/어깨/팔/코어/유산소 뒤 기타 부위 순입니다. 종목 부위 관리에서 bodyPart만 바꿀 수 있고 과거 기록도 현재 부위로 묶습니다. 앞뒤 공백은 표시용 분류/중복 비교에서만 무시합니다. 기존 저장값은 일괄 변환하지 않습니다.
- 앱의 soft-delete 종목 이름도 과거 기록에 유지합니다. 종목 행 자체가 없는 외부/손상 데이터는 이름 복구가 불가능하므로 ‘종목 정보 없음’으로 세트를 보존합니다. DB 버전 3, 백업 형식과 관련 코드는 그대로입니다.
- 설정 마지막 카드 아래에 테두리 없는 짧은 구분선과 두 문구를 가운데 표시합니다: `Crafted in Orca, with Claude` / `mylife · since December 2026`. 다른 화면에는 넣지 않았습니다.

## 로컬 검증

- `npm.cmd test -- --maxWorkers=1 --testTimeout=30000`: 최종 6파일 **84개 통과**. 새 헬스 테스트 4개는 공백/미등록 부위/삭제 및 누락 종목/현지 날짜와 다중 오늘/현재 부위 재분류/미완료·유산소/구 DB 및 구 백업 왕복 보존을 검사합니다. PNG 검토 범위 회귀 4개도 추가했습니다. Windows 전체 이력 감사 fixture에 넉넉한 제한을 적용한 실행이며 CI의 기본 `npm test` 84개도 통과했습니다.
- `npm.cmd run typecheck`, `npm.cmd run build`, `node scripts/verify-pages-build.mjs`: 통과. 배포 빌드는 기존 Actions 변수의 ID를 사용하며 실제 값은 소스/문서에 복사하지 않습니다. `/mylife/` base·manifest·SW를 유지합니다.
- 빈 ID 빌드로 `npm.cmd run test:browser`: 기존 전체 시나리오 11개 통과. 3탭, 헬스/피아노/골프, JSON 복원, 설치 조건, 업데이트 적용, 오프라인 저장, WebKit smoke를 확인한 뒤 승인된 ID 빌드로 되돌렸습니다. 결과는 `layout22-evidence/existing-browser.json`입니다.
- `node tests/layout22-browser.mjs`: Chromium/WebKit, 390×844, 라이트/다크 모두 통과. 홈/헬스/골프/피아노/설정의 가로 넘침·제목/문구 잘림, 표시 버튼 높이 40px 이상과 입력 16px 이상을 검사했습니다. KST가 UTC와 다른 날짜를 사용해 오늘 정렬을 확인했고, 초안 펼치기/탭 이동 보존·유산소 저장 후 위치 이동·페이지 종료 후 재열기·오프라인 유지도 통과했습니다. Chromium에서 앱 음량 0으로 정지 표시 공간도 확인했습니다. 시스템 음량은 바꾸지 않았습니다.
- 피아노 첫 화면: 연습 시작 y=203.13~247.13px, 메트로놈 시작 y=401.13~446.13px로 스크롤 없이 보였습니다. 두 엔진/테마에서 동일했습니다.
- 제작 문구 실제 계산색: 라이트 rgb(91,105,95) / 배경 rgb(247,248,244), **5.42:1**; 다크 rgb(165,179,167) / 배경 rgb(23,35,29), **7.42:1**. WCAG sRGB 상대 휘도 공식으로 계산했고 두 문구 각각 한 줄, 13px/500/0.4px 및 12px를 확인했습니다. 탭 위 가림 없이 표시했습니다.

## 재현

`npm ci` 후 `npm run build`, `npm run preview -- --host 127.0.0.1`을 실행하고 `node tests/layout22-browser.mjs`를 실행합니다. 실제 사이트는 `PREVIEW_URL=https://starlight00-debug.github.io/mylife/`와 `EVIDENCE_NAME=deployed` 환경변수로 같은 시나리오를 실행합니다. 테스트는 별도 비로그인 컨텍스트의 예시 데이터만 사용합니다. `node tests/layout22-upgrade.mjs prepare`는 구버전 설치를 독립 Chromium 프로필에 보존하고, 배포 후 `verify`가 업데이트 전후 모든 테이블 일치와 브라우저 프로세스 종료 후 오프라인 재시작을 확인합니다.

## 배포와 실제 사이트 확인

첫 공개 감사는 생성 PNG의 압축 IDAT 바이트에서 이메일 모양 1건을 탐지해 중단했다. 공개 push 전에 개발1에게 보고했고, 경로·SHA256·email-value·정확한 IDAT 바이트 구간 모두 일치하는 최소 예외만 승인을 받았다. 해시와 검토 근거는 decisions.md에 기록했다. 추가 회귀는 동일 PNG의 경로 변경/내용 변경/다른 패턴/다른 위치를 차단하고 같은 파일 안 추가 ID·비밀값도 검출함을 확인한다. 전체 이미지나 폴더를 제외하거나 이메일 정규식을 약화하지 않는다. 원본 이력과 기존 사본은 보존했다.

공개 저장소는 https://github.com/Starlight00-debug/mylife, 실제 앱은 https://starlight00-debug.github.io/mylife/ 입니다. 공개 이력은 원본과 분리하고 트리·메시지·부모 순서·원본 refs 보존 및 전체 공개 감사를 통과한 main만 fast-forward했습니다. 원본 refs 공개·이력 재작성·force push는 하지 않았습니다. 사본 위치와 절차는 [Pages 절차](pages-deployment.md), 결정은 [decisions.md](decisions.md)를 따릅니다.

- 화면 구현 원본 `0f7edd49e4501044afabe32bed81d9632e4485cc`, 승인된 감사 보완 원본 `a9286cf48e476fdfa3eb002246b0daa16b802156` → 공개 `da40bce3fa233646b710336590efe68998f18bbf`. [첫 배포 Actions 52515499045](https://github.com/Starlight00-debug/mylife/actions/runs/52515499045) 성공.
- 실제 업데이트 검증 스크립트는 앱의 승인된 자동 새로고침과 수동 reload가 경합하는 `ERR_ABORTED`를 처리하도록 보완했습니다. 앱 동작 변경은 없습니다. 검증/증거 원본 `e061a565132730681813eb58babda3a6d41386b3` → 공개/최종 배포 `6679cec2fc3ff0dd1ac6f056dfec880904eacc3b`. [최종 Actions 52516058419](https://github.com/Starlight00-debug/mylife/actions/runs/52516058419)의 테스트·빌드·전체 공개 감사·Pages 배포 **모두 성공**입니다. `layout22-evidence/actions.json`에 각 단계 결과를 보존했습니다. 동일 앱 자산의 최종 배포 이후 실제 URL HTTP/manifest/SW 검사도 다시 통과했습니다.
- 새 사본은 `C:/Claudework/mylife_배포사본/layout22-20261229-app`, `layout22-20261229-reviewed`, `layout22-20261229-verified`의 서로 다른 새 폴더에 생성했습니다. 앞선 사본을 재사용하거나 이동·삭제하지 않았습니다. 원본 전체 감사 및 공개 32커밋/360 blob/179 추적 파일/10 빌드 파일 감사는 탐지 0건입니다. 승인된 정확한 Google ID 빌드 예외 1건과 검토한 PNG의 지정 구간만 별도로 기록합니다.
- 실제 URL에서 동일한 모바일 시나리오 **Chromium/WebKit 모두 통과**했습니다. 홈·헬스·골프·피아노·설정의 양테마 표시, 3탭, 기존 기록 상세/분류, 저장·종료·재열기, 오프라인과 정지 표시를 확인했습니다. `layout22-evidence/deployed.json` 및 16개 PNG가 실제 사이트 결과입니다. 로컬과 실제 캡처 바이트도 동일했습니다.
- `layout22-evidence/deployed-upgrade.json`: 구 설치 자산 `/mylife/assets/index-qSV2S0Zh.js` → 새 자산 `/mylife/assets/index-BToU_zRN.js`. 기존 예시 10개 테이블의 전체 행/설정이 바이트 기준 동일했고, 독립 persistent Chromium 프로필의 브라우저 프로세스 종료 후 **오프라인 재시작 통과**입니다. 실제 사용자 브라우저 데이터는 사용하지 않았습니다.
- `layout22-evidence/live-pwa.json`: 실제 HTTP 200, 로컬 승인 ID 빌드와 같은 자산, `/mylife/` manifest·서비스 워커 scope, 활성 controller 및 온라인 새로고침을 확인했습니다. 승인된 JavaScript 출처 `https://starlight00-debug.github.io`, Actions 변수 ID 및 `include_granted_scopes=false`는 유지했습니다.

## 캡처 전체 절대 경로 (실제 URL, 390×844)

| 화면 | Chromium 라이트 | Chromium 다크 |
|---|---|---|
| 홈 | `C:/Claudework/mylife/docs/layout22-evidence/chromium-home-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/chromium-home-dark-390x844.png` |
| 헬스 | `C:/Claudework/mylife/docs/layout22-evidence/chromium-gym-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/chromium-gym-dark-390x844.png` |
| 피아노 | `C:/Claudework/mylife/docs/layout22-evidence/chromium-piano-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/chromium-piano-dark-390x844.png` |
| 설정 | `C:/Claudework/mylife/docs/layout22-evidence/chromium-settings-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/chromium-settings-dark-390x844.png` |

| 화면 | WebKit 라이트 | WebKit 다크 |
|---|---|---|
| 홈 | `C:/Claudework/mylife/docs/layout22-evidence/webkit-home-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/webkit-home-dark-390x844.png` |
| 헬스 | `C:/Claudework/mylife/docs/layout22-evidence/webkit-gym-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/webkit-gym-dark-390x844.png` |
| 피아노 | `C:/Claudework/mylife/docs/layout22-evidence/webkit-piano-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/webkit-piano-dark-390x844.png` |
| 설정 | `C:/Claudework/mylife/docs/layout22-evidence/webkit-settings-light-390x844.png` | `C:/Claudework/mylife/docs/layout22-evidence/webkit-settings-dark-390x844.png` |

보고서 전체 경로는 `C:/Claudework/mylife/docs/layout22.md`입니다. 위 JSON과 CI 로그 링크가 명령·브라우저 증거이며, 최종 문서 전용 커밋은 앱 자산을 바꾸지 않고 Pages 워크플로의 docs 제외 규칙을 유지합니다. 최종 문서 원본/공개 SHA는 개발1 반환 보고에 별도 제공합니다.

## 미확인 범위

실물 iPhone의 홈 바·설치 앱 및 물리 키보드/음성입력 동작은 확인하지 않았습니다. 데스크톱 Chromium/WebKit 모바일 에뮬레이션과 자동 측정의 결과입니다. 실제 Google 로그인·계정 선택·동의·Drive 백업/복원·실제 기기 소리는 검증하지 않았고 시스템 볼륨/무음 설정도 바꾸지 않았습니다. 개인정보 감사는 패턴 검사와 생성한 예시 데이터 검토이며 모든 형태의 사적 데이터 부재를 수학적으로 보장하지 않습니다.
