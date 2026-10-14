import { describe, expect, it } from 'vitest'
import { isVtEmail, parseCode } from './signup'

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

describe('parseCode', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    [' 123456\n', '123456'],
  ])('accepts %j', (input, code) => {
    expect(parseCode(input)).toBe(code)
  })

  it.each(['12345', '1234567', '12a456', ''])('rejects %j', (input) => {
    expect(parseCode(input)).toBeNull()
  })
})
