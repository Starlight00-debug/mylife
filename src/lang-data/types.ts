/**
 * 언어 학습 오프라인 데이터 공통 타입과 일본어 한글 발음 표기 규칙.
 *
 * [한글 발음 표기 규칙]
 * 히라가나를 다 외우지 못한 한국인 여행자가 바로 보고 따라 읽을 수 있도록
 * 아래 규칙을 모든 일본어 데이터(가나·단어·회화 문장·점원 대답)에 일관되게 적용한다.
 *
 * 1. 청음과 탁음 구분:
 *    - 청음 か행은 위치와 관계없이 `카·키·쿠·케·코`, た행은 `타·치·츠·테·토`로 적는다.
 *    - 탁음 が행은 `가·기·구·게·고`, だ행은 `다·지·즈·데·도`로 적어 청음과 혼동하지 않게 한다.
 *    - 청음 さ행 `사·시·스·세·소`, な행 `나·니·누·네·노`, は행 `하·히·후·헤·호`,
 *      ま행 `마·미·무·메·모`, や행 `야·유·요`, ら행 `라·리·루·레·로`, わ행 `와·오`.
 *    - 탁음 ざ행 `자·지·즈·제·조`, ば행 `바·비·부·베·보`, 반탁음 ぱ행 `파·피·푸·페·포`.
 * 2. 조사 예외:
 *    - 조사 `は`는 `와`, 조사 `へ`는 `에`, 조사 `を`는 `오`로 적는다.
 *    - 인사말의 `こんにちは`는 `콘니치와`, `こんばんは`는 `콤반와`로 적는다.
 * 3. 요음 및 외래어 음절:
 *    - きゃ/きゅ/きょ `캬·큐·쿄`, しゃ/しゅ/しょ `샤·슈·쇼`, ちゃ/ちゅ/ちょ `차·추·초`,
 *      にゃ/にゅ/にょ `냐·뉴·뇨`, ひゃ/ひゅ/ひょ `햐·휴·효`, みゃ/みゅ/みょ `먀·뮤·묘`,
 *      りゃ/りゅ/りょ `랴·류·료`, ぎゃ/ぎゅ/ぎょ `갸·규·교`, じゃ/じゅ/じょ `자·주·조`,
 *      びゃ/びゅ/びょ `뱌·뷰·뵤`, ぴゃ/ぴゅ/ぴょ `퍄·퓨·표`.
 *    - 외래어 결합음: ティ `티`, ディ `디`, ファ/フィ/フェ/フォ `파·피·페·포`,
 *      ウィ/ウェ/ウォ `위·웨·워`, チェ `체`, シェ `셰`, ジェ `제`.
 * 4. 촉음(っ/ッ):
 *    - 앞 음절의 받침 `ㅅ`으로 통일한다(예: きっぷ -> 킷푸, ちょっと -> 촛토, 薬局 -> 얏쿄쿠).
 * 5. 발음(ん/ン):
 *    - 기본은 앞 음절의 받침 `ㄴ`으로 적는다(예: すみません -> 스미마센, 現金 -> 겐킨).
 *    - 한 단어 안에서 뒤에 양순음 ま·ば·ぱ행이 올 때는 실제 발음에 맞춰 받침 `ㅁ`으로 적는다
 *      (예: 準備中 -> 줌비추, コンビニ -> 콤비니, 3泊 -> 삼파쿠).
 *    - 가나 학습표의 단독 항목(`ん/ン`)은 `응`으로 적는다.
 * 6. 장음:
 *    - 가타카나 장음 기호(`ー`)는 따로 표기하지 않는다(예: カード -> 카도, レシート -> 레시토).
 *    - 히라가나 장음(`あ/う/お`단 뒤 같은 모음, `お`단 뒤 `う`)은 한 글자로 줄여 적는다
 *      (예: ありがとう -> 아리가토, 空港 -> 쿠코, 病院 -> 뵤인).
 *    - 단, `えい`는 읽기 쉽게 `에이`로 적고(예: 英語 -> 에이고, 会計 -> 카이케이),
 *      `い`형용사 어미 `い`와 동사 어미 `う`는 구분을 위해 살려 적는다
 *      (예: いいですか -> 이이데스카, 美味しい -> 오이시이, 買う -> 카우).
 * 7. 히라가나 읽기(`reading`)와 띄어쓰기:
 *    - `reading` 칸에는 한자·가타카나(장음 기호 `ー` 포함)·영문·한글을 섞지 않고
 *      순수 히라가나와 공백·일본어 문장부호(`、。？！`)만 사용한다.
 *    - 문장은 초보자가 끊어 읽기 쉽도록 `reading`과 `koreanReading` 모두 문절 단위로 띄어 쓴다.
 */

export type JaPhraseCategory =
  | "airport"
  | "transit"
  | "hotel"
  | "restaurant"
  | "shopping"
  | "directions"
  | "convenience"
  | "emergency";

export interface JaPhraseCategoryInfo {
  readonly id: JaPhraseCategory;
  readonly label: string;
  readonly description: string;
}

export interface JaSpeechEntry {
  /** 실제 표기 (한자·가타카나·영문 포함) */
  readonly text: string;
  /** 순수 히라가나 읽기 (한자·가타카나 금지) */
  readonly reading: string;
  /** 한글 발음 표기 */
  readonly koreanReading: string;
  /** 한국어 뜻 */
  readonly meaning: string;
}

export interface JaPhraseSlotOption extends JaSpeechEntry {
  readonly value: string;
}

export interface JaPhraseSlot {
  readonly key: string;
  readonly label: string;
  /** 문장의 기본 표기에 들어가 있는 선택지의 value */
  readonly defaultValue: string;
  readonly options: readonly JaPhraseSlotOption[];
}

export interface JaPhraseReply extends JaSpeechEntry {
  readonly id: string;
}

export interface JaPhrase extends JaSpeechEntry {
  readonly id: string;
  readonly category: JaPhraseCategory;
  readonly slots?: readonly JaPhraseSlot[];
  readonly replies: readonly JaPhraseReply[];
}

export type KanaScript = "hiragana" | "katakana";

export interface KanaItem {
  readonly id: string;
  readonly script: KanaScript;
  readonly char: string;
  readonly romaji: string;
  readonly koreanReading: string;
  readonly row: string;
}

/**
 * 50음도 행 기준 최대 5자 단위 묶음.
 * あ·か·さ·た·な·は·ま·ら행은 각 5자, や행과 わ행(ん 포함)은 각 3자로 구성한다.
 */
export interface KanaGroup {
  readonly id: string;
  readonly script: KanaScript;
  readonly order: number;
  readonly label: string;
  readonly items: readonly KanaItem[];
}

export type JaWordCategory =
  "sign" | "facility" | "transit" | "food" | "shopping" | "hotel" | "direction";

export interface JaWord extends JaSpeechEntry {
  readonly id: string;
  readonly category: JaWordCategory;
}

export type EnTopicCategory =
  "daily" | "food" | "travel" | "work" | "hobby" | "opinion";

export interface EnTopicStarter {
  readonly en: string;
  readonly ko: string;
}

export interface EnTopic {
  readonly id: string;
  readonly category: EnTopicCategory;
  readonly titleEn: string;
  readonly titleKo: string;
  readonly promptEn: string;
  readonly promptKo: string;
  readonly starters: readonly [EnTopicStarter, EnTopicStarter];
}

export type ZhPhraseCategory =
  | "basic"
  | "restaurant"
  | "hotel"
  | "transit"
  | "directions"
  | "shopping"
  | "airport"
  | "emergency";

export interface ZhPhraseCategoryInfo {
  readonly id: ZhPhraseCategory;
  readonly label: string;
  readonly description: string;
}

export interface ZhPhrase {
  readonly id: string;
  readonly category: ZhPhraseCategory;
  /** 표준 중국어(보통화) 간체자 */
  readonly text: string;
  /** 성조 부호가 있는 병음 (不·一는 바뀐 성조, 3성 연속은 원래 성조) */
  readonly reading: string;
  /** 통일된 규칙으로 적은 한글 발음 */
  readonly koreanReading: string;
  /** 한국어 뜻 */
  readonly meaning: string;
}
