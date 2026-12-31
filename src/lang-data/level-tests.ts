import type { TalkLang } from "../talk-score";

export type LevelTestFormNumber = 1 | 2 | 3;
export type LevelTestTier = 1 | 2 | 3 | 4 | 5;

export interface LevelTestReadingItem {
  id: string;
  level: LevelTestTier;
  text: string;
  reading: string;
  koreanReading: string;
  meaning: string;
}

export interface LevelTestSpeakingItem {
  id: string;
  level: 1 | 2 | 3 | 4;
  text: string;
  reading: string;
  koreanReading: string;
  meaning: string;
}

export interface LevelTestForm {
  lang: TalkLang;
  form: LevelTestFormNumber;
  label: string;
  reading: readonly LevelTestReadingItem[];
  speaking: readonly LevelTestSpeakingItem[];
}

export const LEVEL_TEST_FORMS: Readonly<
  Record<TalkLang, readonly [LevelTestForm, LevelTestForm, LevelTestForm]>
> = {
  en: [
    {
      lang: "en",
      form: 1,
      label: "시험지 A",
      reading: [
        {
          id: "en-1-r1",
          level: 1,
          text: "Good morning, how are you?",
          reading: "",
          koreanReading: "",
          meaning: "좋은 아침이에요, 잘 지내세요?",
        },
        {
          id: "en-1-r2",
          level: 2,
          text: "Could I have two cups of iced coffee?",
          reading: "",
          koreanReading: "",
          meaning: "아이스 커피 두 잔 주시겠어요?",
        },
        {
          id: "en-1-r3",
          level: 3,
          text: "Excuse me, how long does it take to walk to the station?",
          reading: "",
          koreanReading: "",
          meaning: "실례지만 역까지 걸어서 얼마나 걸리나요?",
        },
        {
          id: "en-1-r4",
          level: 4,
          text: "I usually exercise for thirty minutes before breakfast so I feel energized all day.",
          reading: "",
          koreanReading: "",
          meaning:
            "하루 종일 활기차게 보내려고 보통 아침 식사 전에 30분 동안 운동해요.",
        },
        {
          id: "en-1-r5",
          level: 5,
          text: "Even though my schedule was busy last week, I made time to practice every evening and noticed real progress.",
          reading: "",
          koreanReading: "",
          meaning:
            "지난주 일정이 바빴지만 매일 저녁 연습할 시간을 냈고 확실한 발전을 느꼈어요.",
        },
      ],
      speaking: [
        {
          id: "en-1-s1",
          level: 1,
          text: "What is your favorite food, and when do you eat it?",
          reading: "",
          koreanReading: "",
          meaning: "가장 좋아하는 음식은 무엇이고, 언제 먹나요?",
        },
        {
          id: "en-1-s2",
          level: 2,
          text: "What did you do yesterday evening?",
          reading: "",
          koreanReading: "",
          meaning: "어제 저녁에는 무엇을 했나요?",
        },
        {
          id: "en-1-s3",
          level: 3,
          text: "If a friend visits your city for one day, where would you take them?",
          reading: "",
          koreanReading: "",
          meaning:
            "친구가 하루 동안 당신의 도시에 놀러 온다면 어디에 데려가고 싶나요?",
        },
        {
          id: "en-1-s4",
          level: 4,
          text: "Do you prefer working alone or with a team, and why?",
          reading: "",
          koreanReading: "",
          meaning: "혼자 일하는 것과 팀으로 일하는 것 중 어느 쪽을 선호하고, 이유는 무엇인가요?",
        },
      ],
    },
    {
      lang: "en",
      form: 2,
      label: "시험지 B",
      reading: [
        {
          id: "en-2-r1",
          level: 1,
          text: "Nice to meet you today.",
          reading: "",
          koreanReading: "",
          meaning: "오늘 만나서 반가워요.",
        },
        {
          id: "en-2-r2",
          level: 2,
          text: "I need a table for three people, please.",
          reading: "",
          koreanReading: "",
          meaning: "세 명 자리 부탁드립니다.",
        },
        {
          id: "en-2-r3",
          level: 3,
          text: "Could you tell me where the nearest bus stop is located?",
          reading: "",
          koreanReading: "",
          meaning: "가장 가까운 버스 정류장이 어디인지 알려 주시겠어요?",
        },
        {
          id: "en-2-r4",
          level: 4,
          text: "We decided to leave twenty minutes earlier because the rain might slow down traffic.",
          reading: "",
          koreanReading: "",
          meaning:
            "비 때문에 차가 막힐 수 있어서 20분 일찍 출발하기로 했어요.",
        },
        {
          id: "en-2-r5",
          level: 5,
          text: "Although learning a new habit takes patience at first, keeping a short daily record makes it much easier to continue.",
          reading: "",
          koreanReading: "",
          meaning:
            "새 습관을 들이는 것은 처음엔 인내가 필요하지만, 매일 짧은 기록을 남기면 훨씬 계속하기 쉬워져요.",
        },
      ],
      speaking: [
        {
          id: "en-2-s1",
          level: 1,
          text: "What do you usually drink in the morning?",
          reading: "",
          koreanReading: "",
          meaning: "아침에 보통 무엇을 마시나요?",
        },
        {
          id: "en-2-s2",
          level: 2,
          text: "How do you usually spend your weekends?",
          reading: "",
          koreanReading: "",
          meaning: "주말을 보통 어떻게 보내시나요?",
        },
        {
          id: "en-2-s3",
          level: 3,
          text: "Describe a place you would like to visit this year.",
          reading: "",
          koreanReading: "",
          meaning: "올해 가 보고 싶은 장소를 하나 소개해 주세요.",
        },
        {
          id: "en-2-s4",
          level: 4,
          text: "Do you prefer reading books or watching videos to learn something new, and why?",
          reading: "",
          koreanReading: "",
          meaning:
            "새로운 것을 배울 때 책과 영상 중 어느 쪽을 선호하고, 이유는 무엇인가요?",
        },
      ],
    },
    {
      lang: "en",
      form: 3,
      label: "시험지 C",
      reading: [
        {
          id: "en-3-r1",
          level: 1,
          text: "Thank you for your help.",
          reading: "",
          koreanReading: "",
          meaning: "도와주셔서 감사합니다.",
        },
        {
          id: "en-3-r2",
          level: 2,
          text: "Our train leaves in ten minutes from platform four.",
          reading: "",
          koreanReading: "",
          meaning: "우리 기차는 10분 뒤에 4번 승강장에서 출발해요.",
        },
        {
          id: "en-3-r3",
          level: 3,
          text: "Could you recommend a quiet cafe near this hotel for reading?",
          reading: "",
          koreanReading: "",
          meaning:
            "이 호텔 근처에서 책 읽기 좋은 조용한 카페를 추천해 주시겠어요?",
        },
        {
          id: "en-3-r4",
          level: 4,
          text: "I try to cook dinner at home four times a week to stay healthy.",
          reading: "",
          koreanReading: "",
          meaning:
            "건강을 지키려고 일주일에 네 번은 집에서 저녁을 요리하려고 해요.",
        },
        {
          id: "en-3-r5",
          level: 5,
          text: "Whenever I feel tired after a long day, taking a short walk outside helps me clear my mind and sleep better.",
          reading: "",
          koreanReading: "",
          meaning:
            "긴 하루 뒤에 피곤할 때마다 밖에서 잠깐 산책하면 머리가 맑아지고 잠도 더 잘 와요.",
        },
      ],
      speaking: [
        {
          id: "en-3-s1",
          level: 1,
          text: "What is your favorite season of the year?",
          reading: "",
          koreanReading: "",
          meaning: "일 년 중 가장 좋아하는 계절은 무엇인가요?",
        },
        {
          id: "en-3-s2",
          level: 2,
          text: "What did you do this morning after waking up?",
          reading: "",
          koreanReading: "",
          meaning: "오늘 아침에 일어난 뒤 무엇을 했나요?",
        },
        {
          id: "en-3-s3",
          level: 3,
          text: "Tell me about a hobby you enjoy in your free time.",
          reading: "",
          koreanReading: "",
          meaning: "여가 시간에 즐기는 취미에 대해 이야기해 주세요.",
        },
        {
          id: "en-3-s4",
          level: 4,
          text: "Do you prefer living in a big city or a quiet town, and why?",
          reading: "",
          koreanReading: "",
          meaning:
            "대도시와 조용한 마을 중 어디에 사는 것을 선호하고, 이유는 무엇인가요?",
        },
      ],
    },
  ],

  ja: [
    {
      lang: "ja",
      form: 1,
      label: "시험지 A",
      reading: [
        {
          id: "ja-1-r1",
          level: 1,
          text: "おはようございます。",
          reading: "おはようございます。",
          koreanReading: "오하요고자이마스.",
          meaning: "좋은 아침입니다.",
        },
        {
          id: "ja-1-r2",
          level: 2,
          text: "水を二杯ください。",
          reading: "みずを にはい ください。",
          koreanReading: "미즈오 니하이 쿠다사이.",
          meaning: "물 두 잔 주세요.",
        },
        {
          id: "ja-1-r3",
          level: 3,
          text: "駅まで歩いて十分くらいです。",
          reading: "えきまで あるいて じゅっぷん くらいです。",
          koreanReading: "에키마데 아루이테 쥿푼 쿠라이데스.",
          meaning: "역까지 걸어서 10분 정도입니다.",
        },
        {
          id: "ja-1-r4",
          level: 4,
          text: "明日の朝、八時にホテルを出る予定です。",
          reading: "あしたの あさ、はちじに ほてるを でる よていです。",
          koreanReading: "아시타노 아사, 하치지니 호테루오 데루 요테이데스.",
          meaning: "내일 아침 8시에 호텔을 나갈 예정입니다.",
        },
        {
          id: "ja-1-r5",
          level: 5,
          text: "日本語はまだ難しいですが、毎日少しずつ練習しています。",
          reading:
            "にほんごは まだ むずかしいですが、まいにち すこしずつ れんしゅう しています。",
          koreanReading:
            "니혼고와 마다 무즈카시이데스가, 마이니치 스코시즈츠 렌슈 시테이마스.",
          meaning: "일본어는 아직 어렵지만 매일 조금씩 연습하고 있습니다.",
        },
      ],
      speaking: [
        {
          id: "ja-1-s1",
          level: 1,
          text: "好きな食べ物は何ですか？",
          reading: "すきな たべものは なんですか？",
          koreanReading: "스키나 타베모노와 난데스카?",
          meaning: "좋아하는 음식은 무엇인가요?",
        },
        {
          id: "ja-1-s2",
          level: 2,
          text: "今朝、何を食べましたか？",
          reading: "けさ、なにを たべましたか？",
          koreanReading: "케사, 나니오 타베마시타카?",
          meaning: "오늘 아침에 무엇을 먹었나요?",
        },
        {
          id: "ja-1-s3",
          level: 3,
          text: "週末はいつも何をしますか？",
          reading: "しゅうまつは いつも なにを しますか？",
          koreanReading: "슈마츠와 이츠모 나니오 시마스카?",
          meaning: "주말에는 보통 무엇을 하나요?",
        },
        {
          id: "ja-1-s4",
          level: 4,
          text: "日本へ行ったら、どこに行きたいですか？どうしてですか？",
          reading:
            "にほんへ いったら、どこに いきたいですか？どうしてですか？",
          koreanReading:
            "니혼에 잇타라, 도코니 이키타이데스카? 도우시테데스카?",
          meaning: "일본에 가면 어디에 가고 싶나요? 왜인가요?",
        },
      ],
    },
    {
      lang: "ja",
      form: 2,
      label: "시험지 B",
      reading: [
        {
          id: "ja-2-r1",
          level: 1,
          text: "ありがとうございます。",
          reading: "ありがとうございます。",
          koreanReading: "아리가토고자이마스.",
          meaning: "감사합니다.",
        },
        {
          id: "ja-2-r2",
          level: 2,
          text: "コーヒーを三つお願いします。",
          reading: "こーひーを みっつ おねがいします。",
          koreanReading: "코히오 밋츠 오네가이시마스.",
          meaning: "커피 세 잔 부탁합니다.",
        },
        {
          id: "ja-2-r3",
          level: 3,
          text: "この近くにコンビニはありますか。",
          reading: "この ちかくに こんびに は ありますか。",
          koreanReading: "코노 치카쿠니 콤비니와 아리마스카.",
          meaning: "이 근처에 편의점이 있나요?",
        },
        {
          id: "ja-2-r4",
          level: 4,
          text: "今日は雨なので、電車で会社へ行きました。",
          reading: "きょうは あめなので、でんしゃで かいしゃへ いきました。",
          koreanReading: "쿄와 아메나노데, 덴샤데 카이샤에 이키마시타.",
          meaning: "오늘은 비가 와서 전철로 회사에 갔습니다.",
        },
        {
          id: "ja-2-r5",
          level: 5,
          text: "昨日友達とカフェで話して、とても楽しい時間を過ごしました。",
          reading:
            "きのう ともだちと かふぇで はなして、とても たのしい じかんを すごしました。",
          koreanReading:
            "키노 토모다치토 카페데 하나시테, 토테모 타노시이 지칸오 스고시마시타.",
          meaning:
            "어제 친구와 카페에서 이야기하며 아주 즐거운 시간을 보냈습니다.",
        },
      ],
      speaking: [
        {
          id: "ja-2-s1",
          level: 1,
          text: "好きな飲み物は何ですか？",
          reading: "すきな のみものは なんですか？",
          koreanReading: "스키나 노미모노와 난데스카?",
          meaning: "좋아하는 음료는 무엇인가요?",
        },
        {
          id: "ja-2-s2",
          level: 2,
          text: "昨日の夜、何をしましたか？",
          reading: "きのうの よる、なにを しましたか？",
          koreanReading: "키노노 요루, 나니오 시마시타카?",
          meaning: "어제 저녁에 무엇을 했나요?",
        },
        {
          id: "ja-2-s3",
          level: 3,
          text: "休みの日に一番したいことは何ですか？",
          reading: "やすみの ひに いちばん したいことは なんですか？",
          koreanReading: "야스미노 히니 이치방 시타이코토와 난데스카?",
          meaning: "쉬는 날에 가장 하고 싶은 일은 무엇인가요?",
        },
        {
          id: "ja-2-s4",
          level: 4,
          text: "どの季節が一番好きですか？どうしてですか？",
          reading: "どの きせつが いちばん すきですか？どうしてですか？",
          koreanReading: "도노 키세츠가 이치방 스키데스카? 도우시테데스카?",
          meaning: "어느 계절을 가장 좋아하나요? 왜인가요?",
        },
      ],
    },
    {
      lang: "ja",
      form: 3,
      label: "시험지 C",
      reading: [
        {
          id: "ja-3-r1",
          level: 1,
          text: "はじめまして。",
          reading: "はじめまして。",
          koreanReading: "하지메마시테.",
          meaning: "처음 뵙겠습니다.",
        },
        {
          id: "ja-3-r2",
          level: 2,
          text: "席を二つ予約しました。",
          reading: "せきを ふたつ よやく しました。",
          koreanReading: "세키오 후타츠 요야쿠 시마시타.",
          meaning: "자리 두 개 예약했습니다.",
        },
        {
          id: "ja-3-r3",
          level: 3,
          text: "メニューをもう少し見てもいいですか。",
          reading: "めにゅーを もうすこし みても いいですか。",
          koreanReading: "메뉴오 모스코시 미테모 이이데스카.",
          meaning: "메뉴를 조금 더 봐도 될까요?",
        },
        {
          id: "ja-3-r4",
          level: 4,
          text: "毎週三回くらい、近くの公園を歩いています。",
          reading:
            "まいしゅう さんかい くらい、ちかくの こうえんを あるいています。",
          koreanReading:
            "마이슈 산카이 쿠라이, 치카쿠노 코엔오 아루이테이마스.",
          meaning: "매주 세 번 정도 근처 공원을 걷고 있습니다.",
        },
        {
          id: "ja-3-r5",
          level: 5,
          text: "時間ができたら、ゆっくり温泉旅行に行きたいと思っています。",
          reading:
            "じかんが できたら、ゆっくり おんせん りょこうに いきたいと おもっています。",
          koreanReading:
            "지칸가 데키타라, 윳쿠리 온센 료코니 이키타이토 오못테이마스.",
          meaning:
            "시간이 생기면 여유롭게 온천 여행을 가고 싶다고 생각합니다.",
        },
      ],
      speaking: [
        {
          id: "ja-3-s1",
          level: 1,
          text: "今、元気ですか？",
          reading: "いま、げんきですか？",
          koreanReading: "이마, 겐키데스카?",
          meaning: "지금 잘 지내고 있나요?",
        },
        {
          id: "ja-3-s2",
          level: 2,
          text: "今日、何時に起きましたか？",
          reading: "きょう、なんじに おきましたか？",
          koreanReading: "쿄, 난지니 오키마시타카?",
          meaning: "오늘 몇 시에 일어났나요?",
        },
        {
          id: "ja-3-s3",
          level: 3,
          text: "趣味は何ですか？いつしますか？",
          reading: "しゅみは なんですか？いつ しますか？",
          koreanReading: "슈미와 난데스카? 이츠 시마스카?",
          meaning: "취미는 무엇인가요? 언제 하나요?",
        },
        {
          id: "ja-3-s4",
          level: 4,
          text: "旅行は山と海、どちらが好きですか？どうしてですか？",
          reading:
            "りょこうは やまと うみ、どちらが すきですか？どうしてですか？",
          koreanReading:
            "료코와 야마토 우미, 도치라가 스키데스카? 도우시테데스카?",
          meaning: "여행은 산과 바다 중 어느 쪽을 좋아하나요? 왜인가요?",
        },
      ],
    },
  ],

  zh: [
    {
      lang: "zh",
      form: 1,
      label: "시험지 A",
      reading: [
        {
          id: "zh-1-r1",
          level: 1,
          text: "你好，谢谢。",
          reading: "nǐ hǎo, xiè xie.",
          koreanReading: "니 하오, 시에 시에.",
          meaning: "안녕하세요, 감사합니다.",
        },
        {
          id: "zh-1-r2",
          level: 2,
          text: "请给我两杯冰水。",
          reading: "qǐng gěi wǒ liǎng bēi bīng shuǐ.",
          koreanReading: "칭 게이 워 량 베이 빙 수이.",
          meaning: "얼음물 두 잔 주세요.",
        },
        {
          id: "zh-1-r3",
          level: 3,
          text: "请问地铁站在哪里？",
          reading: "qǐng wèn dì tiě zhàn zài nǎ lǐ?",
          koreanReading: "칭 원 디 티에 잔 자이 나 리?",
          meaning: "실례지만 지하철역이 어디에 있나요?",
        },
        {
          id: "zh-1-r4",
          level: 4,
          text: "我明天早上八点去机场。",
          reading: "wǒ míng tiān zǎo shang bā diǎn qù jī chǎng.",
          koreanReading: "워 밍 티엔 자오 상 바 디엔 취 지 창.",
          meaning: "저는 내일 아침 8시에 공항에 갑니다.",
        },
        {
          id: "zh-1-r5",
          level: 5,
          text: "虽然中文有点难，但是我每天都练习十分钟。",
          reading:
            "suī rán zhōng wén yǒu diǎn nán, dàn shì wǒ měi tiān dōu liàn xí shí fēn zhōng.",
          koreanReading:
            "수이 란 중 원 여우 디엔 난, 단 스 워 메이 티엔 더우 리엔 시 스 펀 중.",
          meaning: "중국어가 조금 어렵지만 저는 매일 10분씩 연습합니다.",
        },
      ],
      speaking: [
        {
          id: "zh-1-s1",
          level: 1,
          text: "你喜欢吃什么？",
          reading: "nǐ xǐ huan chī shén me?",
          koreanReading: "니 시 환 츠 선 머?",
          meaning: "무엇을 먹는 걸 좋아하나요?",
        },
        {
          id: "zh-1-s2",
          level: 2,
          text: "你今天早上吃了什么？",
          reading: "nǐ jīn tiān zǎo shang chī le shén me?",
          koreanReading: "니 진 티엔 자오 상 츠 러 선 머?",
          meaning: "오늘 아침에 무엇을 먹었나요?",
        },
        {
          id: "zh-1-s3",
          level: 3,
          text: "你周末常常做什么？",
          reading: "nǐ zhōu mò cháng cháng zuò shén me?",
          koreanReading: "니 저우 모 창 창 줘 선 머?",
          meaning: "주말에 보통 무엇을 하나요?",
        },
        {
          id: "zh-1-s4",
          level: 4,
          text: "你最想去哪个地方旅行？为什么？",
          reading: "nǐ zuì xiǎng qù nǎ gè dì fāng lǚ xíng? wèi shén me?",
          koreanReading: "니 주이 샹 취 나 거 디 팡 뤼 싱? 웨이 선 머?",
          meaning: "가장 여행 가고 싶은 곳은 어디인가요? 왜인가요?",
        },
      ],
    },
    {
      lang: "zh",
      form: 2,
      label: "시험지 B",
      reading: [
        {
          id: "zh-2-r1",
          level: 1,
          text: "对不起，没关系。",
          reading: "duì bu qǐ, méi guān xi.",
          koreanReading: "두이 부 치, 메이 관 시.",
          meaning: "죄송합니다, 괜찮습니다.",
        },
        {
          id: "zh-2-r2",
          level: 2,
          text: "我要一杯热咖啡。",
          reading: "wǒ yào yì bēi rè kā fēi.",
          koreanReading: "워 야오 이 베이 러 카 페이.",
          meaning: "따뜻한 커피 한 잔 주세요.",
        },
        {
          id: "zh-2-r3",
          level: 3,
          text: "请问洗手间在几楼？",
          reading: "qǐng wèn xǐ shǒu jiān zài jǐ lóu?",
          koreanReading: "칭 원 시 서우 지엔 자이 지 러우?",
          meaning: "실례지만 화장실이 몇 층에 있나요?",
        },
        {
          id: "zh-2-r4",
          level: 4,
          text: "我们下午三点在酒店门口见面。",
          reading:
            "wǒ men xià wǔ sān diǎn zài jiǔ diàn mén kǒu jiàn miàn.",
          koreanReading:
            "워 먼 샤 우 산 디엔 자이 지우 디엔 먼 커우 지엔 미엔.",
          meaning: "우리는 오후 3시에 호텔 입구에서 만납니다.",
        },
        {
          id: "zh-2-r5",
          level: 5,
          text: "昨天我和朋友一起吃饭，那家餐厅的菜很好吃。",
          reading:
            "zuó tiān wǒ hé péng you yì qǐ chī fàn, nà jiā cān tīng de cài hěn hǎo chī.",
          koreanReading:
            "줘 티엔 워 허 펑 여우 이 치 츠 판, 나 자 찬 팅 더 차이 헌 하오 츠.",
          meaning:
            "어제 친구와 같이 밥을 먹었는데 그 식당 음식이 아주 맛있었어요.",
        },
      ],
      speaking: [
        {
          id: "zh-2-s1",
          level: 1,
          text: "你喜欢喝什么？",
          reading: "nǐ xǐ huan hē shén me?",
          koreanReading: "니 시 환 허 선 머?",
          meaning: "무엇을 마시는 걸 좋아하나요?",
        },
        {
          id: "zh-2-s2",
          level: 2,
          text: "你昨天晚上做了什么？",
          reading: "nǐ zuó tiān wǎn shang zuò le shén me?",
          koreanReading: "니 줘 티엔 완 상 줘 러 선 머?",
          meaning: "어제 저녁에 무엇을 했나요?",
        },
        {
          id: "zh-2-s3",
          level: 3,
          text: "你休息的时候想做什么？",
          reading: "nǐ xiū xi de shí hou xiǎng zuò shén me?",
          koreanReading: "니 시우 시 더 스 허우 샹 줘 선 머?",
          meaning: "쉴 때 무엇을 하고 싶나요?",
        },
        {
          id: "zh-2-s4",
          level: 4,
          text: "你最喜欢哪个季节？为什么？",
          reading: "nǐ zuì xǐ huan nǎ gè jì jié? wèi shén me?",
          koreanReading: "니 주이 시 환 나 거 지 지에? 웨이 선 머?",
          meaning: "가장 좋아하는 계절은 무엇인가요? 왜인가요?",
        },
      ],
    },
    {
      lang: "zh",
      form: 3,
      label: "시험지 C",
      reading: [
        {
          id: "zh-3-r1",
          level: 1,
          text: "你好，不客气。",
          reading: "nǐ hǎo, bú kè qi.",
          koreanReading: "니 하오, 부 커 치.",
          meaning: "안녕하세요, 천만에요.",
        },
        {
          id: "zh-3-r2",
          level: 2,
          text: "这个不要太辣，谢谢。",
          reading: "zhè gè bú yào tài là, xiè xie.",
          koreanReading: "저 거 부 야오 타이 라, 시에 시에.",
          meaning: "이건 너무 맵지 않게 해 주세요, 감사합니다.",
        },
        {
          id: "zh-3-r3",
          level: 3,
          text: "请问附近有便利店吗？",
          reading: "qǐng wèn fù jìn yǒu biàn lì diàn ma?",
          koreanReading: "칭 원 푸 진 여우 비엔 리 디엔 마?",
          meaning: "실례지만 근처에 편의점이 있나요?",
        },
        {
          id: "zh-3-r4",
          level: 4,
          text: "我每个星期去公园散步三次。",
          reading: "wǒ měi gè xīng qī qù gōng yuán sàn bù sān cì.",
          koreanReading: "워 메이 거 싱 치 취 궁 위안 산 부 산 츠.",
          meaning: "저는 매주 세 번 공원에 산책하러 갑니다.",
        },
        {
          id: "zh-3-r5",
          level: 5,
          text: "如果今年有时间，我想和家人一起去海边玩两天。",
          reading:
            "rú guǒ jīn nián yǒu shí jiān, wǒ xiǎng hé jiā rén yì qǐ qù hǎi biān wán liǎng tiān.",
          koreanReading:
            "루 궈 진 니엔 여우 스 지엔, 워 샹 허 자 런 이 치 취 하이 비엔 완 량 티엔.",
          meaning:
            "올해 시간이 생기면 가족과 함께 바닷가에 이틀 놀러 가고 싶습니다.",
        },
      ],
      speaking: [
        {
          id: "zh-3-s1",
          level: 1,
          text: "你今天好吗？",
          reading: "nǐ jīn tiān hǎo ma?",
          koreanReading: "니 진 티엔 하오 마?",
          meaning: "오늘 기분이 어떤가요?",
        },
        {
          id: "zh-3-s2",
          level: 2,
          text: "你今天几点起床的？",
          reading: "nǐ jīn tiān jǐ diǎn qǐ chuáng de?",
          koreanReading: "니 진 티엔 지 디엔 치 촹 더?",
          meaning: "오늘 몇 시에 일어났나요?",
        },
        {
          id: "zh-3-s3",
          level: 3,
          text: "你有什么爱好？",
          reading: "nǐ yǒu shén me ài hào?",
          koreanReading: "니 여우 선 머 아이 하오?",
          meaning: "어떤 취미가 있나요?",
        },
        {
          id: "zh-3-s4",
          level: 4,
          text: "你喜欢在家里休息还是出去玩？为什么？",
          reading:
            "nǐ xǐ huan zài jiā lǐ xiū xi hái shì chū qù wán? wèi shén me?",
          koreanReading:
            "니 시 환 자이 자 리 시우 시 하이 스 추 취 완? 웨이 선 머?",
          meaning: "집에서 쉬는 것과 밖에 나가 노는 것 중 어느 쪽을 좋아하나요? 왜인가요?",
        },
      ],
    },
  ],
};

export function getLevelTestForm(
  lang: TalkLang,
  form: LevelTestFormNumber,
): LevelTestForm {
  return LEVEL_TEST_FORMS[lang][form - 1];
}
