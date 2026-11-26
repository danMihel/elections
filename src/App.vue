<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useGameStore } from './store/game'
import TopBar from './ui/TopBar.vue'
import CityMap from './ui/CityMap.vue'
import PollPanel from './ui/PollPanel.vue'
import TasksPanel from './ui/TasksPanel.vue'
import StaffPanel from './ui/StaffPanel.vue'
import EventTicker from './ui/EventTicker.vue'
import GanttChart from './ui/GanttChart.vue'
import HireDialog from './ui/HireDialog.vue'
import PartyCard from './ui/PartyCard.vue'
import SocialGroupsPanel from './ui/SocialGroupsPanel.vue'
import { PARTY_IDS } from './sim/data'

const game = useGameStore()
const result = computed(() => game.state.result)

// Пробел — пауза/продолжить, 1/2/3 — скорость
function onKey(e: KeyboardEvent) {
  if (e.repeat) return
  if (e.code === 'Space') {
    e.preventDefault()
    ;(document.activeElement as HTMLElement | null)?.blur()
    game.togglePause()
  } else if (e.key === '1' || e.key === '2' || e.key === '3') {
    game.setSpeed(Number(e.key) as 1 | 2 | 3)
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="h-screen flex flex-col bg-bg text-slate-100 overflow-hidden">
    <TopBar />
    <EventTicker />
    <main class="flex-1 min-h-0 grid grid-cols-[1fr_420px] grid-rows-[1fr_auto] gap-3 p-3">
      <CityMap />
      <aside class="row-span-2 min-h-0 flex flex-col gap-3 overflow-y-auto">
        <PartyCard />
        <PollPanel />
        <TasksPanel />
      </aside>
      <div class="grid grid-cols-[280px_1fr] gap-3 min-w-0">
        <SocialGroupsPanel />
        <StaffPanel />
      </div>
    </main>

    <GanttChart v-if="game.ganttOpen" />
    <HireDialog v-if="game.hireOpen" />

    <div v-if="result" class="fixed inset-0 bg-black/70 flex items-center justify-center">
      <div class="panel p-8 w-[440px] text-center">
        <div class="text-3xl font-bold mb-2">
          {{ result.winner === 'player' ? 'Победа!' : 'Поражение' }}
        </div>
        <div class="text-muted mb-6">Итоги выборов</div>
        <div v-for="p in PARTY_IDS" :key="p" class="flex justify-between py-1 text-lg">
          <span :style="{ color: game.state.parties[p].color }">{{ game.state.parties[p].name }}</span>
          <span class="font-semibold">{{ result.shares[p].toFixed(1) }}%</span>
        </div>
        <button class="mt-6 px-6 py-2 rounded-lg bg-accent hover:brightness-110 font-semibold" @click="game.restart()">
          Новая кампания
        </button>
      </div>
    </div>
  </div>
</template>
