import { describe, expect, it, vi } from 'vitest'
import {
  isValidStudentListEmail,
  isValidStudentListExamId,
  parseStudentListCsv,
  readStudentListFile,
  studentListPayload,
} from './studentListCsv'
import { STUDENT_LIST_MAX_BYTES, STUDENT_LIST_MAX_ROWS } from './studentListTypes'
import type { StudentListPreview } from './studentListTypes'

const email = 'viva.mock.student@vt.edu'
const otherEmail = 'viva.mock.other@vt.edu'
const validCsv = `email,full_name,sis_user_id\n${email},Synthetic Student,MOCK-1`

function issues(preview: StudentListPreview): string[] {
  return [...preview.errors, ...preview.rows.flatMap((row) => row.errors)]
}

function preview(): StudentListPreview {
  return parseStudentListCsv(validCsv)
}

function file(bytes: Uint8Array, overrides: Partial<File> = {}): File {
  return {
    name: 'synthetic-students.csv', type: 'text/csv', size: bytes.byteLength,
    arrayBuffer: vi.fn(async () => bytes.slice().buffer), ...overrides,
  } as unknown as File
}

describe('provisional CSV parsing', () => {
  it('trims values/headers, normalizes email case, and emits no blank optional fields', () => {
    const result = parseStudentListCsv(` email , full_name , sis_user_id \r\n VIVA.Mock.Student@VT.EDU , Synthetic Student , MOCK-1 \r\n${otherEmail}, ,`)
    expect(result.errors).toEqual([])
    expect(result.rows).toEqual([
      { rowNumber: 2, student: { email, full_name: 'Synthetic Student', sis_user_id: 'MOCK-1' }, errors: [] },
      { rowNumber: 3, student: { email: otherEmail }, errors: [] },
    ])
  })

  it('allows email-only and reordered optional headers', () => {
    expect(parseStudentListCsv(`email\n${email}`).rows[0].student).toEqual({ email })
    const result = parseStudentListCsv(`sis_user_id,email,full_name\nMOCK-2,${email},Synthetic`)
    expect(issues(result)).toEqual([])
    expect(result.rows[0].student).toEqual({ email, full_name: 'Synthetic', sis_user_id: 'MOCK-2' })
  })

  it('supports a leading UTF-8 BOM and quoted headers, commas, and doubled quotes', () => {
    const result = parseStudentListCsv(`\uFEFF"email","full_name"\n"${email}","Synthetic, ""Student"""`)
    expect(issues(result)).toEqual([])
    expect(result.rows[0]).toEqual({ rowNumber: 2, student: { email, full_name: 'Synthetic, "Student"' }, errors: [] })
  })

  it.each(['\n', '\r\n', '\r'])('counts physical CSV lines with %j line endings', (ending) => {
    const result = parseStudentListCsv(`email,full_name${ending}${email},"Synthetic${ending}Student"${ending}${otherEmail},Other`)
    expect(result.errors).toEqual([])
    expect(result.rows.map((row) => row.rowNumber)).toEqual([2, 4])
    // The tokenizer supports multiline CSV, but roster fields reject controls.
    expect(result.rows[0].errors).toEqual(['full_name must not contain control characters or invalid Unicode.'])
    expect(result.rows[1].errors).toEqual([])
    expect(() => studentListPayload('42', result)).toThrow(/row errors/)
  })

  it('ignores physically blank lines without changing record start-line feedback', () => {
    const result = parseStudentListCsv(`\nemail\n\n${email}\n \n${otherEmail}\n`)
    expect(issues(result)).toEqual([])
    expect(result.rows.map((row) => row.rowNumber)).toEqual([4, 6])
  })

  it('accepts EOF without a newline and spaces after a closing quote', () => {
    const result = parseStudentListCsv(`email,full_name\n"${email}" ,"Synthetic Student" `)
    expect(issues(result)).toEqual([])
    expect(result.rows[0].student).toEqual({ email, full_name: 'Synthetic Student' })
  })

  it.each([
    ['', /email header/],
    ['\n \n', /email header/],
    ['email', /at least one student/],
    ['email\r\n\r\n', /at least one student/],
    [`Email\n${email}`, /required email header/],
    [`full_name\nSynthetic Student`, /required email header/],
    [`email,email\n${email},${otherEmail}`, /duplicated/],
    [`email, email \n${email},${otherEmail}`, /duplicated/],
    [`email,unknown\n${email},unused`, /Use only/],
    [`email,\n${email},unused`, /Use only/],
    [`email\t\n${email}`, /headers must not contain control/],
  ])('rejects invalid/empty headers or lists (%j)', (text, expected) => {
    const result = parseStudentListCsv(text)
    expect(result.errors.join(' ')).toMatch(expected)
    expect(() => studentListPayload('42', result)).toThrow()
  })

  it.each([
    [`email\n"${email}`, /unclosed quoted field/],
    [`email\n"${email}"extra`, /after a closing quote/],
    [`email\n${email}"`, /inside an unquoted field/],
    [`email\n "${email}"`, /inside an unquoted field/],
    [`email\n"${email}"\t`, /after a closing quote/],
  ])('rejects malformed quoting (%j)', (text, expected) => {
    const result = parseStudentListCsv(text)
    expect(result.errors.join(' ')).toMatch(expected)
    expect(() => studentListPayload('42', result)).toThrow()
  })

  it('keeps completed valid and invalid rows when a later record has a syntax error', () => {
    const result = parseStudentListCsv(`email\n${email}\nnot-an-email\n"unterminated`)
    expect(result.rows.map((row) => row.rowNumber)).toEqual([2, 3])
    expect(result.rows[0].errors).toEqual([])
    expect(result.rows[1].errors.join(' ')).toMatch(/valid vt.edu/)
    expect(result.errors.join(' ')).toMatch(/CSV line 4.*unclosed/)
  })

  it('keeps field-count failures as row errors and never silently drops a bad row', () => {
    const result = parseStudentListCsv(`email,full_name\n${email}\n${otherEmail},Other,EXTRA`)
    expect(result.errors).toEqual([])
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0].errors[0]).toBe('Expected 2 columns, found 1.')
    expect(result.rows[1].errors[0]).toBe('Expected 2 columns, found 3.')
    expect(() => studentListPayload('42', result)).toThrow(/row errors/)
  })

  it('retains four-plus-column failures and subsequent rows with bounded cell storage', () => {
    const result = parseStudentListCsv(`email,full_name,sis_user_id\n${email},Synthetic,MOCK-1,EXTRA,OTHER\n${otherEmail},Other,MOCK-2`)
    expect(result.errors).toEqual([])
    expect(result.rows).toHaveLength(2)
    expect(result.rows[0].errors[0]).toBe('Expected 3 columns, found 5.')
    expect(result.rows[0].student).toEqual({ email, full_name: 'Synthetic', sis_user_id: 'MOCK-1' })
    expect(result.rows[1].errors).toEqual([])
  })

  it('rejects an empty email row instead of treating comma-only rows as blank lines', () => {
    const result = parseStudentListCsv('email,full_name\n,')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].errors.join(' ')).toMatch(/valid vt.edu/)
  })

  it('marks every occurrence of case-insensitive duplicates, including the first', () => {
    const result = parseStudentListCsv(`email\n${email}\n${otherEmail}\n VIVA.Mock.Student@VT.EDU \n${email}`)
    expect(result.rows.map((row) => row.errors.length)).toEqual([1, 0, 1, 1])
    expect(result.rows[0].errors[0]).toMatch(/more than once/)
    expect(() => studentListPayload('42', result)).toThrow(/row errors/)
  })

  it.each(['plainaddress', 'synthetic@example.com', 'synthetic@sub.vt.edu', 'synthetic@vt.edu.evil', 'synthetic@@vt.edu', '.synthetic@vt.edu', 'synthetic.@vt.edu', 'syn..thetic@vt.edu', 'syn thetic@vt.edu', 'synthetic@', 'é@vt.edu', `${'x'.repeat(249)}@vt.edu`])(
    'retains invalid email feedback for %j', (value) => {
      const result = parseStudentListCsv(`email\n${value}`)
      expect(result.rows).toHaveLength(1)
      expect(result.rows[0].errors.join(' ')).toMatch(/valid vt.edu/)
    },
  )

  it('allows plus addressing and the exact email/name/SIS field-length boundaries', () => {
    const result = parseStudentListCsv(`email,full_name,sis_user_id\nmock+student@vt.edu,${'N'.repeat(255)},${'S'.repeat(64)}`)
    expect(issues(result)).toEqual([])
    expect(isValidStudentListEmail(`${'x'.repeat(248)}@vt.edu`)).toBe(true)
  })

  it.each([
    [`email,full_name\n${email},${'N'.repeat(256)}`, /full_name must be 255/],
    [`email,sis_user_id\n${email},${'S'.repeat(65)}`, /sis_user_id must be 64/],
    [`email,full_name\n${email},Synthetic\u0000Student`, /control characters/],
    [`email,full_name\n${email},Synthetic\tStudent`, /control characters/],
    [`email,sis_user_id\n${email},MOCK\u007f1`, /control characters/],
    [`email,sis_user_id\n${email},MOCK\u00851`, /control characters/],
    [`email,full_name\n${email},Synthetic\ud800`, /invalid Unicode/],
  ])('retains unsafe optional-field feedback (%j)', (text, expected) => {
    const result = parseStudentListCsv(text)
    expect(result.rows[0].errors.join(' ')).toMatch(expected)
    expect(() => studentListPayload('42', result)).toThrow()
  })

  it('accepts safe Unicode names without coercing or escaping display text into HTML', () => {
    const result = parseStudentListCsv(`email,full_name\n${email},測試學生 🎓 <b>Synthetic</b>`)
    expect(issues(result)).toEqual([])
    expect(result.rows[0].student.full_name).toBe('測試學生 🎓 <b>Synthetic</b>')
  })

  it('counts supplementary Unicode as database characters, not UTF-16 units', () => {
    const result = parseStudentListCsv(`email,full_name,sis_user_id\n${email},${'🎓'.repeat(255)},${'🎓'.repeat(64)}`)
    expect(issues(result)).toEqual([])
    expect(studentListPayload('42', result).students[0].full_name).toBe('🎓'.repeat(255))
    expect(parseStudentListCsv(`email,full_name\n${email},${'🎓'.repeat(256)}`).rows[0].errors.join(' ')).toMatch(/255 characters/)
  })

  it('accepts exactly 1000 rows and rejects the 1001st with bounded retained feedback', () => {
    const rows = Array.from({ length: STUDENT_LIST_MAX_ROWS }, (_, index) => `mock.${index}@vt.edu`)
    const exact = parseStudentListCsv(`email\n${rows.join('\n')}`)
    expect(issues(exact)).toEqual([])
    expect(studentListPayload('42', exact).students).toHaveLength(1000)
    const extra = parseStudentListCsv(`email\n${rows.join('\n')}\nmock.extra@vt.edu`)
    expect(extra.rows).toHaveLength(1000)
    expect(extra.errors.join(' ')).toMatch(/1000 student rows/)
    expect(() => studentListPayload('42', extra)).toThrow()
  })

  it('accepts exactly 1 MiB of UTF-8 text and rejects both byte/character overflows', () => {
    const head = `email,full_name\n${email},Synthetic`
    const exact = parseStudentListCsv(head + ' '.repeat(STUDENT_LIST_MAX_BYTES - head.length))
    expect(issues(exact)).toEqual([])
    expect(parseStudentListCsv(head + ' '.repeat(STUDENT_LIST_MAX_BYTES)).errors.join(' ')).toMatch(/1 MiB/)
    expect(parseStudentListCsv('測'.repeat(Math.ceil(STUDENT_LIST_MAX_BYTES / 3))).errors.join(' ')).toMatch(/1 MiB/)
  })

  it('bounds separator-heavy malicious input instead of allocating a million fields', () => {
    const result = parseStudentListCsv(','.repeat(STUDENT_LIST_MAX_BYTES))
    expect(result.rows).toEqual([])
    expect(result.errors.join(' ')).toMatch(/more than three columns/)
  })

  it.each(['students.xlsx', 'students.csv.exe', '../students.csv', 'students\\list.csv', 'students\n.csv', ''])('rejects unsafe/wrong file names %j', (name) => {
    expect(parseStudentListCsv(`email\n${email}`, name).errors.join(' ')).toMatch(/CSV file/)
  })
})

describe('bounded UTF-8 File reads', () => {
  it.each(['', 'text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'])('accepts the CSV MIME hint %j with a CSV filename', async (type) => {
    const selected = file(new TextEncoder().encode(validCsv), { name: 'SYNTHETIC.CSV', type })
    const result = await readStudentListFile(selected)
    expect(issues(result)).toEqual([])
    expect(result.fileName).toBe('SYNTHETIC.CSV')
    expect(selected.arrayBuffer).toHaveBeenCalledOnce()
  })

  it.each(['application/pdf', 'application/json', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])('rejects a conflicting MIME hint without reading %j', async (type) => {
    const selected = file(new TextEncoder().encode(validCsv), { type })
    expect((await readStudentListFile(selected)).errors.join(' ')).toMatch(/Select a CSV/)
    expect(selected.arrayBuffer).not.toHaveBeenCalled()
  })

  it('rejects wrong extensions even if the MIME claims CSV', async () => {
    const selected = file(new TextEncoder().encode(validCsv), { name: 'synthetic.xlsx' })
    expect((await readStudentListFile(selected)).errors.join(' ')).toMatch(/Select a CSV/)
    expect(selected.arrayBuffer).not.toHaveBeenCalled()
  })

  it.each([0, STUDENT_LIST_MAX_BYTES + 1, -1, Number.NaN, 1.5])('rejects invalid declared sizes %j without reading', async (size) => {
    const selected = file(new TextEncoder().encode(validCsv), { size })
    expect((await readStudentListFile(selected)).errors).not.toEqual([])
    expect(selected.arrayBuffer).not.toHaveBeenCalled()
  })

  it('rejects actual bytes exceeding the limit despite a lying small size', async () => {
    const selected = file(new Uint8Array(STUDENT_LIST_MAX_BYTES + 1), { size: 1 })
    expect((await readStudentListFile(selected)).errors.join(' ')).toMatch(/size/)
  })

  it('rejects truncated/nonbuffer file reads and read failures', async () => {
    const selected = file(new TextEncoder().encode(validCsv), { size: 1 })
    expect((await readStudentListFile(selected)).errors.join(' ')).toMatch(/size/)
    expect((await readStudentListFile(file(new Uint8Array([1]), { arrayBuffer: vi.fn(async () => 'not bytes' as unknown as ArrayBuffer) }))).errors.join(' ')).toMatch(/size/)
    expect((await readStudentListFile(file(new Uint8Array([1]), { arrayBuffer: vi.fn(async () => { throw new Error('synthetic disk error') }) }))).errors.join(' ')).toMatch(/could not be read/)
  })

  it.each([[0xc3, 0x28], [0xff], [0xed, 0xa0, 0x80]].map((bytes) => [bytes]))('rejects malformed UTF-8 case #%# using fatal decoding', async (bytes) => {
    const result = await readStudentListFile(file(new Uint8Array(bytes)))
    expect(result.rows).toEqual([])
    expect(result.errors.join(' ')).toMatch(/invalid UTF-8/)
  })

  it('decodes UTF-8 BOM and Unicode fields from actual bytes', async () => {
    const result = await readStudentListFile(file(new TextEncoder().encode(`\uFEFFemail,full_name\r\n${email},測試學生`)))
    expect(issues(result)).toEqual([])
    expect(result.rows[0].student).toEqual({ email, full_name: '測試學生' })
  })

  it('does not read files using fetch or make API calls', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('No network allowed') })
    try {
      expect(issues(await readStudentListFile(file(new TextEncoder().encode(validCsv))))).toEqual([])
      expect(fetcher).not.toHaveBeenCalled()
    } finally { fetcher.mockRestore() }
  })
})

describe('canonical guarded mock payload', () => {
  it('preserves BIGINT strings, accepts unknown-account emails, and clones the preview', () => {
    const parsed = preview()
    const original = JSON.stringify(parsed)
    const payload = studentListPayload('9223372036854775807', parsed)
    expect(payload).toEqual({ exam_id: '9223372036854775807', students: [{ email, full_name: 'Synthetic Student', sis_user_id: 'MOCK-1' }] })
    expect(payload.students[0]).not.toBe(parsed.rows[0].student)
    payload.students[0].email = otherEmail
    expect(JSON.stringify(parsed)).toBe(original)
  })

  it.each(['0', '-1', '01', '+1', '1.0', '1e2', ' 1', '1 ', '9223372036854775808', '1'.repeat(10000), '', null, 1, {}])('rejects invalid/out-of-range exam ID case #%#', (id) => {
    expect(isValidStudentListExamId(id)).toBe(false)
    expect(() => studentListPayload(id as string, preview())).toThrow(/positive BIGINT/)
  })

  it('accepts a minimal positive exam ID', () => {
    expect(isValidStudentListExamId('1')).toBe(true)
    expect(studentListPayload('1', preview()).exam_id).toBe('1')
  })

  it('revalidates mutated preview fields rather than trusting cleared row errors', () => {
    const parsed = parseStudentListCsv('email\nwrong-domain@example.com')
    parsed.rows[0].errors = []
    expect(() => studentListPayload('42', parsed)).toThrow(/invalid or duplicate/)
  })

  it('canonicalizes injected but otherwise valid fields into fresh payload data', () => {
    const parsed = preview()
    parsed.rows[0].student = { email: ' VIVA.Mock.Student@VT.EDU ', full_name: ' Synthetic ', sis_user_id: ' ' }
    expect(studentListPayload('42', parsed).students).toEqual([{ email, full_name: 'Synthetic' }])
    expect(parsed.rows[0].student.email).toContain('VT.EDU')
  })

  it.each([
    { email: 'not-email' },
    { email: 1 },
    { email, full_name: 'N'.repeat(256) },
    { email, sis_user_id: 'S'.repeat(65) },
    { email, full_name: '\nSynthetic' },
    { email, sis_user_id: null },
    { email, full_name: [] },
    { email, status: 'active' },
    { email, role: 'admin' },
  ])('rejects unsafe/unsupported forged student data %j', (student) => {
    const parsed = preview()
    parsed.rows[0].student = student as unknown as StudentListPreview['rows'][number]['student']
    expect(() => studentListPayload('42', parsed)).toThrow(/invalid or duplicate/)
  })

  it('detects injected duplicates even when every row error array is empty', () => {
    const parsed = preview()
    parsed.rows.push({ rowNumber: 3, student: { email: email.toUpperCase() }, errors: [] })
    expect(() => studentListPayload('42', parsed)).toThrow(/duplicate/)
  })

  it.each([
    { errors: ['global error'] },
    { errors: null },
    { rows: [] },
    { rows: null },
    { rows: Array(STUDENT_LIST_MAX_ROWS + 1).fill({ rowNumber: 2, student: { email }, errors: [] }) },
  ])('rejects unsafe global preview structure case #%#', (changes) => {
    expect(() => studentListPayload('42', { ...preview(), ...changes } as unknown as StudentListPreview)).toThrow(/CSV errors/)
  })

  it.each([
    { rowNumber: 1 }, { rowNumber: 2.5 }, { rowNumber: Number.NaN }, { rowNumber: '2' },
    { errors: null }, { errors: ['row error'] }, { student: null }, { student: [] },
  ])('rejects unsafe row structures %j', (changes) => {
    const parsed = preview()
    parsed.rows[0] = { ...parsed.rows[0], ...changes } as unknown as StudentListPreview['rows'][number]
    expect(() => studentListPayload('42', parsed)).toThrow(/row errors/)
  })

  it('rejects repeated/out-of-order physical row numbers', () => {
    const parsed = preview()
    parsed.rows.push({ rowNumber: 2, student: { email: otherEmail }, errors: [] })
    expect(() => studentListPayload('42', parsed)).toThrow(/row errors/)
  })

  it('checks actual UTF-8 payload size in addition to row/field limits', () => {
    const parsed: StudentListPreview = {
      fileName: 'synthetic.csv', errors: [],
      rows: Array.from({ length: STUDENT_LIST_MAX_ROWS }, (_, index) => ({
        rowNumber: index + 2,
        student: { email: `${'x'.repeat(238)}.${index}@vt.edu`, full_name: '測'.repeat(255), sis_user_id: '測'.repeat(64) },
        errors: [],
      })),
    }
    expect(() => studentListPayload('42', parsed)).toThrow(/1 MiB/)
  })

  it('email helper expects normalized values and exact vt.edu suffix', () => {
    expect(isValidStudentListEmail(email)).toBe(true)
    expect(isValidStudentListEmail(email.toUpperCase())).toBe(false)
    expect(isValidStudentListEmail(` ${email}`)).toBe(false)
    expect(isValidStudentListEmail(null)).toBe(false)
    expect(isValidStudentListEmail('mock@vt.edu.evil')).toBe(false)
  })
})
