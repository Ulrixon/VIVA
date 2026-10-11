import { describe, expect, it } from 'vitest'
import { isVtEmail } from './signup'

describe('isVtEmail', () => {
  it.each(['hokie@vt.edu', 'Hokie@VT.EDU', '  hokie@vt.edu  '])('accepts %j', (email) => {
    expect(isVtEmail(email)).toBe(true)
  })

  it.each(['hokie@gmail.com', 'hokie@vt.edu.evil.com', 'hokie@evt.edu', '@vt.edu', 'hokie@', ''])(
    'rejects %j',
    (email) => {
      expect(isVtEmail(email)).toBe(false)
    },
  )
})
