<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Star, UserPlus, UsersRound } from 'lucide-vue-next'
import { ACTIONS, MAX_STAFF, SKILL_NAMES } from '../sim/data'
import { fatiguePenalty, staffTask, taskHoursLeft, taskProgress, whereText } from '../sim/simulate'
import type { SkillId } from '../sim/types'
import { useGameStore } from '../store/game'
import { ACTION_COLORS, SKILL_COLORS } from './actionStyle'
import { formatMoney, initials, staffStars } from './format'
import { staffPhoto } from './staffPhotos'
import StaffTaskMenu from './StaffTaskMenu.vue'

const game = useGameStore()
const skills = Object.keys(SKILL_NAMES) as SkillId[]
const SKILL_SHORT: Record<SkillId, string> = { oratory: 'Оратор', organization: 'Орг.', media: 'Медиа' }

/** Чьё меню заданий сейчас открыто. */
const menuFor = ref<string | null>(null)
/**
 * Где показать меню (position: fixed, над карточкой). Меню вынесено в <body> через Teleport,
 * иначе прокручиваемый список карточек его обрежет.
 */
const menuPos = ref<Record<string, string>>({})
function toggleMenu(id: string, i: number, e: MouseEvent) {
  if (menuFor.value === id) return (menuFor.value = null)
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const pos: Record<string, string> = { bottom: `${window.innerHeight - r.top + 8}px` }
  if (i % 4 >= 2) pos.right = `${window.innerWidth - r.right}px`
  else pos.left = `${r.left}px`
  menuPos.value = pos
  menuFor.value = id
}

// Список карточек прокручивается: видна ровно одна строка (высота первой карточки), остальные — ниже.
const scroller = ref<HTMLElement | null>(null)
const rowHeight = ref<number | null>(null)
const observer = new ResizeObserver(() => {
  const first = scroller.value?.firstElementChild as HTMLElement | null
  if (first) rowHeight.value = first.offsetHeight
})

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') menuFor.value = null
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  // следим и за списком, и за первой карточкой: её высота меняется, когда появляется/пропадает задание
  if (scroller.value) observer.observe(scroller.value)
  if (scroller.value?.firstElementChild) observer.observe(scroller.value.firstElementChild)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  observer.disconnect()
})

const cards = computed(() =>
  game.state.staff.map((s) => {
    const stars = staffStars(s.skills)
    const penalty = fatiguePenalty(s.stress)
    const fatigue = {
      percent: Math.round(penalty * 100),
      // зелёный → жёлтый → красный по мере роста штрафа
      color: penalty < 0.1 ? '#34d399' : penalty < 0.3 ? '#fbbf24' : '#f87171',
      title:
        `Стресс: ${Math.round(s.stress * 10) / 10} дн. без отдыха, эффективность −${Math.round(penalty * 100)}%.
` +
        'Каждые сутки без работы снимают 10% стресса.',
    }
    const task = staffTask(game.state, s.id)
    if (!task) return { ...s, stars, fatigue, status: null }
    const action = ACTIONS[task.actionId]
    return {
      ...s,
      stars,
      fatigue,
      status: {
        title: `${action.name} · ${whereText(action, task.districtId)}`,
        color: ACTION_COLORS[task.actionId],
        progress: taskProgress(task) * 100,
        text: game.isWork ? `ещё ${taskHoursLeft(task)} ч` : 'ночь',
      },
    }
  }),
)
</script>

<template>
  <section class="panel p-3 min-w-0">
    <h2 class="flex items-center gap-2 font-semibold mb-2">
      <UsersRound :size="18" class="text-accent" />
      Сотрудники штаба
      <span class="text-xs text-muted font-normal">{{ cards.length }} из {{ MAX_STAFF }}</span>
      <span class="ml-auto text-xs text-muted font-normal">нажмите на карточку, чтобы дать задание</span>
      <button
        class="flex items-center gap-1.5 rounded-md bg-accent/20 hover:bg-accent/35 border border-accent/50 px-2.5 py-1 text-xs font-semibold"
        title="Кандидаты обновляются каждый понедельник"
        @click="game.openHire()"
      >
        <UserPlus :size="14" />Нанять
      </button>
    </h2>
    <Teleport to="body">
      <!-- клик мимо меню закрывает его -->
      <div v-if="menuFor" class="fixed inset-0 z-30" @click="menuFor = null" />
      <StaffTaskMenu
        v-if="menuFor"
        :staff-id="menuFor"
        class="fixed z-40 cursor-default"
        :style="menuPos"
        @close="menuFor = null"
      />
    </Teleport>

    <!-- прокрутка: видна одна строка карточек, чтобы штаб не сжимал карту -->
    <div
      ref="scroller"
      class="grid grid-cols-4 gap-2.5 overflow-y-auto staff-scroll"
      :class="cards.length > 4 ? 'pr-1.5' : ''"
      :style="rowHeight ? { maxHeight: rowHeight + 'px' } : {}"
      @scroll="menuFor = null"
    >
      <div
        v-for="(s, i) in cards"
        :key="s.id"
        class="relative flex flex-col rounded-lg bg-panel-2 p-2.5 cursor-pointer border transition-colors"
        :class="menuFor === s.id ? 'border-accent' : 'border-transparent hover:border-line'"
        @click="toggleMenu(s.id, i, $event)"
      >
        <div class="flex gap-2.5">
          <!-- портрет из src/assets/avatars/<id>.png, если его нет — инициалы -->
          <img
            v-if="staffPhoto(s)"
            :src="staffPhoto(s)!"
            :alt="s.name"
            class="w-[52px] h-[52px] shrink-0 rounded-xl ring-1 ring-white/10 object-cover"
          />
          <div
            v-else
            class="w-[52px] h-[52px] shrink-0 rounded-xl ring-1 ring-white/10 flex items-center justify-center text-lg font-bold bg-gradient-to-br from-[#3a4d75] to-[#141d33]"
          >
            {{ initials(s.name) }}
          </div>
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-[15px] leading-tight" :title="s.name">{{ s.name }}</div>
            <div class="text-xs text-muted truncate">{{ s.role }}</div>
            <div class="flex items-center gap-0.5 mt-1">
              <Star
                v-for="n in 5"
                :key="n"
                :size="12"
                :class="n <= s.stars ? 'text-amber-400 fill-amber-400' : 'text-line fill-line'"
              />
            </div>
            <div class="text-[11px] text-muted mt-0.5" title="Зарплата в неделю">{{ formatMoney(s.salary) }} / нед.</div>
          </div>
        </div>
        <!-- навыки и статус прижаты к низу: имя может занять 1 или 2 строки, а диаграммы должны стоять на одной линии -->
        <div class="mt-auto pt-2 space-y-1">
          <div v-for="k in skills" :key="k" class="flex items-center gap-1.5 text-[11px]" :title="SKILL_NAMES[k]">
            <span class="w-12 text-muted">{{ SKILL_SHORT[k] }}</span>
            <div class="flex-1 h-1.5 rounded-full bg-line overflow-hidden">
              <div class="h-full rounded-full" :style="{ width: s.skills[k] + '%', background: SKILL_COLORS[k] }" />
            </div>
            <span class="w-5 text-right font-semibold tabular-nums">{{ s.skills[k] }}</span>
          </div>
          <div class="flex items-center gap-1.5 text-[11px]" :title="s.fatigue.title">
            <span class="w-12 text-muted">Стресс</span>
            <div class="flex-1 h-1.5 rounded-full bg-line overflow-hidden">
              <div class="h-full rounded-full" :style="{ width: (s.fatigue.percent / 0.8) + '%', background: s.fatigue.color }" />
            </div>
            <span class="w-7 text-right font-semibold tabular-nums" :style="{ color: s.fatigue.color }">
              {{ s.fatigue.percent ? '−' + s.fatigue.percent + '%' : '0' }}
            </span>
          </div>
        </div>

        <div v-if="s.status" class="pt-2">
          <div class="flex justify-between text-xs">
            <span class="truncate" :style="{ color: s.status.color }">{{ s.status.title }}</span>
            <span class="text-muted shrink-0 ml-1 tabular-nums">{{ s.status.text }}</span>
          </div>
          <div class="h-1.5 rounded bg-line overflow-hidden mt-1">
            <div class="h-full progress" :style="{ width: s.status.progress + '%', background: s.status.color }" />
          </div>
        </div>
        <div v-else class="pt-2">
          <div class="text-xs text-emerald-400">Свободен(на)</div>
          <div class="h-1.5 rounded bg-line mt-1" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.staff-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--color-line) transparent;
}
.progress {
  transition: width 0.25s linear;
}
</style>
