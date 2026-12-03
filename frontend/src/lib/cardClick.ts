// Controls inside a card keep their own click; only a click on the card's plain area selects it.
const CONTROLS = 'a, button, input, select, textarea, label, summary, [contenteditable], [role="button"], [tabindex]:not([tabindex="-1"])'

/**
 * True when a click on a card should select it: not on a control inside the card, and not the end
 * of a text selection (a grader copying a rubric definition).
 */
export function isCardClick(
  event: { target: EventTarget | null; currentTarget: EventTarget | null },
  selection: Pick<Selection, 'isCollapsed' | 'toString'> | null = typeof window === 'undefined' ? null : window.getSelection(),
): boolean {
  const target = event.target as Element | null
  const card = event.currentTarget as Element | null
  if (!target || !card || typeof target.closest !== 'function') return false
  const control = target.closest(CONTROLS)
  if (control && control !== card && card.contains(control)) return false
  return !(selection && !selection.isCollapsed && selection.toString().trim())
}
