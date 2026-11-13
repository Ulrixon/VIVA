import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

const mode = process.argv[2]
assert(['preview', 'production'].includes(mode), 'Specify preview or production')
const dist = resolve(process.argv[3] ?? 'dist')
assert(existsSync(resolve(dist, 'index.html')), 'The authenticated app must still be built')
const directory = resolve(dist, 'previews/submission-video')
const assets = readdirSync(resolve(dist, 'assets'))
// The user-requested instructor mock backend owns these shared sample videos
// in both builds. Only the isolated recovery/fault controls are PR-only.
assert(assets.some((name) => /^demo-response-a-.*\.mp4$/.test(name)), 'Instructor mock review must include its local sample video')
assert(assets.some((name) => /^demo-response-b-.*\.mp4$/.test(name)), 'Instructor mock review must include its second sample video')
if (mode === 'preview') {
  const html = readFileSync(resolve(directory, 'index.html'), 'utf8')
  assert(/<script[^>]+src="\/assets\//.test(html), 'Video preview must use compiled assets')
  assert(!html.includes('/src/'), 'Video preview must not reference source')
  assert(assets.filter((name) => name.endsWith('.js')).some((name) => readFileSync(resolve(dist, 'assets', name), 'utf8').includes('Change citation fixture and refresh')), 'Review artifact must include the explicitly labelled evidence demo')
} else {
  assert(!existsSync(directory), 'Production must exclude the synthetic video preview')
  for (const name of assets.filter((name) => name.endsWith('.js'))) {
    const code = readFileSync(resolve(dist, 'assets', name), 'utf8')
    assert(!code.includes('Synthetic video preview. Playback is real'), 'Production must exclude the isolated recovery demo')
    assert(!code.includes('Use a 5-second viewing link'), 'Production must exclude test controls')
    assert(!code.includes('Development citation fixtures — production citation API is not connected.'), 'Production must exclude development citation fixtures')
    assert(!code.includes('Change citation fixture and refresh'), 'Production must exclude citation mutation controls')
  }
}
console.log(`${mode}: submission video preview ${mode === 'preview' ? 'included' : 'excluded'}`)
