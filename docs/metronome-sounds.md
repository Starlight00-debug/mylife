# 메트로놈 소리 3종·체감 음량 (item 20)

오너 승인 범위만 변경하고 QA 요청 없이 자체 검증한다. 선택은 기존 settings의 metronome JSON에 sound 필드로 저장한다. 빠진 값/알 수 없는 값은 우드블록이며 DB/백업 스키마와 다른 기능, Google ID Actions 변수·단일 Drive scope·include_granted_scopes=false는 유지한다.

## 변경 전 실제 배포 기준

배포 `fdd78bd80c6dbe99905e5b5f4325e2725b3926b1`의 실제 오디오 소스를 `sound-baseline/deployed-metronome-audio.ts.txt`에 보존했다. 변경 전 실제 URL의 `index-CIMm0uvK.js`와 손대지 않은 로컬 배포 빌드의 SHA-256이 일치했다 (`ed2e69acdf17bb933ab8486f4ad709292a67bfc51a2f2926d69c57216f99ab9a`). 기준 소스 SHA-256과 원본 측정값은 `sound-baseline/measurements.json`에 있다. 실제 배포 JS 자체는 공개 ID가 들어 있으므로 소스로 복사하지 않고 해시만 남겼다.

## 동일 조건 전후 peak/RMS

Chromium OfflineAudioContext mono Float32, **48,000Hz, 앱 음량 100, 클릭 시작 0.020초, 측정 구간 [0.020, 0.220)초의 동일 9,600샘플**이다. 더 긴 소리에 유리하도록 측정 창을 바꾸지 않았다. 이전 실제 click 함수와 새 실제 click 함수를 각각 렌더링했다. RMS는 `sqrt(sum(x²)/9600)`, peak는 max(abs(x)), 클리핑은 abs(x)≥1 샘플 수이다.

| 소리     |    첫 박 peak / RMS |  보통 박 peak / RMS |  박 사이 peak / RMS |
| -------- | ------------------: | ------------------: | ------------------: |
| 변경 전  | 0.980000 / 0.110327 | 0.860000 / 0.096866 | 0.740000 / 0.083396 |
| 우드블록 | 0.980000 / 0.152972 | 0.860000 / 0.134124 | 0.740000 / 0.115123 |
| 전자음   | 0.980000 / 0.429402 | 0.860000 / 0.374759 | 0.740000 / 0.322462 |
| 종소리   | 0.980000 / 0.216477 | 0.860000 / 0.188438 | 0.740000 / 0.161935 |

9개 조합 전부 이전 역할보다 RMS가 크고 peak는 같다 (Float32 실제 최대 0.980000019). 클리핑 샘플은 모두 0이다. RMS 비율은 우드블록 약 1.38배, 전자음 약 3.87~3.89배, 종소리 약 1.94~1.96배이다. 이 비율은 **소프트웨어 PCM RMS**이며 실제 체감 음량 배수/아이폰 스피커 출력이나 청감 개선을 뜻하지 않는다.

## 합성·빠른 리듬·미리듣기

- 2~4kHz 사인 성분의 다른 조합과 엔벌로프로 우드블록 60ms·전자음 80ms·종소리 150ms를 만든다. 역할별 높이와 기존 0.98/0.86/0.74 peak를 유지한다. 고정 200ms 창의 실제 2~4kHz 에너지 비율은 99.83% 이상이다 (5Hz DFT bin/Goertzel, Parseval 에너지 비율).
- 다음 음 간격의 90% 이내로 버퍼 길이를 줄여 무음 여백을 둔다. 300BPM 16분은 최대 45ms 음 + 최소 5ms 여백, 1-3-1의 3음 부분은 최대 60ms 음 + 최소 약 6.667ms 여백이다. 기본/긴 간격의 nominal 길이는 위 값이다. 최대 6음 custom에서도 간격보다 짧음을 단위 검증한다.
- 실제 AudioBufferSource 렌더러로 각 소리의 300BPM 16분·1-3-1을 음량 100/0에서 각각 3초 합성했다. 모든 합성에서 예약 엔벌로프 겹침 0, 클리핑 0, 예약 여백 안 nonzero 샘플 0이다. 출력 0의 peak/RMS는 0이다. 소프트웨어상 분리 검증이며 실제 청감의 뭉개짐 여부는 미확인이다.
- 정지 중 선택은 한 번 미리듣고 끝나면 Context를 닫는다. 빠른 재선택은 이전 audition을 종료하며 시작 버튼도 audition을 종료한다. 재생 중에는 별도 audition/새 Context 없이 아직 시작 안 한 다음 음들을 같은 시각/간격으로 교체한다. 현재 울리는 음은 자르지 않는다. 다음 박이 아닌 현재 박 안의 다음 subdivision도 교체한다.
- 음량 0으로 바꾸면 현재 소스와 진행 중 audition을 종료하고 예약 음은 원래 시각의 0 샘플 버퍼로 교체한다. 따라서 긴 종소리 잔향/현재 박의 사전 예약 subdivision이 이전 음량으로 계속 울리지 않는다. 다른 음량 변경도 미래 음에 적용한다. 새 단위 회귀와 실제 Chromium buffer/stop 계측으로 확인한다.
- 파형 생성/측정은 로컬 계산이며 파일 다운로드·서버·새 의존성을 추가하지 않는다. 정규화는 peak를 높이지 않으면서 길이·음색을 바꾸기 위한 것이고, buffer cache는 128개로 제한한다.

## 명령·증거·제약

`node scripts/verify-metronome-sounds.mjs --baseline`은 변경 전 배포 일치 확인과 기준 측정, 인자 없는 실행은 새 9개 역할과 빠른 리듬/밴드 에너지 검증이다. 현재 결과는 `metronome-sounds-waveform.json`에 있다. 기준 모드는 저장된 이전 JS/소스 해시에 잠겨 있어 바뀐 배포를 기준으로 덮어쓸 수 없다. 소스 해시는 UTF-8 LF 기준이다.

`node scripts/verify-metronome-sound-ui.mjs`는 preview, `PREVIEW_URL=https://starlight00-debug.github.io/mylife/`는 실제 URL의 390×844 light/dark 검사이다. 정지 미리듣기/빠른 교체·재생 중 다음 subdivision 교체·재열기 선택 유지·오프라인을 검사한다. 스크린샷 `metronome-sound-screenshots/`, 구조화 결과 `metronome-sound-browser.json`이다. 새 테스트는 구 설정/백업, 각 역할 RMS/peak/음량0, 다른 음색, 빠른 합성, 현재 음 보존/미래 음 교체를 검사한다.

Chromium은 실제 AudioContext를 계측한다. Windows WebKit에는 네이티브 AudioContext가 없어 UI용 명시적 mock을 쓰며 실제 오디오는 검증하지 않는다. 초기 UI 검사에서 재로드 후 탭 재진입/새 페이지 계측 준비/서비스 워커 준비 대기가 빠진 테스트 절차를 수정했다. 마지막 preview 실행은 두 브라우저 light/dark 모두 offlineVerified=true였다.

시스템 볼륨·무음 스위치와 실제 Google 로그인은 건드리지 않았다. 실제 아이폰 소리·음색 선호·피아노 옆 청감·빠른 리듬의 물리 청감은 미확인이다. 오너 지시대로 QA 요청은 하지 않는다.

## 빌드·배포 결과

로컬 전체 단위 테스트 **76개**/typecheck/build 및 기존 전체 브라우저 회귀(3탭·헬스/골프/피아노·백업 왕복·설치 조건·업데이트·오프라인·반응형)가 통과했다. 기존 브라우저 검사는 ID 미설정 전제라 빈 ID 빌드로 실행한 후 승인 ID 빌드로 복귀했다. Windows의 기존 Git 감사 fixture가 기본 5초를 넘은 실행이 있어 최종 로컬 명령은 `npm.cmd test -- --maxWorkers=1 --testTimeout=30000`이었다. 감사 정책/검출 단언/CI 기본 명령은 변경하지 않았다. 선택 영속성 검사는 고정 지연 대신 실제 IndexedDB 저장 완료를 확인하고 재열었다. 최종 배포/이력 분리·공개 감사 결과는 아래에 기록한다.

- 제품 원본 `56a7a90244a3e3ea3863cf2c6823ef5c0d055162` → 공개/제품 배포 `5db2c669b770d67272d5d07cd2a979dab5daa735`, [Actions](https://github.com/Starlight00-debug/mylife/actions/runs/51025580048) build/deploy success. CI의 75개 테스트/typecheck/build/Pages 경로/전체 공개 감사가 통과했다. 공개 25개 커밋 및 현재 소스/빌드 감사 탐지 0건, 승인 ID는 빌드에서 정확히 일치하는 1회만 허용했다.
- [실제 URL](https://starlight00-debug.github.io/mylife/)의 Chromium·WebKit light/dark 390×844 선택·미리듣기·온라인 재열기 검사가 통과했다. 첫 실제 WebKit 검사에서 worker ready 뒤 최초 페이지의 controller 획득 대기를 못 마쳐, 활성화 후 필요 시 온라인 재로드를 명시하는 검증 절차만 보완했다. 서비스 워커 제품 코드는 변경하지 않았다. 오프라인은 실행별 차이가 있어 최종 결과를 아래에 구분한다.
- UI 미리듣기 검사는 별도 익명 프로필의 **앱 음량 1**로 수행했고 canonical RMS/peak 표와 빠른 리듬 합성은 **100/0**에서 측정했다. 시스템 볼륨은 변경하지 않았다.
- 이전 실제 배포의 14개 합성 기록과 sound 필드 없는 메트로놈 설정을 준비한 프로필을 사용자 확인 SW 업데이트했다. 업데이트 직후 전 레코드가 같고 소리 기본값은 우드블록이었다. 오프라인에서 종소리를 선택하고 BPM 137을 저장한 후 새 페이지를 열어 둘 다 유지됨과 다른 기록 전체 일치를 확인했다 (`metronome-sound-upgrade.json`, `metronome-sound-screenshots/deployed-upgrade-offline-390x844.png`).
- 원본 refs·이력은 보존하고 별도 공개용 main만 noreply 메타데이터로 만들었다. 트리·메시지·순서 보존/조상 관계 확인 후 main 한 개를 fast-forward push했다. force push/원본 refs 공개는 없다. 최종 문서 전용 main head와 배포 head는 구별한다.

### 최종 0 음량 보강 배포

- 원본 `3eed240e783f7a216635efeb9f169d322d4d55a7` → 최종 배포 `ac8ec7a99cc75c0332b2c486d08a3ec161bfeea2`, [Actions](https://github.com/Starlight00-debug/mylife/actions/runs/51031902150) build/deploy success. **CI 기본 명령에서도 76개 테스트/typecheck/build/공개 감사가 통과**했다 (`metronome-sounds-actions.json`).
- 실제 URL Chromium/WebKit light/dark 390×844의 미리듣기·현재 박 미래 음 교체·현재/예약 음 0 처리·선택 온라인 재열기는 통과했다. **최종 오프라인은 Chromium light/dark가 통과했고 Windows WebKit light/dark는 FetchEvent.respondWith의 TypeError: Load failed로 실패했다.** WebKit은 온라인으로 전환한 재열기만 성공했으며 offlineVerified=false 원본을 `metronome-sound-browser.json`에 남겼다. 앞선 preview 및 일부 첫 배포 실행에서는 true였으나 최종 실패를 성공으로 계산하지 않는다. 원인은 확정하지 않았고 메트로놈 범위를 넘어 서비스 워커를 변경하지 않았다. 실제 iPhone 오프라인은 미확인이다. Windows WebKit 네이티브 오디오는 없어 UI mock이며, Chromium은 실제 AudioContext이다. UI 앱 음량은 1 및 0, 위 PCM 비교 표는 100으로 조건을 구분한다. 파형 생성 함수는 0 보강 전후 동일하여 9개 peak/RMS 표는 그대로다.
- 기존 종소리 설정을 넣은 실제 이전 버전→최종 버전의 사용자 확인 SW 업데이트 직후, 전 레코드와 종소리 선택이 유지됐다. 이어진 보조 BPM137 검사는 200ms 뒤 닫은 다음 95가 남아 실패했다. 실패 원본은 `metronome-sound-final-upgrade.json`에 보존한다. 완료 입력과 DB 커밋을 확인하지 않은 검사였으므로 이를 오프라인 저장 성공으로 계산하지 않았다.
- 이후 `node docs/verify-metronome-sound-reopen.mjs`로 완료(Enter) 및 실제 DB의 sound=bell/bpm=137/volume=0 커밋을 확인한 뒤 새 오프라인 페이지를 열었다. 선택·BPM·기존 다른 기록 14개가 유지되는 검사가 통과했다 (`metronome-sound-reopen.json`, `metronome-sound-final-screenshots/offline-reopen-verified.png`). 업데이트 도구도 향후 고정 200ms 대신 완료/커밋을 확인하도록 수정했다. 제품 저장 API나 DB 스키마는 변경하지 않았다.
- 앞선 오실레이터 전용 item18 계측 스크립트는 당시 증거용이다. 현재 AudioBufferSource 소리의 검증 명령은 이 문서의 sounds/sound-ui 스크립트이다. QA 요청은 하지 않았고, 남은 확인은 실제 아이폰 청감이다.
