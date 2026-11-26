// Стартовые данные. Позже их можно вынести в JSON-файлы.
import { fit } from './rng'
import type { ActionDef, ActionId, District, GameState, Group, GroupId, Opinions, Party, PartyId, SkillId, Staff } from './types'

export const DAYS_PER_WEEK = 7
export const TOTAL_WEEKS = 12
export const ELECTION_DAY = DAYS_PER_WEEK * TOTAL_WEEKS

// Время. Всё в минутах.
export const MINUTES_PER_DAY = 24 * 60
export const WORK_START_HOUR = 8
export const WORK_END_HOUR = 20
export const WORK_MINUTES_PER_DAY = (WORK_END_HOUR - WORK_START_HOUR) * 60
/** Шаг модели: за один шаг проходит 5 игровых минут. */
export const STEP_MINUTES = 5

export const START_VOLUNTEERS = 60
/** Каждую неделю к штабу сами приходят новые волонтёры. */
export const WEEKLY_VOLUNTEERS = 5

export const PARTY_IDS: PartyId[] = ['player', 'labor', 'business']
export const GROUP_IDS: GroupId[] = ['workers', 'middle', 'rich', 'students']

export const GROUPS: Record<GroupId, Group> = {
  workers: { id: 'workers', name: 'Рабочие', color: '#f87171', turnout: 0.55, economy: -0.6 },
  middle: { id: 'middle', name: 'Средний класс', color: '#60a5fa', turnout: 0.65, economy: 0 },
  rich: { id: 'rich', name: 'Богатые', color: '#fbbf24', turnout: 0.75, economy: 0.7 },
  students: { id: 'students', name: 'Студенты', color: '#c084fc', turnout: 0.45, economy: -0.3 },
}

export const SKILL_NAMES: Record<SkillId, string> = {
  oratory: 'Ораторство',
  organization: 'Организация',
  media: 'Медиа',
}

// Смена экономической позиции партии (ползунок «Левые — Правые»).
/** Шаг ползунка. */
export const POSITION_STEP = 0.05
/** Потеря симпатии за сдвиг на 1.0 (доля): сдвиг на 0.2 стоит 5% симпатии во всех группах. */
export const POSITION_SHIFT_PENALTY = 0.25
/** Во сколько раз за сутки «забывается» недавний сдвиг (за неделю — примерно вдвое). */
export const POSITION_STRAIN_DECAY = 0.9

// Усталость сотрудников. Стресс — «дни без отдыха»: +1 за каждый день, когда сотрудник работал.
// Каждые сутки без работы снимают FATIGUE_REST_PER_DAY текущего стресса.
// Штраф к эффективности растёт квадратично: 5 рабочих дней → −8%, 7 → −15%, 14 → −60%.
/** Через сколько дней без отдыха штраф достигает FATIGUE_PENALTY_AT. */
export const FATIGUE_DAYS = 14
export const FATIGUE_PENALTY_AT = 0.6
/** Какую долю стресса снимают каждые сутки отдыха. */
export const FATIGUE_REST_PER_DAY = 0.1
/** Потолок штрафа. */
export const FATIGUE_MAX_PENALTY = 0.8

// Найм сотрудников.
/** Больше людей в штаб не помещается. */
export const MAX_STAFF = 8
/** Сколько кандидатов предлагает рынок каждую неделю. */
export const CANDIDATES_PER_WEEK = 4
/** Подъёмные при найме — в неделях зарплаты. */
export const HIRE_FEE_WEEKS = 1
/** Выходное пособие при увольнении — в неделях зарплаты. */
export const FIRE_FEE_WEEKS = 1
/** Глава штаба: он один, есть с начала кампании, уволить нельзя. */
export const HEAD_STAFF_ID = 'volkov'
/** С какого ораторства «Агитатор» становится «Лидером мнений». */
export const LEADER_ORATORY = 75
/** Портреты из пака src/assets/avatars/pack: «номер-пол» (m/f), см. README там же. */
export const STAFF_PHOTOS = [
  '01-m', '02-f', '03-m', '04-f', '05-m', '06-f', '07-m', '08-f', '09-m', '10-f',
  '11-m', '12-m', '13-f', '14-m', '15-f', '16-m', '17-f', '18-m', '19-f', '20-m',
]

/** Должность по навыкам. «Глава штаба» сюда не входит: он один, и он есть с начала кампании. */
export function roleFor(skills: Record<SkillId, number>): string {
  const best = (Object.keys(skills) as SkillId[]).reduce((a, b) => (skills[b] > skills[a] ? b : a))
  if (best === 'media') return 'Пресс-секретарь'
  if (best === 'organization') return 'Координатор'
  return skills.oratory >= LEADER_ORATORY ? 'Лидер мнений' : 'Агитатор'
}

/** Первый день кампании (понедельник). День 84 — воскресенье 20 сентября, день выборов. */
export const CAMPAIGN_START = new Date(2026, 5, 29)

// Карта: координаты в системе 1000×600. Центр — шестиугольник, остальные районы примыкают к нему.
// Река идёт по границам районов (см. ui/cityRender.ts).
export const DISTRICTS: District[] = [
  {
    id: 'center',
    name: 'Центр',
    color: '#e2e8f0',
    kind: 'downtown',
    polygon: [[410, 215], [560, 200], [640, 280], [610, 380], [470, 400], [390, 320]],
    label: [512, 300],
    population: { workers: 3500, middle: 10500, rich: 3500, students: 3000 },
  },
  {
    id: 'north',
    name: 'Северный',
    color: '#60a5fa',
    kind: 'elite',
    polygon: [[330, 50], [640, 40], [690, 160], [560, 200], [410, 215], [330, 170]],
    label: [505, 115],
    population: { workers: 1000, middle: 3500, rich: 6500, students: 500 },
  },
  {
    id: 'west',
    name: 'Западный',
    color: '#4ade80',
    kind: 'residential',
    polygon: [[40, 140], [330, 170], [410, 215], [390, 320], [300, 380], [60, 400]],
    label: [215, 270],
    population: { workers: 3000, middle: 9000, rich: 1500, students: 1500 },
  },
  {
    id: 'east',
    name: 'Восточный',
    color: '#c084fc',
    kind: 'residential',
    polygon: [[560, 200], [690, 160], [910, 100], [975, 260], [860, 320], [640, 280]],
    label: [805, 205],
    population: { workers: 6000, middle: 6000, rich: 800, students: 1500 },
  },
  {
    id: 'industrial',
    name: 'Промышленный',
    color: '#22d3ee',
    kind: 'industrial',
    polygon: [[640, 280], [860, 320], [975, 260], [960, 560], [700, 570], [610, 380]],
    label: [815, 445],
    population: { workers: 12000, middle: 3000, rich: 500, students: 1000 },
  },
  {
    id: 'south',
    name: 'Южный',
    color: '#fb923c',
    kind: 'workers',
    polygon: [[470, 400], [610, 380], [700, 570], [380, 575], [330, 470]],
    label: [520, 490],
    population: { workers: 9000, middle: 4000, rich: 400, students: 1500 },
  },
  {
    id: 'university',
    name: 'Университетский',
    color: '#f472b6',
    kind: 'campus',
    polygon: [[60, 400], [300, 380], [390, 320], [470, 400], [330, 470], [380, 575], [50, 570]],
    label: [205, 480],
    population: { workers: 1500, middle: 3000, rich: 500, students: 8000 },
  },
]

export const ACTIONS: Record<ActionId, ActionDef> = {
  rally: {
    id: 'rally',
    name: 'Митинг',
    description: 'Долгая подготовка, зато громко: сильно растит узнаваемость в районе и приводит новых волонтёров. Частые митинги в одном месте теряют силу.',
    scope: 'district',
    cost: 150_000,
    volunteers: 30,
    hours: 36,
    skill: 'oratory',
    awareness: 0.27,
    sympathy: 0.08,
    saturation: 0.3,
    recruits: 10,
  },
  canvass: {
    id: 'canvass',
    name: 'Обход квартир',
    description: 'Личные разговоры с жителями: дёшево, нужны волонтёры, лучше всего растит симпатию.',
    scope: 'district',
    cost: 20_000,
    volunteers: 15,
    hours: 12,
    skill: 'organization',
    awareness: 0.034,
    sympathy: 0.055,
    saturation: 0.08,
    recruits: 0,
  },
  ads: {
    id: 'ads',
    name: 'Публикация в СМИ',
    description: 'Подготовка материала. Охватывает весь город сразу, но на симпатию влияет слабо.',
    scope: 'city',
    cost: 90_000,
    volunteers: 0,
    hours: 24,
    skill: 'media',
    awareness: 0.04,
    sympathy: 0.008,
    saturation: 0,
    recruits: 0,
  },
  adsLocal: {
    id: 'adsLocal',
    name: 'Публикация в СМИ',
    description: 'Материал в районной прессе: на четверть быстрее и вдвое дешевле городской публикации, но действует только на один район.',
    scope: 'district',
    cost: 45_000, // −50% от городской
    volunteers: 0,
    hours: 18, // −25% от городской
    skill: 'media',
    awareness: 0.04,
    sympathy: 0.008,
    saturation: 0.03,
    recruits: 0,
  },
}

const START_PARTIES: Record<PartyId, Party> = {
  player: { id: 'player', name: 'Новый город', color: '#3b82f6', economy: 0, budget: 1_500_000, weeklyIncome: 400_000 },
  labor: { id: 'labor', name: 'Рабочий союз', color: '#ef4444', economy: -0.6, budget: 1_500_000, weeklyIncome: 350_000 },
  business: { id: 'business', name: 'Деловой выбор', color: '#f59e0b', economy: 0.6, budget: 1_500_000, weeklyIncome: 350_000 },
}

const START_STAFF: Staff[] = [
  {
    id: 'volkov',
    photo: '01-m',
    name: 'Алексей Волков',
    role: 'Глава штаба',
    skills: { oratory: 82, organization: 70, media: 50 },
    salary: 30_000,
    stress: 0,
    restDays: 0,
    workedToday: false,
  },
  {
    id: 'sokolova',
    photo: '02-f',
    name: 'Мария Соколова',
    role: 'Пресс-секретарь',
    skills: { oratory: 55, organization: 45, media: 88 },
    salary: 25_000,
    stress: 0,
    restDays: 0,
    workedToday: false,
  },
  {
    id: 'petrov',
    photo: '12-m',
    name: 'Игорь Петров',
    role: 'Координатор',
    skills: { oratory: 45, organization: 86, media: 35 },
    salary: 20_000,
    stress: 0,
    restDays: 0,
    workedToday: false,
  },
  {
    id: 'kuznetsova',
    photo: '04-f',
    name: 'Анна Кузнецова',
    role: 'Агитатор',
    skills: { oratory: 70, organization: 60, media: 45 },
    salary: 15_000,
    stress: 0,
    restDays: 0,
    workedToday: false,
  },
]

export function createInitialState(seed: number): GameState {
  const opinions: Opinions = {}
  for (const d of DISTRICTS) {
    opinions[d.id] = {} as Opinions[string]
    for (const g of GROUP_IDS) {
      opinions[d.id][g] = {} as Opinions[string][GroupId]
      for (const p of PARTY_IDS) {
        opinions[d.id][g][p] = {
          // нашу партию пока почти не знают, соперники давно известны
          awareness: p === 'player' ? 0.15 : 0.55,
          sympathy: 0.2 + 0.4 * fit(START_PARTIES[p].economy, GROUPS[g].economy),
        }
      }
    }
  }

  const saturation = {} as GameState['saturation']
  for (const p of PARTY_IDS) saturation[p] = Object.fromEntries(DISTRICTS.map((d) => [d.id, 0]))

  return {
    day: 1,
    time: WORK_START_HOUR * 60, // день 1, 08:00
    seed,
    volunteers: START_VOLUNTEERS,
    positionStrain: 0,
    parties: structuredClone(START_PARTIES),
    opinions,
    saturation,
    staff: structuredClone(START_STAFF),
    candidates: [],
    tasks: [],
    schedule: [],
    nextTaskId: 1,
    polls: [],
    log: [{ day: 1, time: WORK_START_HOUR * 60, text: `Кампания началась. До выборов ${ELECTION_DAY} дней.`, kind: 'info' }],
    result: null,
  }
}
