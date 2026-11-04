import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
assert(existsSync(resolve(dist, 'index.html')), 'The existing app must still be built')
const directory = resolve(dist, 'previews/speech-capture')
if (mode === 'preview') {
  const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Speech review must reference built assets')
  assert(!html.includes('/src/'), 'Speech review must not reference uncompiled source')
  for (const name of ['desktop', 'mobile', 'error']) {
    const screenshot = readFileSync(resolve(directory, `screenshots/${name}.png`))
    assert(screenshot.length > 8 && screenshot.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      'Speech review must include its browser-captured PNG evidence')
  }
} else {
  assert(!existsSync(directory), 'Ordinary builds must not publish the local speech preview')
  const scripts = readdirSync(resolve(dist, 'assets')).filter((name) => name.endsWith('.js'))
  for (const name of scripts) {
    const code = readFileSync(resolve(dist, `assets/${name}`), 'utf8')
    assert(!code.includes('Task 14.1 · grader input preview'), 'Ordinary builds must exclude the local speech demo')
    assert(!code.includes('Sample saved locally for this preview only.'), 'Ordinary builds must exclude sample grading state')
    assert(!code.includes('Task 14.3 · sample command confirmation'), 'Ordinary builds must exclude the sample command-confirmation demo')
    assert(!code.includes('Reload synthetic grade'), 'Ordinary builds must exclude synthetic command reconciliation')
    assert(!code.includes('Task 14.2 · grading command parser'), 'Ordinary builds must exclude the sample command-parser demo')
  }
}
console.log(`${mode}: speech review ${mode === 'preview' ? 'included' : 'excluded'}`)
