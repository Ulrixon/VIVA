import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import AppShell from './AppShell'

describe('AppShell navigation', () => {
  it('keeps the default shell empty of role-specific links and renders children once in main', () => {
    const html = renderToStaticMarkup(<AppShell><h1>Current role home</h1></AppShell>)
    expect(html).toContain('<main class="flex-1 p-3 md:p-6"><h1>Current role home</h1></main>')
    expect(html.match(/Current role home/g)).toHaveLength(1)
    expect(html).not.toContain('<nav aria-label="Primary"')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('class="pb-3 md:hidden"')
  })

  it('keeps one supplied primary navigation in a sticky left rail at every width', () => {
    const navigation = <ul><li><a href="/instructor" aria-current="page">Exams</a></li><li><a href="/instructor/students">Student List Upload</a></li></ul>
    const html = renderToStaticMarkup(<AppShell navigation={navigation}><p>Exam workspace</p></AppShell>)
    const aside = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))
    expect(aside).toContain('sticky top-0 flex h-dvh w-16 shrink-0 self-start flex-col')
    expect(aside).toContain('md:w-60')
    expect(aside).not.toContain('class="hidden')
    expect(aside).not.toContain('md:flex')
    expect(aside).toContain('<nav aria-label="Primary"')
    expect(aside).toContain('min-h-0 flex-1 overflow-y-auto')
    expect(aside).toContain('<a href="/instructor" aria-current="page">Exams</a>')
    expect(aside).toContain('<a href="/instructor/students">Student List Upload</a>')
    expect(html.match(/<nav aria-label="Primary"/g)).toHaveLength(1)
    expect(html.match(/href="\/instructor\/students"/g)).toHaveLength(1)
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(header).not.toContain('<nav')
    expect(header).not.toContain('Student List Upload')
    expect(html.match(/Exam workspace/g)).toHaveLength(1)
    expect(html.match(/<main /g)).toHaveLength(1)
  })

  it('leaves active-link semantics under the supplied navigation owner', () => {
    const html = renderToStaticMarkup(<AppShell navigation={<a href="/instructor/students" aria-current="page">Student List Upload</a>} />)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
    expect(html).not.toContain('aria-selected')
  })

  it('supports a children-only shell without requiring a navigation or routing provider', () => {
    expect(() => renderToStaticMarkup(<AppShell><button type="button">Role action</button></AppShell>)).not.toThrow()
    expect(renderToStaticMarkup(<AppShell />)).toContain('<main class="flex-1 p-3 md:p-6"></main>')
  })

  it.each([null, undefined, false])('keeps other-role mobile branding without an empty compact rail for navigation=%s', (navigation) => {
    const html = renderToStaticMarkup(<AppShell navigation={navigation}><p>Other role</p></AppShell>)
    expect(html).toContain('<aside class="hidden w-60')
    expect(html).toContain('<header')
    expect(html).not.toContain('h-dvh')
    expect(html).not.toContain('aria-label="Primary"')
    expect(html.match(/Other role/g)).toHaveLength(1)
  })

  it('renders the supplied account controls once at the top right, not inside main or navigation', () => {
    const account = <button type="button" aria-label="Synthetic account menu">Synthetic account controls</button>
    const html = renderToStaticMarkup(<AppShell navigation={<a href="/instructor">Exams</a>} account={account}><h1>Exam workspace</h1></AppShell>)
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'))
    const aside = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'))
    expect(header).toContain('h-16 min-w-0 shrink-0 items-center justify-end')
    expect(header).toContain('aria-label="Synthetic account menu"')
    expect(header).toContain('Synthetic account controls')
    expect(html.match(/Synthetic account controls/g)).toHaveLength(1)
    expect(main).not.toContain('Synthetic account')
    expect(aside).not.toContain('Synthetic account')
    expect(main).toContain('Exam workspace')
    expect(html.match(/<nav aria-label="Primary"/g)).toHaveLength(1)
  })

  it('provides no account information or fallback sign-out action when the slot is absent', () => {
    const html = renderToStaticMarkup(<AppShell navigation={<a href="/instructor">Exams</a>}>Current workspace</AppShell>)
    expect(html).not.toContain('Sign out')
    expect(html).not.toContain('Signed in')
    expect(html).not.toContain('Account')
  })
})
