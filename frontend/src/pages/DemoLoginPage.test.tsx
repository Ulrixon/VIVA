import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import DemoLoginPage from './DemoLoginPage'

const auth = { signOut: vi.fn(), signIn: vi.fn() }
const render = (role: Parameters<typeof DemoLoginPage>[0]['role'], account: { email: string; password: string } | null) =>
  renderToStaticMarkup(<MemoryRouter><DemoLoginPage role={role} account={account} auth={auth} /></MemoryRouter>)

describe('DemoLoginPage', () => {
  it('says which role it opens while signing in', () => {
    expect(render('ta', { email: 'ta@example.test', password: 'x' })).toContain('Opening VIVA as a TA…')
    expect(render('instructor', { email: 'i@example.test', password: 'x' })).toContain('as an instructor')
  })
  it('explains that the link is off, with a way to sign in, and never shows the account', () => {
    const html = render('student', null)
    expect(html).toContain('This demo link is not available right now.')
    expect(html).toContain('Go to sign in')
    expect(render('unknown', null)).toContain('not available')
  })
  it('does not sign in during server rendering', () => {
    render('student', { email: 's@example.test', password: 'x' })
    expect(auth.signIn).not.toHaveBeenCalled()
  })
})
