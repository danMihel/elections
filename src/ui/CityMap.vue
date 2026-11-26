<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { LocateFixed, Minus, Plus } from 'lucide-vue-next'
import { ACTIONS, DISTRICTS, GROUP_IDS, GROUPS, PARTY_IDS } from '../sim/data'
import { taskProgress } from '../sim/simulate'
import { ACTION_ICONS, cityWideTasks, districtTasks } from './activities'
import type { District, Shares } from '../sim/types'
import { useGameStore } from '../store/game'
import { CITY_RECT, renderCity } from './cityRender'
import DistrictInfo from './DistrictInfo.vue'

const game = useGameStore()

const points = (d: District) => d.polygon.map((p) => p.join(',')).join(' ')
const sharesOf = (id: string): Shares | null => game.latestPoll?.byDistrict[id] ?? null

/** Ожидаемая явка района: средняя явка групп, взвешенная по населению. */
function turnout(d: District) {
  let pop = 0
  let voters = 0
  for (const g of GROUP_IDS) {
    pop += d.population[g]
    voters += d.population[g] * GROUPS[g].turnout
  }
  return Math.round((voters / pop) * 100)
}

/** Круговая диаграмма через CSS conic-gradient. */
function pie(shares: Shares) {
  let acc = 0
  const stops = PARTY_IDS.map((p) => {
    const from = acc
    acc += shares[p]
    return `${game.state.parties[p].color} ${from}% ${acc}%`
  })
  return `conic-gradient(${stops.join(', ')})`
}

/** Сколько значков мероприятий помещается на плашке района. */
const MAX_BADGES = 6
const activities = computed(() => Object.fromEntries(DISTRICTS.map((d) => [d.id, districtTasks(game.state, d.id)])))
const cityWide = computed(() => cityWideTasks(game.state))

// Город рисуется на canvas один раз; до этого — просто тёмный фон.
const cityImage = ref<string | null>(null)
onMounted(() => requestAnimationFrame(() => (cityImage.value = renderCity())))

// ---------- перемещение и зум ----------
// Видимая область — viewBox: центр (cx, cy) и масштаб zoom (1 — весь город 1000×600).
// Колесо — зум к точке под курсором, перетаскивание — сдвиг (порог 4px, после драга клик по району не срабатывает).

const MAP_W = 1000
const MAP_H = 600
const ZOOM_MIN = 1
const ZOOM_MAX = 4
const svg = ref<SVGSVGElement | null>(null)
/** Вид по умолчанию (подобран пользователем): город чуть приближен и занимает окно карты по ширине. */
const DEFAULT_VIEW = { cx: 545, cy: 330, zoom: 1.16 }
const view = ref({ ...DEFAULT_VIEW })
const viewBox = computed(() => {
  const { cx, cy, zoom } = view.value
  const w = MAP_W / zoom
  const h = MAP_H / zoom
  return `${cx - w / 2} ${cy - h / 2} ${w} ${h}`
})
/** Отличается ли вид от исходного (тогда кнопка «Исходный вид» активна). */
const zoomed = computed(
  () =>
    Math.abs(view.value.zoom - DEFAULT_VIEW.zoom) > 0.01 ||
    Math.abs(view.value.cx - DEFAULT_VIEW.cx) > 1 ||
    Math.abs(view.value.cy - DEFAULT_VIEW.cy) > 1,
)

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
/** Центр по одной оси: видимая полоса длиной visible не выходит за картинку города [from, from + size]. */
const clampAxis = (c: number, visible: number, from: number, size: number) =>
  visible >= size ? from + size / 2 : clamp(c, from + visible / 2, from + size - visible / 2)

/** Новая видимая область; за край картинки города (CITY_RECT) не уезжаем — пустоты по краям не видно. */
function setView(cx: number, cy: number, zoom: number) {
  zoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX)
  const el = svg.value
  if (el && el.clientWidth && el.clientHeight) {
    // при preserveAspectRatio="meet" видно больше viewBox по одной из осей
    const scale = Math.min(el.clientWidth / (MAP_W / zoom), el.clientHeight / (MAP_H / zoom))
    cx = clampAxis(cx, el.clientWidth / scale, CITY_RECT.x, CITY_RECT.w)
    cy = clampAxis(cy, el.clientHeight / scale, CITY_RECT.y, CITY_RECT.h)
  }
  view.value = { cx, cy, zoom }
}

/** Точка экрана → координаты карты. */
function toWorld(clientX: number, clientY: number) {
  const ctm = svg.value!.getScreenCTM()!.inverse()
  const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm)
  return { x: pt.x, y: pt.y }
}

/** Зум с сохранением точки (fx, fy) карты на месте. */
function zoomAt(fx: number, fy: number, factor: number) {
  const { cx, cy, zoom } = view.value
  const next = clamp(zoom * factor, ZOOM_MIN, ZOOM_MAX)
  const k = zoom / next
  setView(fx + (cx - fx) * k, fy + (cy - fy) * k, next)
}

function onWheel(e: WheelEvent) {
  const p = toWorld(e.clientX, e.clientY)
  zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015))
}
const zoomButton = (factor: number) => zoomAt(view.value.cx, view.value.cy, factor)
const resetView = () => setView(DEFAULT_VIEW.cx, DEFAULT_VIEW.cy, DEFAULT_VIEW.zoom)

let drag: { x: number; y: number; cx: number; cy: number; id: number } | null = null
const panning = ref(false)
/** После перетаскивания ближайший клик (по району) не считается выбором. */
let suppressClick = false

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  drag = { x: e.clientX, y: e.clientY, cx: view.value.cx, cy: view.value.cy, id: e.pointerId }
  suppressClick = false
}
function onPointerMove(e: PointerEvent) {
  if (!drag) return
  const dx = e.clientX - drag.x
  const dy = e.clientY - drag.y
  if (!panning.value) {
    if (Math.hypot(dx, dy) < 4) return
    panning.value = true
    svg.value!.setPointerCapture(drag.id)
  }
  const scale = svg.value!.getScreenCTM()!.a // пикселей экрана на единицу карты
  setView(drag.cx - dx / scale, drag.cy - dy / scale, view.value.zoom)
}
function onPointerUp() {
  if (panning.value) suppressClick = true
  panning.value = false
  drag = null
}
function onClickCapture(e: MouseEvent) {
  if (!suppressClick) return
  suppressClick = false
  e.stopPropagation()
}
</script>

<template>
  <section class="panel relative overflow-hidden min-h-0 bg-[#141c19]">
    <svg
      ref="svg"
      :viewBox="viewBox"
      class="w-full h-full touch-none select-none"
      :class="panning ? 'cursor-grabbing' : 'cursor-grab'"
      preserveAspectRatio="xMidYMid meet"
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click.capture="onClickCapture"
    >
      <defs>
        <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <image
        v-if="cityImage"
        :href="cityImage"
        :x="CITY_RECT.x"
        :y="CITY_RECT.y"
        :width="CITY_RECT.w"
        :height="CITY_RECT.h"
        preserveAspectRatio="none"
        class="city"
      />

      <g
        v-for="d in DISTRICTS"
        :key="d.id"
        class="district"
        :class="{ selected: game.selectedDistrictId === d.id }"
        @click="game.selectDistrict(game.selectedDistrictId === d.id ? null : d.id)"
      >
        <polygon
          :points="points(d)"
          :fill="d.color"
          :stroke="d.color"
          :filter="game.selectedDistrictId === d.id ? 'url(#glow)' : undefined"
        />
      </g>

      <foreignObject
        v-for="d in DISTRICTS"
        :key="d.id + '-label'"
        :x="d.label[0] - 110"
        :y="d.label[1] - 40"
        width="220"
        height="112"
        pointer-events="none"
      >
        <div
          class="flex items-center gap-2 rounded-md bg-[#0b1220]/80 backdrop-blur-[2px] px-2 py-1.5 w-fit mx-auto border-l-[3px] shadow-lg"
          :style="{ borderColor: d.color }"
        >
          <div
            class="w-9 h-9 rounded-full shrink-0 border border-white/25"
            :style="{ background: sharesOf(d.id) ? pie(sharesOf(d.id)!) : '#334155' }"
          />
          <div class="leading-tight whitespace-nowrap">
            <div class="text-[15px] font-semibold">{{ d.name }}</div>
            <div v-if="sharesOf(d.id)" class="text-[13px] font-semibold">
              <template v-for="(p, i) in PARTY_IDS" :key="p">
                <span :style="{ color: game.state.parties[p].color }">{{ Math.round(sharesOf(d.id)![p]) }}%</span>
                <span v-if="i < PARTY_IDS.length - 1" class="text-muted"> / </span>
              </template>
            </div>
            <div class="text-[11px] text-muted">Явка: {{ turnout(d) }}%</div>
            <!-- что сейчас идёт в районе: иконка — тип, цвет — партия -->
            <div v-if="activities[d.id].length" class="flex items-center gap-1 mt-1">
              <span
                v-for="t in activities[d.id].slice(0, MAX_BADGES)"
                :key="t.id"
                class="relative w-7 h-7 rounded-md flex items-center justify-center border-2 overflow-hidden"
                :style="{ borderColor: game.state.parties[t.partyId].color, background: game.state.parties[t.partyId].color + '33' }"
              >
                <component :is="ACTION_ICONS[t.actionId]" :size="17" :style="{ color: game.state.parties[t.partyId].color }" />
                <!-- прогресс снизу -->
                <span
                  class="absolute left-0 bottom-0 h-[3px]"
                  :style="{ width: taskProgress(t) * 100 + '%', background: game.state.parties[t.partyId].color }"
                />
              </span>
              <span v-if="activities[d.id].length > MAX_BADGES" class="text-[11px] text-muted">
                +{{ activities[d.id].length - MAX_BADGES }}
              </span>
            </div>
          </div>
        </div>
      </foreignObject>
    </svg>

    <!-- ночью город темнеет -->
    <div
      class="absolute inset-0 pointer-events-none bg-indigo-950 transition-opacity duration-1000"
      :class="game.isWork ? 'opacity-0' : 'opacity-45'"
    />

    <!-- публикации на весь город -->
    <div
      v-if="cityWide.length"
      class="absolute right-3 top-3 rounded-md bg-[#0b1220]/85 backdrop-blur-[2px] px-2.5 py-1.5 text-xs shadow-lg pointer-events-none"
    >
      <div class="text-[10px] text-muted uppercase tracking-wider mb-1">По всему городу</div>
      <div v-for="t in cityWide" :key="t.id" class="flex items-center gap-1.5 py-0.5">
        <component :is="ACTION_ICONS[t.actionId]" :size="13" :style="{ color: game.state.parties[t.partyId].color }" />
        <span :style="{ color: game.state.parties[t.partyId].color }">{{ game.state.parties[t.partyId].name }}</span>
        <span class="text-slate-300">· {{ ACTIONS[t.actionId].name }}</span>
        <div class="w-10 h-1 rounded bg-line overflow-hidden ml-1">
          <div class="h-full" :style="{ width: taskProgress(t) * 100 + '%', background: game.state.parties[t.partyId].color }" />
        </div>
      </div>
    </div>

    <!-- зум: колесо мыши или кнопки; ⌖ — вернуть весь город -->
    <div class="absolute right-3 bottom-3 flex flex-col rounded-md bg-[#0b1220]/85 border border-line overflow-hidden shadow-lg">
      <button class="p-1.5 hover:bg-line disabled:opacity-40" title="Приблизить" :disabled="view.zoom >= ZOOM_MAX" @click="zoomButton(1.4)">
        <Plus :size="16" />
      </button>
      <button class="p-1.5 hover:bg-line disabled:opacity-40" title="Отдалить" :disabled="view.zoom <= ZOOM_MIN" @click="zoomButton(1 / 1.4)">
        <Minus :size="16" />
      </button>
      <button class="p-1.5 hover:bg-line disabled:opacity-40" title="Исходный вид" :disabled="!zoomed" @click="resetView">
        <LocateFixed :size="16" />
      </button>
    </div>

    <!-- карточка выбранного района -->
    <DistrictInfo
      v-if="game.selectedDistrictId"
      :key="game.selectedDistrictId"
      :district-id="game.selectedDistrictId"
      class="absolute left-3 top-3 z-10 max-h-[calc(100%-1.5rem)] overflow-y-auto"
      style="background: var(--color-panel)"
    />

    <div v-else class="absolute left-3 bottom-3 text-xs text-muted bg-black/60 rounded px-2 py-1">
      Нажмите на район: подробности о жителях, и он станет целью по умолчанию для заданий · колесо — зум, перетаскивание — сдвиг
    </div>
  </section>
</template>

<style scoped>
.city {
  animation: appear 0.6s ease-out;
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
/* курсор «рука» карты, пока не тащим; над районом — указатель */
.district {
  cursor: pointer;
}
.cursor-grabbing .district {
  cursor: grabbing;
}
.district polygon {
  fill-opacity: 0.16;
  stroke-width: 2;
  stroke-opacity: 0.85;
  stroke-linejoin: round;
  transition: fill-opacity 0.2s, stroke-width 0.2s;
}
.district:hover polygon {
  fill-opacity: 0.28;
}
.district.selected polygon {
  fill-opacity: 0.3;
  stroke-width: 4;
  stroke-opacity: 1;
}
</style>
