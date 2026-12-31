import type { ZhPhrase, ZhPhraseCategoryInfo } from "./types";

/**
 * 표준 중국어(보통화, 간체자) 여행 회화 72문장.
 *
 * [병음 표기 규칙]
 * - 한자 한 글자당 공백으로 구분된 병음 한 음절로 1:1 대응시킨다.
 * - 不와 一는 실제 발음되는 바뀐 성조로 표기한다.
 *   (예: 不要 bú yào, 不客气 bú kè qi, 不见 bú jiàn, 不懂 bù dǒng,
 *        对不起 duì bu qǐ / 打不开 dǎ bu kāi / 听不懂 tīng bu dǒng 가능보어 경성 bu,
 *        一个 yí gè, 一下 yí xià, 下一站 xià yí zhàn, 一杯 yì bēi, 一点 yì diǎn, 一条 yì tiáo)
 * - 3성 연속은 원래 성조 부호를 그대로 표기한다.
 *   (예: 你好 nǐ hǎo, 可以 kě yǐ, 洗手间 xǐ shǒu jiān, 哪里 nǎ lǐ)
 *
 * [한글 발음 통일 규칙]
 * - 초보자가 성조 병음과 나란히 보고 바로 소리 낼 수 있도록 모든 음절을
 *   아래 한 가지 규칙으로 통일해 적는다.
 *   - 성모: b/d/g/j/zh/z -> ㅂ/ㄷ/ㄱ/ㅈ/ㅈ/ㅈ, p/t/k/q/ch/c/f -> ㅍ/ㅌ/ㅋ/ㅊ/ㅊ/ㅊ/ㅍ,
 *     m/n/l/h/x/sh/s/r -> ㅁ/ㄴ/ㄹ/ㅎ/ㅅ/ㅅ/ㅅ/ㄹ
 *   - 설첨모음(zh/ch/sh/r/z/c/s + i) -> 으 (즈·츠·스·르)
 *   - 이중·비모음: ai 아이, ei 에이, ao 아오, ou 어우, an 안, en 언, ang 앙, eng 엉, ong 웅
 *   - i계: ia 야(j/q/x 뒤 자·차·샤), ie 이예/이에(실용: xie 시에, bie 비에, tie 티에),
 *     iao 야오(j/q/x 뒤 자오·차오·샤오), iu 이우, ian 이엔, in 인, iang 양(j/q/x 뒤 장·창·샹), ing 잉
 *   - u계: ua 와, uo 워, uai 와이, ui 우이(단독 wei 웨이), uan 완, un 운(단독 wen 원), uang 왕
 *   - ü계: ü 위, üe 위에, üan 위안, ün 윈
 */

export const ZH_PHRASE_CATEGORIES: readonly ZhPhraseCategoryInfo[] = [
  {
    id: "basic",
    label: "인사·기본",
    description: "인사, 감사, 사과, 처음 말 걸기에서 쓰는 기본 표현",
  },
  {
    id: "restaurant",
    label: "식당",
    description: "인원 말하기, 메뉴, 주문, 맵기·재료 요청, 계산 표현",
  },
  {
    id: "hotel",
    label: "호텔",
    description: "체크인·아웃, 짐 보관, 와이파이, 객실 요청 표현",
  },
  {
    id: "transit",
    label: "교통",
    description: "지하철, 표 사기, 택시 목적지, 정차와 하차 표현",
  },
  {
    id: "directions",
    label: "길 묻기",
    description: "화장실, 출구, 방향, 거리, 근처 편의점 묻기",
  },
  {
    id: "shopping",
    label: "쇼핑",
    description: "가격, 구경, 입어보기, 사이즈, 할인, 결제, 봉투 표현",
  },
  {
    id: "airport",
    label: "공항·입국",
    description: "여행 목적, 숙박, 탑승구, 수하물, 환전, 좌석 표현",
  },
  {
    id: "emergency",
    label: "도움 요청",
    description: "도움, 천천히 말하기, 길 잃음, 분실, 아플 때 표현",
  },
];

export const ZH_PHRASES: readonly ZhPhrase[] = [
  // =========================================================================
  // 1. 인사·기본 (basic) — 9문장
  // =========================================================================
  {
    id: "zh-basic-01",
    category: "basic",
    text: "你好。",
    reading: "nǐ hǎo.",
    koreanReading: "니 하오.",
    meaning: "안녕하세요.",
  },
  {
    id: "zh-basic-02",
    category: "basic",
    text: "谢谢。",
    reading: "xiè xie.",
    koreanReading: "시에 시에.",
    meaning: "감사합니다.",
  },
  {
    id: "zh-basic-03",
    category: "basic",
    text: "不客气。",
    reading: "bú kè qi.",
    koreanReading: "부 커 치.",
    meaning: "천만에요.",
  },
  {
    id: "zh-basic-04",
    category: "basic",
    text: "对不起。",
    reading: "duì bu qǐ.",
    koreanReading: "두이 부 치.",
    meaning: "죄송합니다.",
  },
  {
    id: "zh-basic-05",
    category: "basic",
    text: "没关系。",
    reading: "méi guān xi.",
    koreanReading: "메이 관 시.",
    meaning: "괜찮습니다.",
  },
  {
    id: "zh-basic-06",
    category: "basic",
    text: "不好意思。",
    reading: "bù hǎo yì si.",
    koreanReading: "부 하오 이 스.",
    meaning: "실례합니다.",
  },
  {
    id: "zh-basic-07",
    category: "basic",
    text: "请问。",
    reading: "qǐng wèn.",
    koreanReading: "칭 원.",
    meaning: "실례지만 여쭤볼게요.",
  },
  {
    id: "zh-basic-08",
    category: "basic",
    text: "我是韩国人。",
    reading: "wǒ shì hán guó rén.",
    koreanReading: "워 스 한 궈 런.",
    meaning: "저는 한국 사람입니다.",
  },
  {
    id: "zh-basic-09",
    category: "basic",
    text: "我不会说中文。",
    reading: "wǒ bú huì shuō zhōng wén.",
    koreanReading: "워 부 후이 숴 중 원.",
    meaning: "저는 중국어를 못 합니다.",
  },

  // =========================================================================
  // 2. 식당 (restaurant) — 9문장
  // =========================================================================
  {
    id: "zh-restaurant-01",
    category: "restaurant",
    text: "两位。",
    reading: "liǎng wèi.",
    koreanReading: "량 웨이.",
    meaning: "두 명입니다.",
  },
  {
    id: "zh-restaurant-02",
    category: "restaurant",
    text: "请给我菜单。",
    reading: "qǐng gěi wǒ cài dān.",
    koreanReading: "칭 게이 워 차이 단.",
    meaning: "메뉴판 좀 주세요.",
  },
  {
    id: "zh-restaurant-03",
    category: "restaurant",
    text: "有韩语菜单吗？",
    reading: "yǒu hán yǔ cài dān ma?",
    koreanReading: "여우 한 위 차이 단 마?",
    meaning: "한국어 메뉴판이 있나요?",
  },
  {
    id: "zh-restaurant-04",
    category: "restaurant",
    text: "我要这个。",
    reading: "wǒ yào zhè gè.",
    koreanReading: "워 야오 저 거.",
    meaning: "이것으로 주세요.",
  },
  {
    id: "zh-restaurant-05",
    category: "restaurant",
    text: "请给我一杯冰水。",
    reading: "qǐng gěi wǒ yì bēi bīng shuǐ.",
    koreanReading: "칭 게이 워 이 베이 빙 수이.",
    meaning: "찬물 한 잔 주세요.",
  },
  {
    id: "zh-restaurant-06",
    category: "restaurant",
    text: "请不要放香菜。",
    reading: "qǐng bú yào fàng xiāng cài.",
    koreanReading: "칭 부 야오 팡 샹 차이.",
    meaning: "고수는 빼 주세요.",
  },
  {
    id: "zh-restaurant-07",
    category: "restaurant",
    text: "请不要太辣。",
    reading: "qǐng bú yào tài là.",
    koreanReading: "칭 부 야오 타이 라.",
    meaning: "너무 맵지 않게 해 주세요.",
  },
  {
    id: "zh-restaurant-08",
    category: "restaurant",
    text: "很好吃。",
    reading: "hěn hǎo chī.",
    koreanReading: "헌 하오 츠.",
    meaning: "정말 맛있어요.",
  },
  {
    id: "zh-restaurant-09",
    category: "restaurant",
    text: "请买单。",
    reading: "qǐng mǎi dān.",
    koreanReading: "칭 마이 단.",
    meaning: "계산해 주세요.",
  },

  // =========================================================================
  // 3. 호텔 (hotel) — 9문장
  // =========================================================================
  {
    id: "zh-hotel-01",
    category: "hotel",
    text: "我要办理入住。",
    reading: "wǒ yào bàn lǐ rù zhù.",
    koreanReading: "워 야오 반 리 루 주.",
    meaning: "체크인하고 싶습니다.",
  },
  {
    id: "zh-hotel-02",
    category: "hotel",
    text: "我提前预订了。",
    reading: "wǒ tí qián yù dìng le.",
    koreanReading: "워 티 치엔 위 딩 러.",
    meaning: "미리 예약했습니다.",
  },
  {
    id: "zh-hotel-03",
    category: "hotel",
    text: "这是我的护照。",
    reading: "zhè shì wǒ de hù zhào.",
    koreanReading: "저 스 워 더 후 자오.",
    meaning: "제 여권입니다.",
  },
  {
    id: "zh-hotel-04",
    category: "hotel",
    text: "可以先存行李吗？",
    reading: "kě yǐ xiān cún xíng li ma?",
    koreanReading: "커 이 시엔 춘 싱 리 마?",
    meaning: "짐을 먼저 맡길 수 있나요?",
  },
  {
    id: "zh-hotel-05",
    category: "hotel",
    text: "早餐几点开始？",
    reading: "zǎo cān jǐ diǎn kāi shǐ?",
    koreanReading: "자오 찬 지 디엔 카이 스?",
    meaning: "조식은 몇 시에 시작하나요?",
  },
  {
    id: "zh-hotel-06",
    category: "hotel",
    text: "无线网密码是什么？",
    reading: "wú xiàn wǎng mì mǎ shì shén me?",
    koreanReading: "우 시엔 왕 미 마 스 선 머?",
    meaning: "와이파이 비밀번호가 무엇인가요?",
  },
  {
    id: "zh-hotel-07",
    category: "hotel",
    text: "房卡打不开门。",
    reading: "fáng kǎ dǎ bu kāi mén.",
    koreanReading: "팡 카 다 부 카이 먼.",
    meaning: "카드키로 문이 안 열려요.",
  },
  {
    id: "zh-hotel-08",
    category: "hotel",
    text: "请给我一条毛巾。",
    reading: "qǐng gěi wǒ yì tiáo máo jīn.",
    koreanReading: "칭 게이 워 이 탸오 마오 진.",
    meaning: "수건 한 장 주세요.",
  },
  {
    id: "zh-hotel-09",
    category: "hotel",
    text: "我要退房。",
    reading: "wǒ yào tuì fáng.",
    koreanReading: "워 야오 투이 팡.",
    meaning: "체크아웃하겠습니다.",
  },

  // =========================================================================
  // 4. 교통 (transit) — 9문장
  // =========================================================================
  {
    id: "zh-transit-01",
    category: "transit",
    text: "地铁站在哪里？",
    reading: "dì tiě zhàn zài nǎ lǐ?",
    koreanReading: "디 티에 잔 자이 나 리?",
    meaning: "지하철역이 어디인가요?",
  },
  {
    id: "zh-transit-02",
    category: "transit",
    text: "我要买一张票。",
    reading: "wǒ yào mǎi yì zhāng piào.",
    koreanReading: "워 야오 마이 이 장 퍄오.",
    meaning: "표 한 장 사고 싶어요.",
  },
  {
    id: "zh-transit-03",
    category: "transit",
    text: "这趟车去机场吗？",
    reading: "zhè tàng chē qù jī chǎng ma?",
    koreanReading: "저 탕 처 취 지 창 마?",
    meaning: "이 차는 공항에 가나요?",
  },
  {
    id: "zh-transit-04",
    category: "transit",
    text: "我要去这个地方。",
    reading: "wǒ yào qù zhè gè dì fang.",
    koreanReading: "워 야오 취 저 거 디 팡.",
    meaning: "이곳에 가고 싶어요.",
  },
  {
    id: "zh-transit-05",
    category: "transit",
    text: "请在这里停车。",
    reading: "qǐng zài zhè lǐ tíng chē.",
    koreanReading: "칭 자이 저 리 팅 처.",
    meaning: "여기서 세워 주세요.",
  },
  {
    id: "zh-transit-06",
    category: "transit",
    text: "大概需要多长时间？",
    reading: "dà gài xū yào duō cháng shí jiān?",
    koreanReading: "다 가이 쉬 야오 둬 창 스 지엔?",
    meaning: "대략 시간이 얼마나 걸리나요?",
  },
  {
    id: "zh-transit-07",
    category: "transit",
    text: "下一站是哪里？",
    reading: "xià yí zhàn shì nǎ lǐ?",
    koreanReading: "샤 이 잔 스 나 리?",
    meaning: "다음 역은 어디인가요?",
  },
  {
    id: "zh-transit-08",
    category: "transit",
    text: "我要在这里下车。",
    reading: "wǒ yào zài zhè lǐ xià chē.",
    koreanReading: "워 야오 자이 저 리 샤 처.",
    meaning: "여기서 내릴게요.",
  },
  {
    id: "zh-transit-09",
    category: "transit",
    text: "到了请告诉我。",
    reading: "dào le qǐng gào su wǒ.",
    koreanReading: "다오 러 칭 가오 수 워.",
    meaning: "도착하면 알려 주세요.",
  },

  // =========================================================================
  // 5. 길 묻기 (directions) — 9문장
  // =========================================================================
  {
    id: "zh-directions-01",
    category: "directions",
    text: "洗手间在哪里？",
    reading: "xǐ shǒu jiān zài nǎ lǐ?",
    koreanReading: "시 서우 지엔 자이 나 리?",
    meaning: "화장실이 어디에 있나요?",
  },
  {
    id: "zh-directions-02",
    category: "directions",
    text: "出口在哪里？",
    reading: "chū kǒu zài nǎ lǐ?",
    koreanReading: "추 커우 자이 나 리?",
    meaning: "출구가 어디에 있나요?",
  },
  {
    id: "zh-directions-03",
    category: "directions",
    text: "请问怎么走？",
    reading: "qǐng wèn zěn me zǒu?",
    koreanReading: "칭 원 전 머 저우?",
    meaning: "어떻게 가나요?",
  },
  {
    id: "zh-directions-04",
    category: "directions",
    text: "离这里远吗？",
    reading: "lí zhè lǐ yuǎn ma?",
    koreanReading: "리 저 리 위안 마?",
    meaning: "여기서 먼가요?",
  },
  {
    id: "zh-directions-05",
    category: "directions",
    text: "走过去要多久？",
    reading: "zǒu guò qù yào duō jiǔ?",
    koreanReading: "저우 궈 취 야오 둬 지우?",
    meaning: "걸어가면 얼마나 걸리나요?",
  },
  {
    id: "zh-directions-06",
    category: "directions",
    text: "是一直往前走吗？",
    reading: "shì yì zhí wǎng qián zǒu ma?",
    koreanReading: "스 이 즈 왕 치엔 저우 마?",
    meaning: "계속 앞으로 직진하면 되나요?",
  },
  {
    id: "zh-directions-07",
    category: "directions",
    text: "在左边还是右边？",
    reading: "zài zuǒ biān hái shì yòu biān?",
    koreanReading: "자이 줘 비엔 하이 스 여우 비엔?",
    meaning: "왼쪽인가요, 오른쪽인가요?",
  },
  {
    id: "zh-directions-08",
    category: "directions",
    text: "附近有便利店吗？",
    reading: "fù jìn yǒu biàn lì diàn ma?",
    koreanReading: "푸 진 여우 비엔 리 디엔 마?",
    meaning: "근처에 편의점이 있나요?",
  },
  {
    id: "zh-directions-09",
    category: "directions",
    text: "请看这个地图。",
    reading: "qǐng kàn zhè gè dì tú.",
    koreanReading: "칭 칸 저 거 디 투.",
    meaning: "이 지도를 봐 주세요.",
  },

  // =========================================================================
  // 6. 쇼핑 (shopping) — 9문장
  // =========================================================================
  {
    id: "zh-shopping-01",
    category: "shopping",
    text: "这个多少钱？",
    reading: "zhè gè duō shao qián?",
    koreanReading: "저 거 둬 사오 치엔?",
    meaning: "이거 얼마인가요?",
  },
  {
    id: "zh-shopping-02",
    category: "shopping",
    text: "我先看看。",
    reading: "wǒ xiān kàn kan.",
    koreanReading: "워 시엔 칸 칸.",
    meaning: "먼저 둘러볼게요.",
  },
  {
    id: "zh-shopping-03",
    category: "shopping",
    text: "可以试一下吗？",
    reading: "kě yǐ shì yí xià ma?",
    koreanReading: "커 이 스 이 샤 마?",
    meaning: "한번 입어 봐도 될까요?",
  },
  {
    id: "zh-shopping-04",
    category: "shopping",
    text: "有大一点的吗？",
    reading: "yǒu dà yì diǎn de ma?",
    koreanReading: "여우 다 이 디엔 더 마?",
    meaning: "조금 더 큰 것이 있나요?",
  },
  {
    id: "zh-shopping-05",
    category: "shopping",
    text: "有别的颜色吗？",
    reading: "yǒu bié de yán sè ma?",
    koreanReading: "여우 비에 더 옌 서 마?",
    meaning: "다른 색상이 있나요?",
  },
  {
    id: "zh-shopping-06",
    category: "shopping",
    text: "太贵了。",
    reading: "tài guì le.",
    koreanReading: "타이 구이 러.",
    meaning: "너무 비싸요.",
  },
  {
    id: "zh-shopping-07",
    category: "shopping",
    text: "可以便宜一点吗？",
    reading: "kě yǐ pián yi yì diǎn ma?",
    koreanReading: "커 이 피엔 이 이 디엔 마?",
    meaning: "조금 깎아 주실 수 있나요?",
  },
  {
    id: "zh-shopping-08",
    category: "shopping",
    text: "可以扫码付款吗？",
    reading: "kě yǐ sǎo mǎ fù kuǎn ma?",
    koreanReading: "커 이 사오 마 푸 콴 마?",
    meaning: "QR코드로 결제할 수 있나요?",
  },
  {
    id: "zh-shopping-09",
    category: "shopping",
    text: "请给我一个袋子。",
    reading: "qǐng gěi wǒ yí gè dài zi.",
    koreanReading: "칭 게이 워 이 거 다이 즈.",
    meaning: "봉투 하나 주세요.",
  },

  // =========================================================================
  // 7. 공항·입국 (airport) — 9문장
  // =========================================================================
  {
    id: "zh-airport-01",
    category: "airport",
    text: "我是来旅游的。",
    reading: "wǒ shì lái lǚ yóu de.",
    koreanReading: "워 스 라이 뤼 여우 더.",
    meaning: "여행하러 왔습니다.",
  },
  {
    id: "zh-airport-02",
    category: "airport",
    text: "我住三天。",
    reading: "wǒ zhù sān tiān.",
    koreanReading: "워 주 산 티엔.",
    meaning: "사흘 머뭅니다.",
  },
  {
    id: "zh-airport-03",
    category: "airport",
    text: "我住在这家酒店。",
    reading: "wǒ zhù zài zhè jiā jiǔ diàn.",
    koreanReading: "워 주 자이 저 자 지우 디엔.",
    meaning: "이 호텔에 묵습니다.",
  },
  {
    id: "zh-airport-04",
    category: "airport",
    text: "登机口在哪里？",
    reading: "dēng jī kǒu zài nǎ lǐ?",
    koreanReading: "덩 지 커우 자이 나 리?",
    meaning: "탑승구가 어디인가요?",
  },
  {
    id: "zh-airport-05",
    category: "airport",
    text: "在哪里取行李？",
    reading: "zài nǎ lǐ qǔ xíng li?",
    koreanReading: "자이 나 리 취 싱 리?",
    meaning: "짐은 어디서 찾나요?",
  },
  {
    id: "zh-airport-06",
    category: "airport",
    text: "我的行李没到。",
    reading: "wǒ de xíng li méi dào.",
    koreanReading: "워 더 싱 리 메이 다오.",
    meaning: "제 짐이 안 나왔어요.",
  },
  {
    id: "zh-airport-07",
    category: "airport",
    text: "在哪里可以换钱？",
    reading: "zài nǎ lǐ kě yǐ huàn qián?",
    koreanReading: "자이 나 리 커 이 환 치엔?",
    meaning: "어디서 환전할 수 있나요?",
  },
  {
    id: "zh-airport-08",
    category: "airport",
    text: "我要靠窗的座位。",
    reading: "wǒ yào kào chuāng de zuò wèi.",
    koreanReading: "워 야오 카오 촹 더 줘 웨이.",
    meaning: "창가 좌석으로 주세요.",
  },
  {
    id: "zh-airport-09",
    category: "airport",
    text: "这班飞机晚点了吗？",
    reading: "zhè bān fēi jī wǎn diǎn le ma?",
    koreanReading: "저 반 페이 지 완 디엔 러 마?",
    meaning: "이 비행기는 연착됐나요?",
  },

  // =========================================================================
  // 8. 도움 요청 (emergency) — 9문장
  // =========================================================================
  {
    id: "zh-emergency-01",
    category: "emergency",
    text: "请帮帮我。",
    reading: "qǐng bāng bang wǒ.",
    koreanReading: "칭 방 방 워.",
    meaning: "도와주세요.",
  },
  {
    id: "zh-emergency-02",
    category: "emergency",
    text: "我听不懂。",
    reading: "wǒ tīng bu dǒng.",
    koreanReading: "워 팅 부 둥.",
    meaning: "못 알아듣겠어요.",
  },
  {
    id: "zh-emergency-03",
    category: "emergency",
    text: "请说慢一点。",
    reading: "qǐng shuō màn yì diǎn.",
    koreanReading: "칭 숴 만 이 디엔.",
    meaning: "조금 천천히 말씀해 주세요.",
  },
  {
    id: "zh-emergency-04",
    category: "emergency",
    text: "请写下来。",
    reading: "qǐng xiě xià lái.",
    koreanReading: "칭 시에 샤 라이.",
    meaning: "적어 주세요.",
  },
  {
    id: "zh-emergency-05",
    category: "emergency",
    text: "我迷路了。",
    reading: "wǒ mí lù le.",
    koreanReading: "워 미 루 러.",
    meaning: "길을 잃었어요.",
  },
  {
    id: "zh-emergency-06",
    category: "emergency",
    text: "我的手机不见了。",
    reading: "wǒ de shǒu jī bú jiàn le.",
    koreanReading: "워 더 서우 지 부 지엔 러.",
    meaning: "휴대폰을 잃어버렸어요.",
  },
  {
    id: "zh-emergency-07",
    category: "emergency",
    text: "我不舒服。",
    reading: "wǒ bù shū fu.",
    koreanReading: "워 부 수 푸.",
    meaning: "몸이 안 좋아요.",
  },
  {
    id: "zh-emergency-08",
    category: "emergency",
    text: "附近有药店吗？",
    reading: "fù jìn yǒu yào diàn ma?",
    koreanReading: "푸 진 여우 야오 디엔 마?",
    meaning: "근처에 약국이 있나요?",
  },
  {
    id: "zh-emergency-09",
    category: "emergency",
    text: "请帮我叫救护车。",
    reading: "qǐng bāng wǒ jiào jiù hù chē.",
    koreanReading: "칭 방 워 자오 지우 후 처.",
    meaning: "구급차를 불러 주세요.",
  },
];
