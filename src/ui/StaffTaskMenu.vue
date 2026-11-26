<script setup lang="ts">
// Всплывающее меню заданий для конкретного сотрудника (открывается кликом по его карточке).
import { computed, ref } from 'vue'
import { ACTIONS, DISTRICTS, HEAD_STAFF_ID, SKILL_NAMES } from '../sim/data'
import { fatiguePenalty, fireFee, staffTask, taskHoursLeft, taskProgress, whereText } from '../sim/simulate'
import type { ActionId } from '../sim/types'
import { useGameStore } from '../store/game'
import { formatMoney } from './format'
import { hasCityTarget, MENU_ACTIONS, resolveAction } from './actionStyle'

const props = defineProps<{ staffId: string }>()
const emit = defineEmits<{ close: [] }>()

const game = useGameStore()

const staff = computed(() => game.state.staff.find((s) => s.id === props.staffId)!)
const task = computed(() => staffTask(game.state, props.staffId))
const fatigue = computed(() => Math.round(fatiguePenalty(staff.value.stress) * 100))
/** Выбранная строка меню (для СМИ — без учёта цели). */
const baseId = ref<ActionId | null>(null)
/** Цель; null у СМИ — весь город. */
const districtId = ref<string | null>(game.selectedDistrictId)
const error = ref<string | null>(null)

/** Действие модели с учётом цели (СМИ на район → adsLocal). */
const action = computed(() => (baseId.value ? ACTIONS[resolveAction(baseId.value, districtId.value)] : null))

function pickAction(id: ActionId) {
  baseId.value = id
  error.value = null
  // СМИ по умолчанию — на весь город; остальным нужен район
  districtId.value = hasCityTarget(id) ? null : (districtId.value ?? game.selectedDistrictId)
}

/** Цена и время строки меню; у СМИ — «от … до …». */
function rowInfo(id: ActionId) {
  const a = ACTIONS[id]
  if (!hasCityTarget(id)) {
    return `${formatMoney(a.cost)} · ${a.hours} раб. ч${a.volunteers ? ` · ${a.volunteers} вол.` : ''}`
  }
  const local = ACTIONS[resolveAction(id, 'any')]
  return `город: ${formatMoney(a.cost)} · ${a.hours} ч · район: ${formatMoney(local.cost)} · ${local.hours} ч`
}

/** Цвет навыка: насколько сотрудник подходит для задания. */
const skillColor = (v: number) => (v >= 75 ? 'text-emerald-400' : v >= 55 ? 'text-amber-300' : 'text-red-400')

function start() {
  if (!action.value) return
  const err = game.plan({
    actionId: action.value.id,
    districtId: action.value.scope === 'city' ? null : districtId.value,
    staffId: props.staffId,
  })
  if (err) {
    error.value = err
    return
  }
  if (districtId.value) game.selectDistrict(districtId.value)
  emit('close')
}

function cancelCurrent() {
  if (task.value) game.cancel(task.value.id)
}

// ---------- увольнение (с подтверждением) ----------
const canFire = computed(() => staff.value.id !== HEAD_STAFF_ID)
const confirmFire = ref(false)
/** Сколько заданий из плана пропадёт вместе с сотрудником. */
const plannedCount = computed(() => game.state.schedule.filter((t) => t.staffId === props.staffId).length)
function fire() {
  const err = game.fire(props.staffId)
  if (err) {
    error.value = err
    confirmFire.value = false
    return
  }
  emit('close')
}
</script>

<template>
  <!-- меню вынесено в <body> (Teleport в StaffPanel): фон и цвет текста задаём явно, светлее панелей -->
  <div class="rounded-xl border border-line bg-panel-2 text-slate-100 p-3 shadow-2xl shadow-black/60 w-[340px]" @click.stop>
    <div class="flex items-center justify-between mb-2">
      <div>
        <div class="font-semibold">{{ staff.name }}</div>
        <div class="text-xs text-muted">{{ staff.role }}</div>
      </div>
      <button class="text-muted hover:text-white px-1 text-lg leading-none" title="Закрыть (Esc)" @click="emit('close')">✕</button>
    </div>
    <div v-if="fatigue >= 5" class="text-xs mb-2" :class="fatigue >= 30 ? 'text-red-400' : 'text-amber-300'">
      Устал(а): эффективность −{{ fatigue }}%. Каждый день отдыха снимает 10% усталости.
    </div>

    <!-- Занят: показываем текущее задание -->
    <div v-if="task">
      <div class="text-sm">
        <b>{{ ACTIONS[task.actionId].name }}</b> · {{ whereText(ACTIONS[task.actionId], task.districtId) }}
      </div>
      <div class="h-1.5 rounded bg-line overflow-hidden my-1.5">
        <div class="h-full bg-amber-400" :style="{ width: taskProgress(task) * 100 + '%' }" />
      </div>
      <div class="flex justify-between items-center text-xs">
        <span class="text-muted">
          {{ task.workMinutes === 0 && !game.isWork ? 'начнётся в 8:00' : `осталось ${taskHoursLeft(task)} раб. ч` }}
        </span>
        <button class="text-red-400 hover:text-red-300" @click="cancelCurrent">
          Отменить{{ task.workMinutes === 0 ? ' (деньги вернутся)' : '' }}
        </button>
      </div>
    </div>

    <!-- Свободен: список заданий -->
    <template v-else>
      <div class="text-xs text-muted mb-1">Выберите задание:</div>
      <div class="space-y-1 mb-2">
        <button
          v-for="a in MENU_ACTIONS.map((id) => ACTIONS[id])"
          :key="a.id"
          class="w-full rounded-lg px-2.5 py-1.5 text-left border flex items-center gap-2"
          :class="baseId === a.id ? 'bg-accent/25 border-accent' : 'bg-line/60 border-transparent hover:border-accent/50'"
          @click="pickAction(a.id)"
        >
          <div class="flex-1 min-w-0">
            <div class="text-sm font-semibold">{{ a.name }}</div>
            <div class="text-[11px] text-muted">{{ rowInfo(a.id) }}</div>
          </div>
          <div class="text-right shrink-0">
            <div class="text-sm font-bold" :class="skillColor(staff.skills[a.skill])">{{ staff.skills[a.skill] }}</div>
            <div class="text-[10px] text-muted">{{ SKILL_NAMES[a.skill] }}</div>
          </div>
        </button>
      </div>

      <template v-if="baseId">
        <div class="text-xs text-muted mb-1">{{ hasCityTarget(baseId) ? 'Охват:' : 'Район:' }}</div>
        <div class="flex flex-wrap gap-1 mb-2">
          <button
            v-if="hasCityTarget(baseId)"
            class="rounded-md px-2 py-1 text-xs border font-semibold"
            :class="districtId === null ? 'bg-accent/25 border-accent' : 'bg-line/60 border-transparent hover:border-accent/50'"
            @click="(districtId = null), (error = null)"
          >
            Весь город
          </button>
          <button
            v-for="d in DISTRICTS"
            :key="d.id"
            class="rounded-md px-2 py-1 text-xs border"
            :class="districtId === d.id ? 'bg-accent/25 border-accent' : 'bg-line/60 border-transparent hover:border-accent/50'"
            @click="(districtId = d.id), (error = null)"
          >
            <span class="inline-block w-2 h-2 rounded-full mr-1" :style="{ background: d.color }" />{{ d.name }}
          </button>
        </div>
      </template>

      <div class="flex items-center gap-3">
        <button
          class="px-4 py-1.5 rounded-lg bg-accent hover:brightness-110 font-semibold text-sm disabled:opacity-40"
          :disabled="!action || (action.scope === 'district' && !districtId)"
          @click="start"
        >
          Начать
        </button>
        <span v-if="error" class="text-xs text-red-400">{{ error }}</span>
        <span v-else-if="action && baseId && hasCityTarget(baseId)" class="text-xs text-muted">
          {{ formatMoney(action.cost) }} · {{ action.hours }} раб. ч
        </span>
        <span v-else-if="action?.scope === 'district' && !districtId" class="text-xs text-amber-400">Выберите район</span>
      </div>
    </template>

    <!-- увольнение: глава штаба не увольняется -->
    <div v-if="canFire" class="mt-3 pt-2 border-t border-line text-xs">
      <div v-if="confirmFire" class="rounded-md border border-red-500/50 bg-red-500/10 p-2">
        <div class="font-semibold text-slate-100">Уволить {{ staff.name }}?</div>
        <div class="text-muted mt-0.5">
          Выходное пособие: <span class="text-red-400 font-semibold">{{ formatMoney(fireFee(staff.salary)) }}</span>.
          <template v-if="plannedCount">Из плана уберётся заданий: {{ plannedCount }}.</template>
        </div>
        <div class="flex gap-2 mt-2">
          <button class="flex-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold py-1" @click="fire">Уволить</button>
          <button class="flex-1 rounded-md bg-line hover:brightness-125 text-slate-200 py-1" @click="confirmFire = false">Отмена</button>
        </div>
      </div>
      <div v-else class="flex items-center justify-between gap-2">
        <span v-if="task && error" class="text-red-400">{{ error }}</span>
        <span v-else class="text-muted">Зарплата {{ formatMoney(staff.salary) }} / нед.</span>
        <button
          class="text-red-400 hover:text-red-300 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          :disabled="!!task"
          :title="task ? 'Сначала дождитесь конца задания или отмените его' : ''"
          @click="(confirmFire = true), (error = null)"
        >
          Уволить…
        </button>
      </div>
    </div>
  </div>
</template>
