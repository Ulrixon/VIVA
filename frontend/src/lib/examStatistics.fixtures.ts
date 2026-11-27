export const EXAM = '17'
// Synthetic replies in the task 17.1 contract shape, shared by the exam statistics tests.
export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const band = (n: number, students = 0) => ({ from_percent: n * 10, to_percent: n * 10 + 10, students })
// The reply in docs/api/exam-statistics-contract.md: 5 rostered, 4 submitted, 2 graded (12 and 15 of 15).
export const REPLY = {
  exam_id: EXAM, course_id: '3', title: 'Oral exam 1', points_possible: '15',
  summary: { rostered: 5, submitted: 4, graded: 2, approved: false, mean: '13.5', median: '13.5', min: '12', max: '15', std_dev: '1.5' },
  distribution: [band(0), band(1), band(2), band(3), band(4), band(5), band(6), band(7), band(8, 1), band(9, 1)],
  criteria: [
    { id: '41', position: 1, name: 'Content', max_points: '10', graded: 2, mean: '9', mean_percent: '90', min: '8', max: '10' },
    { id: '42', position: 2, name: 'Delivery', max_points: '5', graded: 2, mean: '4.5', mean_percent: '90', min: '4', max: '5' },
  ],
  review_time: { submissions: 2, total_ms: 110000, mean_ms: 55000, median_ms: 55000 },
  ai_assist: { scores: 4, with_suggestion_available: 3, started_from_suggestion: 2, accepted: 1, overridden: 1, annotated: 0, mean_abs_difference: '0.5' },
  students: [
    { student_id: uid(1), full_name: 'Aaron Synthetic', email: 'aaron@vt.edu', submission_id: '71', status: 'graded', graded: true, score: '12' },
    { student_id: uid(2), full_name: null, email: 'beth@vt.edu', submission_id: '72', status: 'approved', graded: true, score: '15' },
    { student_id: uid(3), full_name: 'Cara Synthetic', email: 'cara@vt.edu', submission_id: '73', status: 'ready_for_grading', graded: false, score: null },
    { student_id: uid(4), full_name: 'Dan Synthetic', email: 'dan@vt.edu', submission_id: '74', status: 'transcribing', graded: false, score: null },
    { student_id: uid(5), full_name: 'Eve Synthetic', email: 'eve@vt.edu', submission_id: null, status: null, graded: false, score: null },
  ],
}
export const NOTHING_GRADED = {
  ...REPLY,
  summary: { ...REPLY.summary, graded: 0, mean: null, median: null, min: null, max: null, std_dev: null },
  distribution: [],
  criteria: REPLY.criteria.map((c) => ({ ...c, graded: 0, mean: null, mean_percent: null, min: null, max: null })),
  review_time: { submissions: 0, total_ms: 0, mean_ms: null, median_ms: null },
  ai_assist: { scores: 0, with_suggestion_available: 0, started_from_suggestion: 0, accepted: 0, overridden: 0, annotated: 0, mean_abs_difference: null },
  students: REPLY.students.map((s) => ({ ...s, graded: false, score: null })),
}
