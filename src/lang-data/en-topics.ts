import type { EnTopic } from "./types";

export interface EnEasyTopic {
  id: string;
  label: string;
  prompt: string;
}

export const EN_EASY_TOPICS: readonly EnEasyTopic[] = [
  {
    id: "en-easy-food",
    label: "음식",
    prompt:
      "Favorite food, snacks, and drinks using simple choice questions like 'Do you like pizza or chicken?'",
  },
  {
    id: "en-easy-school",
    label: "학교",
    prompt:
      "School life, favorite class, lunch, and friends at school in very easy English.",
  },
  {
    id: "en-easy-hobby",
    label: "취미",
    prompt:
      "Easy hobbies like music, games, movies, and sports in simple everyday English.",
  },
  {
    id: "en-easy-family",
    label: "가족",
    prompt:
      "Family members, pets, and fun things to do together with family in easy English.",
  },
  {
    id: "en-easy-weekend",
    label: "주말",
    prompt:
      "Easy weekend plans, resting at home, or going out on Saturday and Sunday.",
  },
];

export const EN_TOPICS: readonly EnTopic[] = [
  // Daily life (6)
  {
    id: "en-daily-01",
    category: "daily",
    titleEn: "Morning Routine",
    titleKo: "아침 루틴",
    promptEn: "Walk through what a typical morning looks like for you.",
    promptKo: "평소 아침을 어떻게 보내는지 이야기해 보세요.",
    starters: [
      {
        en: "The first thing I usually do after waking up is...",
        ko: "일어나서 보통 가장 먼저 하는 일은 ...입니다.",
      },
      {
        en: "My mornings feel much better when I have time to...",
        ko: "...할 시간이 있을 때 아침 기분이 훨씬 좋습니다.",
      },
    ],
  },
  {
    id: "en-daily-02",
    category: "daily",
    titleEn: "Weekend Plans",
    titleKo: "주말 계획",
    promptEn: "Talk about how you like to spend your weekends.",
    promptKo: "주말을 주로 어떻게 보내고 싶은지 이야기해 보세요.",
    starters: [
      {
        en: "On weekends, I like to balance resting with...",
        ko: "주말에는 쉬는 것과 ... 사이의 균형을 맞추려고 합니다.",
      },
      {
        en: "This coming weekend, I am hoping to...",
        ko: "이번 주말에는 ...해 보려고 합니다.",
      },
    ],
  },
  {
    id: "en-daily-03",
    category: "daily",
    titleEn: "Sleep Habits",
    titleKo: "수면 습관",
    promptEn: "Describe your sleep schedule and what helps you sleep well.",
    promptKo: "평소 수면 패턴과 숙면에 도움이 되는 습관을 말해 보세요.",
    starters: [
      {
        en: "Lately, I have been trying to go to bed around...",
        ko: "요즘은 ...시쯤 자려고 노력하고 있습니다.",
      },
      {
        en: "One thing that really affects how well I sleep is...",
        ko: "제 수면의 질에 크게 영향을 주는 한 가지는 ...입니다.",
      },
    ],
  },
  {
    id: "en-daily-04",
    category: "daily",
    titleEn: "Weather and Mood",
    titleKo: "날씨와 기분",
    promptEn: "How does the weather change your energy or plans for the day?",
    promptKo: "날씨가 하루의 기분이나 계획에 어떤 영향을 주는지 말해 보세요.",
    starters: [
      {
        en: "Whenever the weather is sunny and cool, I feel like...",
        ko: "날씨가 맑고 선선할 때마다 ...하고 싶어집니다.",
      },
      {
        en: "On rainy days, I usually prefer to...",
        ko: "비 오는 날에는 보통 ...하는 편을 좋아합니다.",
      },
    ],
  },
  {
    id: "en-daily-05",
    category: "daily",
    titleEn: "Getting Around Town",
    titleKo: "일상 이동과 교통",
    promptEn:
      "Talk about how you usually get around and what you do on the way.",
    promptKo:
      "평소 주로 이용하는 이동 수단과 이동 중 하는 일을 이야기해 보세요.",
    starters: [
      {
        en: "Most days, I commute by..., and the trip takes about...",
        ko: "보통 ...로 출퇴근하고, 이동 시간은 약 ...입니다.",
      },
      {
        en: "To pass the time while commuting, I often...",
        ko: "이동하는 동안 시간을 보내려고 자주 ...합니다.",
      },
    ],
  },
  {
    id: "en-daily-06",
    category: "daily",
    titleEn: "Small Joys in Daily Life",
    titleKo: "일상의 소소한 즐거움",
    promptEn: "Share a few small moments that make an ordinary day feel good.",
    promptKo: "평범한 하루를 기분 좋게 만드는 작은 순간들을 말해 보세요.",
    starters: [
      {
        en: "A small part of my day that I really look forward to is...",
        ko: "하루 중 제가 정말 기다리는 소소한 순간은 ...입니다.",
      },
      {
        en: "Even on a busy day, I feel refreshed when...",
        ko: "바쁜 날이라도 ...할 때 기분이 한결 나아집니다.",
      },
    ],
  },

  // Food & Dining (6)
  {
    id: "en-food-01",
    category: "food",
    titleEn: "Favorite Comfort Food",
    titleKo: "좋아하는 소울푸드",
    promptEn: "What food do you crave when you are tired or stressed?",
    promptKo: "피곤하거나 스트레스 받을 때 가장 생각나는 음식을 말해 보세요.",
    starters: [
      {
        en: "Whenever I have a long day, my go-to comfort food is...",
        ko: "긴 하루를 보낼 때마다 제가 찾는 소울푸드는 ...입니다.",
      },
      {
        en: "What I love most about it is the combination of...",
        ko: "그 음식에서 가장 좋은 점은 ...의 조화입니다.",
      },
    ],
  },
  {
    id: "en-food-02",
    category: "food",
    titleEn: "Coffee or Tea",
    titleKo: "커피와 차 취향",
    promptEn: "Talk about your favorite café drink and when you drink it.",
    promptKo: "즐겨 마시는 카페 음료와 주로 마시는 시간대를 이야기해 보세요.",
    starters: [
      {
        en: "I am definitely more of a coffee person because...",
        ko: "저는 확실히 커피 쪽을 더 좋아하는데, 그 이유는 ...입니다.",
      },
      {
        en: "When I visit a café, I almost always order...",
        ko: "카페에 가면 거의 항상 ...을 주문합니다.",
      },
    ],
  },
  {
    id: "en-food-03",
    category: "food",
    titleEn: "Cooking vs. Eating Out",
    titleKo: "직접 요리와 외식",
    promptEn: "Compare cooking at home with eating at restaurants.",
    promptKo: "집에서 요리해 먹는 것과 외식하는 것의 장단점을 비교해 보세요.",
    starters: [
      {
        en: "During the week, I tend to... because it is more convenient.",
        ko: "주중에는 더 편해서 주로 ...하는 편입니다.",
      },
      {
        en: "One dish I actually enjoy making at home is...",
        ko: "집에서 직접 만드는 걸 좋아하는 요리 하나는 ...입니다.",
      },
    ],
  },
  {
    id: "en-food-04",
    category: "food",
    titleEn: "A Memorable Meal",
    titleKo: "기억에 남는 식사",
    promptEn:
      "Describe a meal you still remember clearly and why it stood out.",
    promptKo: "아직도 생생하게 기억나는 식사와 그 이유를 이야기해 보세요.",
    starters: [
      {
        en: "I still remember a meal I had in...",
        ko: "...에서 먹은 식사가 아직도 기억납니다.",
      },
      {
        en: "It was not just the food, but also the atmosphere...",
        ko: "음식뿐만 아니라 분위기도 ...해서 특별했습니다.",
      },
    ],
  },
  {
    id: "en-food-05",
    category: "food",
    titleEn: "Street Food and Snacks",
    titleKo: "길거리 음식과 간식",
    promptEn: "Talk about snacks or street foods you love picking up.",
    promptKo: "자주 사 먹는 간식이나 좋아하는 길거리 음식을 소개해 보세요.",
    starters: [
      {
        en: "If I get hungry in the afternoon, I usually grab...",
        ko: "오후에 출출해지면 보통 ...을 간단히 먹습니다.",
      },
      {
        en: "A local street food I would recommend to anyone is...",
        ko: "누구에게나 추천하고 싶은 현지 길거리 음식은 ...입니다.",
      },
    ],
  },
  {
    id: "en-food-06",
    category: "food",
    titleEn: "Choosing a Restaurant",
    titleKo: "식당 고르는 기준",
    promptEn: "How do you decide where to eat when trying somewhere new?",
    promptKo: "새로운 식당을 고를 때 어떤 기준으로 결정하는지 말해 보세요.",
    starters: [
      {
        en: "Before choosing a new restaurant, I usually check...",
        ko: "새 식당을 고르기 전에 보통 ...을 먼저 확인합니다.",
      },
      {
        en: "I do not mind waiting in line if the place is known for...",
        ko: "...으로 유명한 곳이라면 줄 서는 것도 괜찮습니다.",
      },
    ],
  },

  // Travel (6)
  {
    id: "en-travel-01",
    category: "travel",
    titleEn: "A Place Worth Revisiting",
    titleKo: "다시 가고 싶은 여행지",
    promptEn: "Talk about a city or country you would gladly visit again.",
    promptKo: "기꺼이 다시 방문하고 싶은 도시나 나라를 이야기해 보세요.",
    starters: [
      {
        en: "One destination I never get tired of visiting is...",
        ko: "몇 번을 가도 질리지 않는 여행지 중 하나는 ...입니다.",
      },
      {
        en: "Next time I go back, I want to spend more time...",
        ko: "다음에 다시 가면 ...하는 데 시간을 더 쓰고 싶습니다.",
      },
    ],
  },
  {
    id: "en-travel-02",
    category: "travel",
    titleEn: "Packing Essentials",
    titleKo: "여행 필수품",
    promptEn: "What items do you always pack, and how do you pack light?",
    promptKo: "여행할 때 꼭 챙기는 물건과 짐을 가볍게 싸는 요령을 말해 보세요.",
    starters: [
      {
        en: "No matter how short the trip is, I always pack...",
        ko: "아무리 짧은 여행이라도 항상 ...은 챙깁니다.",
      },
      {
        en: "Over time, I learned that I do not really need...",
        ko: "여행을 다니다 보니 ...은 굳이 필요 없다는 걸 알게 됐습니다.",
      },
    ],
  },
  {
    id: "en-travel-03",
    category: "travel",
    titleEn: "Planned vs. Spontaneous Trips",
    titleKo: "계획형 여행과 즉흥 여행",
    promptEn: "Do you prefer a detailed itinerary or leaving room to wander?",
    promptKo: "세부 일정을 짜는 편인지, 여유롭게 다니는 편인지 말해 보세요.",
    starters: [
      {
        en: "When I travel, I like to plan the main highlights and leave...",
        ko: "여행할 때는 핵심 일정만 정해 두고 ...은 비워 두는 편입니다.",
      },
      {
        en: "Some of my favorite travel memories are from times when I just...",
        ko: "여행 중 특히 좋았던 추억으로는 그저 ...했던 때가 있습니다.",
      },
    ],
  },
  {
    id: "en-travel-04",
    category: "travel",
    titleEn: "Exploring Local Neighborhoods",
    titleKo: "현지 동네 산책하기",
    promptEn:
      "What do you notice first when walking around a new neighborhood abroad?",
    promptKo:
      "해외의 낯선 동네를 걸을 때 가장 먼저 눈에 들어오는 것들을 말해 보세요.",
    starters: [
      {
        en: "I love walking through quiet backstreets because you can see...",
        ko: "조용한 골목길을 걷는 걸 좋아하는데, ...을 볼 수 있기 때문입니다.",
      },
      {
        en: "Visiting a local supermarket or convenience store is always fun because...",
        ko: "현지 마트나 편의점에 들르는 건 항상 재미있는데, 왜냐하면 ...이기 때문입니다.",
      },
    ],
  },
  {
    id: "en-travel-05",
    category: "travel",
    titleEn: "Airport and Flight Habits",
    titleKo: "공항과 비행 습관",
    promptEn: "How do you spend your time at the airport and on the plane?",
    promptKo:
      "공항에서 기다릴 때와 비행기 안에서 시간을 어떻게 보내는지 말해 보세요.",
    starters: [
      {
        en: "I prefer arriving at the airport early so I can...",
        ko: "...할 수 있도록 공항에 일찍 도착하는 편을 선호합니다.",
      },
      {
        en: "On a flight, I usually pick a window or aisle seat because...",
        ko: "비행기에서는 보통 창가나 복도 자리를 고르는데, 그 이유는 ...입니다.",
      },
    ],
  },
  {
    id: "en-travel-06",
    category: "travel",
    titleEn: "Solo Travel vs. Group Travel",
    titleKo: "혼자 여행과 함께하는 여행",
    promptEn:
      "What do you enjoy about traveling alone versus with friends or family?",
    promptKo:
      "혼자 하는 여행과 친구·가족과 함께하는 여행의 매력을 비교해 보세요.",
    starters: [
      {
        en: "The biggest advantage of traveling alone is the freedom to...",
        ko: "혼자 여행할 때 가장 큰 장점은 ...할 수 있는 자유입니다.",
      },
      {
        en: "On the other hand, traveling with someone else makes... more enjoyable.",
        ko: "반면 누군가와 함께 여행하면 ...이 더 즐거워집니다.",
      },
    ],
  },

  // Work & Productivity (6)
  {
    id: "en-work-01",
    category: "work",
    titleEn: "Staying Focused",
    titleKo: "집중력을 유지하는 방법",
    promptEn: "What helps you stay focused when you have an important task?",
    promptKo: "중요한 일이 있을 때 집중을 잘하기 위해 쓰는 방법을 말해 보세요.",
    starters: [
      {
        en: "When I really need to concentrate, the first thing I do is...",
        ko: "정말 집중해야 할 때 가장 먼저 하는 일은 ...입니다.",
      },
      {
        en: "My biggest distraction is usually..., so I try to...",
        ko: "집중을 가장 방해하는 건 보통 ...이라서, ...하려고 합니다.",
      },
    ],
  },
  {
    id: "en-work-02",
    category: "work",
    titleEn: "Unwinding After a Busy Day",
    titleKo: "바쁜 하루 뒤 스트레스 풀기",
    promptEn: "How do you switch off and recharge after work?",
    promptKo: "일이 끝난 뒤 머리를 식히고 재충전하는 방법을 말해 보세요.",
    starters: [
      {
        en: "After a stressful day, the quickest way for me to unwind is...",
        ko: "스트레스 많은 하루를 보낸 뒤 가장 빨리 긴장을 푸는 방법은 ...입니다.",
      },
      {
        en: "I find it really helpful to step away from screens and...",
        ko: "화면에서 잠시 벗어나 ...하는 게 정말 도움이 됩니다.",
      },
    ],
  },
  {
    id: "en-work-03",
    category: "work",
    titleEn: "Working from Home vs. Office",
    titleKo: "재택근무와 사무실 근무",
    promptEn:
      "Share what you like and dislike about remote work versus office work.",
    promptKo: "재택근무와 사무실 근무의 좋은 점과 아쉬운 점을 이야기해 보세요.",
    starters: [
      {
        en: "Working from home saves a lot of time, especially when...",
        ko: "재택근무는 특히 ...할 때 시간을 많이 아껴 줍니다.",
      },
      {
        en: "At the same time, being in an office makes it easier to...",
        ko: "동시에 사무실에 나가면 ...하기가 더 수월합니다.",
      },
    ],
  },
  {
    id: "en-work-04",
    category: "work",
    titleEn: "Learning Something New",
    titleKo: "새로운 것 배우기",
    promptEn: "Talk about a skill or language you are currently practicing.",
    promptKo:
      "요즘 새로 배우거나 연습하고 있는 기술이나 언어에 대해 말해 보세요.",
    starters: [
      {
        en: "Recently, I have been spending a few minutes every day practicing...",
        ko: "최근에는 매일 몇 분씩 ...을 연습하고 있습니다.",
      },
      {
        en: "The hardest part so far is..., but I can already notice...",
        ko: "지금까지 가장 어려운 부분은 ...이지만, 벌써 ...이 느껴집니다.",
      },
    ],
  },
  {
    id: "en-work-05",
    category: "work",
    titleEn: "Time Management Habits",
    titleKo: "시간 관리 습관",
    promptEn: "How do you keep track of your tasks and avoid falling behind?",
    promptKo: "할 일을 정리하고 미루지 않기 위해 쓰는 방법을 이야기해 보세요.",
    starters: [
      {
        en: "To keep my day organized, I like to write down...",
        ko: "하루를 정리하기 위해 ...을 적어 두는 편입니다.",
      },
      {
        en: "When a task feels overwhelming, I break it into...",
        ko: "일이 너무 크게 느껴질 때는 ...으로 쪼개서 시작합니다.",
      },
    ],
  },
  {
    id: "en-work-06",
    category: "work",
    titleEn: "Setting Realistic Goals",
    titleKo: "현실적인 목표 세우기",
    promptEn:
      "Talk about a personal goal for the next few months and how you plan to reach it.",
    promptKo: "앞으로 몇 달간의 개인 목표와 실천 계획을 말해 보세요.",
    starters: [
      {
        en: "One realistic goal I have set for myself for the next few months is...",
        ko: "앞으로 몇 달 동안 이루려고 세운 현실적인 목표 하나는 ...입니다.",
      },
      {
        en: "Instead of aiming for perfection, I am focusing on...",
        ko: "완벽함을 노리기보다 ...하는 데 집중하고 있습니다.",
      },
    ],
  },

  // Hobbies & Lifestyle (6)
  {
    id: "en-hobby-01",
    category: "hobby",
    titleEn: "Staying Active",
    titleKo: "운동과 건강 관리",
    promptEn:
      "Describe the kind of exercise you enjoy and how it makes you feel.",
    promptKo: "즐겨 하는 운동과 운동 후 느끼는 변화를 이야기해 보세요.",
    starters: [
      {
        en: "To stay in shape, I try to... a few times a week.",
        ko: "체력을 유지하기 위해 일주일에 몇 번은 ...하려고 합니다.",
      },
      {
        en: "Even when I feel lazy before starting, I never regret...",
        ko: "시작하기 전에는 귀찮아도 ...하고 나서 후회한 적은 없습니다.",
      },
    ],
  },
  {
    id: "en-hobby-02",
    category: "hobby",
    titleEn: "Music That Lifts Your Mood",
    titleKo: "기분을 좋게 만드는 음악",
    promptEn: "What kind of music do you listen to in different situations?",
    promptKo: "상황에 따라 어떤 음악을 즐겨 듣는지 말해 보세요.",
    starters: [
      {
        en: "Depending on my mood, I switch between... and...",
        ko: "기분에 따라 ...와 ...을 번갈아 듣습니다.",
      },
      {
        en: "There is a song I always put on when I want to...",
        ko: "...하고 싶을 때마다 항상 틀어 놓는 곡이 있습니다.",
      },
    ],
  },
  {
    id: "en-hobby-03",
    category: "hobby",
    titleEn: "A Movie or Series to Recommend",
    titleKo: "추천하고 싶은 영화나 드라마",
    promptEn:
      "Recommend something you watched recently without giving away spoilers.",
    promptKo: "최근에 본 영화나 드라마 중 하나를 스포일러 없이 추천해 보세요.",
    starters: [
      {
        en: "One movie or show I watched recently and really enjoyed was...",
        ko: "최근에 보고 정말 재미있었던 영화나 드라마는 ...입니다.",
      },
      {
        en: "What kept me hooked from the first episode was...",
        ko: "첫 화부터 저를 사로잡은 요소는 ...이었습니다.",
      },
    ],
  },
  {
    id: "en-hobby-04",
    category: "hobby",
    titleEn: "Books, Podcasts, and Videos",
    titleKo: "독서·팟캐스트·영상",
    promptEn:
      "How do you like to learn or relax—reading, listening, or watching?",
    promptKo:
      "읽기·듣기·보기 중 어떤 방식으로 정보를 얻거나 쉬는 걸 좋아하는지 말해 보세요.",
    starters: [
      {
        en: "I usually prefer listening to podcasts when I am...",
        ko: "저는 ...할 때 팟캐스트를 듣는 편을 좋아합니다.",
      },
      {
        en: "A topic I often end up watching videos about is...",
        ko: "자주 찾아보게 되는 영상 주제는 ...입니다.",
      },
    ],
  },
  {
    id: "en-hobby-05",
    category: "hobby",
    titleEn: "Smart Shopping Habits",
    titleKo: "쇼핑 습관",
    promptEn:
      "Talk about something useful you bought recently and how you shop.",
    promptKo: "최근에 잘 샀다고 느낀 물건과 평소 쇼핑 방식을 이야기해 보세요.",
    starters: [
      {
        en: "One recent purchase that turned out to be worth every penny is...",
        ko: "최근에 산 것 중 돈이 전혀 아깝지 않았던 물건은 ...입니다.",
      },
      {
        en: "Before buying something expensive, I usually wait a few days to...",
        ko: "비싼 물건을 사기 전에는 보통 ...하기 위해 며칠 기다립니다.",
      },
    ],
  },
  {
    id: "en-hobby-06",
    category: "hobby",
    titleEn: "Taking Photos and Keeping Notes",
    titleKo: "사진과 기록 습관",
    promptEn:
      "Do you like taking photos or keeping journals of everyday moments?",
    promptKo: "일상이나 여행을 사진이나 메모로 남기는 편인지 말해 보세요.",
    starters: [
      {
        en: "I like taking quick photos of... so I can look back later.",
        ko: "나중에 다시 보려고 ...을 가볍게 사진으로 남기는 편입니다.",
      },
      {
        en: "Looking back at old notes or pictures reminds me of...",
        ko: "예전 메모나 사진을 다시 보면 ...이 떠오릅니다.",
      },
    ],
  },

  // Thoughts & Opinions (6)
  {
    id: "en-opinion-01",
    category: "opinion",
    titleEn: "Helpful Everyday Technology",
    titleKo: "삶을 편하게 해 주는 기술",
    promptEn: "Which app or piece of technology do you rely on most every day?",
    promptKo: "매일 가장 많이 의지하는 앱이나 기술에 대해 이야기해 보세요.",
    starters: [
      {
        en: "An app I use almost every single day without thinking is...",
        ko: "거의 매일 자연스럽게 쓰게 되는 앱은 ...입니다.",
      },
      {
        en: "It saves me a lot of hassle because I can...",
        ko: "...할 수 있어서 번거로움을 많이 줄여 줍니다.",
      },
    ],
  },
  {
    id: "en-opinion-02",
    category: "opinion",
    titleEn: "Keeping Up with Friends",
    titleKo: "친구들과 연락 유지하기",
    promptEn:
      "How do you stay in touch with close friends when everyone gets busy?",
    promptKo:
      "서로 바쁠 때 가까운 친구들과 어떻게 연락을 이어 가는지 말해 보세요.",
    starters: [
      {
        en: "Even if we do not meet often, we stay close by...",
        ko: "자주 만나지 못해도 ...하면서 가깝게 지냅니다.",
      },
      {
        en: "What I appreciate most in a good friend is...",
        ko: "좋은 친구에게 가장 고맙게 느끼는 점은 ...입니다.",
      },
    ],
  },
  {
    id: "en-opinion-03",
    category: "opinion",
    titleEn: "Advice That Stuck with Me",
    titleKo: "기억에 남는 좋은 조언",
    promptEn:
      "Share a simple piece of advice that still helps you make decisions.",
    promptKo: "지금도 결정을 내릴 때 도움이 되는 간단한 조언을 말해 보세요.",
    starters: [
      {
        en: "A simple piece of advice I keep coming back to is...",
        ko: "계속 떠올리게 되는 간단한 조언 하나는 ...입니다.",
      },
      {
        en: "It helped me change how I handle situations where...",
        ko: "그 말 덕분에 ...한 상황을 대하는 방식이 달라졌습니다.",
      },
    ],
  },
  {
    id: "en-opinion-04",
    category: "opinion",
    titleEn: "City Convenience vs. Quiet Nature",
    titleKo: "도시의 편리함과 조용한 자연",
    promptEn:
      "Would you rather live in a lively city or a quiet town near nature?",
    promptKo:
      "활기찬 도시와 자연 가까운 조용한 곳 중 어디를 선호하는지 말해 보세요.",
    starters: [
      {
        en: "For daily life, I appreciate the convenience of the city because...",
        ko: "일상생활에서는 ... 때문에 도시의 편리함이 좋습니다.",
      },
      {
        en: "Still, every now and then I need a quiet place to...",
        ko: "그래도 가끔은 ...할 수 있는 조용한 곳이 필요합니다.",
      },
    ],
  },
  {
    id: "en-opinion-05",
    category: "opinion",
    titleEn: "Building a Lasting Habit",
    titleKo: "오래가는 습관 만들기",
    promptEn:
      "What makes a new habit stick—and what usually makes people quit?",
    promptKo:
      "새 습관이 오래가게 만드는 비결과 흔히 포기하게 되는 이유를 말해 보세요.",
    starters: [
      {
        en: "I noticed that a new habit sticks much better when I start with...",
        ko: "...으로 작게 시작할 때 새 습관이 훨씬 오래간다는 걸 알게 됐습니다.",
      },
      {
        en: "Tracking my progress every day, even in small steps, keeps me motivated because...",
        ko: "작은 진전이라도 매일 기록하면 ... 때문에 동기부여가 됩니다.",
      },
    ],
  },
  {
    id: "en-opinion-06",
    category: "opinion",
    titleEn: "What Makes a Great Day",
    titleKo: "좋은 하루의 조건",
    promptEn:
      "Describe what needs to happen for you to call a day a great one.",
    promptKo:
      "어떤 하루를 보냈을 때 오늘 참 좋은 하루였다고 느끼는지 말해 보세요.",
    starters: [
      {
        en: "To me, a great day does not have to be special; it just needs...",
        ko: "저에게 좋은 하루는 거창할 필요 없이 그저 ...만 있으면 됩니다.",
      },
      {
        en: "At the end of the night, I feel satisfied when I know I...",
        ko: "밤이 되었을 때 ...했다는 걸 느끼면 만족스럽습니다.",
      },
    ],
  },
];
