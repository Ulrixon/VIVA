import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert.ok(mode === 'preview' || mode === 'production')
const output = resolve(process.argv[3] ?? 'dist', 'previews/sprint5')
if (mode === 'production') {
  assert.equal(existsSync(output), false, 'Production must exclude the synthetic Sprint 5 review pages')
} else {
  for (const entry of readdirSync(new URL('../previews/sprint5/', import.meta.url), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const html = readFileSync(resolve(output, entry.name, 'index.html'), 'utf8')
    assert.match(html, /<script[^>]+src="\/assets\//, entry.name + ' must use the built review bundle')
    assert.ok(!html.includes('/src/'))
  }
}
console.log(mode + ' Sprint 5 review artifact verified')
