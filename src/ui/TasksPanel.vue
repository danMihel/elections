<script setup lang="ts">
// Прогресс заданий штаба: что делает каждый сотрудник сейчас и что у него дальше по плану.
import { computed } from 'vue'
import { ACTIONS } from '../sim/data'
import { staffSchedule, staffTask, taskHoursLeft, whereText, workLabel } from '../sim/simulate'
import { useGameStore } from '../store/game'
import { ACTION_COLORS } from './actionStyle'

const game = useGameStore()

const rows = computed(() =>
  game.state.staff.map((s) => {
    const task = staffTask(game.state, s.id)
    const bars = staffSchedule(game.state, s.id)
    const active = bars.find((b) => b.kind === 'active') ?? null
    const planned = bars.filter((b) => b.kind === 'planned')
    const next = planned[0] ?? null
    return {
      id: s.id,
      name: s.name,
      task,
      active: active && {
        title: `${ACTIONS[active.actionId].name} · ${whereText(ACTIONS[active.actionId], active.districtId)}`,
        color: ACTION_COLORS[active.actionId],
        progress: active.progress * 100,
        notStarted: task!.workMinutes === 0,
        hoursLeft: taskHoursLeft(task!),
      },
      next: next && {
        title: `${ACTIONS[next.actionId].name} · ${whereText(ACTIONS[next.actionId], next.districtId)}`,
        when: workLabel(next.startW),
        blocked: next.blocked,
      },
      more: Math.max(0, planned.length - 1),
    }
  }),
)
</script>

<template>
  <section class="panel p-4 shrink-0">
    <div class="flex items-center justify-between mb-3">
      <h2 class="font-semibold text-lg">Задания штаба</h2>
      <button class="px-3 py-1.5 rounded-lg bg-accent hover:brightness-110 text-sm font-semibold" @click="game.openGantt()">
        План штаба
      </button>
    </div>

    <div v-for="r in rows" :key="r.id" class="mb-3 last:mb-0">
      <div class="flex items-center gap-2 text-sm">
        <span class="font-semibold w-24 truncate">{{ r.name.split(' ')[1] }}</span>
        <template v-if="r.active">
          <span class="flex-1 truncate text-xs">{{ r.active.title }}</span>
          <span class="text-xs text-muted tabular-nums">
            {{ r.active.notStarted && !game.isWork ? 'ждёт 8:00' : `ещё ${r.active.hoursLeft} ч` }}
          </span>
          <button
            class="text-red-400 hover:text-red-300 px-1 text-xs"
            :title="r.active.notStarted ? 'Отменить, деньги вернутся' : 'Отменить, вложенное пропадёт'"
            @click="game.cancel(r.task!.id)"
          >
            ✕
          </button>
        </template>
        <span v-else class="flex-1 text-xs text-emerald-400">свободен(на)</span>
      </div>

      <div class="h-1.5 rounded bg-line overflow-hidden mt-1">
        <div
          v-if="r.active"
          class="h-full progress"
          :style="{ width: r.active.progress + '%', background: r.active.color }"
        />
      </div>

      <div v-if="r.next" class="text-[11px] mt-0.5" :class="r.next.blocked ? 'text-red-400' : 'text-muted'">
        далее: {{ r.next.title }}, {{ r.next.when }}
        <template v-if="r.next.blocked"> · {{ r.next.blocked }}</template>
        <template v-if="r.more"> · ещё {{ r.more }} в плане</template>
      </div>
    </div>

    <p class="text-[11px] text-muted mt-3">
      Дать задание сейчас: клик по карточке сотрудника. Расписать на несколько дней вперёд: «План штаба».
    </p>
  </section>
</template>

<style scoped>
.progress {
  transition: width 0.25s linear;
}
</style>
