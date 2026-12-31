# 피아노 연주 녹음과 AI 지적 구현 기록 (설계서 3.7절)

작성일: 2026-12-29 (QA1 3회차 M3 · 녹음 시작일 기준 날짜 · stop 호출 시각 기준 1초 판정 반영)

## 1. 공식 문서(`ai.google.dev`) 확인 및 설계 확정 사항 (2026-12-29 기준)

1. **브라우저 직접 호출 (CORS)**
   - `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, `/v1beta/models`, `/upload/v1beta/files` 호출 시 API 키는 오직 `x-goog-api-key` 요청 헤더로만 전송하며 URL 쿼리스트링(`?key=`)은 사용하지 않음.
2. **소리·영상 형식 및 용량 절감 (D3 & 관찰 보완)**
   - 소리 녹음 비트레이트: `audioBitsPerSecond = 96_000` (128 kbps 이하, 10분 기준 약 7.2 MB → 대부분 인라인 14 MB 이내).
   - 아이폰 사파리 소리 녹음(`audio/mp4`): 미리 WAV로 변환하지 않고 **`mimeType: "audio/m4a"`로 그대로 전송**함.
   - HTTP **415** 또는 HTTP **400**이면서 명확한 오디오 MIME·형식 거부 문구(`unsupported mime`, `invalid mime`, `mime type`, `unsupported media`, `unsupported audio`, `audio format`, `invalid audio`, `audio/m4a`, `audio/mp4`, `unsupported codec`, `audio codec`)일 때만 폰에서 16kHz 모노 16-bit PCM WAV(`audio/wav`)로 변환해 **딱 1회 자동 재시도**함(`response_schema (format)` 등 무관한 400에서는 재시도 금지).
   - 영상 녹음: 480p 안팎(`640×480`), `videoBitsPerSecond = 320_000` + `audioBitsPerSecond = 96_000`으로 5분 기준 약 15~16 MB 수준(60 MB 이하 여유).
3. **14 MB 초과 전송 전략 (`resumable` + 엄격한 인라인 폴백, 설계 확정 4 & R9)**
   - `<= 14 MB`: `inlineData`로 바로 `generateContent` 호출.
   - `> 14 MB`: 공식 `ai.google.dev/gemini-api/docs/files`의 **Files API `resumable`** 프로토콜로 업로드(`X-Goog-Upload-Protocol: resumable`, `X-Goog-Upload-Command: start` → 응답 헤더 `x-goog-upload-url` 획득 → `POST` `X-Goog-Upload-Offset: 0`, `X-Goog-Upload-Command: upload, finalize` → `PROCESSING`이면 `ACTIVE`까지 폴링 → `fileData`로 `generateContent` 호출).
   - **인라인 대체 전송 조건(설계 확정 4)**: `resumable` 시작 요청이 **성공(2xx)했지만 브라우저가 `x-goog-upload-url` 헤더를 읽지 못했을 때(`!uploadUrl`)**에만 원본 60 MB 이하 `inlineData`로 폴백 전송함(60 MB 초과는 "용량 초과" 안내 및 녹음 보존). 시작/업로드 HTTP 500·네트워크 오류·JSON 파싱 실패·401/403/429/413에서는 절대 인라인으로 자동 재전송하지 않고 오류 안내 후 수동 "다시 시도"로 처리함.
   - 업로드된 파일은 정상 응답 후뿐 아니라 **`FAILED` 또는 폴링 시간 초과 시에도 `finally`에서 best-effort `DELETE /v1beta/{file.name}`**를 호출해 서버 잔류를 최소화함(R9).
4. **설계 확정 1~3 및 3회차 보완 (1초 판정·미분석 녹음·메모리 임시 보관·녹음 시작일)**
   - **설계 확정 1 + stop 호출 시각 판정**: 녹음 길이는 `recorder.onstop` 도착 시각이 아니라 `recorder.stop()` 호출(완료·중단 요청) 시각을 기준으로 계산함. 실제 길이가 **1초 미만(`< 1초`)**이면 `onstop` 지연 여부나 중단 원인과 관계없이 IndexedDB에 저장하지 않고 폐기하며 `"1초 미만 녹음은 저장하지 않았습니다."` 안내와 함께 `prepare` 화면으로 복귀함.
   - **설계 확정 2 + M3 (메모리 임시 녹음 1개 유지)**: `review` 화면에 녹음을 유지한 채 나가는 **"닫기"** 버튼을 두고, **"다시 녹음"**/**"버리기"**는 해당 미분석 녹음을 즉시 삭제함. 저장 공간 부족(`QuotaExceededError`, `persisted === false`) 시 최근 1개의 메모리 임시 녹음을 앱 종료 전까지 유지하며, 모순 문구 없이 `"이 녹음은 앱을 닫으면 사라져요"` 안내와 지난 피드백 맨 위 `"아직 지적받지 않은 녹음"` 항목(`"앱을 닫으면 사라져요"` 표시)으로 다시 열어 재생·지적받기·버리기를 지원함. 메모리 임시 녹음이 이미 있을 때 또 저장 실패하면 이전 임시 녹음이 사라진다는 안내와 함께 새 녹음으로 교체(1개 유지)하며, 지적받기 성공 시 `aiFeedbacks`만 저장하고 메모리 임시 녹음은 정리함. 앱을 다시 열거나 새로고침할 때는 `review` 화면을 자동으로 띄우지 않음.
   - **피드백·연습 기록 날짜 (녹음 시작일 기준)**: 녹음 시작 시각을 `recording.createdAt`에 기록하고, 나중에 지적받더라도 `aiFeedbacks.date`와 "연습 기록에 저장"이 연결·생성하는 날짜는 녹음 시작 시점의 폰 현지 날짜(`YYYY-MM-DD`, 자정 넘김 포함)로 설정하며, 지적받은 시각은 `aiFeedbacks.createdAt`에 남김.
   - **설계 확정 3**: 완료·중단 시점 저장 구조를 유지하며 녹음 중 주기적 조각 저장은 하지 않음(강제 종료 시 미보존).
5. **기본 안정 모델 및 설정 (R8)**
   - 기본값: `gemini-helium` (프리셋: `gemini-helium`, `gemini-3.8-flash`, `gemini-3.5-flash-lite` + 직접 모델 ID 입력).
   - 후속 질문은 항상 **현재 설정에서 선택된 모델**을 즉시 사용함(R8).

## 2. 녹음 상태 전이표 (`PianoAiFeedback`)

상태 집합: `prepare`(준비) · `preparing`(권한/장치 준비 대기, 시작 및 취소하고 다시 직후 포함) · `recording`(녹음 중) · `stopping`(종료/정리 중) · `review`(녹음 후 확인)

| 현재 상태 | 이벤트 | 다음 상태 | 트랙 / `audioSession` / Wake Lock | IndexedDB `recordings` |
|---|---|---|---|---|
| `prepare` | `녹음 시작` | `preparing` → `recording` | 메트로놈 정지·잠금, AudioContext 제스처 생성, `play-and-record` 전환, `getUserMedia` 요청 | 변경 없음 |
| `prepare` | `닫기` | `closed` | 변동 없음 | 변경 없음 |
| `prepare` | `탭 이동` / `앱 숨김` | `prepare` 유지 | 변동 없음 | 변경 없음 |
| `preparing` | `완료` / `취소하고 다시` | `preparing` 유지 (버튼 미표시/비활성) | 무시 | 저장 안 함 |
| `preparing` | `그만두기` | `prepare` | 요청 세대 무효화, 늦게 도착한 스트림 즉시 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 |
| `preparing` | `닫기` | `closed` | 요청 세대 무효화, 늦게 도착한 스트림 즉시 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 |
| `preparing` | `탭 이동 (!visible)` | `prepare` | 요청 세대 무효화, 늦게 도착한 스트림 즉시 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 |
| `preparing` | `앱 숨김 (visibility hidden / pagehide)` | `prepare` | 요청 세대 무효화, 늦게 도착한 스트림 즉시 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 |
| `preparing` | `트랙 종료` | `prepare` | 스트림 정리, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 |
| `recording` (`< 1초`) | `완료` | `stopping` → `prepare` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제, "1초 미만..." 안내 | 저장 안 함 (폐기) |
| `recording` (`< 1초`) | `취소하고 다시` | `stopping` → `preparing` → `recording` | 이전 트랙 `ended`, 새 스트림 준비 | 저장 안 함 (폐기) |
| `recording` (`< 1초`) | `그만두기` | `stopping` → `prepare` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 (폐기) |
| `recording` (`< 1초`) | `탭 이동` / `앱 숨김` / `트랙 종료` | `stopping` → `prepare` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제, "1초 미만..." 안내 | 저장 안 함 (폐기) |
| `recording` (`>= 1초`) | `완료` | `stopping` → `review` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 즉시 저장 (10개 한도: 지적 완료 오래된 순 우선 삭제; 공간 부족 시 메모리 유지 + `"이 녹음은 앱을 닫으면 사라져요"`) |
| `recording` (`>= 1초`) | `취소하고 다시` | `stopping` → `preparing` → `recording` | 이전 트랙 `ended`, 확인 창 없이 즉시 새 녹음 준비 | 저장 안 함 (폐기) |
| `recording` (`>= 1초`) | `그만두기` | `stopping` → `prepare` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 저장 안 함 (폐기) |
| `recording` (`>= 1초`) | `탭 이동 (!visible)` | `stopping` → `review` (피아노 복귀 시 표시) | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 즉시 저장 (공간 부족 시 메모리 유지 + 안내) |
| `recording` (`>= 1초`) | `앱 숨김` / `트랙 종료` | `stopping` → `review` | 즉시 트랙 `ended`, `audioSession` 원복, Wake Lock 해제, 메트로놈 잠금 해제 | 즉시 저장 (공간 부족 시 메모리 유지 + 안내) |
| `stopping` | `완료` / `취소하고 다시` / `그만두기` / `닫기` / `트랙 종료` | `stopping` 유지 (기존 `onstop` 완료 대기) | 중복 호출 무시, `chunksRef` 보호(헤더 조각 유실 방지) | 기존 `onstop` 액션 결과에 따름 |
| `stopping` | `탭 이동` / `앱 숨김` | `stopping` 유지 (`restart`였다면 `discard`로 강등 → `prepare`) | 숨겨진 상태에서 재시작 방지, 트랙·세션·Wake Lock 해제 상태 유지 | `finish`/`interrupt`는 보존, `restart`는 폐기 |
| `review` | `닫기` | `closed` | 변동 없음 | **유지** (지난 피드백 맨 위 "아직 지적받지 않은 녹음"에 표시) |
| `review` | `다시 녹음` | `prepare` | 변동 없음 | 현재 미분석 녹음 **즉시 삭제** |
| `review` | `버리기` | `prepare` | 변동 없음 | 현재 미분석 녹음 **즉시 삭제** |
| `review` | `지적받기` (성공) | `detail` | 변동 없음 | `draftMeta` 제거 후 `aiFeedbacks`와 연결 (미분석 목록에서 제거) |
| `review` | `탭 이동` / `앱 숨김` | `review` 유지 | 변동 없음 | 유지 |

## 3. 검증 결과

- `npm.cmd run typecheck`: 오류 0
- `npm.cmd run lint`: 오류 0 (신규 경고 0)
- `npm.cmd run build`: 성공, `dist/sw.js` `generativelanguage.googleapis.com` `GET`/`POST`/`DELETE` `NetworkOnly` 확인
- `npm.cmd test`: Vitest 전체 통과 (`tests/piano-ai.test.ts` resumable 오류 비폴백·`x-goog-upload-url` 폴백·`isAudioFormatRejection`·D2/D3/R7/R9 포함, 기존 메트로놈·백업·드라이브·감사 테스트 전체 통과)
- Playwright 실제 Chromium `MediaRecorder` 회귀 (`tests/piano-ai-real-media.mjs`): 상태 전이표 전 핵심 조합(`preparing` × 6종, `recording < 1s` × 4종, `recording >= 1s` × 6종, `stopping` × 중복 중단 4종 + restart 중 숨김 강등, `review` × 닫기/미분석 목록/재로딩 자동 팝업 없음/지적 완료 제거/다시 녹음·버리기 삭제, R4 메트로놈 차단/복구, D2 `QuotaExceededError`) 전체 통과
- Playwright E2E (`tests/piano-ai-browser.mjs`, 390×844 라이트/다크): R5(a/b), R6(자동 명도 대비 검증), R8(변경 모델 적용), 타임스탬프 재생, 삭제 녹음 폴백, 활성 SW Cache Storage·console·localStorage·JSON 백업 무노출 검증 및 캡처 갱신(`docs/piano-ai-evidence/`)
- Playwright 회귀 (`tests/browser.mjs`): 기존 11개 시나리오 + WebKit 스모크 전체 통과

## 4. 실기기·실API 미확인 항목 (배포 후 오너 확인 필요)

- 실제 아이폰 Safari / 홈 화면 PWA에서의 실기기 마이크·카메라 권한, `audioSession` 전환, Wake Lock, 전화/앱 전환 중단 복구 동작.
- 실제 오너의 Gemini API 키 기준:
  - 아이폰 `audio/mp4` 녹음을 `mimeType: "audio/m4a"`로 전송했을 때 Gemini 실서버 수용 여부(거부 시 WAV 1회 자동 재시도 경로 동작).
  - 14 MB 초과 시 Files API `resumable` 응답의 `x-goog-upload-url` 헤더 브라우저 CORS 노출 여부(미노출 시 60 MB 이하 인라인 폴백 경로 동작).
  - 실서버 응답 속도·품질 및 무료 티어 한도 동작.
