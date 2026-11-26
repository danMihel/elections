<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Star, UserPlus } from 'lucide-vue-next'
import { MAX_STAFF, SKILL_NAMES } from '../sim/data'
import { hireFee } from '../sim/simulate'
import type { SkillId } from '../sim/types'
import { useGameStore } from '../store/game'
import { SKILL_COLORS } from './actionStyle'
import { formatMoney, initials, staffStars } from './format'
import { staffPhoto } from './staffPhotos'

const game = useGameStore()
const skills = Object.keys(SKILL_NAMES) as SkillId[]
const SKILL_SHORT: Record<SkillId, string> = { oratory: 'Оратор', organization: 'Орг.', media: 'Медиа' }

const full = computed(() => game.state.staff.length >= MAX_STAFF)
const payroll = computed(() => game.state.staff.reduce((sum, s) => sum + s.salary, 0))

const cards = computed(() =>
  game.state.candidates.map((c) => {
    const fee = hireFee(c.salary)
    const block = full.value ? 'Штаб укомплектован' : game.player.budget < fee ? 'Не хватает денег' : null
    return { ...c, stars: staffStars(c.skills), fee, block }
  }),
)

const message = ref<{ text: string; ok: boolean } | null>(null)
function hire(id: string, name: string) {
  const err = game.hire(id)
  message.value = err ? { text: err, ok: false } : { text: `${name} теперь в штабе`, ok: true }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') game.closeHire()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-6" @click.self="game.closeHire()">
    <div class="panel w-full max-w-[980px] max-h-full overflow-y-auto p-5" style="background: var(--color-panel)">
      <div class="flex items-start justify-between mb-4">
        <div>
          <h2 class="text-xl font-bold flex items-center gap-2"><UserPlus :size="20" class="text-accent" />Найм сотрудников</h2>
          <div class="text-xs text-muted mt-0.5">
            Новые кандидаты — каждый понедельник. При найме платятся подъёмные (недельная зарплата), дальше — зарплата
            каждую неделю. Новичок может работать сразу. Игра на паузе, пока открыто окно.
          </div>
        </div>
        <button class="text-muted hover:text-white text-2xl leading-none px-2" title="Закрыть (Esc)" @click="game.closeHire()">✕</button>
      </div>

      <div class="flex gap-4 text-sm mb-3">
        <span>В штабе: <b :class="full ? 'text-amber-400' : ''">{{ game.state.staff.length }} из {{ MAX_STAFF }}</b></span>
        <span>Бюджет: <b>{{ formatMoney(game.player.budget) }}</b></span>
        <span class="text-muted">Зарплаты штаба: {{ formatMoney(payroll) }} / нед.</span>
        <span
          v-if="message"
          class="ml-auto"
          :class="message.ok ? 'text-emerald-400' : 'text-red-400'"
        >{{ message.text }}</span>
      </div>

      <div v-if="cards.length" class="grid grid-cols-4 gap-3">
        <div v-for="c in cards" :key="c.id" class="flex flex-col rounded-lg bg-panel-2 p-3 border border-line/60">
          <img
            v-if="staffPhoto(c)"
            :src="staffPhoto(c)!"
            :alt="c.name"
            class="w-full aspect-square rounded-xl ring-1 ring-white/10 object-cover"
          />
          <div
            v-else
            class="w-full aspect-square rounded-xl ring-1 ring-white/10 flex items-center justify-center text-3xl font-bold bg-gradient-to-br from-[#3a4d75] to-[#141d33]"
          >
            {{ initials(c.name) }}
          </div>
          <div class="font-semibold text-[15px] leading-tight mt-2">{{ c.name }}</div>
          <div class="text-xs text-accent">{{ c.role }}</div>
          <div class="flex items-center gap-0.5 mt-1">
            <Star
              v-for="n in 5"
              :key="n"
              :size="12"
              :class="n <= c.stars ? 'text-amber-400 fill-amber-400' : 'text-line fill-line'"
            />
          </div>
          <div class="mt-2 space-y-1">
            <div v-for="k in skills" :key="k" class="flex items-center gap-1.5 text-[11px]" :title="SKILL_NAMES[k]">
              <span class="w-12 text-muted">{{ SKILL_SHORT[k] }}</span>
              <div class="flex-1 h-1.5 rounded-full bg-line overflow-hidden">
                <div class="h-full rounded-full" :style="{ width: c.skills[k] + '%', background: SKILL_COLORS[k] }" />
              </div>
              <span class="w-5 text-right font-semibold tabular-nums">{{ c.skills[k] }}</span>
            </div>
          </div>
          <div class="text-[11px] text-muted mt-2">Зарплата: <span class="text-slate-200">{{ formatMoney(c.salary) }} / нед.</span></div>
          <button
            class="mt-3 rounded-md py-1.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            :class="c.block ? 'bg-panel text-muted' : 'bg-accent hover:brightness-110 text-white'"
            :disabled="!!c.block"
            :title="c.block ?? ''"
            @click="hire(c.id, c.name)"
          >
            {{ c.block ?? `Нанять · ${formatMoney(c.fee)}` }}
          </button>
        </div>
      </div>
      <div v-else class="text-muted text-sm py-10 text-center">Кандидатов пока нет — новые появятся в понедельник.</div>
    </div>
  </div>
</template>
