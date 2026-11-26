<script setup lang="ts">
import { computed } from 'vue'
import { ChartColumn } from 'lucide-vue-next'
import { DAYS_PER_WEEK, PARTY_IDS } from '../sim/data'
import { useGameStore } from '../store/game'

const game = useGameStore()

const W = 260
const H = 120

/** Вчерашний опрос — для изменения «за день». */
const previous = computed(() => game.state.polls.at(-2) ?? null)

const chart = computed(() => {
  const polls = game.state.polls
  const top = Math.max(...polls.flatMap((p) => PARTY_IDS.map((id) => p.results[id])))
  const max = Math.min(100, Math.max(40, top * 1.15))
  const x = (i: number) => (polls.length < 2 ? W / 2 : 22 + (i * (W - 32)) / (polls.length - 1))
  const y = (v: number) => H - 14 - (v / max) * (H - 22)
  return {
    grid: [0, 20, 40, 60, 80].filter((v) => v <= max).map((v) => ({ v, y: y(v) })),
    lines: PARTY_IDS.map((id) => {
      const pts = polls.map((p, i) => [x(i), y(p.results[id])] as const)
      return {
        id,
        color: game.state.parties[id].color,
        points: pts.map((p) => p.join(',')).join(' '),
        // заливка под линией нашей партии
        area: id === 'player' && pts.length > 1 ? `M${pts[0][0]},${H - 14} L${pts.map((p) => p.join(',')).join(' L')} L${pts.at(-1)![0]},${H - 14} Z` : null,
        last: pts.at(-1)!,
      }
    }),
    // первую неделю подписываем дни, дальше — начала недель
    labels: polls
      .map((p, i) => ({ p, x: x(i) }))
      .filter(({ p }) => polls.length <= 7 || (p.day - 1) % DAYS_PER_WEEK === 0)
      .map(({ p, x }) => ({ x, text: polls.length <= 7 ? `д.${p.day}` : `Н${p.week}` })),
    // вертикальные линии на начало каждой недели
    weeks: polls.length > 7 ? polls.map((p, i) => ({ p, x: x(i) })).filter(({ p }) => p.day > 1 && (p.day - 1) % DAYS_PER_WEEK === 0).map(({ x }) => x) : [],
  }
})
</script>

<template>
  <section v-if="game.latestPoll" class="panel p-3 shrink-0">
    <div class="flex items-center gap-2 mb-1">
      <ChartColumn :size="18" class="text-accent" />
      <h2 class="font-semibold">Последний опрос</h2>
      <span class="ml-auto text-xs text-muted">д.{{ game.latestPoll.day }}, 08:00 · ±{{ game.latestPoll.margin }}%</span>
    </div>

    <div class="flex gap-2 items-center">
      <svg :viewBox="`0 0 ${W} ${H}`" class="flex-1 min-w-0">
        <defs>
          <linearGradient id="poll-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" :stop-color="game.state.parties.player.color" stop-opacity="0.35" />
            <stop offset="100%" :stop-color="game.state.parties.player.color" stop-opacity="0" />
          </linearGradient>
        </defs>
        <g v-for="g in chart.grid" :key="g.v">
          <line x1="22" :x2="W - 6" :y1="g.y" :y2="g.y" stroke="#24345a" stroke-dasharray="2 3" />
          <text x="0" :y="g.y + 3" font-size="9" fill="#8b9bb8">{{ g.v }}%</text>
        </g>
        <line v-for="wx in chart.weeks" :key="wx" :x1="wx" :x2="wx" y1="4" :y2="H - 14" stroke="#24345a" />
        <template v-for="line in chart.lines" :key="line.id">
          <path v-if="line.area" :d="line.area" fill="url(#poll-area)" />
          <polyline :points="line.points" :stroke="line.color" stroke-width="2.2" fill="none" stroke-linejoin="round" />
          <circle :cx="line.last[0]" :cy="line.last[1]" r="3.2" :fill="line.color" stroke="#111a2e" stroke-width="1.5" />
        </template>
        <text v-for="l in chart.labels" :key="l.text" :x="l.x" :y="H - 1" font-size="9" fill="#8b9bb8" text-anchor="middle">
          {{ l.text }}
        </text>
      </svg>

      <div class="w-[130px] shrink-0 space-y-2">
        <div v-for="p in PARTY_IDS" :key="p">
          <div class="flex items-center gap-1.5 text-xs">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" :style="{ background: game.state.parties[p].color }" />
            <span class="truncate text-slate-300">{{ game.state.parties[p].name }}</span>
          </div>
          <div class="pl-4 flex items-baseline gap-1.5">
            <span class="text-lg font-bold leading-tight">{{ game.latestPoll.results[p].toFixed(1) }}%</span>
            <span
              v-if="previous"
              class="text-[11px]"
              title="Изменение со вчерашнего опроса"
              :class="game.latestPoll.results[p] >= previous.results[p] ? 'text-emerald-400' : 'text-red-400'"
            >
              {{ game.latestPoll.results[p] >= previous.results[p] ? '▲' : '▼' }}{{ Math.abs(game.latestPoll.results[p] - previous.results[p]).toFixed(1) }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
