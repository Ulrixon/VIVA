/**
 * Expo demo sign-in: /demo/instructor, /demo/ta and /demo/student sign in to a shared demo account,
 * so poster QR codes open VIVA without typing a password. Off unless the build sets VITE_DEMO_LOGIN=true.
 * Build-time values end up in the public JavaScript bundle: use demo accounts with synthetic data only,
 * and change their passwords when the event is over.
 */
export const DEMO_ROLES = ['instructor', 'ta', 'student'] as const
export type DemoRole = typeof DEMO_ROLES[number]
export interface DemoAccount { readonly email: string; readonly password: string }
export type DemoAccounts = Partial<Record<DemoRole, DemoAccount>>

export const DEMO_ROLE_LABELS: Record<DemoRole, string> = { instructor: 'an instructor', ta: 'a TA', student: 'a student' }

/** "/demo/ta" -> "ta"; any other path (including an unknown role) -> null. */
export function demoRoleFromPath(pathname: string): DemoRole | 'unknown' | null {
  const match = /^\/demo(?:\/([^/]*))?\/?$/.exec(pathname)
  if (!match) return null
  return (DEMO_ROLES as readonly string[]).includes(match[1] ?? '') ? match[1] as DemoRole : 'unknown'
}

type DemoEnv = Partial<Record<string, string | boolean | undefined>>

/** The demo accounts the build provides; none when the flag is off. A role without both values is left out. */
export function readDemoAccounts(env: DemoEnv): DemoAccounts {
  if (env.VITE_DEMO_LOGIN !== 'true') return {}
  const accounts: DemoAccounts = {}
  for (const role of DEMO_ROLES) {
    const key = role.toUpperCase()
    const email = env[`VITE_DEMO_${key}_EMAIL`], password = env[`VITE_DEMO_${key}_PASSWORD`]
    if (typeof email === 'string' && email.trim() && typeof password === 'string' && password) {
      accounts[role] = { email: email.trim(), password }
    }
  }
  return accounts
}
