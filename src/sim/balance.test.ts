// Автобаланс: боты с разными стратегиями проходят много кампаний.
// Запуск с таблицей результатов: npm run balance
import { describe, expect, it } from 'vitest'
import { ACTIONS, DAYS_PER_WEEK, DISTRICTS, ELECTION_DAY, MINUTES_PER_DAY, WORK_END_HOUR } from './data'
import { advance, newGame, planAction, staffTask } from './simulate'
import type { ActionId, GameState, SkillId } from './types'

type Bot = (s: GameState) => GameState

const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1)

/** Самый «свежий» район, крупные районы в приоритете. */
function freshestDistrict(s: GameState) {
  const total = (d: (typeof DISTRICTS)[number]) => Object.values(d.population).reduce((a, b) => a + b, 0)
  return [...DISTRICTS].sort((a, b) => s.saturation.player[a.id] - s.saturation.player[b.id] || total(b) - total(a))[0]
}

function tryPlan(s: GameState, staffId: string, actions: ActionId[]): GameState {
  for (const actionId of actions) {
    const r = planAction(s, { actionId, districtId: freshestDistrict(s).id, staffId })
    if (r.ok) return r.state
  }
  return s
}

function onlyBot(actionId: ActionId): Bot {
  return (s) => {
    for (const st of s.staff) if (!staffTask(s, st.id)) s = tryPlan(s, st.id, [actionId])
    return s
  }
}

const BEST_ACTION: Record<SkillId, ActionId> = { oratory: 'rally', organization: 'canvass', media: 'ads' }

/** Разумный игрок: каждому сотруднику — задание по его сильному навыку, иначе обход. */
const smartBot: Bot = (s) => {
  for (const st of s.staff) {
    if (staffTask(s, st.id)) continue
    const best = (Object.keys(st.skills) as SkillId[]).reduce((a, b) => (st.skills[b] > st.skills[a] ? b : a))
    s = tryPlan(s, st.id, [BEST_ACTION[best], 'canvass'])
  }
  return s
}

/** Укладывается ли задание в будни (пн–пт), если поставить его сейчас: суббота и воскресенье — отдых. */
function fitsWorkWeek(s: GameState, actionId: ActionId) {
  const evening = s.time % MINUTES_PER_DAY >= WORK_END_HOUR * 60
  const startDay = s.day + (evening ? 1 : 0)
  const weekday = (startDay - 1) % DAYS_PER_WEEK // 0 = пн
  return weekday + Math.ceil(ACTIONS[actionId].hours / 12) <= 5
}

/** Разумный игрок, который даёт штабу выходные. */
const weekendBot: Bot = (s) => {
  for (const st of s.staff) {
    if (staffTask(s, st.id)) continue
    const best = (Object.keys(st.skills) as SkillId[]).reduce((a, b) => (st.skills[b] > st.skills[a] ? b : a))
    const options = [BEST_ACTION[best], 'canvass' as ActionId].filter((a) => fitsWorkWeek(s, a))
    s = tryPlan(s, st.id, options)
  }
  return s
}

const BOTS: Record<string, Bot> = {
  'бездействие': (s) => s,
  'только обходы': onlyBot('canvass'),
  'только митинги': onlyBot('rally'),
  'только СМИ': onlyBot('ads'),
  'разумный игрок': smartBot,
  'разумный + выходные': weekendBot,
}

function play(bot: Bot, seed: number) {
  let s = newGame(seed)
  // бот проверяет штаб в 8:00 и в 20:00: задания всегда кратны рабочему дню,
  // поэтому освобождаются люди только в 20:00
  while (!s.result) s = advance(bot(s), 12 * 60)
  return s
}

function stats(bot: Bot) {
  const games = SEEDS.map((seed) => play(bot, seed))
  const avg = games.reduce((sum, g) => sum + g.result!.shares.player, 0) / games.length
  const wins = games.filter((g) => g.result!.winner === 'player').length / games.length
  const money = games.reduce((sum, g) => sum + g.parties.player.budget, 0) / games.length
  return { avg, wins, money }
}

describe('баланс', () => {
  const results = Object.fromEntries(Object.entries(BOTS).map(([name, bot]) => [name, stats(bot)]))

  it('таблица', () => {
    console.table(
      Object.fromEntries(
        Object.entries(results).map(([name, r]) => [
          name,
          { 'доля, %': r.avg.toFixed(1), 'побед, %': Math.round(r.wins * 100), 'деньги в конце': Math.round(r.money) },
        ]),
      ),
    )
    expect(ELECTION_DAY).toBe(84)
  })

  it('бездействие проигрывает всегда', () => {
    expect(results['бездействие'].wins).toBe(0)
  })

  it('разумная игра чаще выигрывает', () => {
    expect(results['разумный игрок'].wins).toBeGreaterThanOrEqual(0.6)
  })

  it('ни одно действие в одиночку не лучше разумной игры', () => {
    for (const name of ['только обходы', 'только митинги', 'только СМИ']) {
      expect(results[name].avg).toBeLessThan(results['разумный игрок'].avg)
    }
  })
})
