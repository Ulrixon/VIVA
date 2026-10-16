import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
assert(existsSync(resolve(dist, 'index.html')), 'The real application entry must still be built')
const directory = resolve(dist, 'previews/student-list')
if (mode === 'preview') {
  const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Student-list preview must use compiled assets')
  assert(!html.includes('/src/'), 'Student-list preview must not reference uncompiled source')
  for (const name of ['valid', 'invalid']) assert(existsSync(resolve(directory, `samples/${name}.csv`)))
} else {
  assert(!existsSync(directory), 'Production must exclude the mock student-list preview and samples')
  for (const name of readdirSync(resolve(dist, 'assets'))) {
    if (!name.endsWith('.js')) continue
    const code = readFileSync(resolve(dist, 'assets', name), 'utf8')
    assert(!code.includes('Only the mock student-list POST is allowed.'), 'Build must exclude the student-list mock provider without its flag')
    assert(!code.includes('Task 7.5 · mock-only'), 'Production must exclude demo UI')
    assert(!code.includes('synthetic.existing@vt.edu'), 'Production must exclude synthetic roster fixtures')
  }
}
console.log(`${mode}: student-list mock preview ${mode === 'preview' ? 'included' : 'excluded'}`)
