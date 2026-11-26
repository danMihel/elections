<script setup lang="ts">
// Бегущая строка событий под шапкой. Клик — раскрыть полную ленту (EventLog), ещё клик / Esc / клик мимо — свернуть.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ChevronDown, ChartColumn, Info, Newspaper, ThumbsUp, TriangleAlert } from 'lucide-vue-next'
import type { LogEntry, LogKind } from '../sim/types'
import { useGameStore } from '../store/game'
import EventLog from './EventLog.vue'
import { formatClock } from './format'

const game = useGameStore()

/** Сколько последних событий бежит в строке. */
const TICKER_COUNT = 8
/** Скорость бегущей строки, px в секунду. */
const SPEED = 60

const KINDS: Record<LogKind, { icon: typeof Info; color: string }> = {
  info: { icon: Info, color: '#94a3b8' },
  good: { icon: ThumbsUp, color: '#34d399' },
  bad: { icon: TriangleAlert, color: '#f87171' },
  poll: { icon: ChartColumn, color: '#60a5fa' },
  press: { icon: Newspaper, color: '#e2e8f0' },
}

/** Цвет значка: у статей — цвет опубликовавшей партии. */
const kindColor = (e: LogEntry) => (e.party ? game.state.parties[e.party].color : KINDS[e.kind].color)

/** Последние события, свежие первыми — их строка прокручивает по кругу, пока нет новых. */
const recent = computed(() => game.state.log.slice(-TICKER_COUNT).reverse())
/** State клонируется на каждом тике, поэтому самое свежее событие узнаём по содержимому, а не по ссылке. */
const latest = computed(() => game.state.log[game.state.log.length - 1])
const isLatest = (e: LogEntry) => !!latest.value && e.time === latest.value.time && e.text === latest.value.text

const open = ref(false)
const toggle = () => (open.value = !open.value)

// ---- непрерывная лента ----
// Каждый элемент стоит на своей координате x («мировые» пиксели), вся полоса сдвигается на -offset.
// Новые события не перезапускают строку, а встают в очередь в хвост; ушедшие влево элементы удаляются.
// Двигаем через rAF и пишем transform прямо в DOM, без реактивности на каждый кадр.
interface Item {
  uid: number
  entry: LogEntry
  x: number
  /** Ширина после отрисовки (null — ещё не измерили). */
  w: number | null
}
// shallowRef: ширину пишем в объект без перерисовки, массив заменяем целиком при добавлении/удалении
const shown = shallowRef<Item[]>([])
const viewport = ref<HTMLElement | null>(null)
const strip = ref<HTMLElement | null>(null)
const hovered = ref(false)
let offset = 0
let uid = 0
/** Новые события, ещё не попавшие в строку. */
let pending: LogEntry[] = []
/** Позиция в круге «последних событий». */
let cycle = 0
let seenLength = game.state.log.length

watch(
  () => game.state.log.length,
  (len) => {
    if (len < seenLength) {
      // новая игра — лента с нуля
      shown.value = []
      pending = []
      offset = 0
    } else {
      pending.push(...game.state.log.slice(seenLength))
    }
    seenLength = len
    cycle = 0
  },
)

function nextEntry(): LogEntry | undefined {
  if (pending.length) return pending.shift()
  if (!recent.value.length) return undefined
  const e = recent.value[cycle % recent.value.length]
  cycle++
  return e
}

let raf = 0
let last = 0
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000) // после свёрнутой вкладки — без скачка
  last = now
  const items = shown.value
  if (!hovered.value && items.length) offset += SPEED * dt
  if (strip.value) strip.value.style.transform = `translateX(${-offset}px)`

  // ширины новых элементов (Vue уже отрисовал их в прошлом кадре)
  for (const it of items) {
    if (it.w !== null) continue
    const el = strip.value?.querySelector<HTMLElement>(`[data-uid="${it.uid}"]`)
    if (el) it.w = el.offsetWidth
  }
  // ушедшие за левый край — убрать (остальные стоят на своих x, ничего не сдвигается)
  if (items.length && items[0].w !== null && items[0].x + items[0].w < offset) shown.value = items.slice(1)

  // хвост подходит к правому краю — добавить следующий элемент
  const tail = shown.value[shown.value.length - 1]
  const width = viewport.value?.clientWidth ?? 0
  if (!tail || tail.w !== null) {
    const end = tail ? tail.x + tail.w! : offset
    if (end < offset + width + 50) {
      const entry = nextEntry()
      if (entry) shown.value = [...shown.value, { uid: uid++, entry, x: end, w: null }]
    }
  }
  raf = requestAnimationFrame(frame)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') open.value = false
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  last = performance.now()
  raf = requestAnimationFrame(frame)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  cancelAnimationFrame(raf)
})
</script>

<template>
  <div class="relative z-30 shrink-0">
    <button
      class="w-full h-8 flex items-center bg-panel/80 border-b border-line hover:bg-panel-2 transition-colors text-left"
      :title="open ? 'Свернуть ленту событий' : 'Показать все события'"
      @click="toggle"
    >
      <div class="flex items-center gap-1.5 px-4 h-full shrink-0 border-r border-line text-xs font-semibold uppercase tracking-wider text-muted">
        <Newspaper :size="15" class="text-accent" />
        События
      </div>

      <!-- бегущая строка: элементы на абсолютных координатах внутри сдвигаемой полосы -->
      <div
        ref="viewport"
        class="relative flex-1 min-w-0 overflow-hidden h-full"
        @mouseenter="hovered = true"
        @mouseleave="hovered = false"
      >
        <div ref="strip" class="absolute inset-y-0 left-0 will-change-transform">
          <span
            v-for="it in shown"
            :key="it.uid"
            :data-uid="it.uid"
            class="absolute inset-y-0 flex items-center gap-1.5 pr-10 text-sm whitespace-nowrap"
            :style="{ left: it.x + 'px' }"
          >
            <component :is="KINDS[it.entry.kind].icon" :size="14" :style="{ color: kindColor(it.entry) }" />
            <span class="text-[11px] text-muted tabular-nums">д.{{ it.entry.day }} {{ formatClock(it.entry.time) }}</span>
            <span :class="[isLatest(it.entry) ? 'text-slate-100' : 'text-slate-300', it.entry.kind === 'press' ? 'italic' : '']">{{ it.entry.text }}</span>
          </span>
        </div>
      </div>

      <div class="px-3 h-full flex items-center border-l border-line text-muted">
        <ChevronDown :size="16" class="transition-transform" :class="{ 'rotate-180': open }" />
      </div>
    </button>

    <!-- полная лента -->
    <template v-if="open">
      <div class="fixed inset-0 z-0" @click="open = false" />
      <EventLog
        class="absolute left-3 right-3 top-full mt-2 h-[min(60vh,520px)] shadow-2xl shadow-black/60 z-10"
        style="background: var(--color-panel)"
      />
    </template>
  </div>
</template>

