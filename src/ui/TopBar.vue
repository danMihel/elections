<script setup lang="ts">
import { computed } from 'vue'
import { CalendarDays, ChevronsRight, Coins, FastForward, Landmark, Moon, Pause, Play, RotateCcw, Sun, Users } from 'lucide-vue-next'
import { ELECTION_DAY, TOTAL_WEEKS, WORK_START_HOUR } from '../sim/data'
import { useGameStore, type Speed } from '../store/game'
import { dayDate, dayText, formatClock, formatMoney, weekdayText, weekRangeText } from './format'

const game = useGameStore()

const speeds: { value: Speed; icon: typeof Play; title: string }[] = [
  { value: 0, icon: Pause, title: 'Пауза (Пробел)' },
  { value: 1, icon: Play, title: 'Нормально (1)' },
  { value: 2, icon: FastForward, title: 'Быстро (2)' },
  { value: 3, icon: ChevronsRight, title: 'Очень быстро (3)' },
]

const daysLeft = computed(() => ELECTION_DAY - game.state.day)
</script>

<template>
  <header class="flex items-stretch h-16 shrink-0 bg-panel border-b border-line px-4">
    <div class="flex items-center gap-3 pr-6">
      <div class="w-10 h-10 rounded-lg bg-accent/15 border border-accent/40 flex items-center justify-center">
        <Landmark :size="22" class="text-accent" />
      </div>
      <div>
        <div class="text-xl font-bold tracking-wider leading-tight">ВЫБОРЫ-2026</div>
        <div class="text-[11px] text-muted uppercase tracking-widest">путь к победе</div>
      </div>
    </div>

    <div class="stat">
      <Coins :size="22" class="text-amber-400" />
      <div>
        <div class="label">Бюджет</div>
        <div class="value" :class="game.player.budget < 0 ? 'text-red-400' : ''">{{ formatMoney(game.player.budget) }}</div>
        <div class="text-[11px] text-emerald-400">+{{ formatMoney(game.player.weeklyIncome) }} / нед.</div>
      </div>
    </div>

    <div class="stat">
      <Users :size="22" class="text-sky-400" />
      <div>
        <div class="label">Волонтёры</div>
        <div class="value">{{ game.volunteersFree }} <span class="text-muted text-sm font-normal">/ {{ game.state.volunteers }}</span></div>
        <div class="text-[11px] text-muted">свободно / всего</div>
      </div>
    </div>

    <div class="stat">
      <CalendarDays :size="22" class="text-violet-400" />
      <div>
        <div class="label">Неделя {{ game.week }} из {{ TOTAL_WEEKS }}</div>
        <div class="value text-base">{{ weekRangeText(game.week) }}</div>
        <div class="text-[11px] text-muted">{{ dayText(game.state.day) }} · до выборов {{ daysLeft }} дн.</div>
      </div>
    </div>

    <div class="ml-auto flex items-center gap-3">
      <div
        class="flex items-center gap-2 rounded-lg px-3 h-11 border"
        :class="game.isWork ? 'border-amber-400/40 bg-amber-400/10' : 'border-indigo-400/40 bg-indigo-400/10'"
      >
        <component :is="game.isWork ? Sun : Moon" :size="20" :class="game.isWork ? 'text-amber-300' : 'text-indigo-300'" />
        <div>
          <div class="text-lg font-bold tabular-nums leading-tight">{{ formatClock(game.state.time) }}</div>
          <div class="text-[10px] leading-tight" :class="game.isWork ? 'text-amber-300' : 'text-indigo-300'">
            {{ game.isWork ? 'рабочее время' : `работа с ${WORK_START_HOUR}:00` }}
          </div>
        </div>
        <div class="pl-3 ml-1 border-l" :class="game.isWork ? 'border-amber-400/30' : 'border-indigo-400/30'">
          <div class="text-base font-semibold leading-tight">{{ dayDate(game.state.day) }}</div>
          <div class="text-[10px] leading-tight text-muted">{{ weekdayText(game.state.day) }}</div>
        </div>
      </div>

      <div class="flex rounded-lg bg-panel-2 p-1 gap-1">
        <button
          v-for="s in speeds"
          :key="s.value"
          :title="s.title"
          :disabled="!!game.state.result"
          class="w-10 h-9 rounded-md flex items-center justify-center disabled:opacity-40 transition-colors"
          :class="game.speed === s.value ? 'bg-accent text-white' : 'text-muted hover:bg-line hover:text-slate-100'"
          @click="game.setSpeed(s.value)"
        >
          <component :is="s.icon" :size="18" />
        </button>
      </div>
      <button
        title="Начать заново"
        class="w-10 h-11 rounded-lg bg-panel-2 hover:bg-line text-muted flex items-center justify-center"
        @click="game.restart()"
      >
        <RotateCcw :size="18" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.stat {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0 1.5rem;
  border-left: 1px solid var(--color-line);
}
.label {
  font-size: 11px;
  color: var(--color-muted);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  line-height: 1.1;
}
.value {
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.25;
}
</style>
