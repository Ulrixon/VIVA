import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
assert(existsSync(resolve(dist, 'index.html')), 'The authenticated app must still be built')
const entry = resolve(dist, 'previews/student-exams/index.html')
if (mode === 'preview') {
  const html = readFileSync(entry, 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Student exams preview must use compiled assets')
  assert(!html.includes('/src/'), 'Student exams preview must not reference uncompiled source')
} else {
  assert(!existsSync(entry), 'Normal production must exclude the sample reviewer entry')
  const scripts = readdirSync(resolve(dist, 'assets')).filter((name) => name.endsWith('.js')).map((name) => readFileSync(resolve(dist, 'assets', name), 'utf8'))
  const bundle = scripts.join('\n')
  assert(bundle.includes('My Exams'), 'The real student My Exams page must be production mounted')
  assert(bundle.includes('/Exams'), 'The real page must include its authenticated GET adapter')
  assert(!bundle.includes('mock.viva.invalid'), 'Normal production must not include the synthetic API')
  assert(!bundle.includes('Synthetic Student A'), 'Normal production must not include sample accounts')
  assert(!bundle.includes('synthetic student preview'), 'Normal production must not include review-only UI')
}
console.log(`${mode}: student exam list present; sample preview ${mode === 'preview' ? 'included' : 'excluded'}`)
