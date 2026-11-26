import type { ActionId, SkillId } from '../sim/types'

/** Цвет задания на диаграмме Ганта и в списках. */
export const ACTION_COLORS: Record<ActionId, string> = {
  rally: '#f97316',
  canvass: '#22c55e',
  ads: '#a855f7',
  adsLocal: '#a855f7',
}

/** Действия в меню. Публикация в СМИ — одна строка, а цель (город или район) выбирается отдельно. */
export const MENU_ACTIONS: ActionId[] = ['rally', 'canvass', 'ads']

/** Можно ли выбрать целью «весь город». */
export const hasCityTarget = (base: ActionId) => base === 'ads'

/** Строка меню + цель → действие модели: СМИ на район — это adsLocal. */
export const resolveAction = (base: ActionId, districtId: string | null): ActionId =>
  base === 'ads' && districtId ? 'adsLocal' : base

/** Цвет навыка = цвет действия, которое от него зависит (митинг — ораторство и т.д.). */
export const SKILL_COLORS: Record<SkillId, string> = {
  oratory: ACTION_COLORS.rally,
  organization: ACTION_COLORS.canvass,
  media: ACTION_COLORS.ads,
}
