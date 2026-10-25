import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import AppShell from './AppShell'

describe('AppShell navigation', () => {
  it('keeps the default shell empty of role-specific links and renders children once in main', () => {
    const html = renderToStaticMarkup(<AppShell><h1>Current role home</h1></AppShell>)
    expect(html).toContain('<main class="flex-1 p-6"><h1>Current role home</h1></main>')
    expect(html.match(/Current role home/g)).toHaveLength(1)
    expect(html.match(/<nav aria-label="Primary"/g)).toHaveLength(1)
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('class="pb-3 md:hidden"')
  })

  it('places supplied primary navigation in the desktop sidebar and mobile header', () => {
    const navigation = <ul><li><a href="/instructor" aria-current="page">Exams</a></li><li><a href="/instructor/students">Student List Upload</a></li></ul>
    const html = renderToStaticMarkup(<AppShell navigation={navigation}><p>Exam workspace</p></AppShell>)
    const aside = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(aside).toContain('hidden w-60')
    expect(aside).toContain('md:flex md:flex-col')
    expect(aside).toContain('<nav aria-label="Primary"')
    expect(header).toContain('<nav aria-label="Primary" class="pb-3 md:hidden">')
    for (const region of [aside, header]) {
      expect(region).toContain('<a href="/instructor" aria-current="page">Exams</a>')
      expect(region).toContain('<a href="/instructor/students">Student List Upload</a>')
    }
    expect(html.match(/Exam workspace/g)).toHaveLength(1)
    expect(html.match(/<main /g)).toHaveLength(1)
  })

  it('leaves active-link semantics under the supplied navigation owner', () => {
    const html = renderToStaticMarkup(<AppShell navigation={<a href="/instructor/students" aria-current="page">Student List Upload</a>} />)
    expect(html.match(/aria-current="page"/g)).toHaveLength(2)
    expect(html).not.toContain('aria-selected')
  })

  it('supports a children-only shell without requiring a navigation or routing provider', () => {
    expect(() => renderToStaticMarkup(<AppShell><button type="button">Role action</button></AppShell>)).not.toThrow()
    expect(renderToStaticMarkup(<AppShell />)).toContain('<main class="flex-1 p-6"></main>')
  })
})
