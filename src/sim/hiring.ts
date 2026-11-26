// Рынок кандидатов в штаб. Кандидаты обновляются каждую неделю.
// Свой генератор случайных чисел (от seed и дня): найм не сдвигает основную последовательность rng,
// поэтому кампании без найма (боты баланса) идут ровно как раньше.
import { CANDIDATES_PER_WEEK, STAFF_PHOTOS, roleFor } from './data'
import { createRng, pick, weightedPick, type Rng } from './rng'
import type { GameState, SkillId, Staff } from './types'

const FIRST_NAMES = {
  m: ['Дмитрий', 'Сергей', 'Андрей', 'Павел', 'Николай', 'Егор', 'Максим', 'Олег', 'Роман', 'Артём', 'Кирилл', 'Денис'],
  f: ['Елена', 'Ольга', 'Наталья', 'Татьяна', 'Ирина', 'Светлана', 'Юлия', 'Ксения', 'Дарья', 'Вера', 'Полина', 'Алина'],
}
/** Мужская форма; женская — с «а» на конце. */
const SURNAMES = [
  'Морозов', 'Лебедев', 'Новиков', 'Козлов', 'Орлов', 'Зайцев', 'Павлов', 'Семёнов',
  'Голубев', 'Виноградов', 'Белов', 'Медведев', 'Фролов', 'Никитин', 'Захаров', 'Комаров',
]
/** Чаще всего на рынке ораторы, реже — организаторы и медийщики. */
const MAIN_SKILL_WEIGHT: Record<SkillId, number> = { oratory: 0.4, organization: 0.3, media: 0.3 }
const SKILL_IDS = Object.keys(MAIN_SKILL_WEIGHT) as SkillId[]

const int = (rng: Rng, min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1))

/** Зарплата в неделю: лучший навык стоит дорого, остальные — немного. */
export function salaryFor(skills: Record<SkillId, number>) {
  const values = SKILL_IDS.map((k) => skills[k]).sort((a, b) => b - a)
  const othersAvg = (values[1] + values[2]) / 2
  return Math.max(6000, Math.round((6000 + (values[0] - 50) * 450 + (othersAvg - 40) * 150) / 1000) * 1000)
}

function candidate(rng: Rng, id: string, photo: string, takenNames: Set<string>): Staff {
  const female = photo.endsWith('-f')
  let name = ''
  do {
    const surname = pick(rng, SURNAMES)
    name = `${pick(rng, female ? FIRST_NAMES.f : FIRST_NAMES.m)} ${female ? surname + 'а' : surname}`
  } while (takenNames.has(name))
  takenNames.add(name)

  const main = weightedPick(rng, SKILL_IDS, (k) => MAIN_SKILL_WEIGHT[k])
  const skills = {} as Record<SkillId, number>
  for (const k of SKILL_IDS) skills[k] = k === main ? int(rng, 58, 92) : int(rng, 30, 65)
  return {
    id,
    name,
    role: roleFor(skills),
    photo,
    skills,
    salary: salaryFor(skills),
    stress: 0,
    restDays: 0,
    workedToday: false,
  }
}

/** Новый список кандидатов: портреты и имена не повторяют тех, кто уже в штабе. */
export function generateCandidates(state: GameState): Staff[] {
  const rng = createRng((state.seed ^ 0x9e3779b9 ^ (state.day * 7919)) >>> 0)
  const freePhotos = STAFF_PHOTOS.filter((p) => !state.staff.some((s) => s.photo === p))
  const takenNames = new Set(state.staff.map((s) => s.name))
  const result: Staff[] = []
  for (let i = 0; i < CANDIDATES_PER_WEEK && freePhotos.length; i++) {
    const photo = freePhotos.splice(Math.floor(rng.next() * freePhotos.length), 1)[0]
    result.push(candidate(rng, `hire-d${state.day}-${i}`, photo, takenNames))
  }
  return result
}
