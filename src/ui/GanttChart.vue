<script setup lang="ts">
// План штаба: диаграмма Ганта. Строки — сотрудники, по горизонтали — рабочее время (ночи вырезаны).
// Выберите задание и район, затем кликните в строке сотрудника. Шаг — 1 рабочий час.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ACTIONS, DAYS_PER_WEEK, DISTRICTS, ELECTION_DAY, SKILL_NAMES, WORK_MINUTES_PER_DAY } from '../sim/data'
import { dayStartWork, findSlot, staffSchedule, toWork, whereText, workLabel } from '../sim/simulate'
import type { ActionId } from '../sim/types'
import { useGameStore } from '../store/game'
import { ACTION_COLORS, hasCityTarget, MENU_ACTIONS, resolveAction } from './actionStyle'
import { formatMoney } from './format'

const game = useGameStore()

/** Ширина одного рабочего дня (12 ч) на шкале, px: 8 px на рабочий час. */
const COL = 96
const ROW = 52
const HOUR_PX = COL / 12

/** Выбранная кнопка задания (для СМИ — без учёта цели). */
const baseId = ref<ActionId>('canvass')
/** Цель; null у СМИ — весь город. */
const districtId = ref<string | null>(game.selectedDistrictId ?? DISTRICTS[0].id)
/** Последний выбранный район — чтобы вернуть его, если после СМИ на город выбрать обход/митинг. */
let lastDistrict = districtId.value ?? DISTRICTS[0].id

function pickAction(id: ActionId) {
  baseId.value = id
  if (hasCityTarget(id)) districtId.value = null
  else districtId.value ??= lastDistrict
}
function pickDistrict(id: string | null) {
  districtId.value = id
  if (id) lastDistrict = id
}
const message = ref<{ text: string; ok: boolean } | null>(null)
/** Курсор: строка сотрудника и желаемое начало (шкала рабочего времени, кратно часу). */
const hover = ref<{ staffId: string; work: number } | null>(null)

/** Конец задания: ровно на границе дня показываем «20:00» того же дня, а не «08:00» следующего. */
function endLabel(work: number) {
  if (work > 0 && work % WORK_MINUTES_PER_DAY === 0) return `д.${work / WORK_MINUTES_PER_DAY} 20:00`
  return workLabel(work)
}

/** Действие модели с учётом цели (СМИ на район → adsLocal). */
const action = computed(() => ACTIONS[resolveAction(baseId.value, districtId.value)])
const firstDay = computed(() => game.state.day)
const days = computed(() => Array.from({ length: ELECTION_DAY - firstDay.value + 1 }, (_, i) => firstDay.value + i))
const origin = computed(() => dayStartWork(firstDay.value))
const now = computed(() => toWork(game.state.time))

/** Позиция на шкале рабочего времени → пиксели. */
const px = (work: number) => ((work - origin.value) / WORK_MINUTES_PER_DAY) * COL

const rows = computed(() =>
  game.state.staff.map((s) => ({
    staff: s,
    bars: staffSchedule(game.state, s.id).map((b) => {
      const a = ACTIONS[b.actionId]
      const left = Math.max(px(b.startW), 0)
      const width = px(b.endW) - left
      return {
        ...b,
        left,
        width,
        color: ACTION_COLORS[b.actionId],
        // на узкой полосе — только район (тип задания видно по цвету)
        label: width > 2 * COL ? `${a.name} · ${whereText(a, b.districtId)}` : whereText(a, b.districtId),
        tip: `${a.name} · ${whereText(a, b.districtId)}\n${workLabel(b.startW)} – ${endLabel(b.endW)} (${a.hours} раб. ч), ${formatMoney(a.cost)}${b.blocked ? `\nЗадержка: ${b.blocked}` : ''}`,
      }
    }),
  })),
)

const plannedCost = computed(() => game.state.schedule.reduce((sum, p) => sum + ACTIONS[p.actionId].cost, 0))

// ---------- перетаскивание запланированных заданий ----------

interface Drag {
  id: number
  staffId: string
  actionId: ActionId
  /** Строка, по которой тащим (от неё считаем координаты). */
  rowEl: HTMLElement
  /** На сколько рабочих минут от начала полосы её «схватили». */
  grab: number
  startX: number
  /** Желаемое новое начало (кратно часу). */
  desired: number
  moved: boolean
}
const drag = ref<Drag | null>(null)
/** После перетаскивания браузер шлёт click — его не надо считать постановкой нового задания. */
let suppressClick = false

/** Позиция курсора на шкале рабочего времени (минуты). */
function workAt(clientX: number, rowEl: HTMLElement) {
  const rect = rowEl.getBoundingClientRect()
  return origin.value + ((clientX - rect.left) / HOUR_PX) * 60
}

function startDrag(e: MouseEvent, bar: { id: number; kind: string; actionId: ActionId; startW: number }, staffId: string) {
  if (bar.kind !== 'planned' || e.button !== 0) return
  e.preventDefault()
  const rowEl = (e.currentTarget as HTMLElement).parentElement!
  drag.value = {
    id: bar.id,
    staffId,
    actionId: bar.actionId,
    rowEl,
    grab: workAt(e.clientX, rowEl) - bar.startW,
    startX: e.clientX,
    desired: bar.startW,
    moved: false,
  }
  hover.value = null
  window.addEventListener('mousemove', onDragMove)
  window.addEventListener('mouseup', onDragEnd)
}

function onDragMove(e: MouseEvent) {
  const d = drag.value
  if (!d) return
  if (!d.moved && Math.abs(e.clientX - d.startX) < 4) return // дрожание руки — не перенос
  d.moved = true
  d.desired = Math.round((workAt(e.clientX, d.rowEl) - d.grab) / 60) * 60
}

function onDragEnd() {
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
  const d = drag.value
  drag.value = null
  if (!d?.moved) return
  suppressClick = true
  setTimeout(() => (suppressClick = false))
  const slot = findSlot(game.state, d.staffId, d.actionId, d.desired, d.id)
  const err = game.reschedule(d.id, d.desired)
  say(err ?? `Перенесено: ${ACTIONS[d.actionId].name}, ${workLabel(slot.start)} – ${endLabel(slot.end)}`, !err)
}

/**
 * Призрак задания: при перетаскивании — новое место перетаскиваемого, иначе — где встанет новое под курсором.
 * Учитывает магнит; красный, если не помещается.
 */
const ghost = computed(() => {
  const d = drag.value
  const target = d
    ? d.moved && { staffId: d.staffId, actionId: d.actionId, work: d.desired, ignoreId: d.id }
    : hover.value && { staffId: hover.value.staffId, actionId: action.value.id, work: hover.value.work, ignoreId: undefined }
  if (!target) return null
  const slot = findSlot(game.state, target.staffId, target.actionId, target.work, target.ignoreId)
  return {
    staffId: target.staffId,
    left: px(slot.start),
    width: px(slot.end) - px(slot.start),
    ok: !slot.error,
    label: slot.error ?? `${workLabel(slot.start)} – ${endLabel(slot.end)}`,
  }
})

function onMove(e: MouseEvent, staffId: string) {
  if (drag.value) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const hours = Math.floor((e.clientX - rect.left) / HOUR_PX)
  hover.value = hours >= 0 && hours < days.value.length * 12 ? { staffId, work: origin.value + hours * 60 } : null
}

let messageTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string, ok: boolean) {
  message.value = { text, ok }
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => (message.value = null), 3000)
}

function place(staffId: string) {
  if (suppressClick || drag.value || !hover.value || !ghost.value) return
  const label = ghost.value.label
  const err = game.schedule({
    actionId: action.value.id,
    districtId: action.value.scope === 'city' ? null : districtId.value,
    staffId,
    startWork: hover.value.work,
  })
  say(err ?? `Добавлено: ${action.value.name}, ${label}`, !err)
}

const skillShort = (id: string) =>
  (Object.keys(SKILL_NAMES) as (keyof typeof SKILL_NAMES)[])
    .map((k) => `${SKILL_NAMES[k].slice(0, 3)} ${game.state.staff.find((s) => s.id === id)!.skills[k]}`)
    .join(' · ')

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') game.closeGantt()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('mousemove', onDragMove)
  window.removeEventListener('mouseup', onDragEnd)
})
</script>

<template>
  <div
    class="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-6"
    :class="{ 'cursor-grabbing select-none': drag?.moved }"
    @click.self="game.closeGantt()"
  >
    <div class="panel w-full h-full max-w-[1500px] flex flex-col p-5 min-h-0" style="background: var(--color-panel)">
      <!-- заголовок -->
      <div class="flex items-center justify-between mb-3">
        <div>
          <h2 class="text-xl font-bold">План штаба</h2>
          <div class="text-xs text-muted">
            Столбец — рабочий день 8:00–20:00, деление — 2 часа, ночи вырезаны. Игра на паузе, пока открыт план.
          </div>
        </div>
        <button class="text-muted hover:text-white text-2xl leading-none px-2" title="Закрыть (Esc)" @click="game.closeGantt()">✕</button>
      </div>

      <!-- панель выбора задания -->
      <!-- слева задания, справа от разделителя районы: районы переносятся только внутри своего блока -->
      <div class="flex items-stretch gap-2 mb-2">
        <div class="flex items-center gap-2 shrink-0">
        <button
          v-for="a in MENU_ACTIONS.map((id) => ACTIONS[id])"
          :key="a.id"
          class="rounded-lg px-3 py-1.5 text-left border flex items-center gap-2"
          :class="baseId === a.id ? 'bg-accent/25 border-accent' : 'bg-panel-2 border-transparent hover:border-line'"
          @click="pickAction(a.id)"
        >
          <span class="w-3 h-3 rounded-sm" :style="{ background: ACTION_COLORS[a.id] }" />
          <span>
            <span class="text-sm font-semibold">{{ a.name }}</span>
            <span class="text-[11px] text-muted ml-1.5">
              <!-- у выбранной кнопки СМИ — цена и время под текущую цель -->
              <template v-if="baseId === a.id">{{ action.hours }} ч · {{ formatMoney(action.cost) }}</template>
              <template v-else>{{ a.hours }} ч · {{ formatMoney(a.cost) }}</template>
              <template v-if="a.volunteers"> · {{ a.volunteers }} вол.</template>
            </span>
          </span>
        </button>
        </div>

        <span class="mx-2 w-px bg-line shrink-0 self-stretch" />

        <!-- цель: всегда две строки по 4 («Весь город» — только для публикации в СМИ) -->
        <div class="grid grid-cols-4 gap-1.5 self-center">
        <button
          v-if="hasCityTarget(baseId)"
          class="rounded-md px-2 py-1 text-xs border font-semibold text-left"
          :class="districtId === null ? 'bg-accent/25 border-accent' : 'bg-panel-2 border-transparent hover:border-line'"
          title="Или один район: на 25% быстрее и вдвое дешевле"
          @click="pickDistrict(null)"
        >
          Весь город
        </button>
        <button
          v-for="d in DISTRICTS"
          :key="d.id"
          class="rounded-md px-2 py-1 text-xs border text-left whitespace-nowrap"
          :class="districtId === d.id ? 'bg-accent/25 border-accent' : 'bg-panel-2 border-transparent hover:border-line'"
          @click="pickDistrict(d.id)"
        >
          <span class="inline-block w-2 h-2 rounded-full mr-1" :style="{ background: d.color }" />{{ d.name }}
        </button>
        </div>
      </div>

      <div class="flex items-center gap-4 text-xs mb-3 min-h-5">
        <span class="text-muted">
          В плане: {{ game.state.schedule.length }} зад. на {{ formatMoney(plannedCost) }} · бюджет сейчас {{ formatMoney(game.player.budget) }}
          (+{{ formatMoney(game.player.weeklyIncome) }}/нед.)
        </span>
        <span v-if="message" :class="message.ok ? 'text-emerald-400' : 'text-red-400'">{{ message.text }}</span>
        <span v-else class="text-muted">
          Клик в строке — новое задание с этого часа (поверх или рядом с другим — вплотную за ним).
          Запланированное можно перетащить мышью. ✕ — убрать.
        </span>
      </div>

      <!-- диаграмма -->
      <div class="flex-1 min-h-0 overflow-auto rounded-lg border border-line">
        <div class="relative" :style="{ width: 200 + days.length * COL + 'px' }">
          <!-- шапка с днями -->
          <div class="sticky top-0 z-20 flex bg-panel border-b border-line">
            <div class="sticky left-0 z-10 w-[200px] shrink-0 bg-panel px-3 py-2 text-xs text-muted border-r border-line">
              Сотрудник
            </div>
            <div
              v-for="d in days"
              :key="d"
              class="shrink-0 text-center py-1.5 border-r border-line/50"
              :class="d % DAYS_PER_WEEK === 0 ? 'bg-accent/10' : ''"
              :style="{ width: COL + 'px' }"
            >
              <div class="text-xs font-semibold" :class="d === firstDay ? 'text-amber-300' : ''">д.{{ d }}</div>
              <div class="text-[10px] text-muted">
                {{ d === ELECTION_DAY ? 'выборы' : d % DAYS_PER_WEEK === 0 ? 'опрос' : d === firstDay ? 'сегодня' : `нед.${Math.ceil(d / DAYS_PER_WEEK)}` }}
              </div>
              <div class="relative h-3 text-[9px] text-muted/70">
                <span v-for="h in [8, 12, 16]" :key="h" class="absolute" :style="{ left: ((h - 8) / 12) * 100 + '%', marginLeft: '2px' }">{{ h }}</span>
              </div>
            </div>
          </div>

          <!-- строки сотрудников -->
          <div v-for="r in rows" :key="r.staff.id" class="flex border-b border-line/60" :style="{ height: ROW + 'px' }">
            <div class="sticky left-0 z-10 w-[200px] shrink-0 bg-panel px-3 py-1 border-r border-line flex flex-col justify-center leading-tight">
              <div class="text-sm font-semibold truncate">{{ r.staff.name }}</div>
              <div class="text-[11px] text-accent truncate">{{ r.staff.role }}</div>
              <div class="text-[10px] text-muted truncate">{{ skillShort(r.staff.id) }}</div>
            </div>

            <div
              class="relative cursor-crosshair hours-grid"
              :style="{ width: days.length * COL + 'px' }"
              @mousemove="onMove($event, r.staff.id)"
              @mouseleave="hover = null"
              @click="place(r.staff.id)"
            >
              <!-- сетка -->
              <div
                v-for="(d, i) in days"
                :key="d"
                class="absolute top-0 bottom-0 border-r"
                :class="d % DAYS_PER_WEEK === 0 ? 'border-accent/40 bg-accent/5' : 'border-line/40'"
                :style="{ left: i * COL + 'px', width: COL + 'px' }"
              />

              <!-- линия «сейчас» -->
              <div class="absolute top-0 bottom-0 w-0.5 bg-amber-300 z-10" :style="{ left: px(now) + 'px' }" />

              <!-- задания -->
              <div
                v-for="b in r.bars"
                :key="b.id"
                class="bar absolute top-2 bottom-2 rounded-md overflow-hidden z-10 flex items-center text-[10px] font-semibold px-1.5"
                :class="[
                  b.kind === 'planned' ? 'planned cursor-grab' : '',
                  b.blocked ? 'ring-2 ring-red-500' : '',
                  drag?.moved && drag.id === b.id ? 'opacity-30' : '',
                ]"
                :style="{ left: b.left + 'px', width: b.width - 2 + 'px', '--c': b.color }"
                :title="drag ? '' : b.tip + (b.kind === 'planned' ? '\nПеретащите, чтобы перенести' : '')"
                @mousedown="startDrag($event, b, r.staff.id)"
              >
                <div v-if="b.kind === 'active'" class="absolute inset-y-0 left-0 bg-white/25" :style="{ width: b.progress * 100 + '%' }" />
                <span class="relative truncate flex-1">{{ b.label }}</span>
                <button
                  v-if="b.kind === 'planned'"
                  class="relative ml-1 text-white/70 hover:text-white"
                  title="Убрать из плана"
                  @mousedown.stop
                  @click.stop="game.unschedule(b.id)"
                >
                  ✕
                </button>
              </div>

              <!-- призрак под курсором -->
              <div
                v-if="ghost && ghost.staffId === r.staff.id"
                class="absolute top-2 bottom-2 rounded-md border-2 border-dashed pointer-events-none z-20 flex items-end px-1"
                :class="ghost.ok ? 'border-white/70 bg-white/10' : 'border-red-500 bg-red-500/15'"
                :style="{ left: ghost.left + 'px', width: ghost.width - 2 + 'px' }"
              >
                <span
                  class="absolute -top-2 left-1 text-[9px] font-semibold whitespace-nowrap px-1 rounded bg-black/80"
                  :class="ghost.ok ? 'text-white' : 'text-red-400'"
                >
                  {{ ghost.label }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* деления по 2 рабочих часа */
.hours-grid {
  background-image: repeating-linear-gradient(to right, transparent 0 15px, rgb(255 255 255 / 0.04) 15px 16px);
}
.bar {
  background: var(--c);
  color: #0b1220;
}
.bar.planned {
  background: color-mix(in srgb, var(--c) 35%, transparent);
  border: 1.5px solid var(--c);
  color: #f1f5f9;
}
</style>
