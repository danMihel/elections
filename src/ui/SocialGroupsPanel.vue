<script setup lang="ts">
import { computed } from 'vue'
import { ChartPie } from 'lucide-vue-next'
import { DISTRICTS, GROUP_IDS, GROUPS, PARTY_IDS } from '../sim/data'
import { useGameStore } from '../store/game'

const game = useGameStore()

/** Доля группы среди избирателей города (с учётом явки). */
const rows = computed(() => {
  const voters = GROUP_IDS.map((g) => DISTRICTS.reduce((s, d) => s + d.population[g], 0) * GROUPS[g].turnout)
  const total = voters.reduce((a, b) => a + b, 0)
  return GROUP_IDS.map((g, i) => ({
    id: g,
    group: GROUPS[g],
    share: (voters[i] / total) * 100,
    poll: game.latestPoll?.byGroup[g] ?? null,
  }))
})
</script>

<template>
  <section class="panel p-3 min-w-0">
    <h2 class="flex items-center gap-2 font-semibold mb-2">
      <ChartPie :size="18" class="text-accent" />
      Социальные группы
    </h2>
    <div v-for="r in rows" :key="r.id" class="mb-2 last:mb-0">
      <div class="flex items-baseline text-xs mb-0.5">
        <span class="w-2 h-2 rounded-full mr-1.5 self-center" :style="{ background: r.group.color }" />
        <span class="font-semibold">{{ r.group.name }}</span>
        <span class="text-muted ml-1.5">{{ r.share.toFixed(0) }}% избирателей</span>
        <span v-if="r.poll" class="ml-auto font-semibold" :style="{ color: game.player.color }">
          {{ Math.round(r.poll.player) }}%
        </span>
      </div>
      <div class="flex h-2.5 rounded overflow-hidden bg-line">
        <template v-if="r.poll">
          <div
            v-for="p in PARTY_IDS"
            :key="p"
            :style="{ width: r.poll[p] + '%', background: game.state.parties[p].color }"
            :title="`${game.state.parties[p].name}: ${r.poll[p].toFixed(1)}%`"
          />
        </template>
      </div>
    </div>
  </section>
</template>
