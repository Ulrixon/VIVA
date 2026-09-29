import type { ReactNode } from 'react'

type AppShellProps = {
  children?: ReactNode
}

export default function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white md:flex md:flex-col">
        <div className="flex h-16 items-center px-6 text-lg font-semibold tracking-tight text-sky-700">
          VIVA
        </div>
        <nav aria-label="Primary" className="flex-1 px-3 py-4" />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center border-b border-slate-200 bg-white px-6">
          <span className="text-lg font-semibold text-sky-700 md:hidden">VIVA</span>
        </header>
        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  )
}
