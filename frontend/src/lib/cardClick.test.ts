import { describe, expect, it } from 'vitest'
import { isCardClick } from './cardClick'

// A tiny element tree: closest() walks up through parents, contains() checks ancestry.
interface Node { tag: string; parent: Node | null; closest(selector: string): Node | null; contains(node: Node): boolean }
const CONTROL_TAGS = new Set(['button', 'input', 'summary', 'a', 'section-with-tabindex'])
function node(tag: string, parent: Node | null = null): Node {
  const self: Node = {
    tag, parent,
    closest: () => { for (let at: Node | null = self; at; at = at.parent) if (CONTROL_TAGS.has(at.tag)) return at; return null },
    contains: (other) => { for (let at: Node | null = other; at; at = at.parent) if (at === self) return true; return false },
  }
  return self
}
const none = { isCollapsed: true, toString: () => '' }
const click = (target: Node, card: Node, selection = none) => isCardClick({ target: target as unknown as EventTarget, currentTarget: card as unknown as EventTarget }, selection)

describe('isCardClick', () => {
  const scroll = node('section-with-tabindex')
  const card = node('article', scroll)
  const text = node('p', card)

  it('selects on a click on plain card text', () => {
    expect(click(text, card)).toBe(true)
    expect(click(card, card)).toBe(true)
  })

  it('leaves controls inside the card to themselves', () => {
    expect(click(node('span', node('button', card)), card)).toBe(false)
    expect(click(node('input', card), card)).toBe(false)
    expect(click(node('summary', node('details', card)), card)).toBe(false)
  })

  it('still selects inside a focusable area that contains the card', () => {
    expect(click(text, card)).toBe(true)
  })

  it('does not select when the click ends a text selection', () => {
    expect(click(text, card, { isCollapsed: false, toString: () => 'Explains the data structure' })).toBe(false)
    expect(click(text, card, { isCollapsed: false, toString: () => '  ' })).toBe(true)
  })

  it('ignores a click without a target or card', () => {
    expect(isCardClick({ target: null, currentTarget: null }, none)).toBe(false)
  })
})
