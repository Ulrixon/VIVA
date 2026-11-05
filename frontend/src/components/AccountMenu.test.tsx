import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import AccountMenu from './AccountMenu'

describe('account disclosure', () => {
  it('keeps sign-out inside a closed native disclosure and never calls the handler during render', () => {
    const html = renderToStaticMarkup(<AccountMenu email="synthetic.instructor@vt.edu" role="instructor" onSignOut={async () => { throw new Error('Not requested') }} />)
    expect(html).toContain('<details ')
    expect(html).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/)
    expect(html).toContain('aria-label="Account menu"')
    expect(html).toContain('synthetic.instructor@vt.edu (instructor)')
    const panel = html.slice(html.indexOf('</summary>'), html.indexOf('</details>'))
    expect(panel).toContain('>Sign out</button>')
    expect(html.slice(0, html.indexOf('</summary>'))).not.toContain('Sign out')
    expect(html.match(/>Sign out<\/button>/g)).toHaveLength(1)
    expect(html).not.toContain('role="menu"')
  })

  it.each(['student', 'instructor', 'admin'] as const)('shows%s identity without adding navigation destinations', (role) => {
    const html = renderToStaticMarkup(<AccountMenu email={`synthetic.${role}@vt.edu`} role={role} onSignOut={async () => {}} />)
    expect(html).toContain(`synthetic.${role}@vt.edu`)
    expect(html).toContain(`>${role}</span>`)
    expect(html).not.toContain('href=')
  })

  it('renders a usable identity when email is absent and escapes supplied email text', () => {
    expect(renderToStaticMarkup(<AccountMenu role="student" onSignOut={async () => {}} />)).toContain('Signed-in account')
    const html = renderToStaticMarkup(<AccountMenu email={'<script>@vt.edu'} role="student" onSignOut={async () => {}} />)
    expect(html).toContain('&lt;script&gt;@vt.edu')
    expect(html).not.toContain('<script>')
  })
})
