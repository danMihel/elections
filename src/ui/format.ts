import { CAMPAIGN_START, DAYS_PER_WEEK, MINUTES_PER_DAY } from '../sim/data'

/** Календарная дата дня кампании (день 1 = CAMPAIGN_START). */
export function dateOfDay(day: number) {
  const d = new Date(CAMPAIGN_START)
  d.setDate(d.getDate() + day - 1)
  return d
}

const dayMonth = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

/** «29 июня – 5 июля 2026» для недели кампании. */
export function weekRangeText(week: number) {
  const from = dateOfDay((week - 1) * DAYS_PER_WEEK + 1)
  const to = dateOfDay(week * DAYS_PER_WEEK)
  return `${dayMonth(from)} – ${dayMonth(to)} ${to.getFullYear()}`
}

/** «пн, 29 июня». */
export const dayText = (day: number) =>
  dateOfDay(day).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })

/** «29 июня» и «понедельник» — для часов в шапке. */
export const dayDate = (day: number) => dayMonth(dateOfDay(day))
export const weekdayText = (day: number) => dateOfDay(day).toLocaleDateString('ru-RU', { weekday: 'long' })

export const formatMoney = (n: number) => `$ ${Math.round(n).toLocaleString('ru-RU')}`

export const initials = (name: string) =>
  name
    .split(' ')
    .map((w) => w[0])
    .join('')

/** Абсолютное время в минутах → «14:30». */
export function formatClock(time: number) {
  const m = time % MINUTES_PER_DAY
  const hh = String(Math.floor(m / 60)).padStart(2, '0')
  const mm = String(m % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

/** Звёзды сотрудника (1…5) по лучшему навыку: 85+ → 5, 75+ → 4, 65+ → 3 … */
export const staffStars = (skills: Record<string, number>) =>
  Math.max(1, Math.min(5, Math.round((Math.max(...Object.values(skills)) - 40) / 10)))
