import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
const entry = resolve(dist, 'previews/exam-settings/index.html')

assert(existsSync(resolve(dist, 'index.html')), 'The normal app entry must still be built')
if (mode === 'preview') {
  assert(existsSync(entry), 'PR build must contain the mock settings preview entry')
  const html = readFileSync(entry, 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Preview must use compiled assets')
  assert(!html.includes('/src/'), 'Preview must not reference uncompiled source')
  for (const name of ['desktop', 'mobile', 'errors']) {
    assert(existsSync(resolve(dist, `previews/exam-settings/screenshots/${name}.png`)), 'PR screenshot evidence must be included')
  }
} else {
  assert(!existsSync(resolve(dist, 'previews/exam-settings')), 'Build must not ship the mock settings page without its flag')
  for (const name of readdirSync(resolve(dist, 'assets'))) {
    if (!name.endsWith('.js')) continue
    const code = readFileSync(resolve(dist, 'assets', name), 'utf8')
    assert(!code.includes('Component preview'), 'Normal production build must not ship mock preview JS')
    assert(!code.includes('Synthetic course'), 'Normal production build must not ship preview fixtures')
  }
}
console.log(`${mode}: app entry present; mock preview ${mode === 'preview' ? 'included' : 'excluded'}`)
