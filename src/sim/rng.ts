// Детерминированный генератор случайных чисел (mulberry32).
// Одинаковый seed → одинаковая игра: удобно для тестов, баланса и сохранений.

export interface Rng {
  next(): number
  seed(): number
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0
  return {
    next() {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    },
    seed: () => s,
  }
}

export const range = (rng: Rng, min: number, max: number) => min + (max - min) * rng.next()

export const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng.next() * items.length)]

export function weightedPick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0)
  let roll = rng.next() * total
  for (const item of items) {
    roll -= weight(item)
    if (roll <= 0) return item
  }
  return items[items.length - 1]
}

/** Совпадение взглядов двух позиций на оси -1..+1: 1 — полное, 0 — противоположные. */
export const fit = (a: number, b: number) => 1 - Math.abs(a - b) / 2
