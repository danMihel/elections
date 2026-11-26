// Ядро игры: чистые функции «старое состояние → новое состояние».
// Время непрерывное: advance(state, минуты) двигает его шагами по STEP_MINUTES (5 игровых минут).
// Задания продвигаются только в рабочие часы (8:00–20:00).
import {
  ACTIONS,
  DAYS_PER_WEEK,
  DISTRICTS,
  ELECTION_DAY,
  FATIGUE_DAYS,
  FATIGUE_MAX_PENALTY,
  FATIGUE_REST_PER_DAY,
  FATIGUE_PENALTY_AT,
  FIRE_FEE_WEEKS,
  GROUP_IDS,
  GROUPS,
  HEAD_STAFF_ID,
  HIRE_FEE_WEEKS,
  MAX_STAFF,
  MINUTES_PER_DAY,
  PARTY_IDS,
  POSITION_SHIFT_PENALTY,
  POSITION_STEP,
  POSITION_STRAIN_DECAY,
  STEP_MINUTES,
  WEEKLY_VOLUNTEERS,
  WORK_END_HOUR,
  WORK_MINUTES_PER_DAY,
  WORK_START_HOUR,
  createInitialState,
} from './data'
import { HEADLINES, fillHeadline } from './headlines'
import { generateCandidates } from './hiring'
import { createRng, fit, pick, range, weightedPick, type Rng } from './rng'
import type {
  ActionCommand,
  ActionDef,
  ActionId,
  GameState,
  GroupId,
  LogKind,
  Opinion,
  PartyId,
  Poll,
  ScheduleCommand,
  Shares,
  Staff,
  Task,
} from './types'

const RIVALS: PartyId[] = ['labor', 'business']
/** Сколько заданий соперник может вести одновременно (его «штаб»). */
const RIVAL_CREWS = 3
const RIVAL_SKILL = 60
/** Шанс, что свободная бригада соперника утром возьмётся за новое задание. */
const RIVAL_START_CHANCE = 0.5
const RIVAL_ACTION_WEIGHTS: Record<ActionId, number> = { canvass: 0.5, rally: 0.25, ads: 0.25, adsLocal: 0 }
const EVENT_CHANCE = 0.1
/** В какое время дня могут случаться события. */
const EVENT_HOUR = 13
const POLL_MARGIN = 3.8
const AWARENESS_DECAY = 0.997
const SATURATION_DECAY = 0.85

// ---------- вспомогательное ----------

function log(state: GameState, text: string, kind: LogKind = 'info', party?: PartyId) {
  state.log.push(party ? { day: state.day, time: state.time, text, kind, party } : { day: state.day, time: state.time, text, kind })
}

/** Сколько последних записей ленты проверять, чтобы заголовки не повторялись. */
const HEADLINE_MEMORY = 40

/** Вышла статья: заголовок в духе партии, свежий (не из недавних). */
function publishHeadline(state: GameState, rng: Rng, task: Task) {
  const press = HEADLINES[task.partyId]
  const templates = task.districtId ? press.district : press.city
  const recent = new Set(state.log.slice(-HEADLINE_MEMORY).map((e) => e.text))
  const texts = templates.map((t) => `${press.outlet}: «${fillHeadline(t, task.districtId)}»`)
  const fresh = texts.filter((t) => !recent.has(t))
  log(state, pick(rng, fresh.length ? fresh : texts), 'press', task.partyId)
}

const minuteOfDay = (time: number) => time % MINUTES_PER_DAY

/** Идёт ли рабочее время (8:00–20:00). */
export const isWorkTime = (time: number) => {
  const m = minuteOfDay(time)
  return m >= WORK_START_HOUR * 60 && m < WORK_END_HOUR * 60
}

/** Сколько рабочих минут нужно на задание. */
export const taskTotalMinutes = (task: Task) => actionMinutes(task.actionId)

/** Прогресс задания 0…1. */
export const taskProgress = (task: Task) => Math.min(1, task.workMinutes / taskTotalMinutes(task))

/** Сколько рабочих часов осталось (с округлением вверх). */
export const taskHoursLeft = (task: Task) => Math.ceil((taskTotalMinutes(task) - task.workMinutes) / 60)

const zeroShares = (): Shares => ({ player: 0, labor: 0, business: 0 })

function normalize(votes: Shares): Shares {
  const sum = PARTY_IDS.reduce((s, p) => s + votes[p], 0)
  const out = zeroShares()
  for (const p of PARTY_IDS) out[p] = sum > 0 ? (votes[p] / sum) * 100 : 100 / PARTY_IDS.length
  return out
}

function forEachSegment(state: GameState, fn: (segment: Record<PartyId, Opinion>, group: GroupId) => void) {
  for (const d of DISTRICTS) for (const g of GROUP_IDS) fn(state.opinions[d.id][g], g)
}

export function whereText(action: ActionDef, districtId: string | null) {
  if (action.scope === 'city') return 'весь город'
  return DISTRICTS.find((d) => d.id === districtId)?.name ?? '?'
}

function qualityText(power: number) {
  if (power >= 1.1) return 'отличный результат'
  if (power >= 0.8) return 'хороший результат'
  if (power >= 0.5) return 'средний результат'
  return 'слабый результат: район устал от агитации'
}

/** Задание, которым сейчас занят сотрудник (или null). */
export function staffTask(state: GameState, staffId: string): Task | null {
  return state.tasks.find((t) => t.staffId === staffId) ?? null
}

/** Волонтёры, которые сейчас не заняты в заданиях. */
export function freeVolunteers(state: GameState): number {
  const busy = state.tasks
    .filter((t) => t.partyId === 'player')
    .reduce((sum, t) => sum + ACTIONS[t.actionId].volunteers, 0)
  return state.volunteers - busy
}

// ---------- шкала рабочего времени (для плана и диаграммы Ганта) ----------
// Ночи вырезаны: каждый день кампании — отрезок длиной 12 рабочих часов.
// Рабочая минута 0 = день 1, 08:00; 720 = день 2, 08:00 и т.д.

/** Абсолютное время → позиция на шкале рабочего времени. */
export function toWork(time: number): number {
  const day = Math.floor(time / MINUTES_PER_DAY)
  const m = Math.min(Math.max(minuteOfDay(time) - WORK_START_HOUR * 60, 0), WORK_MINUTES_PER_DAY)
  return day * WORK_MINUTES_PER_DAY + m
}

/** Начало рабочего дня кампании на шкале. */
export const dayStartWork = (day: number) => (day - 1) * WORK_MINUTES_PER_DAY

/** Сколько рабочих минут занимает действие. */
export function actionMinutes(actionId: ActionId) {
  return ACTIONS[actionId].hours * 60
}

/** Позиция на шкале рабочего времени → «д.2 08:30». */
export function workLabel(work: number) {
  const day = Math.floor(work / WORK_MINUTES_PER_DAY) + 1
  const m = WORK_START_HOUR * 60 + (work % WORK_MINUTES_PER_DAY)
  return `д.${day} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Последняя позиция на шкале: конец 84-го дня (20:00). */
export const campaignEndWork = () => dayStartWork(ELECTION_DAY + 1)

/** Полоса на диаграмме Ганта. */
export interface ScheduleBar {
  id: number
  kind: 'active' | 'planned'
  actionId: ActionId
  districtId: string | null
  startW: number
  endW: number
  progress: number
  blocked: string | null
}

/**
 * Расписание сотрудника: текущее задание + план. Если задание не может начаться
 * в назначенный момент (сотрудник ещё занят), оно сдвигается вправо.
 */
export function staffSchedule(state: GameState, staffId: string, ignoreId?: number): ScheduleBar[] {
  const now = toWork(state.time)
  const bars: ScheduleBar[] = []
  let cursor = now

  const active = staffTask(state, staffId)
  if (active) {
    const startW = now - active.workMinutes
    cursor = startW + taskTotalMinutes(active)
    bars.push({
      id: active.id,
      kind: 'active',
      actionId: active.actionId,
      districtId: active.districtId,
      startW,
      endW: cursor,
      progress: taskProgress(active),
      blocked: null,
    })
  }

  const planned = state.schedule
    .filter((p) => p.staffId === staffId && p.id !== ignoreId)
    .sort((a, b) => a.startWork - b.startWork)
  for (const p of planned) {
    const startW = Math.max(p.startWork, cursor)
    cursor = startW + actionMinutes(p.actionId)
    bars.push({ id: p.id, kind: 'planned', actionId: p.actionId, districtId: p.districtId, startW, endW: cursor, progress: 0, blocked: p.blocked })
  }
  return bars
}

// ---------- подсчёт голосов и опросы ----------

/** Истинные доли голосов, если бы выборы прошли сегодня. Можно ограничить районом или группой. */
export function computeShares(state: GameState, filter: { districtId?: string; groupId?: GroupId } = {}): Shares {
  const votes = zeroShares()
  for (const d of DISTRICTS) {
    if (filter.districtId && d.id !== filter.districtId) continue
    for (const g of GROUP_IDS) {
      if (filter.groupId && g !== filter.groupId) continue
      const voters = d.population[g] * GROUPS[g].turnout
      const segment = state.opinions[d.id][g]
      const scores = PARTY_IDS.map((p) => segment[p].awareness * segment[p].sympathy)
      const total = scores.reduce((a, b) => a + b, 0)
      if (total <= 0) continue
      PARTY_IDS.forEach((p, i) => (votes[p] += (voters * scores[i]) / total))
    }
  }
  return normalize(votes)
}

function noisy(shares: Shares, rng: Rng, margin: number): Shares {
  const out = zeroShares()
  for (const p of PARTY_IDS) out[p] = Math.max(0.5, shares[p] + range(rng, -margin, margin))
  return normalize(out)
}

/** Опрос показывает не правду, а правду с погрешностью. */
export function runPoll(state: GameState, rng: Rng): Poll {
  const byGroup = {} as Poll['byGroup']
  for (const g of GROUP_IDS) byGroup[g] = noisy(computeShares(state, { groupId: g }), rng, POLL_MARGIN * 1.6)
  const byDistrict: Poll['byDistrict'] = {}
  for (const d of DISTRICTS) byDistrict[d.id] = noisy(computeShares(state, { districtId: d.id }), rng, POLL_MARGIN * 1.6)
  return {
    day: state.day,
    week: Math.ceil(state.day / DAYS_PER_WEEK),
    margin: POLL_MARGIN,
    results: noisy(computeShares(state), rng, POLL_MARGIN),
    byGroup,
    byDistrict,
  }
}

// ---------- усталость сотрудников ----------

/** Штраф к эффективности (0…FATIGUE_MAX_PENALTY) при данном стрессе. */
export function fatiguePenalty(stress: number) {
  return Math.min(FATIGUE_MAX_PENALTY, FATIGUE_PENALTY_AT * (stress / FATIGUE_DAYS) ** 2)
}

/** Средний штраф усталости, с которым выполнено задание. */
export const taskFatigue = (task: Task) => (task.workMinutes > 0 ? task.fatigueSum / task.workMinutes : 0)

/** Полночь: работал сегодня — стресс +1; каждые сутки отдыха — минус 10% стресса. */
function staffEndOfDay(staff: Staff) {
  if (staff.workedToday) {
    staff.stress += 1
    staff.restDays = 0
  } else {
    staff.restDays += 1
    staff.stress *= 1 - FATIGUE_REST_PER_DAY
  }
  staff.workedToday = false
}

// ---------- эффект действия ----------

/** Применяет результат действия. Возвращает «силу» результата (≈0.4…1.8). Изменяет state на месте. */
export function applyAction(
  state: GameState,
  rng: Rng,
  partyId: PartyId,
  action: ActionDef,
  districtId: string | null,
  skill: number,
  efficiency = 1,
): number {
  const party = state.parties[partyId]
  const targets = action.scope === 'city' ? DISTRICTS : DISTRICTS.filter((d) => d.id === districtId)
  const luck = range(rng, 0.8, 1.2)
  let power = 0
  for (const d of targets) {
    const saturation = action.scope === 'city' ? 0 : state.saturation[partyId][d.id]
    power = (0.5 + skill / 100) * luck * (1 - saturation) * efficiency
    for (const g of GROUP_IDS) {
      const op = state.opinions[d.id][g][partyId]
      op.awareness += action.awareness * power * (1 - op.awareness)
      op.sympathy += action.sympathy * power * fit(party.economy, GROUPS[g].economy) * (1 - op.sympathy)
    }
    state.saturation[partyId][d.id] = Math.min(0.9, state.saturation[partyId][d.id] + action.saturation)
  }
  return power
}

// ---------- команды игрока ----------

export type PlanResult = { ok: true; state: GameState } | { ok: false; error: string }

/** Общие проверки команды: действие, район, сотрудник. Возвращает текст ошибки или null. */
function validateCommand(state: GameState, cmd: ActionCommand): string | null {
  if (state.result) return 'Выборы уже прошли'
  const action = ACTIONS[cmd.actionId]
  if (!action) return 'Неизвестное действие'
  if (action.scope === 'district' && !DISTRICTS.some((d) => d.id === cmd.districtId)) return 'Выберите район'
  if (!state.staff.some((s) => s.id === cmd.staffId)) return 'Назначьте ответственного'
  return null
}

/** Хватает ли сейчас денег и волонтёров. */
function resourcesError(state: GameState, action: ActionDef): string | null {
  if (state.parties.player.budget < action.cost) return 'не хватает денег'
  if (freeVolunteers(state) < action.volunteers) return `нужно ${action.volunteers} свободных волонтёров`
  return null
}

/** Запускает задание: списывает деньги, занимает людей. Изменяет state на месте. */
function startTask(state: GameState, cmd: ActionCommand, note = 'Начато') {
  const action = ACTIONS[cmd.actionId]
  const staff = state.staff.find((s) => s.id === cmd.staffId)!
  const task: Task = {
    id: state.nextTaskId++,
    partyId: 'player',
    actionId: action.id,
    districtId: action.scope === 'city' ? null : cmd.districtId,
    staffId: staff.id,
    skill: staff.skills[action.skill],
    workMinutes: 0,
    fatigueSum: 0,
  }
  state.tasks.push(task)
  state.parties.player.budget -= action.cost
  const hours = taskTotalMinutes(task) / 60
  log(state, `${note}: ${action.name} (${whereText(action, task.districtId)}), отв. ${staff.name}, ${hours} рабочих часов`)
}

/** Игрок даёт задание прямо сейчас (в любое время, в том числе на паузе и ночью). */
export function planAction(state: GameState, cmd: ActionCommand): PlanResult {
  const invalid = validateCommand(state, cmd)
  if (invalid) return { ok: false, error: invalid }
  const staff = state.staff.find((s) => s.id === cmd.staffId)!
  if (staffTask(state, staff.id)) return { ok: false, error: `${staff.name} уже занят(а) другим заданием` }
  const noResources = resourcesError(state, ACTIONS[cmd.actionId])
  if (noResources) return { ok: false, error: noResources[0].toUpperCase() + noResources.slice(1) }

  const next = structuredClone(state)
  startTask(next, cmd)
  return { ok: true, state: next }
}

/** «Магнит»: если начало попадает в задание или меньше чем на 3 ч правее его конца — ставим вплотную за ним. */
const SNAP_MINUTES = 3 * 60

/**
 * Куда встанет задание, если его хотят начать в момент desired (шкала рабочего времени).
 * Не раньше «сейчас», с магнитом к концу предыдущего задания; error — если не помещается.
 * ignoreId — задание плана, которое сейчас передвигают (его собственное место не мешает).
 */
export function findSlot(state: GameState, staffId: string, actionId: ActionId, desired: number, ignoreId?: number) {
  const bars = staffSchedule(state, staffId, ignoreId) // отсортированы по времени
  let start = Math.max(desired, toWork(state.time))
  for (const b of bars) if (start >= b.startW && start < b.endW + SNAP_MINUTES) start = b.endW
  const end = start + actionMinutes(actionId)

  let error: string | null = null
  if (end > campaignEndWork()) error = 'Не успеет завершиться до выборов'
  else if (bars.some((b) => start < b.endW && b.startW < end)) error = 'Не помещается: мешает следующее задание'
  return { start, end, error }
}

/** Поставить задание в план штаба. Ресурсы спишутся при старте. */
export function scheduleTask(state: GameState, cmd: ScheduleCommand): PlanResult {
  const invalid = validateCommand(state, cmd)
  if (invalid) return { ok: false, error: invalid }

  const slot = findSlot(state, cmd.staffId, cmd.actionId, cmd.startWork)
  if (slot.error) return { ok: false, error: slot.error }

  const next = structuredClone(state)
  const action = ACTIONS[cmd.actionId]
  const staff = state.staff.find((s) => s.id === cmd.staffId)!
  const districtId = action.scope === 'city' ? null : cmd.districtId
  next.schedule.push({ id: next.nextTaskId++, actionId: action.id, districtId, staffId: staff.id, startWork: slot.start, blocked: null })
  log(next, `В плане: ${action.name} (${whereText(action, districtId)}), отв. ${staff.name}, с ${workLabel(slot.start)}`)
  return { ok: true, state: next }
}

/** Передвинуть задание плана на новое время (перетаскивание на диаграмме Ганта). */
export function rescheduleTask(state: GameState, id: number, startWork: number): PlanResult {
  const planned = state.schedule.find((p) => p.id === id)
  if (!planned) return { ok: false, error: 'Двигать можно только задания из плана' }

  const slot = findSlot(state, planned.staffId, planned.actionId, startWork, id)
  if (slot.error) return { ok: false, error: slot.error }

  const next = structuredClone(state)
  const moved = next.schedule.find((p) => p.id === id)!
  moved.startWork = slot.start
  moved.blocked = null
  return { ok: true, state: next }
}

/** Убрать задание из плана (ничего не стоит: деньги ещё не потрачены). */
export function unscheduleTask(state: GameState, id: number): PlanResult {
  if (!state.schedule.some((p) => p.id === id)) return { ok: false, error: 'Задание не найдено в плане' }
  const next = structuredClone(state)
  next.schedule = next.schedule.filter((p) => p.id !== id)
  return { ok: true, state: next }
}

/** Запускает задания из плана, чьё время пришло и чей исполнитель свободен. Изменяет state на месте. */
function startPlanned(state: GameState) {
  const now = toWork(state.time)
  const due = state.schedule.filter((p) => p.startWork <= now).sort((a, b) => a.startWork - b.startWork)
  for (const p of due) {
    if (staffTask(state, p.staffId)) continue // ещё доделывает предыдущее
    const action = ACTIONS[p.actionId]
    const problem = resourcesError(state, action)
    if (problem) {
      // ждём ресурсов; сообщаем один раз
      if (p.blocked !== problem) {
        p.blocked = problem
        log(state, `План задерживается: ${action.name} (${whereText(action, p.districtId)}): ${problem}`, 'bad')
      }
      continue
    }
    state.schedule = state.schedule.filter((x) => x !== p)
    startTask(state, p, 'Начато по плану')
  }
}

/** Отмена: если работа ещё не начиналась, деньги возвращаются; иначе вложенное пропадает. */
export function cancelTask(state: GameState, taskId: number): PlanResult {
  const task = state.tasks.find((t) => t.id === taskId && t.partyId === 'player')
  if (!task) return { ok: false, error: 'Задание не найдено' }
  const next = structuredClone(state)
  const action = ACTIONS[task.actionId]
  const refund = task.workMinutes === 0
  next.tasks = next.tasks.filter((t) => t.id !== taskId)
  if (refund) next.parties.player.budget += action.cost
  log(next, `Отменено: ${action.name} (${whereText(action, task.districtId)})${refund ? ', деньги возвращены' : ''}`)
  return { ok: true, state: next }
}

// ---------- найм ----------

/** Подъёмные при найме кандидата. */
export const hireFee = (salary: number) => salary * HIRE_FEE_WEEKS

/** Нанять кандидата: сразу платим подъёмные, дальше — зарплата каждую неделю. Работать может сразу. */
export function hireStaff(state: GameState, candidateId: string): PlanResult {
  if (state.result) return { ok: false, error: 'Выборы уже прошли' }
  const cand = state.candidates.find((c) => c.id === candidateId)
  if (!cand) return { ok: false, error: 'Кандидат уже недоступен' }
  if (state.staff.length >= MAX_STAFF) return { ok: false, error: `В штабе нет мест: максимум ${MAX_STAFF} сотрудников` }
  const fee = hireFee(cand.salary)
  if (state.parties.player.budget < fee) return { ok: false, error: 'Не хватает денег на подъёмные' }
  const next = structuredClone(state)
  next.candidates = next.candidates.filter((c) => c.id !== candidateId)
  next.staff.push(structuredClone(cand))
  next.parties.player.budget -= fee
  log(next, `В штаб пришёл новый сотрудник: ${cand.name}, ${cand.role.toLowerCase()}`, 'good')
  return { ok: true, state: next }
}

/** Выходное пособие при увольнении. */
export const fireFee = (salary: number) => salary * FIRE_FEE_WEEKS

/**
 * Уволить сотрудника: платим выходное пособие, его задания из плана убираются.
 * Главу штаба уволить нельзя; занятого заданием — тоже (сначала дождаться конца или отменить).
 */
export function fireStaff(state: GameState, staffId: string): PlanResult {
  if (state.result) return { ok: false, error: 'Выборы уже прошли' }
  const staff = state.staff.find((s) => s.id === staffId)
  if (!staff) return { ok: false, error: 'Сотрудник не найден' }
  if (staff.id === HEAD_STAFF_ID) return { ok: false, error: 'Главу штаба уволить нельзя' }
  if (staffTask(state, staffId)) return { ok: false, error: `${staff.name} сейчас занят(а) заданием: дождитесь конца или отмените его` }
  const fee = fireFee(staff.salary)
  if (state.parties.player.budget < fee) return { ok: false, error: 'Не хватает денег на выходное пособие' }
  const next = structuredClone(state)
  const dropped = next.schedule.filter((t) => t.staffId === staffId).length
  next.schedule = next.schedule.filter((t) => t.staffId !== staffId)
  next.staff = next.staff.filter((s) => s.id !== staffId)
  next.parties.player.budget -= fee
  log(next, `${staff.name} уволен(а) из штаба${dropped ? `, из плана убрано заданий: ${dropped}` : ''}`, 'bad')
  return { ok: true, state: next }
}

// ---------- позиция партии ----------

/** Позиция → на шкалу ползунка (−1…+1, шаг POSITION_STEP). */
export const snapPosition = (economy: number) =>
  Math.round(Math.max(-1, Math.min(1, economy)) / POSITION_STEP) * POSITION_STEP

/**
 * Во сколько обойдётся сдвиг позиции: доля симпатии, которую партия потеряет во всех группах.
 * Растёт с размером сдвига и с недавними сдвигами (positionStrain).
 */
export function positionPenalty(state: GameState, economy: number) {
  const delta = Math.abs(snapPosition(economy) - state.parties.player.economy)
  return Math.min(0.5, POSITION_SHIFT_PENALTY * delta * (1 + state.positionStrain))
}

/**
 * Сменить экономическую позицию партии. Новая позиция влияет на будущие акции (совпадение взглядов
 * с группами), а за сам поворот партия сразу теряет часть симпатии везде.
 */
export function shiftPosition(state: GameState, economy: number): PlanResult {
  if (state.result) return { ok: false, error: 'Выборы уже прошли' }
  const target = snapPosition(economy)
  const from = state.parties.player.economy
  const delta = Math.abs(target - from)
  if (delta < POSITION_STEP / 2) return { ok: false, error: 'Позиция не изменилась' }

  const penalty = positionPenalty(state, target)
  const next = structuredClone(state)
  forEachSegment(next, (seg) => (seg.player.sympathy *= 1 - penalty))
  next.parties.player.economy = target
  next.positionStrain += delta
  const side = target < from ? 'влево' : 'вправо'
  log(
    next,
    `Партия сменила курс ${side}: позиция ${positionText(target)}. Часть сторонников разочарована (−${Math.round(penalty * 100)}% симпатии)`,
    'bad',
  )
  return { ok: true, state: next }
}

/** −0.30 → «−0.30 (левее центра)». */
export function positionText(economy: number) {
  const v = snapPosition(economy)
  const where = Math.abs(v) < 0.01 ? 'центр' : v < 0 ? 'левее центра' : 'правее центра'
  return `${v > 0 ? '+' : ''}${v.toFixed(2)} (${where})`
}

// ---------- соперники ----------

function rivalPlan(state: GameState, rng: Rng, partyId: PartyId) {
  const party = state.parties[partyId]
  const freeCrews = RIVAL_CREWS - state.tasks.filter((t) => t.partyId === partyId).length
  // своя «ядерная» группа: та, чьи взгляды ближе всего
  const core = GROUP_IDS.reduce((best, g) =>
    fit(party.economy, GROUPS[g].economy) > fit(party.economy, GROUPS[best].economy) ? g : best,
  )
  for (let i = 0; i < freeCrews; i++) {
    if (rng.next() > RIVAL_START_CHANCE) continue
    const actionId = weightedPick(rng, Object.keys(RIVAL_ACTION_WEIGHTS) as ActionId[], (a) => RIVAL_ACTION_WEIGHTS[a])
    const action = ACTIONS[actionId]
    if (party.budget < action.cost) continue
    const district = weightedPick(rng, DISTRICTS, (d) => d.population[core])
    party.budget -= action.cost
    state.tasks.push({
      id: state.nextTaskId++,
      partyId,
      actionId,
      districtId: action.scope === 'city' ? null : district.id,
      staffId: null,
      skill: RIVAL_SKILL,
      workMinutes: 0,
      fatigueSum: 0,
    })
  }
}

// ---------- события ----------

const EVENTS: ((state: GameState, rng: Rng) => void)[] = [
  (state, rng) => {
    const p = pick(rng, PARTY_IDS)
    forEachSegment(state, (seg) => (seg[p].sympathy *= 0.93))
    log(state, `Скандал: СМИ обвиняют «${state.parties[p].name}» в нарушениях`, p === 'player' ? 'bad' : 'good')
  },
  (state) => {
    forEachSegment(state, (seg, g) => {
      if (g === 'workers' || g === 'students') seg.labor.sympathy += 0.04 * (1 - seg.labor.sympathy)
    })
    log(state, 'Рост тарифов ЖКХ: рабочие ждут защиты от «Рабочего союза»')
  },
  (state) => {
    forEachSegment(state, (seg, g) => {
      if (g === 'rich' || g === 'middle') seg.business.sympathy += 0.03 * (1 - seg.business.sympathy)
    })
    log(state, 'Деловой форум: предприниматели поддержали «Деловой выбор»')
  },
  (state) => {
    forEachSegment(state, (seg, g) => {
      if (g === 'students') seg.player.awareness += 0.05 * (1 - seg.player.awareness)
    })
    log(state, 'Ролик нашего штаба стал вирусным среди студентов', 'good')
  },
]

// ---------- ход ----------

function completeTask(state: GameState, rng: Rng, task: Task) {
  const action = ACTIONS[task.actionId]
  const fatigue = taskFatigue(task)
  const power = applyAction(state, rng, task.partyId, action, task.districtId, task.skill, 1 - fatigue)
  const where = whereText(action, task.districtId)
  if (action.id === 'ads' || action.id === 'adsLocal') publishHeadline(state, rng, task)

  if (task.partyId !== 'player') {
    if (action.id === 'rally') log(state, `«${state.parties[task.partyId].name}» провёл митинг: ${where}`)
    return
  }

  let text = `${action.name} (${where}): ${qualityText(power)}`
  if (fatigue >= 0.05) text += ` (усталость −${Math.round(fatigue * 100)}%)`
  if (action.recruits > 0) {
    const recruited = Math.round(action.recruits * power)
    state.volunteers += recruited
    if (recruited > 0) text += `, +${recruited} волонтёров`
  }
  log(state, text, power >= 0.8 ? 'good' : 'info')
}

/** Конец недели: деньги, зарплаты, волонтёры; после последней недели — выборы. */
function endOfWeek(state: GameState) {
  for (const p of PARTY_IDS) state.parties[p].budget += state.parties[p].weeklyIncome
  state.parties.player.budget -= state.staff.reduce((sum, s) => sum + s.salary, 0)
  state.volunteers += WEEKLY_VOLUNTEERS

  if (state.day >= ELECTION_DAY) {
    const shares = computeShares(state)
    const winner = PARTY_IDS.reduce((a, b) => (shares[b] > shares[a] ? b : a))
    state.result = { shares, winner }
    log(
      state,
      `Выборы состоялись! Победила партия «${state.parties[winner].name}» (${shares[winner].toFixed(1)}%)`,
      winner === 'player' ? 'good' : 'bad',
    )
  } else {
    // новая неделя — новые кандидаты на рынке
    state.candidates = generateCandidates(state)
  }
}

/** Утренний опрос (8:00). В ленту событий — раз в неделю, по понедельникам, с изменением за неделю. */
function morningPoll(state: GameState, rng: Rng) {
  const poll = runPoll(state, rng)
  state.polls.push(poll)
  const monday = (poll.day - 1) % DAYS_PER_WEEK === 0
  const weekAgo = state.polls.find((p) => p.day === poll.day - DAYS_PER_WEEK)
  if (!monday || !weekAgo) return
  const diff = poll.results.player - weekAgo.results.player
  log(
    state,
    `Опрос, неделя ${poll.week}: «${state.parties.player.name}» ${poll.results.player.toFixed(1)}% (${diff >= 0 ? '+' : ''}${diff.toFixed(1)} за неделю)`,
    'poll',
  )
}

/** Полночь: итоги прошедшего дня. */
function endOfDay(state: GameState) {
  // люди понемногу забывают партии, районы отдыхают от агитации
  forEachSegment(state, (seg) => {
    for (const p of PARTY_IDS) seg[p].awareness *= AWARENESS_DECAY
  })
  for (const p of PARTY_IDS) for (const d of DISTRICTS) state.saturation[p][d.id] *= SATURATION_DECAY
  // недавние повороты курса забываются
  state.positionStrain *= POSITION_STRAIN_DECAY
  for (const s of state.staff) staffEndOfDay(s)

  // конец недели: деньги, волонтёры (после последней — выборы)
  if (state.day % DAYS_PER_WEEK === 0) endOfWeek(state)
  if (!state.result) state.day += 1
}

/** Один шаг модели (STEP_MINUTES игровых минут). Изменяет state на месте. */
function step(state: GameState, rng: Rng) {
  // самый первый шаг кампании (день 1, 08:00): соперники начинают работу, как только игрок запустил время
  if (state.day === 1 && state.time === WORK_START_HOUR * 60) for (const p of RIVALS) rivalPlan(state, rng, p)
  // 1. в рабочее время стартуют задания из плана, все задания продвигаются; заполненные дают результат
  const working = isWorkTime(state.time)
  if (working && state.schedule.length) startPlanned(state)
  if (working)
    for (const t of state.tasks) {
      t.workMinutes += STEP_MINUTES
      const staff = t.staffId ? state.staff.find((s) => s.id === t.staffId) : undefined
      if (!staff) continue
      staff.workedToday = true
      t.fatigueSum += fatiguePenalty(staff.stress) * STEP_MINUTES
    }
  state.time += STEP_MINUTES
  if (working) {
    const done = state.tasks.filter((t) => t.workMinutes >= taskTotalMinutes(t))
    state.tasks = state.tasks.filter((t) => !done.includes(t))
    for (const t of done) completeTask(state, rng, t)
    // следующее задание из плана — сразу, без зазора (если рабочий день ещё идёт)
    if (done.length && state.schedule.length && isWorkTime(state.time)) startPlanned(state)
  }

  const m = minuteOfDay(state.time)

  // 2. утро: свежий опрос, соперники раздают задания свободным бригадам
  if (m === WORK_START_HOUR * 60) {
    morningPoll(state, rng)
    for (const p of RIVALS) rivalPlan(state, rng, p)
  }

  // 3. днём может случиться событие
  if (m === EVENT_HOUR * 60 && rng.next() < EVENT_CHANCE) pick(rng, EVENTS)(state, rng)

  // 4. полночь
  if (m === 0) endOfDay(state)
}

/** Главная функция модели: прожить указанное число игровых минут (кратно STEP_MINUTES). */
export function advance(state: GameState, minutes: number): GameState {
  if (state.result || minutes <= 0) return state
  const next = structuredClone(state)
  const rng = createRng(next.seed)
  const steps = Math.max(1, Math.round(minutes / STEP_MINUTES))
  for (let i = 0; i < steps && !next.result; i++) step(next, rng)
  next.seed = rng.seed()
  return next
}

export function newGame(seed: number): GameState {
  const state = createInitialState(seed)
  const rng = createRng(seed)
  state.polls.push(runPoll(state, rng))
  state.candidates = generateCandidates(state)
  // соперники берут первые задания, только когда пошло время (см. step)
  state.seed = rng.seed()
  return state
}
