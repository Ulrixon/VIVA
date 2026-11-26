/** Controlled Builder fields; the parent owns loading, saving, and the saved snapshot. */
export interface ExamSettingsValue {
  dueAtLocal: string
  isPublished: boolean
  graderIds: string[]
}

export interface ExamSettingsSnapshot {
  dueAt: string | null
  isPublished: boolean
  graderIds: string[]
  updatedAt?: string
}

/** Proposed settings fields to merge into Anil's shared exam-save payload. */
export interface ExamSettingsPayload {
  due_at: string | null
  is_published: boolean
  grader_ids: string[]
  /** Required by the proposed update API; supplied when the saved snapshot has a revision. */
  expected_updated_at?: string
}

export interface GraderOption {
  id: string
  label: string
  courseRole: 'instructor' | 'ta'
}

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
const SERVER_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function realCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1 || month < 1 || month > 12 || day < 1) return false
  const monthEnd = new Date(0)
  monthEnd.setUTCFullYear(year, month, 0)
  return day <= monthEnd.getUTCDate()
}

function serverInstant(iso: string): Date {
  const match = SERVER_DATE_TIME.exec(iso)
  if (
    !match ||
    !realCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])) ||
    Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59
  ) {
    throw new Error('The saved due date is invalid. Reload the exam before saving.')
  }
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) {
    throw new Error('The saved due date is invalid. Reload the exam before saving.')
  }
  return date
}

/** Compare PostgreSQL timestamps across UTC offsets without losing their last three digits. */
export function examTimestampMicros(iso: string): bigint {
  const millis = serverInstant(iso).getTime()
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? ''
  return BigInt(millis) * 1000n + BigInt(fraction.padEnd(6, '0').slice(3))
}

export function settingsMatchPayload(saved: ExamSettingsSnapshot, sent: ExamSettingsPayload): boolean {
  const sameDue = saved.dueAt === null || sent.due_at === null ? saved.dueAt === sent.due_at
    : examTimestampMicros(saved.dueAt) === examTimestampMicros(sent.due_at)
  return sameDue && saved.isPublished === sent.is_published && saved.graderIds.length === sent.grader_ids.length &&
    saved.graderIds.every(id => sent.grader_ids.includes(id))
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function dueAtToLocalInput(iso: string | null): string {
  if (iso === null) return ''
  const date = serverInstant(iso)
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function sameLocalMinute(first: Date, second: Date): boolean {
  return first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() && first.getDate() === second.getDate() &&
    first.getHours() === second.getHours() && first.getMinutes() === second.getMinutes()
}

function ambiguousLocalTime(date: Date): boolean {
  // Adjacent offsets cover ordinary one-hour and half-hour DST overlaps.
  // Do not silently choose the browser's first occurrence of an edited wall time.
  for (const hours of [-48, -24, 24, 48]) {
    const adjacent = new Date(date.getTime() + hours * 60 * 60 * 1000)
    const difference = adjacent.getTimezoneOffset() - date.getTimezoneOffset()
    if (difference !== 0 && sameLocalMinute(date, new Date(date.getTime() + difference * 60 * 1000))) {
      return true
    }
  }
  return false
}

export function localDueAtToUtc(input: string, savedIso: string | null = null): string | null {
  if (input === '') return null
  if (savedIso !== null && input === dueAtToLocalInput(savedIso)) {
    // Preserve the exact server value, including seconds/microseconds and the
    // second occurrence of a DST-overlap minute that datetime-local cannot encode.
    return savedIso
  }

  const match = LOCAL_DATE_TIME.exec(input)
  if (
    !match || !realCalendarDate(Number(match[1]), Number(match[2]), Number(match[3])) ||
    Number(match[4]) > 23 || Number(match[5]) > 59
  ) {
    throw new Error('Choose a valid due date and time.')
  }
  const date = new Date(`${input}:00`)
  if (
    !Number.isFinite(date.getTime()) || date.getFullYear() !== Number(match[1]) ||
    date.getMonth() + 1 !== Number(match[2]) || date.getDate() !== Number(match[3]) ||
    date.getHours() !== Number(match[4]) || date.getMinutes() !== Number(match[5])
  ) {
    throw new Error('This local time does not exist because the clocks change. Choose another time.')
  }
  if (ambiguousLocalTime(date)) {
    throw new Error('This local time occurs twice because the clocks change. Choose another time.')
  }
  return date.toISOString()
}

export function dueDateError(input: string, savedIso: string | null = null): string | null {
  try {
    localDueAtToUtc(input, savedIso)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : 'Choose a valid due date and time.'
  }
}

export function examSettingsFromSnapshot(snapshot: ExamSettingsSnapshot): ExamSettingsValue {
  return {
    dueAtLocal: dueAtToLocalInput(snapshot.dueAt),
    isPublished: snapshot.isPublished,
    graderIds: [...snapshot.graderIds],
  }
}

export function graderSelectionError(ids: readonly string[], options: readonly GraderOption[]): string | null {
  if (ids.some((id) => !UUID.test(id))) return 'A selected grader ID is invalid. Reload the course graders.'
  if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) {
    return 'A grader is selected more than once. Check the assignments.'
  }
  const eligible = new Set(options.map((option) => option.id.toLowerCase()))
  if (ids.some((id) => !eligible.has(id.toLowerCase()))) {
    return 'A selected grader is no longer available for this course. Remove that assignment or reload the graders.'
  }
  return null
}

export function toggleGraderSelection(ids: readonly string[], id: string): string[] {
  return ids.some((selected) => selected.toLowerCase() === id.toLowerCase())
    ? ids.filter((selected) => selected.toLowerCase() !== id.toLowerCase())
    : [...ids, id]
}

export function examSettingsToPayload(
  value: ExamSettingsValue,
  options: readonly GraderOption[],
  saved: ExamSettingsSnapshot | null = null,
): ExamSettingsPayload {
  const graderError = graderSelectionError(value.graderIds, options)
  if (graderError) throw new Error(graderError)
  return {
    due_at: localDueAtToUtc(value.dueAtLocal, saved?.dueAt ?? null),
    is_published: value.isPublished,
    grader_ids: value.graderIds.map((id) => id.toLowerCase()),
    ...(saved?.updatedAt !== undefined ? { expected_updated_at: saved.updatedAt } : {}),
  }
}

export function localTimeZoneLabel(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your device time zone'
}
