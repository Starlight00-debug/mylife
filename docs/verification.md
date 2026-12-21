# mylife 현재 구현·검증 (3탭 / DB v3)

최신 기준은 C:/Claudework/docs/mylife/mylife_설계서.md 맨 위 2026-12-21 변경 메모입니다. 이전 스마트싱스 범위는 무효이며 홈·운동·피아노 3탭을 제공합니다. 이번 변경 추적은 개발1 item 10, 수정 회차 0입니다.

| 영역      | 현재 동작                                                                           |
| --------- | ----------------------------------------------------------------------------------- |
| 홈        | 오늘/주별 요약, 헬스·골프·피아노 빠른 시작, 골프 진행 문제 수, 백업 관리            |
| 운동·헬스 | 세션/세트/종목 관리, 이전 기록, 휴식 타이머, 유산소, 단위 변환, 1RM 추이            |
| 운동·골프 | 연습·문제점·해결책·결과·타임라인, 주별/월별 및 문제 통계                            |
| 피아노    | 곡 관리, 다중 곡 연습, 타이머, 메트로놈, 연속/주별/곡별 통계                        |
| 저장/백업 | Dexie v3, 소프트 삭제, v1/v2 JSON 호환, 새 백업의 제거 필드 제외, 복원 전 안전 백업 |
| PWA       | /mylife/ manifest/SW, 192/512 아이콘, 오프라인, 사용자 승인 업데이트                |

검증 명령: `npm.cmd test`, `npm.cmd run typecheck`, `npm.cmd run build`, `node scripts/verify-pages-build.mjs`. 회귀 테스트는 1RM·주별 집계·전체 JSON 왕복·v1/v2 가져오기·v1/v2→v3 DB 마이그레이션·관련 설정만 제거·Drive 모의 API를 포함합니다. 실제 Google 인증은 별도입니다.

preview를 켜고 `npm.cmd run test:browser`를 실행하면 Chromium/WebKit 390×844와 375/390/430px 라이트·다크를 확인합니다. 로컬 SW의 테스트 전용 revision으로 업데이트 안내→사용자 승인→재열기를 검증한 후 원래 SW 파일을 그대로 복원합니다.

- [홈](screenshots/01-home-390x844.png)
- [운동](screenshots/02-workout-390x844.png)
- [피아노](screenshots/03-piano-390x844.png)
- [골프 타임라인](screenshots/05-golf-timeline-390x844.png)
- [설정·백업](screenshots/06-settings-390x844.png)
- [WebKit](screenshots/07-webkit-390x844.png)
- [로컬 브라우저 결과](browser-results.json)
- [실제 공개 URL·기존 설치 업데이트·재배포 증거](smartthings-removal.md)

최종 명령 결과·배포 커밋과 Actions 링크·실제 이전 설치 프로필의 캐시/데이터 보존 결과·외부 제약은 위 변경 보고서에서 확인합니다. 과거 버전의 증거는 Git 이력에 보존합니다. 실제 iPhone 설치·Wake Lock·오디오 및 Google OAuth/Drive 왕복은 실물/외부 설정 후 확인해야 합니다.
