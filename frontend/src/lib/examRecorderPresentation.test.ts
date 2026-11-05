import { describe, expect, it } from 'vitest'
import { recordingSize, recordingTime } from './examRecorderPresentation'

describe('recording metadata presentation', () => {
  it.each([[0, '00:00'], [15999, '00:15'], [60000, '01:00'], [3723456, '62:03'], [-1, '00:00'], [NaN, '00:00']])('formats elapsed %s as %s', (input, expected) => {
    expect(recordingTime(Number(input))).toBe(expected)
  })
  it('labels file sizes with binary units, without pretending they were uploaded', () => {
    expect(recordingSize(1024)).toBe('1.0 KiB')
    expect(recordingSize(1572864)).toBe('1.5 MiB')
  })
})
