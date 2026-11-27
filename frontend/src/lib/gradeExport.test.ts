import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { checkExport, createGradeExportApi, exportErrorMessage, exportFilename, saveFile } from './gradeExport'

const CANVAS = 'Student,ID,SIS User ID,SIS Login ID,Section,Oral exam 1\r\nPoints Possible,,,,,17.5\r\nAaron,,,aaron,,14.5\r\n'
const COMMENTS = '﻿Student,Email,SIS User ID,SIS Login ID,Score,Points Possible,Comment\r\n'
const blob = (text: string) => new Blob([text], { type: 'text/csv;charset=utf-8' })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('grade export download', () => {
  it('names files like the backend', () => {
    expect(exportFilename('9007199254740993', 'canvas')).toBe('viva-exam-9007199254740993-canvas.csv')
    expect(exportFilename('7', 'comments')).toBe('viva-exam-7-comments.csv')
  })

  it('accepts each layout by its header line, byte order mark included', async () => {
    const canvas = blob(CANVAS)
    expect(await checkExport(canvas, 'canvas')).toBe(canvas)
    const comments = blob(COMMENTS)
    expect(await checkExport(comments, 'comments')).toBe(comments)
  })

  it.each([
    ['an empty file', '', 'canvas'],
    ['the wrong layout', CANVAS, 'comments'],
    ['an HTML page', '<!doctype html><title>Error</title>', 'canvas'],
    ['JSON', '{"detail":"x"}', 'canvas'],
  ] as const)('refuses %s', async (_, text, format) => {
    await expect(checkExport(blob(text), format)).rejects.toMatchObject({ status: 503 })
  })

  it('asks GET /ExportGrades for the chosen layout', async () => {
    const client = { getCsv: vi.fn().mockResolvedValue(blob(CANVAS)) }
    const signal = new AbortController().signal
    await createGradeExportApi(client).download('7', 'canvas', signal)
    expect(client.getCsv).toHaveBeenCalledWith('/ExportGrades', signal, { exam_id: '7', format: 'canvas' })
    await expect(createGradeExportApi(client).download('0', 'canvas')).rejects.toThrow()
    expect(client.getCsv).toHaveBeenCalledTimes(1)
  })

  it('saves through a temporary link and releases the object URL', () => {
    vi.useFakeTimers()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:synthetic')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const link = { href: '', download: '', rel: '', style: { display: '' }, click: vi.fn(), remove: vi.fn() }
    const doc = { createElement: vi.fn(() => link), body: { append: vi.fn() } } as unknown as Document
    const file = blob(CANVAS)
    saveFile(file, 'viva-exam-7-canvas.csv', doc)
    expect(create).toHaveBeenCalledWith(file)
    expect(link).toMatchObject({ href: 'blob:synthetic', download: 'viva-exam-7-canvas.csv', rel: 'noopener' })
    expect(link.click).toHaveBeenCalledTimes(1); expect(link.remove).toHaveBeenCalledTimes(1)
    expect(revoke).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30_000)
    expect(revoke).toHaveBeenCalledWith('blob:synthetic')
  })

  it('explains failures', () => {
    expect(exportErrorMessage(new ApiClientError(409, 'x'))).toContain('not approved')
    expect(exportErrorMessage(new ApiClientError(403, 'x'))).toContain('Only an instructor')
    expect(exportErrorMessage(new ApiClientError(503, 'The downloaded file could not be verified. Try again later.'))).toContain('could not be verified')
    expect(exportErrorMessage(new TypeError('offline'))).toContain('could not be downloaded')
  })
})
