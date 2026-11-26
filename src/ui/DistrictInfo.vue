<script setup lang="ts">
// Карточка района (по клику на карте): кто там живёт, кто ходит голосовать, как воспринимают нашу агитацию.
import { computed } from 'vue'
import { MapPin, X } from 'lucide-vue-next'
import { ACTIONS, DISTRICTS, GROUP_IDS, GROUPS, PARTY_IDS } from '../sim/data'
import { staffSchedule, taskHoursLeft, taskProgress, workLabel } from '../sim/simulate'
import { ACTION_ICONS, cityWideTasks, districtTasks } from './activities'
import { fit } from '../sim/rng'
import type { DistrictKind } from '../sim/types'
import { useGameStore } from '../store/game'

const props = defineProps<{ districtId: string }>()
const game = useGameStore()

const KIND_NAMES: Record<DistrictKind, string> = {
  downtown: 'Деловой центр',
  elite: 'Престижный район',
  residential: 'Спальный район',
  workers: 'Рабочий район',
  industrial: 'Промзона',
  campus: 'Студенческий городок',
}

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU')

const info = computed(() => {
  const d = DISTRICTS.find((x) => x.id === props.districtId)!
  const total = GROUP_IDS.reduce((s, g) => s + d.population[g], 0)
  const voters = GROUP_IDS.reduce((s, g) => s + d.population[g] * GROUPS[g].turnout, 0)
  const cityVoters = DISTRICTS.reduce((s, x) => s + GROUP_IDS.reduce((a, g) => a + x.population[g] * GROUPS[g].turnout, 0), 0)
  return {
    d,
    total,
    voters,
    turnout: Math.round((voters / total) * 100),
    weight: (voters / cityVoters) * 100,
    groups: GROUP_IDS.map((g) => ({
      id: g,
      group: GROUPS[g],
      pop: d.population[g],
      share: (d.population[g] / total) * 100,
      perception: Math.round(fit(game.player.economy, GROUPS[g].economy) * 100),
    })),
    poll: game.latestPoll?.byDistrict[d.id] ?? null,
    saturation: Math.round(game.state.saturation.player[d.id] * 100),
  }
})

/**
 * Что происходит в районе: идущие мероприятия (наши и соперников, включая СМИ на весь город)
 * и наши задания из плана штаба, которые сюда назначены.
 */
const events = computed(() => {
  const s = game.state
  const staffName = (id: string | null) => s.staff.find((x) => x.id === id)?.name.split(' ')[1] ?? ''
  const running = [...districtTasks(s, props.districtId), ...cityWideTasks(s)].map((t) => {
    const a = ACTIONS[t.actionId]
    return {
      key: `t${t.id}`,
      actionId: t.actionId,
      color: s.parties[t.partyId].color,
      who: t.partyId === 'player' ? staffName(t.staffId) : s.parties[t.partyId].name,
      what: a.scope === 'city' ? 'СМИ на весь город' : a.name,
      progress: taskProgress(t) as number | null,
      hoursLeft: taskHoursLeft(t),
      when: '',
    }
  })
  const planned = s.schedule
    .filter((p) => p.districtId === props.districtId || ACTIONS[p.actionId].scope === 'city')
    .map((p) => {
      const a = ACTIONS[p.actionId]
      const bar = staffSchedule(s, p.staffId).find((b) => b.kind === 'planned' && b.id === p.id)
      return {
        key: `p${p.id}`,
        actionId: p.actionId,
        color: s.parties.player.color,
        who: staffName(p.staffId),
        what: a.scope === 'city' ? 'СМИ на весь город' : a.name,
        progress: null,
        hoursLeft: 0,
        when: workLabel(bar?.startW ?? p.startWork),
      }
    })
  return [...running, ...planned]
})
</script>

<template>
  <div class="panel w-[300px] p-3 shadow-2xl shadow-black/60 text-sm" @click.stop>
    <div class="flex items-start gap-2">
      <MapPin :size="18" class="mt-0.5 shrink-0" :style="{ color: info.d.color }" />
      <div class="min-w-0">
        <div class="font-bold text-base leading-tight">{{ info.d.name }}</div>
        <div class="text-xs text-muted">{{ KIND_NAMES[info.d.kind] }}</div>
      </div>
      <button class="ml-auto text-muted hover:text-white" title="Закрыть" @click="game.selectDistrict(null)">
        <X :size="18" />
      </button>
    </div>

    <div class="grid grid-cols-3 gap-1.5 mt-2.5 text-center">
      <div class="rounded-md bg-panel-2 py-1">
        <div class="text-[10px] text-muted uppercase">Жителей</div>
        <div class="font-semibold">{{ fmt(info.total) }}</div>
      </div>
      <div class="rounded-md bg-panel-2 py-1" title="Сколько человек придёт голосовать">
        <div class="text-[10px] text-muted uppercase">Явка</div>
        <div class="font-semibold">{{ info.turnout }}%</div>
      </div>
      <div class="rounded-md bg-panel-2 py-1" title="Доля голосов всего города, которую даёт район">
        <div class="text-[10px] text-muted uppercase">Вес в городе</div>
        <div class="font-semibold">{{ info.weight.toFixed(1) }}%</div>
      </div>
    </div>

    <!-- состав: полоса долей групп -->
    <div class="flex h-2.5 rounded overflow-hidden mt-3">
      <div
        v-for="g in info.groups"
        :key="g.id"
        :style="{ width: g.share + '%', background: g.group.color }"
        :title="`${g.group.name}: ${g.share.toFixed(0)}%`"
      />
    </div>

    <table class="w-full mt-2 text-xs">
      <thead>
        <tr class="text-[10px] text-muted uppercase">
          <th class="text-left font-normal pb-1">Группа</th>
          <th class="text-right font-normal pb-1">Жителей</th>
          <th class="text-right font-normal pb-1" title="Доля группы, которая приходит голосовать">Явка</th>
          <th class="text-right font-normal pb-1" title="Насколько группа принимает нашу агитацию (зависит от позиции партии)">
            Агитация
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="g in info.groups" :key="g.id">
          <td class="py-0.5">
            <span class="inline-block w-2 h-2 rounded-full mr-1.5" :style="{ background: g.group.color }" />{{ g.group.name }}
          </td>
          <td class="text-right tabular-nums">
            {{ fmt(g.pop) }} <span class="text-muted">· {{ g.share.toFixed(0) }}%</span>
          </td>
          <td class="text-right tabular-nums">{{ Math.round(g.group.turnout * 100) }}%</td>
          <td
            class="text-right tabular-nums font-semibold"
            :class="g.perception >= 90 ? 'text-emerald-400' : g.perception >= 75 ? 'text-amber-300' : 'text-red-400'"
          >
            {{ g.perception }}%
          </td>
        </tr>
      </tbody>
    </table>

    <!-- районный опрос -->
    <div v-if="info.poll" class="mt-3">
      <div class="text-[10px] text-muted uppercase mb-1">Опрос в районе (д.{{ game.latestPoll!.day }}, ±{{ (game.latestPoll!.margin * 1.6).toFixed(0) }}%)</div>
      <div class="flex h-2.5 rounded overflow-hidden">
        <div
          v-for="p in PARTY_IDS"
          :key="p"
          :style="{ width: info.poll[p] + '%', background: game.state.parties[p].color }"
          :title="`${game.state.parties[p].name}: ${info.poll[p].toFixed(1)}%`"
        />
      </div>
      <div class="grid grid-cols-3 gap-2 text-xs mt-1">
        <div v-for="p in PARTY_IDS" :key="p" class="leading-tight">
          <div class="truncate text-[11px]" :style="{ color: game.state.parties[p].color }">{{ game.state.parties[p].name }}</div>
          <div class="font-semibold">{{ Math.round(info.poll[p]) }}%</div>
        </div>
      </div>
    </div>

    <div class="mt-3 text-xs flex items-center gap-2" title="Растёт от наших акций в районе, спадает со временем. Чем выше — тем слабее следующие акции здесь">
      <span class="text-muted">Усталость от нашей агитации</span>
      <div class="flex-1 h-1.5 rounded bg-line overflow-hidden">
        <div class="h-full bg-amber-400" :style="{ width: info.saturation + '%' }" />
      </div>
      <span class="tabular-nums font-semibold" :class="info.saturation >= 30 ? 'text-amber-400' : ''">{{ info.saturation }}%</span>
    </div>

    <!-- мероприятия в районе -->
    <div class="mt-3">
      <div class="text-[10px] text-muted uppercase mb-1">Мероприятия</div>
      <div v-if="!events.length" class="text-xs text-muted">Сейчас ничего не проходит</div>
      <div v-for="e in events" :key="e.key" class="flex items-center gap-1.5 text-xs py-0.5">
        <component :is="ACTION_ICONS[e.actionId]" :size="13" class="shrink-0" :style="{ color: e.color }" />
        <span class="truncate">
          <span :style="{ color: e.color }">{{ e.who }}</span>
          <span class="text-slate-300"> · {{ e.what }}</span>
        </span>
        <template v-if="e.progress !== null">
          <div class="ml-auto w-12 h-1 rounded bg-line overflow-hidden shrink-0">
            <div class="h-full" :style="{ width: e.progress * 100 + '%', background: e.color }" />
          </div>
          <span class="w-9 text-right text-muted tabular-nums shrink-0">{{ e.hoursLeft }} ч</span>
        </template>
        <span v-else class="ml-auto text-muted shrink-0 tabular-nums">план {{ e.when }}</span>
      </div>
    </div>
  </div>
</template>
