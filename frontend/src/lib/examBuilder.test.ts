import { describe, expect, it } from 'vitest'
import {
  emptyExamDraft, examDraftFieldOrder, examDraftToPayload, INSTRUCTIONS_MAX, MAX_QUESTIONS, newQuestion,
  PROMPT_MAX, questionFieldId, TITLE_MAX, validateExamDraft,
} from './examBuilder'
import type { ExamDraft } from './examBuilder'

const courses = [{ id: '2', label: 'CS 4520 – Synthetic course (Fall 2026, section 001)' }]
const valid = (): ExamDraft => ({
  title: '  Synthetic BST oral exam ',
  courseId: '2',
  instructions: ' Answer each question aloud.\nYou have 3 minutes. ',
  questions: [
    { key: 'a', prompt: ' Explain BST insertion. ', sampleAnswer: '' },
    { key: 'b', prompt: 'Compare BST and heap.', sampleAnswer: ' A heap orders parent/child only. ' },
  ],
})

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
      'question-a-prompt', 'question-a-sampleAnswer', 'question-b-prompt', 'question-b-sampleAnswer'])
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
    })
    expect(examDraftToPayload({ ...valid(), instructions: '   ' }).instructions).toBeNull()
  })

  it('never sends client-only question keys', () => {
    expect(JSON.stringify(examDraftToPayload(valid()))).not.toContain('"key"')
  })
})
