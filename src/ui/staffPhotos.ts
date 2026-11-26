// Портреты сотрудников. Сначала ищем личную картинку src/assets/avatars/<id сотрудника>.<png|jpg|jpeg|webp>
// (например volkov.jpg), иначе — портрет из пака src/assets/avatars/pack/<staff.photo>.jpg.
// Если нет ни того, ни другого — в карточке показываются инициалы.
const toMap = (files: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace(/\.\w+$/, ''), url]))

const PERSONAL = toMap(
  import.meta.glob('../assets/avatars/*.{png,jpg,jpeg,webp}', { eager: true, import: 'default', query: '?url' }) as Record<string, string>,
)
const PACK = toMap(
  import.meta.glob('../assets/avatars/pack/*.{png,jpg,jpeg,webp}', { eager: true, import: 'default', query: '?url' }) as Record<string, string>,
)

/** URL портрета сотрудника (или кандидата) либо null, если картинки нет. */
export const staffPhoto = (staff: { id: string; photo: string }): string | null =>
  PERSONAL[staff.id] ?? PACK[staff.photo] ?? null
