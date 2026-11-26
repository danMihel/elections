// Мероприятия на карте: что сейчас идёт в районах (наши задания и задания соперников).
import { DoorOpen, Megaphone, Newspaper } from 'lucide-vue-next'
import { ACTIONS } from '../sim/data'
import type { ActionId, GameState, PartyId, Task } from '../sim/types'

/** Иконка мероприятия по типу действия. */
export const ACTION_ICONS: Record<ActionId, typeof Megaphone> = {
  rally: Megaphone,
  canvass: DoorOpen,
  ads: Newspaper,
  adsLocal: Newspaper,
}

/** Порядок партий в списках: сначала мы, потом соперники. */
const PARTY_ORDER: Record<PartyId, number> = { player: 0, labor: 1, business: 2 }
const byParty = (a: Task, b: Task) => PARTY_ORDER[a.partyId] - PARTY_ORDER[b.partyId] || a.id - b.id

/** Мероприятия, идущие в районе (только районные; городские — см. cityWideTasks). */
export const districtTasks = (state: GameState, districtId: string) =>
  state.tasks.filter((t) => t.districtId === districtId).sort(byParty)

/** Мероприятия на весь город (публикации в СМИ). */
export const cityWideTasks = (state: GameState) =>
  state.tasks.filter((t) => ACTIONS[t.actionId].scope === 'city').sort(byParty)
