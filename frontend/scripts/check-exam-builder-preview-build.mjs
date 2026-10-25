import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
assert(existsSync(resolve(dist, 'index.html')), 'The real application entry must still be built')
const directory = resolve(dist, 'previews/exam-builder')
if (mode === 'preview') {
  const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Exam Builder preview must use compiled assets')
  assert(!html.includes('/src/'), 'Exam Builder preview must not reference uncompiled source')
} else {
  assert(!existsSync(directory), 'Production must exclude the mock Exam Builder preview')
  for (const name of readdirSync(resolve(dist, 'assets'))) {
    if (!name.endsWith('.js')) continue
    const code = readFileSync(resolve(dist, 'assets', name), 'utf8')
    assert(!code.includes('Only the mock exam-builder requests are allowed.'), 'Build must exclude the Exam Builder mock provider without its flag')
    assert(!code.includes('Task 6.5 · mock-only'), 'Production must exclude demo UI')
    assert(!code.includes('Synthetic Data Structures'), 'Production must exclude synthetic course fixtures')
    assert(!code.includes('Saved exam integration mock never calls external services.'), 'Production must exclude the saved-exam mock provider')
  }
}
console.log(`${mode}: Exam Builder mock preview ${mode === 'preview' ? 'included' : 'excluded'}`)
