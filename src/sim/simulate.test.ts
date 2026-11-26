import { describe, expect, it } from 'vitest'
import { ELECTION_DAY, MAX_STAFF, MINUTES_PER_DAY, roleFor } from './data'
import {
  advance,
  cancelTask,
  computeShares,
  dayStartWork,
  fatiguePenalty,
  findSlot,
  fireFee,
  fireStaff,
  freeVolunteers,
  hireFee,
  hireStaff,
  newGame,
  planAction,
  positionPenalty,
  rescheduleTask,
  scheduleTask,
  shiftPosition,
  staffSchedule,
  staffTask,
  taskProgress,
  unscheduleTask,
} from './simulate'
import type { ActionCommand, GameState, ScheduleCommand } from './types'

const HOUR = 60
const DAY = MINUTES_PER_DAY

function plan(state: GameState, cmd: ActionCommand) {
  const r = planAction(state, cmd)
  if (!r.ok) throw new Error(r.error)
  return r.state
}

const myTask = (s: GameState, staffId: string) => staffTask(s, staffId)!

function schedule(state: GameState, cmd: ScheduleCommand) {
  const r = scheduleTask(state, cmd)
  if (!r.ok) throw new Error(r.error)
  return r.state
}

/** Начало дня на шкале рабочего времени (+ рабочие часы от 8:00). */
const at = (day: number, hoursFrom8 = 0) => dayStartWork(day) + hoursFrom8 * HOUR

describe('план штаба (диаграмма Ганта)', () => {
  it('задание из плана стартует в назначенное время, деньги списываются только при старте', () => {
    const start = newGame(1)
    let s = schedule(start, { actionId: 'canvass', districtId: 'center', staffId: 'petrov', startWork: at(3) })
    expect(s.parties.player.budget).toBe(start.parties.player.budget)

    s = advance(s, 2 * DAY - 10) // утро 3-го дня, 07:50
    expect(staffTask(s, 'petrov')).toBeNull()

    s = advance(s, 15) // 08:05
    expect(staffTask(s, 'petrov')).not.toBeNull()
    expect(s.parties.player.budget).toBeLessThan(start.parties.player.budget)
    expect(s.schedule).toHaveLength(0)
  })

  it('можно начать в середине дня: остаток переходит на следующий день', () => {
    let s = schedule(newGame(1), { actionId: 'canvass', districtId: 'center', staffId: 'petrov', startWork: at(1, 4) }) // 12:00
    s = advance(s, 4 * HOUR + 5) // 12:05
    expect(myTask(s, 'petrov').workMinutes).toBe(5)
    s = advance(s, DAY - 10) // 11:55 следующего дня: 8 ч вчера + почти 4 ч сегодня
    expect(staffTask(s, 'petrov')).not.toBeNull()
    s = advance(s, 5) // 12:00 — 12 рабочих часов набрано
    expect(staffTask(s, 'petrov')).toBeNull()
  })

  it('магнит: задание, поставленное поверх или чуть правее другого, встаёт вплотную за ним', () => {
    // обход начат в 10:00 → закончится в 10:00 следующего дня
    let s = advance(newGame(1), 2 * HOUR)
    s = plan(s, { actionId: 'canvass', districtId: 'center', staffId: 'kuznetsova' })
    const end = at(2, 2)
    expect(findSlot(s, 'kuznetsova', 'canvass', at(2)).start).toBe(end) // клик поверх
    expect(findSlot(s, 'kuznetsova', 'canvass', at(2, 4)).start).toBe(end) // клик на 2 ч правее
    expect(findSlot(s, 'kuznetsova', 'canvass', at(2, 6)).start).toBe(at(2, 6)) // дальше — где кликнули

    s = schedule(s, { actionId: 'canvass', districtId: 'north', staffId: 'kuznetsova', startWork: at(2) })
    s = advance(s, DAY + 5) // 10:05 второго дня
    expect(myTask(s, 'kuznetsova').districtId).toBe('north')
    expect(myTask(s, 'kuznetsova').workMinutes).toBe(5) // стартовало без зазора
  })

  it('не помещается, если упирается в следующее задание', () => {
    let s = schedule(newGame(1), { actionId: 'rally', districtId: 'center', staffId: 'volkov', startWork: at(2) }) // до конца д.4
    s = schedule(s, { actionId: 'rally', districtId: 'north', staffId: 'volkov', startWork: at(6) })
    expect(scheduleTask(s, { actionId: 'canvass', districtId: 'center', staffId: 'volkov', startWork: at(5) }).ok).toBe(true)
    expect(findSlot(s, 'volkov', 'canvass', at(5, 4)).error).not.toBeNull() // 12 ч с 12:00 д.5 залезают на д.6
    expect(staffSchedule(s, 'volkov')).toHaveLength(2)
  })

  it('задания идут цепочкой: следующее стартует после предыдущего', () => {
    let s = schedule(newGame(1), { actionId: 'canvass', districtId: 'center', staffId: 'petrov', startWork: at(1) })
    s = schedule(s, { actionId: 'canvass', districtId: 'north', staffId: 'petrov', startWork: at(2) })
    s = advance(s, 5) // день 1 стартовал
    expect(myTask(s, 'petrov').districtId).toBe('center')
    s = advance(s, DAY) // утро дня 2
    expect(myTask(s, 'petrov').districtId).toBe('north')
  })

  it('без ресурсов задание ждёт и стартует, когда они появятся', () => {
    let s = newGame(1)
    s.parties.player.budget = 0
    s = schedule(s, { actionId: 'canvass', districtId: 'center', staffId: 'petrov', startWork: at(1) })
    s = advance(s, HOUR)
    expect(staffTask(s, 'petrov')).toBeNull()
    expect(s.schedule[0].blocked).toBe('не хватает денег')
    s.parties.player.budget = 100_000
    s = advance(s, HOUR)
    expect(staffTask(s, 'petrov')).not.toBeNull()
  })

  it('задание из плана можно передвинуть, но не поверх другого', () => {
    let s = schedule(newGame(1), { actionId: 'canvass', districtId: 'center', staffId: 'petrov', startWork: at(2) })
    s = schedule(s, { actionId: 'rally', districtId: 'north', staffId: 'petrov', startWork: at(5) }) // д.5–7
    const canvassId = s.schedule[0].id

    const later = rescheduleTask(s, canvassId, at(3, 2)) // на д.3 10:00
    expect(later.ok && later.state.schedule.find((p) => p.id === canvassId)!.startWork).toBe(at(3, 2))

    // своё старое место не мешает: сдвиг на час вправо
    expect(rescheduleTask(s, canvassId, at(2, 1)).ok).toBe(true)
    // поверх митинга: магнит ставит за ним
    const over = rescheduleTask(s, canvassId, at(6))
    expect(over.ok && over.state.schedule.find((p) => p.id === canvassId)!.startWork).toBe(at(8))
    // упирается в митинг: 12 ч с д.4 12:00 залезают на д.5
    expect(rescheduleTask(s, canvassId, at(4, 4)).ok).toBe(false)
  })

  it('текущее (уже идущее) задание двигать нельзя', () => {
    const s = plan(newGame(1), { actionId: 'canvass', districtId: 'center', staffId: 'petrov' })
    expect(rescheduleTask(s, myTask(s, 'petrov').id, at(3)).ok).toBe(false)
  })

  it('задание из плана можно убрать бесплатно', () => {
    const s = schedule(newGame(1), { actionId: 'ads', districtId: null, staffId: 'sokolova', startWork: at(5) })
    const r = unscheduleTask(s, s.schedule[0].id)
    expect(r.ok && r.state.schedule).toHaveLength(0)
  })

  it('нельзя запланировать так, чтобы задание не успело до выборов', () => {
    const rally = { actionId: 'rally', districtId: 'center', staffId: 'volkov' } as const
    expect(scheduleTask(newGame(1), { ...rally, startWork: at(ELECTION_DAY - 2, 1) }).ok).toBe(false)
    expect(scheduleTask(newGame(1), { ...rally, startWork: at(ELECTION_DAY - 2) }).ok).toBe(true)
  })
})

describe('модель', () => {
  it('игра начинается в 8:00 первого дня', () => {
    const s = newGame(1)
    expect(s.day).toBe(1)
    expect(s.time).toBe(8 * HOUR)
  })

  it('одинаковый seed даёт одинаковую игру', () => {
    expect(advance(newGame(42), 30 * DAY)).toEqual(advance(newGame(42), 30 * DAY))
  })

  it('обход квартир требует 12 рабочих часов и освобождает исполнителя', () => {
    const start = newGame(1)
    const before = computeShares(start, { districtId: 'center' }).player
    let s = plan(start, { actionId: 'canvass', districtId: 'center', staffId: 'petrov' })

    s = advance(s, 6 * HOUR) // 14:00
    expect(taskProgress(myTask(s, 'petrov'))).toBeCloseTo(0.5)

    s = advance(s, 6 * HOUR) // 20:00 — готово
    expect(staffTask(s, 'petrov')).toBeNull()
    expect(computeShares(s, { districtId: 'center' }).player).toBeGreaterThan(before)
  })

  it('ночью работа стоит', () => {
    let s = plan(newGame(1), { actionId: 'rally', districtId: 'center', staffId: 'volkov' })
    s = advance(s, 12 * HOUR) // 20:00
    const evening = myTask(s, 'volkov').workMinutes
    s = advance(s, 12 * HOUR) // 08:00 следующего дня
    expect(myTask(s, 'volkov').workMinutes).toBe(evening)
    expect(s.day).toBe(2)
  })

  it('митинг: 36 рабочих часов, люди заняты до конца, затем приходят волонтёры', () => {
    let s = plan(newGame(1), { actionId: 'rally', districtId: 'center', staffId: 'volkov' })
    const volunteersBefore = s.volunteers
    expect(freeVolunteers(s)).toBe(volunteersBefore - 30)

    s = advance(s, 2 * DAY) // утро 3-го дня: отработано 24 часа из 36
    expect(taskProgress(myTask(s, 'volkov'))).toBeCloseTo(2 / 3)
    expect(planAction(s, { actionId: 'canvass', districtId: 'center', staffId: 'volkov' }).ok).toBe(false)

    s = advance(s, 12 * HOUR) // 20:00 3-го дня: готово
    expect(staffTask(s, 'volkov')).toBeNull()
    expect(s.volunteers).toBeGreaterThan(volunteersBefore)
  })

  it('задание, данное ночью, начинается в 8:00', () => {
    let s = advance(newGame(1), 14 * HOUR) // 22:00
    s = plan(s, { actionId: 'canvass', districtId: 'center', staffId: 'petrov' })
    s = advance(s, 10 * HOUR) // 08:00
    expect(myTask(s, 'petrov').workMinutes).toBe(0)
    s = advance(s, 12 * HOUR) // 20:00
    expect(staffTask(s, 'petrov')).toBeNull()
  })

  it('без свободных волонтёров обход не начать', () => {
    let s = plan(newGame(1), { actionId: 'rally', districtId: 'center', staffId: 'volkov' }) // 30 из 60
    s = plan(s, { actionId: 'canvass', districtId: 'north', staffId: 'petrov' }) // ещё 15
    s = plan(s, { actionId: 'canvass', districtId: 'industrial', staffId: 'kuznetsova' }) // ещё 15 → 0
    expect(planAction(s, { actionId: 'canvass', districtId: 'university', staffId: 'sokolova' }).ok).toBe(false)
    expect(planAction(s, { actionId: 'ads', districtId: null, staffId: 'sokolova' }).ok).toBe(true)
  })

  it('отмена до начала работы возвращает деньги, после — нет', () => {
    const start = newGame(1)
    const s = plan(start, { actionId: 'rally', districtId: 'center', staffId: 'volkov' })
    const id = myTask(s, 'volkov').id

    const early = cancelTask(s, id)
    expect(early.ok && early.state.parties.player.budget).toBe(start.parties.player.budget)

    const late = cancelTask(advance(s, HOUR), id)
    expect(late.ok && late.state.parties.player.budget).toBe(s.parties.player.budget)
    expect(late.ok && staffTask(late.state, 'volkov')).toBeNull()
  })

  it('без денег задание не начать', () => {
    const s = newGame(1)
    s.parties.player.budget = 10
    expect(planAction(s, { actionId: 'rally', districtId: 'center', staffId: 'volkov' }).ok).toBe(false)
  })

  it('каждую неделю опрос, в полночь после 84-го дня — выборы', () => {
    const end = advance(newGame(7), ELECTION_DAY * DAY)
    expect(end.polls.length).toBe(ELECTION_DAY) // по опросу на утро каждого дня
    expect(end.result).not.toBeNull()
    expect(end.day).toBe(ELECTION_DAY)
  })
})

describe('публикация в СМИ: город или район', () => {
  const aware = (s: GameState, d: string) => s.opinions[d].middle.player.awareness

  it('районная — дешевле вдвое, на четверть быстрее и действует только на свой район', () => {
    const start = newGame(1)
    const local = plan(start, { actionId: 'adsLocal', districtId: 'south', staffId: 'sokolova' })
    expect(start.parties.player.budget - local.parties.player.budget).toBe(45_000)

    const minutes = DAY + 6 * HOUR + 5 // 18 рабочих часов: день 1 (12 ч) + 6 ч дня 2
    const done = advance(local, minutes)
    // контроль: та же партия без публикации (события дня и соперники те же — seed один)
    const control = advance(start, minutes)
    expect(staffTask(done, 'sokolova')).toBeNull()
    expect(aware(done, 'south')).toBeGreaterThan(aware(control, 'south'))
    expect(aware(done, 'north')).toBe(aware(control, 'north'))
  })

  it('районная публикация требует выбрать район', () => {
    expect(planAction(newGame(1), { actionId: 'adsLocal', districtId: null, staffId: 'sokolova' }).ok).toBe(false)
  })

  it('городская — действует на все районы', () => {
    const start = newGame(1)
    const done = advance(plan(start, { actionId: 'ads', districtId: null, staffId: 'sokolova' }), 2 * DAY)
    expect(aware(done, 'south')).toBeGreaterThan(aware(start, 'south'))
    expect(aware(done, 'north')).toBeGreaterThan(aware(start, 'north'))
  })
})

describe('смена позиции партии (ползунок «Левые — Правые»)', () => {
  const symp = (s: GameState) => s.opinions.center.middle.player.sympathy

  it('сдвиг меняет позицию и стоит симпатии пропорционально размеру', () => {
    const start = newGame(1)
    const r = shiftPosition(start, -0.2)
    if (!r.ok) throw new Error(r.error)
    expect(r.state.parties.player.economy).toBeCloseTo(-0.2)
    expect(symp(r.state)).toBeCloseTo(symp(start) * (1 - 0.25 * 0.2)) // −5%
    expect(r.state.log.at(-1)!.text).toContain('влево')
  })

  it('частые повороты дороже: второй такой же сдвиг подряд стоит больше', () => {
    const first = shiftPosition(newGame(1), -0.2)
    if (!first.ok) throw new Error(first.error)
    expect(positionPenalty(first.state, 0)).toBeGreaterThan(positionPenalty(newGame(1), -0.2))
  })

  it('усталость от поворота проходит со временем', () => {
    const r = shiftPosition(newGame(1), 0.3)
    if (!r.ok) throw new Error(r.error)
    const later = advance(r.state, 14 * DAY)
    expect(later.positionStrain).toBeLessThan(r.state.positionStrain / 3)
  })

  it('позиция ограничена −1…+1 и шагом ползунка; без изменения — ошибка', () => {
    const r = shiftPosition(newGame(1), 1.7)
    if (!r.ok) throw new Error(r.error)
    expect(r.state.parties.player.economy).toBe(1)
    expect(shiftPosition(newGame(1), 0.01).ok).toBe(false)
  })

  it('новая позиция влияет на будущие акции: ближе к рабочим — рабочие принимают лучше', () => {
    const left = shiftPosition(newGame(1), -0.6)
    if (!left.ok) throw new Error(left.error)
    const gain = (s: GameState) => {
      const before = s.opinions.industrial.workers.player.sympathy
      const after = advance(plan(s, { actionId: 'canvass', districtId: 'industrial', staffId: 'petrov' }), 12 * HOUR + 5)
      return after.opinions.industrial.workers.player.sympathy - before
    }
    expect(gain(left.state)).toBeGreaterThan(gain(newGame(1)))
  })
})

describe('ежедневный опрос', () => {
  it('новый опрос появляется ровно в 8:00 каждого дня', () => {
    let s = newGame(3)
    expect(s.polls.map((p) => p.day)).toEqual([1])
    s = advance(s, DAY - 5) // день 2, 07:55
    expect(s.polls).toHaveLength(1)
    s = advance(s, 5) // 08:00
    expect(s.polls.map((p) => p.day)).toEqual([1, 2])
    expect(s.polls[1].week).toBe(1)
  })

  it('в ленту событий опрос попадает раз в неделю (по понедельникам)', () => {
    const s = advance(newGame(3), 15 * DAY) // утро 16-го дня
    const pollLogs = s.log.filter((e) => e.kind === 'poll')
    expect(pollLogs.map((e) => e.day)).toEqual([8, 15])
    expect(pollLogs[0].text).toContain('за неделю')
  })
})

describe('усталость сотрудников', () => {
  const stressOf = (s: GameState, id: string) => s.staff.find((st) => st.id === id)!.stress

  /** Петров каждый день делает обход (12 ч = ровно рабочий день). */
  function workDays(s: GameState, days: number) {
    for (let i = 0; i < days; i++) {
      s.parties.player.budget = 1e9
      s = advance(plan(s, { actionId: 'canvass', districtId: 'center', staffId: 'petrov' }), DAY)
    }
    return s
  }

  it('штраф: 0 без стресса, 60% через 14 дней, есть потолок', () => {
    expect(fatiguePenalty(0)).toBe(0)
    expect(fatiguePenalty(14)).toBeCloseTo(0.6)
    expect(fatiguePenalty(5)).toBeLessThan(0.1)
    expect(fatiguePenalty(100)).toBeLessThanOrEqual(0.8)
  })

  it('каждый рабочий день добавляет стресс, бездельники не устают', () => {
    const s = workDays(newGame(1), 3)
    expect(stressOf(s, 'petrov')).toBe(3)
    expect(stressOf(s, 'volkov')).toBe(0)
  })

  it('каждые сутки отдыха снимают 10% усталости', () => {
    let s = workDays(newGame(1), 6)
    expect(stressOf(s, 'petrov')).toBe(6)
    s = advance(s, DAY)
    expect(stressOf(s, 'petrov')).toBeCloseTo(5.4)
    s = advance(s, DAY)
    expect(stressOf(s, 'petrov')).toBeCloseTo(4.86)
  })

  it('уставший сотрудник работает хуже', () => {
    const tired = workDays(newGame(1), 14)
    const fresh = structuredClone(tired)
    fresh.staff.find((st) => st.id === 'petrov')!.stress = 0
    const gain = (s: GameState) => {
      const before = s.opinions.north.workers.player.sympathy
      const after = advance(plan(s, { actionId: 'canvass', districtId: 'north', staffId: 'petrov' }), DAY)
      return after.opinions.north.workers.player.sympathy - before
    }
    const ratio = gain(tired) / gain(fresh)
    expect(ratio).toBeGreaterThan(0.3)
    expect(ratio).toBeLessThan(0.5) // штраф ~60% (стресс 14)
  })
})

describe('заголовки статей', () => {
  it('после публикации в СМИ в ленте выходит статья в духе партии', () => {
    let s = plan(newGame(1), { actionId: 'adsLocal', districtId: 'north', staffId: 'sokolova' })
    s = advance(s, 3 * DAY)
    const ours = s.log.filter((e) => e.kind === 'press' && e.party === 'player')
    expect(ours).toHaveLength(1)
    expect(ours[0].text).toContain('Городской портал')
    expect(ours[0].text).not.toContain('{')
  })

  it('соперники тоже публикуются, и заголовки не повторяются подряд', () => {
    const s = advance(newGame(5), 20 * DAY)
    const rivals = s.log.filter((e) => e.kind === 'press' && e.party !== 'player')
    expect(rivals.length).toBeGreaterThan(0)
    for (let i = 1; i < rivals.length; i++) expect(rivals[i].text).not.toBe(rivals[i - 1].text)
  })
})

describe('старт кампании', () => {
  it('до запуска времени у соперников нет заданий, после первого шага — появляются', () => {
    const s = newGame(1)
    expect(s.tasks).toHaveLength(0)
    const later = [1, 2, 3, 4, 5].map((seed) => advance(newGame(seed), 5))
    expect(later.some((g) => g.tasks.some((t) => t.partyId !== 'player'))).toBe(true)
  })
})

describe('найм сотрудников', () => {
  it('на рынке есть кандидаты: без главы штаба, с должностью по навыкам и свободными портретами', () => {
    const s = newGame(3)
    expect(s.candidates.length).toBe(4)
    const photos = new Set(s.staff.map((x) => x.photo))
    for (const c of s.candidates) {
      expect(c.role).not.toBe('Глава штаба')
      expect(photos.has(c.photo)).toBe(false)
      expect(c.name.endsWith('а')).toBe(c.photo.endsWith('-f'))
      if (c.role === 'Лидер мнений') expect(c.skills.oratory).toBeGreaterThanOrEqual(75)
    }
    expect(newGame(3).candidates).toEqual(s.candidates)
  })

  it('должность: сильный оратор — лидер мнений, слабее — агитатор', () => {
    expect(roleFor({ oratory: 80, organization: 50, media: 40 })).toBe('Лидер мнений')
    expect(roleFor({ oratory: 70, organization: 50, media: 40 })).toBe('Агитатор')
    expect(roleFor({ oratory: 50, organization: 80, media: 40 })).toBe('Координатор')
    expect(roleFor({ oratory: 50, organization: 40, media: 80 })).toBe('Пресс-секретарь')
  })

  it('найм: подъёмные списываются, сотрудник сразу может работать, кандидат уходит с рынка', () => {
    const s = newGame(3)
    const c = s.candidates[0]
    const r = hireStaff(s, c.id)
    if (!r.ok) throw new Error(r.error)
    expect(r.state.staff).toHaveLength(5)
    expect(r.state.candidates.some((x) => x.id === c.id)).toBe(false)
    expect(r.state.parties.player.budget).toBe(s.parties.player.budget - hireFee(c.salary))
    expect(planAction(r.state, { actionId: 'canvass', districtId: 'south', staffId: c.id }).ok).toBe(true)
    expect(hireStaff(r.state, c.id).ok).toBe(false)
  })

  it('мест в штабе не больше MAX_STAFF, без денег не нанять', () => {
    const s = newGame(3)
    const full = { ...s, staff: Array.from({ length: MAX_STAFF }, (_, i) => ({ ...s.staff[0], id: `x${i}` })) }
    expect(hireStaff(full, s.candidates[0].id).ok).toBe(false)
    const poor = structuredClone(s)
    poor.parties.player.budget = 0
    expect(hireStaff(poor, s.candidates[0].id).ok).toBe(false)
  })

  it('кандидаты обновляются каждую неделю, найм не меняет ход кампании соперников', () => {
    const s = newGame(3)
    const week2 = advance(s, 7 * DAY)
    expect(week2.candidates.map((c) => c.id)).not.toEqual(s.candidates.map((c) => c.id))
    const r = hireStaff(s, s.candidates[0].id)
    if (!r.ok) throw new Error(r.error)
    const rivals = (g: GameState) => g.tasks.filter((t) => t.partyId !== 'player').map((t) => t.id)
    expect(rivals(advance(r.state, 3 * DAY))).toEqual(rivals(advance(s, 3 * DAY)))
  })
})

describe('увольнение', () => {
  it('платим выходное пособие, задания из плана убираются; главу штаба и занятого не уволить', () => {
    const s0 = newGame(3)
    expect(fireStaff(s0, 'volkov').ok).toBe(false)
    const s = schedule(s0, { actionId: 'canvass', districtId: 'south', staffId: 'petrov', startWork: dayStartWork(2) })
    const r = fireStaff(s, 'petrov')
    if (!r.ok) throw new Error(r.error)
    expect(r.state.staff.some((x) => x.id === 'petrov')).toBe(false)
    expect(r.state.schedule).toHaveLength(0)
    const petrov = s.staff.find((x) => x.id === 'petrov')!
    expect(r.state.parties.player.budget).toBe(s.parties.player.budget - fireFee(petrov.salary))
    const busy = plan(s0, { actionId: 'canvass', districtId: 'south', staffId: 'kuznetsova' })
    expect(fireStaff(busy, 'kuznetsova').ok).toBe(false)
    // после увольнения время идёт без ошибок
    expect(() => advance(r.state, 3 * DAY)).not.toThrow()
  })
})
