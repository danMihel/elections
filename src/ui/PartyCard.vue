<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Star } from 'lucide-vue-next'
import { DAYS_PER_WEEK, GROUP_IDS, GROUPS } from '../sim/data'
import { fit } from '../sim/rng'
import { positionPenalty, positionText, snapPosition } from '../sim/simulate'
import { useGameStore } from '../store/game'
import { formatMoney } from './format'

const game = useGameStore()

const rating = computed(() => game.latestPoll?.results.player ?? 0)
/** Изменение за неделю (опросы ежедневные), в первую неделю — с начала кампании. */
const delta = computed(() => {
  const polls = game.state.polls
  const last = polls.at(-1)
  if (!last || polls.length < 2) return null
  const base = polls.find((p) => p.day === last.day - DAYS_PER_WEEK) ?? polls[0]
  return { value: rating.value - base.results.player, text: base.day === last.day - DAYS_PER_WEEK ? 'за неделю' : 'с начала' }
})
/** Место в последнем опросе. */
const place = computed(() => {
  const r = game.latestPoll?.results
  if (!r) return null
  return 1 + Object.values(r).filter((v) => v > r.player).length
})
/** Позиция на оси -1..+1 → проценты ширины ползунка. */
const pos = (economy: number) => `${((economy + 1) / 2) * 100}%`
const rivals = computed(() => Object.values(game.state.parties).filter((p) => p.id !== 'player'))

// ---------- перетаскивание своей позиции ----------

const track = ref<HTMLElement | null>(null)
/** Позиция под пальцем, пока тянем (null — не тянем). */
const dragging = ref<number | null>(null)
/** Выбранная, но ещё не подтверждённая позиция: курс меняется (и штраф начисляется) только по кнопке. */
const draft = ref<number | null>(null)
const message = ref<{ text: string; ok: boolean } | null>(null)
let messageTimer: ReturnType<typeof setTimeout> | undefined

const economyAt = (clientX: number) => {
  const r = track.value!.getBoundingClientRect()
  return snapPosition(((clientX - r.left) / r.width) * 2 - 1)
}

function onDown(e: PointerEvent) {
  if (game.state.result || e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  dragging.value = draft.value ?? game.player.economy
}
function onMove(e: PointerEvent) {
  if (dragging.value !== null) dragging.value = economyAt(e.clientX)
}
/** Отпустили — запоминаем черновик и ждём подтверждения (вернули на место — черновика нет). */
function onUp() {
  const target = dragging.value
  dragging.value = null
  if (target === null) return
  draft.value = Math.abs(target - game.player.economy) < 0.01 ? null : target
}
function confirmShift() {
  const target = draft.value
  draft.value = null
  if (target === null) return
  const err = game.setPosition(target)
  message.value = err ? { text: err, ok: false } : { text: `Новый курс: ${positionText(target)}`, ok: true }
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => (message.value = null), 3500)
}
const cancelShift = () => (draft.value = null)
/** Esc: во время перетаскивания — бросить его, иначе — отменить черновик. */
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (dragging.value !== null) dragging.value = null
  else draft.value = null
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

/** Куда смотрит предпросмотр: тянем → под пальцем, иначе → черновик. */
const target = computed(() => dragging.value ?? draft.value)
const shown = computed(() => target.value ?? game.player.economy)
const changed = computed(() => target.value !== null && Math.abs(target.value - game.player.economy) > 0.01)

/**
 * Восприятие агитации: насколько каждая группа принимает нашу агитацию (совпадение взглядов).
 * Видно всегда; при перетаскивании — «было → станет» и цена поворота.
 */
const perception = computed(() => {
  const target = changed.value ? shown.value : null
  return {
    penalty: target === null ? 0 : Math.round(positionPenalty(game.state, target) * 100),
    strained: game.state.positionStrain > 0.05,
    groups: GROUP_IDS.map((g) => {
      const now = Math.round(fit(game.player.economy, GROUPS[g].economy) * 100)
      const after = target === null ? now : Math.round(fit(target, GROUPS[g].economy) * 100)
      return { id: g, name: GROUPS[g].name, color: GROUPS[g].color, now, after }
    }),
  }
})
</script>

<template>
  <section class="panel p-3 shrink-0">
    <div class="flex items-center gap-3">
      <div
        class="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border"
        :style="{ background: game.player.color + '26', borderColor: game.player.color + '80' }"
      >
        <Star :size="26" :style="{ color: game.player.color, fill: game.player.color }" />
      </div>
      <div class="min-w-0">
        <div class="text-[11px] text-muted uppercase tracking-wider">Наша партия</div>
        <div class="text-lg font-bold leading-tight">«{{ game.player.name }}»</div>
      </div>
      <div class="ml-auto text-right">
        <div class="text-[11px] text-muted uppercase tracking-wider">Рейтинг</div>
        <div class="text-2xl font-bold leading-tight" :style="{ color: game.player.color }">{{ rating.toFixed(1) }}%</div>
        <div v-if="delta" class="text-[11px]" :class="delta.value >= 0 ? 'text-emerald-400' : 'text-red-400'">
          {{ delta.value >= 0 ? '+' : '' }}{{ delta.value.toFixed(1) }} {{ delta.text }}
        </div>
        <div v-else-if="place" class="text-[11px] text-muted">{{ place }}-е место</div>
      </div>
    </div>

    <div class="mt-3">
      <div class="flex justify-between text-[11px] text-muted mb-1.5">
        <span>Левые</span>
        <span :class="changed ? 'text-slate-100' : ''">
          Экономическая позиция: {{ shown > 0 ? '+' : '' }}{{ shown.toFixed(2) }}
        </span>
        <span>Правые</span>
      </div>
      <div ref="track" class="relative h-2 rounded-full bg-gradient-to-r from-red-500/60 via-slate-500/50 to-amber-500/60">
        <!-- соперники -->
        <div
          v-for="p in rivals"
          :key="p.id"
          class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-[#111a2e] opacity-80"
          :style="{ left: pos(p.economy), background: p.color }"
          :title="`${p.name}: ${positionText(p.economy)}`"
        />
        <!-- где мы сейчас (тень при перетаскивании) -->
        <div
          v-if="changed"
          class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-dashed opacity-60"
          :style="{ left: pos(game.player.economy), borderColor: game.player.color }"
        />
        <!-- наша позиция: тянуть мышью -->
        <div
          class="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-white z-10 touch-none"
          :class="game.state.result ? '' : dragging !== null ? 'cursor-grabbing scale-110' : 'cursor-grab hover:scale-110'"
          :style="{ left: pos(shown), background: game.player.color, boxShadow: `0 0 10px ${game.player.color}` }"
          :title="`${game.player.name}: ${positionText(game.player.economy)}. Перетащите, чтобы сменить курс`"
          tabindex="0"
          @pointerdown="onDown"
          @pointermove="onMove"
          @pointerup="onUp"
          @lostpointercapture="dragging = null"
        />
      </div>
      <!-- где находятся группы избирателей -->
      <div class="relative h-4 mt-2">
        <div
          v-for="g in GROUP_IDS"
          :key="g"
          class="absolute -translate-x-1/2 flex flex-col items-center"
          :style="{ left: pos(GROUPS[g].economy) }"
          :title="`${GROUPS[g].name}: ${positionText(GROUPS[g].economy)}`"
        >
          <span class="w-px h-1.5" :style="{ background: GROUPS[g].color }" />
          <span class="w-1.5 h-1.5 rounded-full" :style="{ background: GROUPS[g].color }" />
        </div>
      </div>

      <!-- восприятие агитации: всегда на виду; при перетаскивании — предпросмотр поворота -->
      <div
        class="rounded-md bg-panel-2 border px-2.5 py-2 mt-1 text-xs transition-colors"
        :class="changed ? 'border-accent/60' : 'border-line'"
      >
        <div class="flex justify-between mb-1">
          <span class="text-muted" title="Насколько группа принимает нашу агитацию: множитель прироста симпатии">
            Восприятие агитации
          </span>
          <span v-if="changed" class="text-red-400 font-semibold">−{{ perception.penalty }}% симпатии везде</span>
        </div>
        <div class="grid grid-cols-2 gap-x-3 gap-y-0.5">
          <div v-for="g in perception.groups" :key="g.id" class="flex items-center gap-1.5">
            <span class="w-1.5 h-1.5 rounded-full" :style="{ background: g.color }" />
            <span class="truncate">{{ g.name }}</span>
            <span v-if="changed" class="ml-auto tabular-nums text-muted">{{ g.now }}→</span>
            <span
              class="tabular-nums font-semibold"
              :class="[
                changed ? '' : 'ml-auto',
                g.after > g.now ? 'text-emerald-400' : g.after < g.now ? 'text-red-400' : '',
              ]"
            >{{ g.after }}%</span>
          </div>
        </div>
        <div v-if="perception.strained" class="text-amber-400 mt-1">Недавно уже меняли курс — новый поворот обойдётся дороже</div>
        <!-- подтверждение: пока не нажали, курс не меняется и штраф не начисляется.
             Во время перетаскивания плашка остаётся на месте и обновляется, кнопки неактивны. -->
        <div v-if="changed || (dragging !== null && draft !== null)" class="mt-2 rounded-md border border-accent/60 bg-accent/10 p-2">
          <div v-if="changed" class="font-semibold text-slate-100">Сменить курс на «{{ positionText(shown) }}»?</div>
          <div v-else class="font-semibold text-slate-100">Курс не меняется</div>
          <div class="text-muted mt-0.5">
            Потеря симпатии во всех группах: <span class="text-red-400 font-semibold">−{{ perception.penalty }}%</span>.
          </div>
          <div class="flex gap-2 mt-2">
            <button
              class="flex-1 rounded-md bg-accent hover:brightness-110 text-white font-semibold py-1 disabled:opacity-50 disabled:hover:brightness-100"
              :disabled="dragging !== null || !changed"
              @click="confirmShift"
            >Сменить курс</button>
            <button class="flex-1 rounded-md bg-panel hover:bg-line text-slate-200 py-1" title="Esc" @click="cancelShift">Отмена</button>
          </div>
        </div>
        <div v-else-if="message" class="mt-1" :class="message.ok ? 'text-emerald-400' : 'text-red-400'">{{ message.text }}</div>
        <div v-else class="text-muted mt-1">Перетащите синюю точку, чтобы сменить курс</div>
      </div>
    </div>

    <div class="grid grid-cols-3 gap-2 mt-2 text-center">
      <div class="rounded-md bg-panel-2 py-1.5">
        <div class="text-[10px] text-muted uppercase">Бюджет</div>
        <div class="text-sm font-semibold">{{ formatMoney(game.player.budget) }}</div>
      </div>
      <div class="rounded-md bg-panel-2 py-1.5">
        <div class="text-[10px] text-muted uppercase">Волонтёры</div>
        <div class="text-sm font-semibold">{{ game.state.volunteers }}</div>
      </div>
      <div class="rounded-md bg-panel-2 py-1.5">
        <div class="text-[10px] text-muted uppercase">Место</div>
        <div class="text-sm font-semibold">{{ place ?? '—' }} из 3</div>
      </div>
    </div>
  </section>
</template>
