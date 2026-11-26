// Связка модели и интерфейса: хранит состояние, крутит игровое время, передаёт модели команды игрока.
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { DAYS_PER_WEEK, STEP_MINUTES } from '../sim/data'
import {
  advance,
  cancelTask,
  fireStaff,
  freeVolunteers,
  hireStaff,
  isWorkTime,
  newGame,
  planAction,
  rescheduleTask,
  scheduleTask,
  shiftPosition,
  unscheduleTask,
} from '../sim/simulate'
import type { ActionCommand, GameState, ScheduleCommand } from '../sim/types'

export type Speed = 0 | 1 | 2 | 3

/** Игровых минут за реальную секунду: нормально 5, быстро ×3, очень быстро ×6. */
const BASE_MINUTES_PER_SECOND = 5
const MINUTES_PER_SECOND: Record<Speed, number> = {
  0: 0,
  1: BASE_MINUTES_PER_SECOND,
  2: BASE_MINUTES_PER_SECOND * 3,
  3: BASE_MINUTES_PER_SECOND * 6,
}
/** Ночью работа стоит, поэтому ночь проматывается быстрее. */
const NIGHT_FACTOR = 4

const randomSeed = () => Math.floor(Math.random() * 2 ** 31)

export const useGameStore = defineStore('game', () => {
  // shallowRef: Vue следит только за заменой объекта целиком, а не за каждым полем.
  const state = shallowRef<GameState>(newGame(randomSeed()))
  const speed = ref<Speed>(0)
  /** Скорость, на которую вернёт пробел после паузы. */
  const lastSpeed = ref<Exclude<Speed, 0>>(1)
  const selectedDistrictId = ref<string | null>(null)

  const player = computed(() => state.value.parties.player)
  const latestPoll = computed(() => state.value.polls.at(-1) ?? null)
  const week = computed(() => Math.ceil(state.value.day / DAYS_PER_WEEK))
  const isWork = computed(() => isWorkTime(state.value.time))
  const volunteersFree = computed(() => freeVolunteers(state.value))
  const playerTasks = computed(() => state.value.tasks.filter((t) => t.partyId === 'player'))

  // ---------- игровой цикл ----------

  let frame = 0
  let lastTs = 0
  let pendingMinutes = 0

  function loop(ts: number) {
    const dt = Math.min(250, ts - lastTs) / 1000 // не прыгать после сворачивания окна
    lastTs = ts
    const night = isWorkTime(state.value.time) ? 1 : NIGHT_FACTOR
    pendingMinutes += dt * MINUTES_PER_SECOND[speed.value] * night

    const steps = Math.floor(pendingMinutes / STEP_MINUTES)
    if (steps > 0) {
      pendingMinutes -= steps * STEP_MINUTES
      const pollsBefore = state.value.polls.length
      state.value = advance(state.value, steps * STEP_MINUTES)
      // автопауза: итоги выборов или недельный опрос (утро понедельника); ежедневные опросы игру не останавливают
      const newPolls = state.value.polls.slice(pollsBefore)
      const weekly = newPolls.some((p) => p.day > 1 && (p.day - 1) % DAYS_PER_WEEK === 0)
      if (state.value.result || weekly) return setSpeed(0)
    }
    frame = requestAnimationFrame(loop)
  }

  function setSpeed(value: Speed) {
    cancelAnimationFrame(frame)
    speed.value = state.value.result ? 0 : value
    if (speed.value === 0) return
    lastSpeed.value = speed.value as Exclude<Speed, 0>
    pendingMinutes = 0
    lastTs = performance.now()
    frame = requestAnimationFrame(loop)
  }

  function togglePause() {
    setSpeed(speed.value === 0 ? lastSpeed.value : 0)
  }

  // ---------- команды игрока ----------

  /** Возвращает текст ошибки или null, если всё получилось. */
  function plan(cmd: ActionCommand): string | null {
    const r = planAction(state.value, cmd)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  function cancel(taskId: number) {
    const r = cancelTask(state.value, taskId)
    if (r.ok) state.value = r.state
  }

  /** Поставить задание в план. Возвращает текст ошибки или null. */
  function schedule(cmd: ScheduleCommand): string | null {
    const r = scheduleTask(state.value, cmd)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  /** Передвинуть задание плана. Возвращает текст ошибки или null. */
  function reschedule(id: number, startWork: number): string | null {
    const r = rescheduleTask(state.value, id, startWork)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  /** Сменить экономическую позицию партии. Возвращает текст ошибки или null. */
  function setPosition(economy: number): string | null {
    const r = shiftPosition(state.value, economy)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  /** Нанять кандидата. Возвращает текст ошибки или null. */
  function hire(candidateId: string): string | null {
    const r = hireStaff(state.value, candidateId)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  /** Уволить сотрудника. Возвращает текст ошибки или null. */
  function fire(staffId: string): string | null {
    const r = fireStaff(state.value, staffId)
    if (!r.ok) return r.error
    state.value = r.state
    return null
  }

  function unschedule(id: number) {
    const r = unscheduleTask(state.value, id)
    if (r.ok) state.value = r.state
  }

  // ---------- диаграмма Ганта ----------

  const ganttOpen = ref(false)
  const hireOpen = ref(false)
  /** Скорость до открытия окна (Гант, найм): на время окна игра на паузе, после закрытия — как было. */
  let speedBeforeModal: Speed = 0

  function pauseForModal() {
    if (!ganttOpen.value && !hireOpen.value) speedBeforeModal = speed.value
    setSpeed(0)
  }
  function resumeAfterModal() {
    if (!ganttOpen.value && !hireOpen.value) setSpeed(speedBeforeModal)
  }

  function openGantt() {
    pauseForModal()
    ganttOpen.value = true
  }

  function closeGantt() {
    ganttOpen.value = false
    resumeAfterModal()
  }

  // ---------- окно найма ----------

  function openHire() {
    pauseForModal()
    hireOpen.value = true
  }

  function closeHire() {
    hireOpen.value = false
    resumeAfterModal()
  }

  function selectDistrict(id: string | null) {
    selectedDistrictId.value = id
  }

  function restart() {
    ganttOpen.value = false
    hireOpen.value = false
    setSpeed(0)
    state.value = newGame(randomSeed())
    selectedDistrictId.value = null
  }

  return {
    state,
    speed,
    selectedDistrictId,
    player,
    latestPoll,
    week,
    isWork,
    volunteersFree,
    playerTasks,
    setSpeed,
    togglePause,
    plan,
    cancel,
    schedule,
    reschedule,
    unschedule,
    setPosition,
    hire,
    fire,
    hireOpen,
    openHire,
    closeHire,
    ganttOpen,
    openGantt,
    closeGantt,
    selectDistrict,
    restart,
  }
})
