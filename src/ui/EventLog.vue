<script setup lang="ts">
import { computed } from 'vue'
import { ChartColumn, Info, Newspaper, ThumbsUp, TriangleAlert } from 'lucide-vue-next'
import type { LogEntry, LogKind } from '../sim/types'
import { useGameStore } from '../store/game'
import { formatClock } from './format'

const game = useGameStore()
const entries = computed(() => game.state.log.slice(-40).reverse())

const KINDS: Record<LogKind, { icon: typeof Info; color: string }> = {
  info: { icon: Info, color: '#94a3b8' },
  good: { icon: ThumbsUp, color: '#34d399' },
  bad: { icon: TriangleAlert, color: '#f87171' },
  poll: { icon: ChartColumn, color: '#60a5fa' },
  press: { icon: Newspaper, color: '#e2e8f0' },
}

/** Цвет значка: у статей — цвет опубликовавшей партии. */
const kindColor = (e: LogEntry) => (e.party ? game.state.parties[e.party].color : KINDS[e.kind].color)
</script>

<template>
  <section class="panel p-3 flex flex-col">
    <h2 class="flex items-center gap-2 font-semibold mb-2">
      <Newspaper :size="18" class="text-accent" />
      События
    </h2>
    <div class="flex-1 min-h-0 overflow-y-auto pr-1 space-y-1.5">
      <div v-for="(e, i) in entries" :key="game.state.log.length - i" class="flex gap-2 text-sm">
        <div
          class="w-6 h-6 rounded-md shrink-0 flex items-center justify-center mt-0.5"
          :style="{ background: kindColor(e) + '22', color: kindColor(e) }"
        >
          <component :is="KINDS[e.kind].icon" :size="14" />
        </div>
        <div class="min-w-0 leading-snug">
          <div class="text-[11px] text-muted tabular-nums">д.{{ e.day }} · {{ formatClock(e.time) }}</div>
          {{ e.text }}
        </div>
      </div>
    </div>
  </section>
</template>
