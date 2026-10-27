import { describe, expect, it } from 'vitest'
import {
  addCriterion, addLevel, centsToPoints, criterionFieldId, emptyExamDraft, examDraftFieldOrder, examDraftToPayload,
  examDraftToUpdate, INSTRUCTIONS_MAX, levelFieldId, MAX_CRITERIA, MAX_LEVELS, MAX_QUESTIONS, newCriterion, newLevel,
  newQuestion, pointsToCents, PROMPT_MAX, questionFieldId, removeCriterion, removeLevel, rubricTotalPoints, savedExamToDraft,
  TITLE_MAX, updateCriterion, updateLevel, validateExamDraft,
} from './examBuilder'
import type { CriterionDraft, ExamDraft, LevelDraft, SavedExam } from './examBuilder'

const courses = [{ id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' }]
const valid = (): ExamDraft => ({
  title: '  Synthetic BST oral exam ',
  courseId: '2',
  instructions: ' Answer each question aloud.\nYou have 3 minutes. ',
  questions: [
    { key: 'a', prompt: ' Explain BST insertion. ', sampleAnswer: '' },
    { key: 'b', prompt: 'Compare BST and heap.', sampleAnswer: ' A heap orders parent/child only. ' },
  ],
  rubric: [],
})

const level = (key: string, label: string, points: string): LevelDraft => ({ key, label, points, description: '' })
const criterion = (key: string, name: string, maxPoints: string, levels: LevelDraft[]): CriterionDraft => (
  { key, name, description: '', maxPoints, levels }
)
const threeCriteria = (): CriterionDraft[] => [
  criterion('c1', 'Conceptual accuracy', '10', [level('c1a', 'Proficient', '10'), level('c1b', 'Developing', '5'), level('c1c', 'Beginning', '0')]),
  criterion('c2', 'Complexity analysis', '4', [level('c2a', 'Correct', '4'), level('c2b', 'Partial', '2')]),
  criterion('c3', 'Communication', '2.5', [level('c3a', 'Clear', '2.5'), level('c3b', 'Unclear', '0.75')]),
]
const withRubric = (rubric: CriterionDraft[]) => validateExamDraft({ ...valid(), rubric }, courses)


describe('exam draft validation', () => {
  it('accepts the task 6.5 acceptance case: title, course, instructions and two questions', () => {
    expect(validateExamDraft(valid(), courses)).toEqual({})
  })

  it('starts empty with one question and reports every required field', () => {
    const draft = emptyExamDraft('first')
    expect(draft.questions).toEqual([newQuestion('first')])
    expect(validateExamDraft(draft, courses)).toEqual({
      title: 'Enter an exam title.',
      courseId: 'Choose a course.',
      [questionFieldId('first', 'prompt')]: 'Enter the question prompt.',
    })
  })

  it('treats whitespace-only text as empty', () => {
    const errors = validateExamDraft({ ...valid(), title: ' \n ', questions: [{ key: 'a', prompt: '\t ', sampleAnswer: '' }] }, courses)
    expect(errors.title).toBe('Enter an exam title.')
    expect(errors[questionFieldId('a', 'prompt')]).toBe('Enter the question prompt.')
  })

  it('rejects a course the instructor does not teach', () => {
    expect(validateExamDraft({ ...valid(), courseId: '99' }, courses).courseId).toBe('Choose one of your courses.')
  })

  it('counts characters, not UTF-16 units, against VARCHAR(255)', () => {
    expect(validateExamDraft({ ...valid(), title: '😀'.repeat(TITLE_MAX) }, courses).title).toBeUndefined()
    expect(validateExamDraft({ ...valid(), title: 'a'.repeat(TITLE_MAX + 1) }, courses).title)
      .toBe('The exam title must be 255 characters or fewer.')
  })

  it('enforces the provisional text limits', () => {
    const errors = validateExamDraft({
      ...valid(), instructions: 'a'.repeat(INSTRUCTIONS_MAX + 1),
      questions: [{ key: 'a', prompt: 'a'.repeat(PROMPT_MAX + 1), sampleAnswer: '' }],
    }, courses)
    expect(errors.instructions).toBe('The instructions must be 10,000 characters or fewer.')
    expect(errors[questionFieldId('a', 'prompt')]).toBe('The question prompt must be 5,000 characters or fewer.')
  })

  it('allows line breaks in multi-line fields but not control characters', () => {
    expect(validateExamDraft({ ...valid(), title: 'Line\nbreak' }, courses).title).toBe('The exam title contains unsupported control characters.')
    expect(validateExamDraft({ ...valid(), instructions: 'a\u0000b' }, courses).instructions).toBe('The instructions contains unsupported control characters.')
    expect(validateExamDraft({ ...valid(), instructions: 'a\r\n\tb' }, courses).instructions).toBeUndefined()
  })

  it('requires between 1 and the maximum number of questions', () => {
    expect(validateExamDraft({ ...valid(), questions: [] }, courses).questions).toBe('Add at least one question.')
    const many = Array.from({ length: MAX_QUESTIONS + 1 }, (_, index) => ({ key: String(index), prompt: 'Q', sampleAnswer: '' }))
    expect(validateExamDraft({ ...valid(), questions: many }, courses).questions).toBe('An exam can have at most 20 questions.')
  })

  it('lists fields in display order so the first error can be focused', () => {
    expect(examDraftFieldOrder(valid())).toEqual(['title', 'courseId', 'instructions', 'questions',
      'question-a-prompt', 'question-a-sampleAnswer', 'question-b-prompt', 'question-b-sampleAnswer', 'rubric'])
    expect(examDraftFieldOrder({ ...valid(), rubric: [criterion('c', 'Accuracy', '5', [level('l', 'Done', '5')])] }).slice(-8)).toEqual([
      'rubric', 'criterion-c-name', 'criterion-c-description', 'criterion-c-maxPoints', 'criterion-c-levels',
      'level-l-label', 'level-l-points', 'level-l-description'])
  })
})

describe('rubric validation', () => {
  it('accepts the task 6.6 acceptance case: three criteria with score levels', () => {
    expect(withRubric(threeCriteria())).toEqual({})
  })

  it('accepts an exam without a rubric', () => {
    expect(withRubric([])).toEqual({})
  })

  it('starts a new criterion with one empty level and reports its required fields', () => {
    expect(withRubric([newCriterion('c', 'l')])).toEqual({
      [criterionFieldId('c', 'name')]: 'Enter the criterion name.',
      [criterionFieldId('c', 'maxPoints')]: 'Enter the maximum points.',
      [levelFieldId('l', 'label')]: 'Enter the level label.',
      [levelFieldId('l', 'points')]: 'Enter the points.',
    })
  })

  it('reads points as at most 999.99 with two decimal places', () => {
    expect(pointsToCents('7')).toBe(700)
    expect(pointsToCents(' 7.5 ')).toBe(750)
    expect(pointsToCents('999.99')).toBe(99999)
    for (const bad of ['', '-1', '1000', '1.234', '1.', '.5', 'abc', '1e2']) expect(pointsToCents(bad)).toBeNull()
  })

  it('requires max points above 0 and level points within them', () => {
    const rubric = threeCriteria()
    rubric[0].maxPoints = '0'
    rubric[1].levels[0].points = '4.01'
    const errors = withRubric(rubric)
    expect(errors[criterionFieldId('c1', 'maxPoints')]).toBe('Maximum points must be greater than 0.')
    expect(errors[levelFieldId('c2a', 'points')]).toBe("Points can't be more than the maximum (4).")
  })

  it('rejects duplicate criterion names and level labels, ignoring case and spaces', () => {
    const rubric = threeCriteria()
    rubric[2].name = ' conceptual ACCURACY '
    rubric[0].levels[1].label = 'proficient'
    const errors = withRubric(rubric)
    expect(errors[criterionFieldId('c3', 'name')]).toBe('Another criterion already has this name.')
    expect(errors[levelFieldId('c1b', 'label')]).toBe('Another level in this criterion already has this label.')
    expect(errors[criterionFieldId('c1', 'name')]).toBeUndefined()
  })

  it('limits the number of criteria and score levels', () => {
    const many = Array.from({ length: MAX_CRITERIA + 1 }, (_, i) => criterion(`c${i}`, `Criterion ${i}`, '1', [level(`c${i}l`, 'Done', '1')]))
    expect(withRubric(many).rubric).toBe(`A rubric can have at most ${MAX_CRITERIA} criteria.`)
    const levels = Array.from({ length: MAX_LEVELS + 1 }, (_, i) => level(`l${i}`, `Level ${i}`, '1'))
    expect(withRubric([criterion('c', 'Accuracy', '5', levels)])[criterionFieldId('c', 'levels')])
      .toBe(`A criterion can have at most ${MAX_LEVELS} score levels.`)
  })
})

describe('exam draft payload', () => {
  it('trims text, numbers questions from 1 in order, and sends empty optional text as null', () => {
    expect(examDraftToPayload(valid())).toEqual({
      course_id: '2',
      title: 'Synthetic BST oral exam',
      instructions: 'Answer each question aloud.\nYou have 3 minutes.',
      questions: [
        { question_number: 1, prompt: 'Explain BST insertion.', sample_answer: null },
        { question_number: 2, prompt: 'Compare BST and heap.', sample_answer: 'A heap orders parent/child only.' },
      ],
      rubric: [],
    })
    expect(examDraftToPayload({ ...valid(), instructions: '   ' }).instructions).toBeNull()
  })

  it('numbers criteria from 1, sends points as two-decimal strings and empty descriptions as null', () => {
    const rubric = threeCriteria()
    rubric[0].name = ' Conceptual accuracy '
    rubric[0].description = ' Definitions are correct. '
    rubric[2].levels[1].description = '   '
    expect(examDraftToPayload({ ...valid(), rubric }).rubric).toEqual([
      { position: 1, name: 'Conceptual accuracy', description: 'Definitions are correct.', max_points: '10.00', levels: [
        { label: 'Proficient', points: '10.00', description: null },
        { label: 'Developing', points: '5.00', description: null },
        { label: 'Beginning', points: '0.00', description: null },
      ] },
      { position: 2, name: 'Complexity analysis', description: null, max_points: '4.00', levels: [
        { label: 'Correct', points: '4.00', description: null },
        { label: 'Partial', points: '2.00', description: null },
      ] },
      { position: 3, name: 'Communication', description: null, max_points: '2.50', levels: [
        { label: 'Clear', points: '2.50', description: null },
        { label: 'Unclear', points: '0.75', description: null },
      ] },
    ])
  })

  it('formats hundredths as the two-decimal strings the API expects', () => {
    expect(centsToPoints(0)).toBe('0.00')
    expect(centsToPoints(5)).toBe('0.05')
    expect(centsToPoints(750)).toBe('7.50')
    expect(centsToPoints(99999)).toBe('999.99')
  })

  it('never sends client-only question, criterion or level keys', () => {
    expect(JSON.stringify(examDraftToPayload({ ...valid(), rubric: threeCriteria() }))).not.toContain('"key"')
  })

  it('totals the valid maximum points so far', () => {
    expect(rubricTotalPoints(threeCriteria())).toBe('16.50')
    expect(rubricTotalPoints([])).toBe('0.00')
    expect(rubricTotalPoints([criterion('c', 'Draft', 'abc', [])])).toBe('0.00')
  })
})

describe('rubric editing', () => {
  it('builds a three-criterion rubric one step at a time', () => {
    let rubric: CriterionDraft[] = []
    for (const key of ['c1', 'c2', 'c3']) rubric = addCriterion(rubric, key, `${key}a`)
    rubric = updateCriterion(rubric, 'c2', { name: 'Complexity analysis', maxPoints: '4' })
    expect(rubric.map((item) => item.key)).toEqual(['c1', 'c2', 'c3'])
    expect(rubric[1]).toEqual({ key: 'c2', name: 'Complexity analysis', description: '', maxPoints: '4', levels: [newLevel('c2a')] })
  })

  it('adds, edits and removes score levels in one criterion only, without changing the original', () => {
    const before = threeCriteria()
    let rubric = addLevel(before, 'c2', 'c2c')
    rubric = updateLevel(rubric, 'c2', 'c2c', { label: 'Missing', points: '0' })
    rubric = removeLevel(rubric, 'c2', 'c2a')
    expect(rubric[1].levels.map((item) => [item.label, item.points])).toEqual([['Partial', '2'], ['Missing', '0']])
    expect(rubric[0]).toBe(before[0])
    expect(before[1].levels).toHaveLength(2)
  })

  it('removes a criterion by key and keeps the order of the rest', () => {
    expect(removeCriterion(threeCriteria(), 'c2').map((item) => item.name)).toEqual(['Conceptual accuracy', 'Communication'])
  })
})

const saved = (overrides: Partial<SavedExam> = {}): SavedExam => ({
  exam_id: '42', course_id: '2', title: 'Synthetic BST oral exam', instructions: null, is_published: false,
  total_points: '6.50', updated_at: '2026-10-21T12:00:00.123456Z', content_locked: false,
  questions: [{ question_id: '7', question_number: 1, prompt: 'Explain BST insertion.', sample_answer: 'Compare, then recurse.' }],
  rubric: [
    { criterion_id: '8', position: 1, name: 'Accuracy', description: null, max_points: '4.00', levels: [
      { level_id: '10', label: 'Correct', points: '4.00', description: 'All steps right.' },
      { level_id: '11', label: 'Partial', points: '2.00', description: null },
    ] },
    { criterion_id: '9', position: 2, name: 'Communication', description: 'Clear and ordered.', max_points: '2.50', levels: [
      { level_id: '12', label: 'Clear', points: '2.50', description: null },
    ] },
  ],
  ...overrides,
})

describe('reopening a saved exam', () => {
  it('turns the stored exam back into an editable draft with fresh keys', () => {
    let key = 0
    const draft = savedExamToDraft(saved(), () => `k${++key}`)
    expect(draft).toEqual({
      title: 'Synthetic BST oral exam', courseId: '2', instructions: '',
      questions: [{ key: 'k1', prompt: 'Explain BST insertion.', sampleAnswer: 'Compare, then recurse.' }],
      rubric: [
        { key: 'k2', name: 'Accuracy', description: '', maxPoints: '4.00', levels: [
          { key: 'k3', label: 'Correct', points: '4.00', description: 'All steps right.' },
          { key: 'k4', label: 'Partial', points: '2.00', description: '' },
        ] },
        { key: 'k5', name: 'Communication', description: 'Clear and ordered.', maxPoints: '2.50', levels: [
          { key: 'k6', label: 'Clear', points: '2.50', description: '' },
        ] },
      ],
    })
    expect(validateExamDraft(draft, courses)).toEqual({})
  })

  it('round-trips: saving the reopened draft sends the same content', () => {
    const draft = savedExamToDraft(saved(), () => crypto.randomUUID())
    const { questions, rubric } = examDraftToPayload(draft)
    expect(questions).toEqual(saved().questions.map(({ question_id: _id, ...question }) => question))
    expect(rubric).toEqual(saved().rubric.map(({ criterion_id: _id, levels, ...criterion }) => ({
      ...criterion, levels: levels.map(({ level_id: _levelId, ...level }) => level),
    })))
  })

  it('sends the update with the saved revision and the edited levels, and never the course', () => {
    const draft = savedExamToDraft(saved(), () => crypto.randomUUID())
    draft.rubric[0] = { ...draft.rubric[0], levels: [...draft.rubric[0].levels, level('new', 'Missing', '0')] }
    const update = examDraftToUpdate(draft, saved())
    expect(update).toMatchObject({ exam_id: '42', expected_updated_at: '2026-10-21T12:00:00.123456Z', title: 'Synthetic BST oral exam' })
    expect(update.rubric![0].levels.map((item) => item.label)).toEqual(['Correct', 'Partial', 'Missing'])
    expect(update).not.toHaveProperty('course_id')
  })

  it('sends only title and instructions once the exam is locked', () => {
    const update = examDraftToUpdate(savedExamToDraft(saved(), () => crypto.randomUUID()), saved({ content_locked: true }))
    expect(Object.keys(update).sort()).toEqual(['exam_id', 'expected_updated_at', 'instructions', 'title'])
  })
})
