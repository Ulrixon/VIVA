export interface RecognitionAlternativeLike { readonly transcript: string }
export interface RecognitionResultLike {
  readonly isFinal: boolean
  readonly length: number
  readonly [index: number]: RecognitionAlternativeLike
}
export interface RecognitionResultListLike {
  readonly length: number
  readonly [index: number]: RecognitionResultLike
}
export interface RecognitionResultEventLike {
  readonly resultIndex?: number
  readonly results: RecognitionResultListLike
}
export interface RecognitionErrorEventLike { readonly error: string }
export interface RecognitionLike {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onend: (() => void) | null
  onresult: ((event: RecognitionResultEventLike) => void) | null
  onerror: ((event: RecognitionErrorEventLike) => void) | null
  start(): void
  stop(): void
  abort(): void
}
export type RecognitionConstructor = new () => RecognitionLike
export interface RecognitionEnvironment {
  readonly isSecureContext?: boolean
  readonly SpeechRecognition?: RecognitionConstructor
  readonly webkitSpeechRecognition?: RecognitionConstructor
}

export interface SpeechRecognitionSnapshot {
  readonly supported: boolean
  readonly status: 'unsupported' | 'idle' | 'starting' | 'listening' | 'stopping' | 'error'
  readonly transcript: string
  readonly interimTranscript: string
  readonly error: string | null
}
export interface SpeechRecognitionControls extends SpeechRecognitionSnapshot {
  start(): boolean
  stop(): void
  cancel(): void
  reset(): void
}
export interface SpeechRecognitionController {
  getSnapshot(): SpeechRecognitionSnapshot
  getServerSnapshot(): SpeechRecognitionSnapshot
  subscribe(listener: () => void): () => void
  start(): boolean
  stop(): void
  cancel(): void
  reset(): void
}

export const SPEECH_START_TIMEOUT_MS = 15_000
export const SPEECH_STOP_TIMEOUT_MS = 3_000
const UNSUPPORTED: SpeechRecognitionSnapshot = Object.freeze({
  supported: false, status: 'unsupported', transcript: '', interimTranscript: '', error: null,
})

function browserEnvironment(): RecognitionEnvironment | null {
  return typeof window === 'undefined' ? null : window as unknown as RecognitionEnvironment
}

function recognitionConstructor(environment: RecognitionEnvironment | null): RecognitionConstructor | null {
  try {
    if (!environment || environment.isSecureContext === false) return null
    if (typeof environment.SpeechRecognition === 'function') return environment.SpeechRecognition
    if (typeof environment.webkitSpeechRecognition === 'function') return environment.webkitSpeechRecognition
  } catch { /* Browser feature access may be restricted by policy. */ }
  return null
}

function abort(recognition: RecognitionLike): void {
  try { recognition.abort() } catch { /* Already ended/not started; no retry loop. */ }
}

function recognitionError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed': return 'Microphone access was denied or blocked. You can keep typing.'
    case 'audio-capture': return 'No usable microphone is available. You can keep typing.'
    case 'no-speech': return 'No speech was detected. Hold the button to try again, or keep typing.'
    case 'network': return 'The browser speech service is unavailable. You can keep typing.'
    case 'language-not-supported': return 'This speech language is not supported by your browser. You can keep typing.'
    case 'aborted': return 'Speech recognition stopped. Hold the button to try again, or keep typing.'
    default: return 'Speech recognition could not complete. You can keep typing.'
  }
}

function exceptionMessage(error: unknown): string {
  if (error instanceof Error && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
    return recognitionError('not-allowed')
  }
  return 'Speech recognition could not start or stop. Release the button and try again, or keep typing.'
}

interface Session {
  readonly recognition: RecognitionLike
  readonly finals: Map<number, string>
  requested: boolean
  timer: ReturnType<typeof setTimeout> | null
}

/**
 * Browser-only dictation lifecycle, not grading, app transcription or storage.
 * Creating/subscribing never opens the microphone; only explicit start does.
 */
export function createSpeechRecognitionController({
  lang = 'en-US', environment = browserEnvironment(),
}: { lang?: string; environment?: RecognitionEnvironment | null } = {}): SpeechRecognitionController {
  const Constructor = recognitionConstructor(environment)
  let snapshot: SpeechRecognitionSnapshot = Constructor
    ? Object.freeze({ ...UNSUPPORTED, supported: true, status: 'idle' }) : UNSUPPORTED
  let current: Session | null = null
  const listeners = new Set<() => void>()

  function update(changes: Partial<SpeechRecognitionSnapshot>): void {
    const next = Object.freeze({ ...snapshot, ...changes })
    if ((Object.keys(next) as (keyof SpeechRecognitionSnapshot)[]).every((key) => next[key] === snapshot[key])) return
    snapshot = next
    for (const listener of listeners) listener()
  }

  function retire(session: Session): void {
    if (session.timer !== null) clearTimeout(session.timer)
    session.timer = null
    session.requested = false
    // A permission/start event may arrive after an early abort. Keep a tiny
    // late-start guard so that retired instances cannot begin listening then.
    const recognition = session.recognition
    recognition.onstart = () => abort(recognition)
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    if (current === session) current = null
  }

  function fail(session: Session, message: string): void {
    if (current !== session) return
    retire(session)
    abort(session.recognition)
    update({ status: 'error', error: message, interimTranscript: '' })
  }

  function cancel(): void {
    if (current) {
      const session = current
      retire(session)
      abort(session.recognition)
    }
    update({ status: Constructor ? 'idle' : 'unsupported', error: null, interimTranscript: '' })
  }

  function start(): boolean {
    if (!Constructor || current) return false
    let recognition: RecognitionLike
    try {
      recognition = new Constructor()
      recognition.continuous = true
      recognition.interimResults = true
      recognition.lang = lang
    } catch (error) {
      update({ status: 'error', error: exceptionMessage(error), interimTranscript: '' })
      return false
    }
    const session: Session = { recognition, finals: new Map(), requested: true, timer: null }
    current = session
    recognition.onstart = () => {
      if (current !== session || !session.requested) { abort(recognition); return }
      if (snapshot.status !== 'starting') return
      if (session.timer !== null) clearTimeout(session.timer)
      session.timer = null
      update({ status: 'listening' })
    }
    recognition.onresult = (event) => {
      if (current !== session || !['listening', 'stopping'].includes(snapshot.status)) return
      try {
        const interim: string[] = []
        const { results } = event
        if (!Number.isSafeInteger(results.length) || results.length < 0 || results.length > 1000) throw new Error('Invalid result list')
        for (let index = 0; index < results.length; index += 1) {
          const result = results[index]
          if (typeof result?.isFinal !== 'boolean' || typeof result[0]?.transcript !== 'string') throw new Error('Invalid result')
          const text = result[0].transcript.trim()
          if (result.isFinal) session.finals.set(index, text)
          else interim.push(text)
        }
        // Results are cumulative; overwrite interim hypotheses and replace
        // final slots rather than appending the same text on every event.
        const transcript = [...session.finals.values()].filter(Boolean).join(' ')
        const interimTranscript = interim.filter(Boolean).join(' ')
        if (transcript.length + interimTranscript.length > 20_000) throw new Error('Transcript limit')
        update({ transcript, interimTranscript })
      } catch {
        fail(session, 'The speech result could not be read. The last final transcript was kept; you can keep typing.')
      }
    }
    recognition.onerror = (event) => { if (current === session) fail(session, recognitionError(event.error)) }
    recognition.onend = () => {
      if (current !== session) return
      retire(session)
      update({ status: 'idle', error: null, interimTranscript: '' })
    }
    session.timer = setTimeout(() => fail(session,
      'The microphone did not become ready. Release the button and try again, or keep typing.'), SPEECH_START_TIMEOUT_MS)
    update({ status: 'starting', transcript: '', interimTranscript: '', error: null })
    // A synchronous subscriber may cancel the hold before start is reached.
    if (current !== session || !session.requested) return false
    try { recognition.start() } catch (error) { fail(session, exceptionMessage(error)); return false }
    return current === session
  }

  function stop(): void {
    const session = current
    if (!session) return
    if (snapshot.status === 'starting') { cancel(); return }
    if (snapshot.status !== 'listening') return
    session.requested = false
    session.timer = setTimeout(() => fail(session,
      'Speech recognition did not finish. The last final transcript was kept; you can keep typing.'), SPEECH_STOP_TIMEOUT_MS)
    update({ status: 'stopping' })
    if (current !== session) return
    try { session.recognition.stop() } catch (error) { fail(session, exceptionMessage(error)) }
  }

  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => UNSUPPORTED,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    start, stop, cancel,
    reset() { cancel(); update({ transcript: '', interimTranscript: '', error: null }) },
  }
}
