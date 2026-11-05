import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { isSubmissionId } from '../lib/submissionPlaybackApi'

/** Optional direct-ID navigation, shared by real and mock review pages. */
export default function SubmissionOpenForm({ initialId = '', disabled = false, onOpen }: {
  initialId?: string; disabled?: boolean; onOpen: (submissionId: string) => void
}) {
  const inputId = useId()
  const [value, setValue] = useState(initialId)
  const [invalid, setInvalid] = useState(false)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled) return
    const candidate = value.trim()
    if (!isSubmissionId(candidate)) { setInvalid(true); return }
    setInvalid(false)
    onOpen(candidate)
  }
  return <form className="submission-details__open" onSubmit={submit} noValidate>
    <div><label htmlFor={inputId}>Submission ID</label>
      <input id={inputId} value={value} inputMode="numeric" autoComplete="off" maxLength={19}
        disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={invalid ? `${inputId}-error` : undefined}
        onChange={(event) => { setValue(event.target.value); setInvalid(false) }} placeholder="e.g. 21" />
      {invalid && <p id={`${inputId}-error`} role="alert">Enter a positive submission ID, using digits only.</p>}</div>
    <button type="submit" disabled={disabled}>Open submission</button>
  </form>
}
