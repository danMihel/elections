// Процедурный город: один раз рисуется на canvas при запуске и подкладывается под SVG-карту.
// Координаты — те же «мировые», что и у районов (система 1000×600), но картинка шире,
// чтобы заполнять карту при любом соотношении сторон.
import { DISTRICTS } from '../sim/data'
import { createRng, pick, range, type Rng } from '../sim/rng'
import type { District, DistrictKind } from '../sim/types'

type P = [number, number]

/** Какую область мира покрывает картинка. */
export const CITY_RECT = { x: -300, y: -200, w: 1600, h: 1000 }
/** Пикселей на единицу мира. */
const SCALE = 1.5
const SEED = 2026

// ---------- река ----------

/** Опорные точки реки: она идёт по границам районов. */
const RIVER_CTRL: P[] = [
  [-320, 415], [-120, 400], [60, 402], [300, 384], [392, 338], [470, 404], [610, 384],
  [645, 300], [760, 298], [860, 322], [975, 262], [1100, 245], [1320, 262],
]
const RIVER_W = 26

function catmullRom(points: P[], steps = 14): P[] {
  const out: P[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)]
    const [p1, p2] = [points[i], points[i + 1]]
    const p3 = points[Math.min(i + 2, points.length - 1)]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const t2 = t * t
      const t3 = t2 * t
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  out.push(points[points.length - 1])
  return out
}

const RIVER = catmullRom(RIVER_CTRL)

/** Расстояние до оси реки и направление течения в ближайшей точке. */
function riverInfo(x: number, y: number) {
  let best = Infinity
  let dir: P = [1, 0]
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, ay] = RIVER[i]
    const [bx, by] = RIVER[i + 1]
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy))
    if (d < best) {
      best = d
      const len = Math.sqrt(len2)
      dir = [dx / len, dy / len]
    }
  }
  return { dist: best, dir }
}

const nearRiver = (x: number, y: number, margin: number) => riverInfo(x, y).dist < RIVER_W / 2 + margin

// ---------- геометрия ----------

function inPolygon(x: number, y: number, poly: P[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const inAnyDistrict = (x: number, y: number) => DISTRICTS.some((d) => inPolygon(x, y, d.polygon))

function centroid(poly: P[]): P {
  const n = poly.length
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
}

function tracePolygon(ctx: CanvasRenderingContext2D, poly: P[]) {
  ctx.beginPath()
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
}

// ---------- мелкие объекты ----------

const TREE_COLORS = ['#2f5a2c', '#3a6b33', '#28502a', '#44743a', '#335f2e']

function tree(ctx: CanvasRenderingContext2D, rng: Rng, x: number, y: number, r = range(rng, 1.6, 3.2)) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.arc(x + r * 0.5, y + r * 0.6, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = pick(rng, TREE_COLORS)
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(160,200,120,0.18)'
  ctx.beginPath()
  ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.5, 0, Math.PI * 2)
  ctx.fill()
}

/** Здание: тень (по высоте), крыша, блик, детали на крыше. sd — направление тени в локальных координатах. */
function building(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  height: number,
  sd: P,
) {
  ctx.fillStyle = 'rgba(0,0,0,0.42)'
  ctx.fillRect(x + sd[0] * height, y + sd[1] * height, w, h)
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = 'rgba(255,255,255,0.13)'
  ctx.fillRect(x, y, w, Math.min(1.1, h * 0.18))
  ctx.fillRect(x, y, Math.min(1.1, w * 0.18), h)
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'
  ctx.lineWidth = 0.35
  ctx.strokeRect(x, y, w, h)
  if (w > 7 && h > 7 && rng.next() < 0.6) {
    const n = 1 + Math.floor(rng.next() * 3)
    for (let i = 0; i < n; i++) {
      const s = range(rng, 1.2, 2.4)
      ctx.fillStyle = rng.next() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)'
      ctx.fillRect(x + range(rng, 1, w - s - 1), y + range(rng, 1, h - s - 1), s, s)
    }
  }
}

// ---------- кварталы по типу района ----------

interface Style {
  cell: number
  gap: number
  angle: number
  ground: string
  park: number
}

const STYLES: Record<DistrictKind, Style> = {
  downtown: { cell: 24, gap: 5, angle: 0.05, ground: '#575c63', park: 0.06 },
  elite: { cell: 30, gap: 5, angle: -0.2, ground: '#3f5f36', park: 0.15 },
  residential: { cell: 26, gap: 5, angle: 0.22, ground: '#4a4f4a', park: 0.1 },
  workers: { cell: 28, gap: 5, angle: 0.15, ground: '#435a3b', park: 0.1 },
  industrial: { cell: 44, gap: 7, angle: 0.3, ground: '#52565c', park: 0.03 },
  campus: { cell: 40, gap: 6, angle: -0.25, ground: '#45663d', park: 0.12 },
}

const ROOFS = {
  downtown: ['#9aa3ad', '#b9bfc6', '#7d8896', '#c8c2b6', '#6f7f95', '#a9b4c2', '#d5d7da', '#5f6c7d'],
  residential: ['#a8826a', '#b89474', '#8e6d5a', '#9e9e9a', '#c2a68a', '#9a6a52'],
  workers: ['#b5b8bc', '#9da2a8', '#c7c9cc', '#8f949a', '#a9aca2'],
  elite: ['#7a4b3c', '#5d6470', '#8a5a44', '#6b4a3a', '#4f5560', '#9a6b4f'],
  industrial: ['#8796a5', '#6c7d8e', '#5b7189', '#7b6250', '#9aa5ae', '#6f7a70'],
  campus: ['#8c4a3c', '#9a5844', '#7d4436', '#a7634c'],
}

/** Делит прямоугольник на участки (для плотной застройки центра). */
function split(rng: Rng, x: number, y: number, w: number, h: number, depth: number): [number, number, number, number][] {
  if (depth === 0 || (w < 9 && h < 9)) return [[x, y, w, h]]
  const vertical = w > h ? rng.next() < 0.8 : rng.next() < 0.2
  const k = range(rng, 0.35, 0.65)
  if (vertical) {
    const w1 = w * k
    return [...split(rng, x, y, w1, h, depth - 1), ...split(rng, x + w1, y, w - w1, h, depth - 1)]
  }
  const h1 = h * k
  return [...split(rng, x, y, w, h1, depth - 1), ...split(rng, x, y + h1, w, h - h1, depth - 1)]
}

function park(ctx: CanvasRenderingContext2D, rng: Rng, w: number, h: number) {
  ctx.fillStyle = '#3b5e35'
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = 'rgba(200,190,160,0.35)'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(0, h * range(rng, 0.2, 0.8))
  ctx.quadraticCurveTo(w / 2, h * range(rng, 0, 1), w, h * range(rng, 0.2, 0.8))
  ctx.stroke()
  if (rng.next() < 0.3) {
    ctx.fillStyle = '#2a5470'
    ctx.beginPath()
    ctx.ellipse(w * 0.6, h * 0.4, w * 0.15, h * 0.12, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const n = Math.floor((w * h) / 30)
  for (let i = 0; i < n; i++) tree(ctx, rng, range(rng, 2, w - 2), range(rng, 2, h - 2))
}

function block(ctx: CanvasRenderingContext2D, rng: Rng, kind: DistrictKind, w: number, h: number, sd: P) {
  const st = STYLES[kind]
  ctx.fillStyle = st.ground
  ctx.fillRect(0, 0, w, h)

  switch (kind) {
    case 'downtown': {
      if (rng.next() < 0.08) {
        // площадь
        ctx.fillStyle = '#8a8c88'
        ctx.fillRect(1, 1, w - 2, h - 2)
        for (let i = 0; i < 4; i++) tree(ctx, rng, range(rng, 3, w - 3), range(rng, 3, h - 3), 2)
        break
      }
      for (const [x, y, lw, lh] of split(rng, 0, 0, w, h, 3)) {
        building(ctx, rng, x + 0.6, y + 0.6, lw - 1.2, lh - 1.2, pick(rng, ROOFS.downtown), range(rng, 2.5, 9), sd)
      }
      break
    }
    case 'residential': {
      // периметральная застройка с зелёным двором
      ctx.fillStyle = '#3c5a38'
      ctx.fillRect(4, 4, w - 8, h - 8)
      const c = pick(rng, ROOFS.residential)
      const d = 5
      const hh = range(rng, 1.8, 3.2)
      building(ctx, rng, 0.5, 0.5, w - 1, d, c, hh, sd)
      building(ctx, rng, 0.5, h - d - 0.5, w - 1, d, c, hh, sd)
      if (rng.next() < 0.8) building(ctx, rng, 0.5, d + 1, d, h - 2 * d - 2, pick(rng, ROOFS.residential), hh, sd)
      if (rng.next() < 0.8) building(ctx, rng, w - d - 0.5, d + 1, d, h - 2 * d - 2, pick(rng, ROOFS.residential), hh, sd)
      for (let i = 0; i < 3; i++) tree(ctx, rng, range(rng, 8, w - 8), range(rng, 8, h - 8), 1.8)
      break
    }
    case 'workers': {
      // ряды панельных домов
      const rows = h > 20 ? 3 : 2
      const step = h / rows
      for (let i = 0; i < rows; i++) {
        building(ctx, rng, 1.5, i * step + 1.5, w - 3, Math.min(4.5, step - 3), pick(rng, ROOFS.workers), range(rng, 2.5, 4.5), sd)
      }
      for (let i = 0; i < 2; i++) tree(ctx, rng, range(rng, 2, w - 2), range(rng, 2, h - 2), 1.6)
      break
    }
    case 'elite': {
      // коттеджи на газонах, бассейны, много деревьев
      const n = 2
      const lw = w / n
      const lh = h / n
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const x = i * lw
          const y = j * lh
          const s = range(rng, 5, 7.5)
          building(ctx, rng, x + range(rng, 1, lw - s - 1), y + range(rng, 1, lh - s - 1), s, s * range(rng, 0.7, 1), pick(rng, ROOFS.elite), 1.6, sd)
          if (rng.next() < 0.4) {
            ctx.fillStyle = '#3fa7c9'
            ctx.fillRect(x + range(rng, 1, lw - 5), y + lh - 4, 3.5, 2.2)
          }
          tree(ctx, rng, x + range(rng, 1, lw - 1), y + range(rng, 1, lh - 1), 2.2)
        }
      }
      break
    }
    case 'industrial': {
      const big = rng.next() < 0.6
      const ww = big ? w * range(rng, 0.65, 0.9) : w * 0.45
      const wh = big ? h * range(rng, 0.5, 0.75) : h * 0.6
      const c = pick(rng, ROOFS.industrial)
      building(ctx, rng, 2, 2, ww, wh, c, range(rng, 2, 4), sd)
      // рёбра крыши
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'
      ctx.lineWidth = 0.5
      for (let x = 2 + 3; x < 2 + ww; x += 3) {
        ctx.beginPath()
        ctx.moveTo(x, 2)
        ctx.lineTo(x, 2 + wh)
        ctx.stroke()
      }
      if (!big) building(ctx, rng, w * 0.55, 3, w * 0.4, h * 0.35, pick(rng, ROOFS.industrial), 2.5, sd)
      if (rng.next() < 0.35) {
        // резервуары
        for (let i = 0; i < 3; i++) {
          const cx = range(rng, 6, w - 6)
          const cy = h - range(rng, 5, 8)
          ctx.fillStyle = 'rgba(0,0,0,0.4)'
          ctx.beginPath()
          ctx.arc(cx + 1.5, cy + 2, 3.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.fillStyle = '#b5bbc1'
          ctx.beginPath()
          ctx.arc(cx, cy, 3.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = 'rgba(0,0,0,0.25)'
          ctx.beginPath()
          ctx.arc(cx, cy, 2, 0, Math.PI * 2)
          ctx.stroke()
        }
      } else {
        // парковка
        ctx.fillStyle = '#3f4348'
        ctx.fillRect(2, h - 9, w - 4, 7)
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'
        ctx.lineWidth = 0.3
        for (let x = 4; x < w - 3; x += 2) {
          ctx.beginPath()
          ctx.moveTo(x, h - 9)
          ctx.lineTo(x, h - 6)
          ctx.stroke()
        }
      }
      break
    }
    case 'campus': {
      if (rng.next() < 0.2) {
        // стадион
        ctx.fillStyle = '#a2553f'
        ctx.beginPath()
        ctx.ellipse(w / 2, h / 2, w * 0.42, h * 0.36, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#3f7a3a'
        ctx.fillRect(w * 0.22, h * 0.27, w * 0.56, h * 0.46)
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'
        ctx.lineWidth = 0.4
        ctx.strokeRect(w * 0.22, h * 0.27, w * 0.56, h * 0.46)
        break
      }
      // корпуса буквой Г вокруг двора
      const c = pick(rng, ROOFS.campus)
      building(ctx, rng, 2, 2, w - 4, 7, c, 3, sd)
      building(ctx, rng, 2, 9.5, 7, h - 12, c, 3, sd)
      if (rng.next() < 0.6) building(ctx, rng, w - 14, h - 12, 12, 10, pick(rng, ROOFS.campus), 2.5, sd)
      for (let i = 0; i < 4; i++) tree(ctx, rng, range(rng, 12, w - 4), range(rng, 12, h - 4), 2)
      break
    }
  }
}

/** Мир → локальные координаты района (поворот вокруг центра). */
function toLocal([x, y]: P, c: P, a: number): P {
  const dx = x - c[0]
  const dy = y - c[1]
  return [dx * Math.cos(-a) - dy * Math.sin(-a), dx * Math.sin(-a) + dy * Math.cos(-a)]
}

function toWorld([x, y]: P, c: P, a: number): P {
  return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]
}

/** Центр города: ратуша на площади. */
const CITY_HALL: P = [515, 300]

function drawDistrict(ctx: CanvasRenderingContext2D, rng: Rng, d: District) {
  const st = STYLES[d.kind]
  const c = centroid(d.polygon)
  const a = st.angle
  // тень падает в одну сторону для всего города → в локальных координатах её надо повернуть обратно
  const sd = toLocal([c[0] + 0.35, c[1] + 0.5], c, a)

  ctx.save()
  tracePolygon(ctx, d.polygon)
  ctx.clip()
  // асфальт: промежутки между кварталами станут улицами
  ctx.fillStyle = '#3b3f45'
  ctx.fill()

  const local = d.polygon.map((p) => toLocal(p, c, a))
  const minX = Math.min(...local.map((p) => p[0]))
  const maxX = Math.max(...local.map((p) => p[0]))
  const minY = Math.min(...local.map((p) => p[1]))
  const maxY = Math.max(...local.map((p) => p[1]))

  for (let y = minY; y < maxY; y += st.cell) {
    for (let x = minX; x < maxX; x += st.cell) {
      const bx = x + st.gap / 2
      const by = y + st.gap / 2
      const size = st.cell - st.gap
      const corners: P[] = [[bx, by], [bx + size, by], [bx, by + size], [bx + size, by + size], [bx + size / 2, by + size / 2]]
      const world = corners.map((p) => toWorld(p, c, a))
      const center = world[4]
      if (!world.every(([wx, wy]) => inPolygon(wx, wy, d.polygon))) continue
      if (world.some(([wx, wy]) => nearRiver(wx, wy, 3))) continue
      if (Math.hypot(center[0] - CITY_HALL[0], center[1] - CITY_HALL[1]) < 38) continue

      ctx.save()
      ctx.translate(...toWorld([bx, by], c, a))
      ctx.rotate(a)
      if (rng.next() < st.park) park(ctx, rng, size, size)
      else block(ctx, rng, d.kind, size, size, sd)
      ctx.restore()
    }
  }
  ctx.restore()
}

// ---------- крупные элементы ----------

function drawRiver(ctx: CanvasRenderingContext2D) {
  const path = () => {
    ctx.beginPath()
    RIVER.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const layers: [number, string][] = [
    [RIVER_W + 8, '#6d7262'], // набережная
    [RIVER_W + 2, '#3d5a4a'],
    [RIVER_W, '#1b3d55'],
    [RIVER_W * 0.6, '#1f4a66'],
    [RIVER_W * 0.2, '#25587a'],
  ]
  for (const [w, color] of layers) {
    path()
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.stroke()
  }
}

/** Дорога вдоль отрезка; там, где пересекает реку поперёк, — мост; вдоль реки — не рисуем. */
function road(ctx: CanvasRenderingContext2D, a: P, b: P, width: number) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = Math.max(1, Math.ceil(len / 4))
  const dir: P = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]
  for (let i = 0; i < n; i++) {
    const p: P = [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]
    const q: P = [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n]
    const mid: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    const r = riverInfo(mid[0], mid[1])
    const onWater = r.dist < RIVER_W / 2 + 5
    const along = Math.abs(dir[0] * r.dir[0] + dir[1] * r.dir[1]) > 0.75
    if (onWater && along) continue
    ctx.lineCap = 'butt'
    if (onWater) {
      // мост: светлее, с ограждением
      ctx.strokeStyle = '#2a2c30'
      ctx.lineWidth = width + 2.4
      ctx.beginPath()
      ctx.moveTo(...p)
      ctx.lineTo(...q)
      ctx.stroke()
    }
    ctx.strokeStyle = onWater ? '#7c8087' : '#5a5f67'
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(...p)
    ctx.lineTo(...q)
    ctx.stroke()
  }
  // разметка
  ctx.strokeStyle = 'rgba(230,220,170,0.28)'
  ctx.lineWidth = 0.4
  ctx.setLineDash([3, 3])
  ctx.beginPath()
  ctx.moveTo(...a)
  ctx.lineTo(...b)
  ctx.stroke()
  ctx.setLineDash([])
}

function drawRoads(ctx: CanvasRenderingContext2D) {
  // границы районов — улицы
  const seen = new Set<string>()
  for (const d of DISTRICTS) {
    d.polygon.forEach((p, i) => {
      const q = d.polygon[(i + 1) % d.polygon.length]
      const key = [p.join(), q.join()].sort().join('|')
      if (seen.has(key)) return
      seen.add(key)
      road(ctx, p, q, 4)
    })
  }
  // проспекты от ратуши к районам (через реку — мосты)
  for (const d of DISTRICTS) if (d.id !== 'center') road(ctx, CITY_HALL, d.label, 5)
  // трассы за город
  const exits: [P, P][] = [
    [[40, 140], [-300, 60]],
    [[640, 40], [700, -200]],
    [[910, 100], [1300, -40]],
    [[960, 560], [1300, 700]],
    [[380, 575], [330, 800]],
    [[50, 570], [-300, 720]],
  ]
  for (const [a, b] of exits) road(ctx, a, b, 5)
}

function drawCityHall(ctx: CanvasRenderingContext2D, rng: Rng) {
  const [x, y] = CITY_HALL
  ctx.fillStyle = '#8f918b'
  ctx.beginPath()
  ctx.arc(x, y, 34, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.15)'
  ctx.lineWidth = 0.6
  for (const r of [14, 24, 30]) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2
    tree(ctx, rng, x + Math.cos(t) * 31, y + Math.sin(t) * 31, 2.4)
  }
  // здание
  ctx.fillStyle = 'rgba(0,0,0,0.45)'
  ctx.fillRect(x - 15 + 4, y - 10 + 6, 30, 20)
  ctx.fillStyle = '#d9d6cf'
  ctx.fillRect(x - 15, y - 10, 30, 20)
  ctx.fillStyle = '#c4c0b7'
  ctx.fillRect(x - 15, y + 6, 30, 4)
  // купол
  const g = ctx.createRadialGradient(x - 2.5, y - 2.5, 1, x, y, 8)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(1, '#93a0ad')
  ctx.fillStyle = 'rgba(0,0,0,0.4)'
  ctx.beginPath()
  ctx.arc(x + 3, y + 4, 8, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, 8, 0, Math.PI * 2)
  ctx.fill()
}

function drawCountryside(ctx: CanvasRenderingContext2D, rng: Rng) {
  const { x, y, w, h } = CITY_RECT
  const g = ctx.createRadialGradient(500, 300, 100, 500, 300, 900)
  g.addColorStop(0, '#2b382d')
  g.addColorStop(1, '#1b241d')
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, h)
  // поля
  for (let i = 0; i < 160; i++) {
    const px = range(rng, x, x + w)
    const py = range(rng, y, y + h)
    if (inAnyDistrict(px, py)) continue
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(range(rng, -0.6, 0.6))
    ctx.fillStyle = pick(rng, ['rgba(90,100,55,0.35)', 'rgba(70,85,45,0.35)', 'rgba(105,95,60,0.3)', 'rgba(50,75,40,0.4)'])
    ctx.fillRect(0, 0, range(rng, 30, 90), range(rng, 20, 60))
    ctx.restore()
  }
  // леса
  for (let i = 0; i < 70; i++) {
    const cx = range(rng, x, x + w)
    const cy = range(rng, y, y + h)
    const r = range(rng, 20, 60)
    for (let j = 0; j < r * 2.2; j++) {
      const t = rng.next() * Math.PI * 2
      const rr = Math.sqrt(rng.next()) * r
      const tx = cx + Math.cos(t) * rr
      const ty = cy + Math.sin(t) * rr
      if (inAnyDistrict(tx, ty) || nearRiver(tx, ty, 2)) continue
      tree(ctx, rng, tx, ty, range(rng, 2.2, 4))
    }
  }
}

function grade(ctx: CanvasRenderingContext2D) {
  const { x, y, w, h } = CITY_RECT
  // холодный ночной тон, как на макете
  ctx.fillStyle = 'rgba(14, 28, 52, 0.28)'
  ctx.fillRect(x, y, w, h)
  const v = ctx.createRadialGradient(500, 300, 250, 500, 300, 900)
  v.addColorStop(0, 'rgba(5,10,20,0)')
  v.addColorStop(1, 'rgba(5,10,20,0.75)')
  ctx.fillStyle = v
  ctx.fillRect(x, y, w, h)
}

let cached: string | null = null

/** Рисует город (один раз) и возвращает картинку как data URL. */
export function renderCity(): string {
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = CITY_RECT.w * SCALE
  canvas.height = CITY_RECT.h * SCALE
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(SCALE, 0, 0, SCALE, -CITY_RECT.x * SCALE, -CITY_RECT.y * SCALE)

  const rng = createRng(SEED)
  drawCountryside(ctx, rng)
  for (const d of DISTRICTS) drawDistrict(ctx, rng, d)
  drawRiver(ctx)
  drawRoads(ctx)
  drawCityHall(ctx, rng)
  grade(ctx)

  cached = canvas.toDataURL('image/jpeg', 0.9)
  return cached
}
