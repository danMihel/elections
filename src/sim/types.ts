// Типы данных модели. Модель не знает ни про Vue, ни про экран.

export type GroupId = 'workers' | 'middle' | 'rich' | 'students'
export type PartyId = 'player' | 'labor' | 'business'
export type SkillId = 'oratory' | 'organization' | 'media'
/** adsLocal — публикация в СМИ на один район (в меню это та же «Публикация в СМИ» с выбором цели). */
export type ActionId = 'rally' | 'canvass' | 'ads' | 'adsLocal'

/** Доли голосов партий в процентах (в сумме 100). */
export type Shares = Record<PartyId, number>

export interface Group {
  id: GroupId
  name: string
  color: string
  /** Доля группы, которая приходит голосовать (0..1). */
  turnout: number
  /** Экономические взгляды: -1 левые … +1 правые. */
  economy: number
}

/** Характер застройки района: от него зависит, как район нарисован на карте. */
export type DistrictKind = 'downtown' | 'elite' | 'residential' | 'workers' | 'industrial' | 'campus'

export interface District {
  id: string
  name: string
  color: string
  kind: DistrictKind
  /** Контур района на карте (координаты в системе 1000×600). */
  polygon: [number, number][]
  /** Точка, где рисуется плашка района. */
  label: [number, number]
  population: Record<GroupId, number>
}

export interface Party {
  id: PartyId
  name: string
  color: string
  economy: number
  budget: number
  weeklyIncome: number
}

/** Отношение одной группы в одном районе к одной партии. */
export interface Opinion {
  /** Насколько партию знают (0..1). */
  awareness: number
  /** Насколько партия нравится (0..1). */
  sympathy: number
}

/** opinions[районId][группа][партия] */
export type Opinions = Record<string, Record<GroupId, Record<PartyId, Opinion>>>

/** Сотрудник штаба. Портрет — картинка src/assets/avatars/<id>.png (см. ui/staffPhotos.ts). */
export interface Staff {
  id: string
  name: string
  /** Должность: выводится из навыков (см. roleFor), «Глава штаба» — только стартовый. */
  role: string
  /** Портрет из пака: src/assets/avatars/pack/<photo>.jpg (NN-m|f, буква — пол). */
  photo: string
  skills: Record<SkillId, number>
  salary: number
  /** Стресс — сколько «дней без отдыха» накопил (см. FATIGUE_* в data.ts). */
  stress: number
  /** Сколько суток подряд не работал. */
  restDays: number
  /** Вкладывал ли сегодня работу в задание (итог подводится в полночь). */
  workedToday: boolean
}

export interface ActionDef {
  id: ActionId
  name: string
  description: string
  scope: 'district' | 'city'
  /** Деньги, списываются при старте. */
  cost: number
  /** Волонтёры, заняты всё время выполнения. */
  volunteers: number
  /**
   * Сколько рабочих часов занимает. Работа идёт только 8:00–20:00: что не успели сегодня,
   * доделывают завтра. Исполнители заняты всё это время.
   */
  hours: number
  /** Навык ответственного, от которого зависит результат. */
  skill: SkillId
  awareness: number
  sympathy: number
  /** Насколько действие «утомляет» район (убывающая отдача). */
  saturation: number
  /** Сколько новых волонтёров приводит (при силе результата 1.0). */
  recruits: number
}

export interface ActionCommand {
  actionId: ActionId
  districtId: string | null
  staffId: string
}

/** Задание в работе. Прогресс копится только в рабочие часы; эффект — когда прогресс заполнен. */
export interface Task {
  id: number
  partyId: PartyId
  actionId: ActionId
  districtId: string | null
  /** Ответственный (у соперников — null). */
  staffId: string | null
  /** Навык исполнителя на момент старта. */
  skill: number
  /** Сколько рабочих минут уже вложено. */
  workMinutes: number
  /** Сумма штрафа усталости по рабочим минутам: средний штраф = fatigueSum / workMinutes. */
  fatigueSum: number
}

/** Задание в плане штаба (диаграмма Ганта). Деньги и волонтёры списываются при фактическом старте. */
export interface PlannedTask {
  id: number
  actionId: ActionId
  districtId: string | null
  staffId: string
  /** Запланированное начало на шкале рабочего времени (минуты). */
  startWork: number
  /** Почему не удалось стартовать вовремя (нет денег/волонтёров), иначе null. */
  blocked: string | null
}

export interface ScheduleCommand extends ActionCommand {
  /** Когда начать: позиция на шкале рабочего времени (минуты, см. toWork). */
  startWork: number
}

/** Опрос: проводится каждый день, результаты — на 8:00. */
export interface Poll {
  /** День кампании, на утро которого опрос. */
  day: number
  /** Неделя кампании (1…12). */
  week: number
  margin: number
  results: Shares
  byGroup: Record<GroupId, Shares>
  byDistrict: Record<string, Shares>
}

/** press — заголовок вышедшей статьи (после «Публикации в СМИ»). */
export type LogKind = 'info' | 'good' | 'bad' | 'poll' | 'press'

export interface LogEntry {
  day: number
  /** Абсолютное время записи в минутах. */
  time: number
  text: string
  kind: LogKind
  /** Чья это новость (для статей — цвет партии в ленте). */
  party?: PartyId
}

export interface ElectionResult {
  shares: Shares
  winner: PartyId
}

/** Полное состояние игры. Сохранение — это просто этот объект в JSON. */
export interface GameState {
  /** Текущий день кампании (1…84). */
  day: number
  /** Абсолютное игровое время в минутах от полуночи первого дня. */
  time: number
  seed: number
  /** Всего волонтёров у нашей партии (свободные = всего − занятые в заданиях). */
  volunteers: number
  /**
   * «Усталость от смены курса»: сумма недавних сдвигов позиции (затухает каждый день).
   * Чем она больше, тем дороже следующий сдвиг — частые повороты выглядят как флюгер.
   */
  positionStrain: number
  parties: Record<PartyId, Party>
  opinions: Opinions
  saturation: Record<PartyId, Record<string, number>>
  staff: Staff[]
  /** Кандидаты на работу в штаб: обновляются каждый понедельник. */
  candidates: Staff[]
  tasks: Task[]
  /** План штаба: задания на будущее. */
  schedule: PlannedTask[]
  nextTaskId: number
  polls: Poll[]
  log: LogEntry[]
  result: ElectionResult | null
}
