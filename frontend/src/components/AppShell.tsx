import type { ReactNode } from 'react'

type AppShellProps = {
  children?: ReactNode
  navigation?: ReactNode
  account?: ReactNode
}

export default function AppShell({ children, navigation = null, account = null }: AppShellProps) {
  const hasNavigation = navigation !== null && navigation !== undefined && navigation !== false
  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {hasNavigation ? (
        <aside className="sticky top-0 flex h-dvh w-16 shrink-0 self-start flex-col border-r border-slate-200 bg-white md:w-60">
          <div className="flex h-16 shrink-0 items-center justify-center text-sm font-semibold tracking-tight text-sky-700 md:justify-start md:px-6 md:text-lg">
            VIVA
          </div>
          <nav aria-label="Primary" className="min-h-0 flex-1 overflow-y-auto px-1 py-3 md:px-3">{navigation}</nav>
        </aside>
      ) : (
        <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white md:flex md:flex-col">
          <div className="flex h-16 items-center px-6 text-lg font-semibold tracking-tight text-sky-700">VIVA</div>
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 min-w-0 shrink-0 items-center justify-end border-b border-slate-200 bg-white px-3 md:px-6">
          {!hasNavigation && <span className="mr-auto text-lg font-semibold text-sky-700 md:hidden">VIVA</span>}
          {account}
        </header>
        <main className="flex-1 p-3 md:p-6">{children}</main>
      </div>
    </div>
  )
}
