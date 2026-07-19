import { describe, expect, it } from 'vitest'
import { CloseTab, UpdatePaneLayout } from './session-tabs-schemas'

const WT = 'id:wt'

describe('CloseTab (session.tabs.close params)', () => {
  it('round-trips each typed close reason', () => {
    for (const reason of ['user', 'pty-exit', 'cleanup'] as const) {
      const parsed = CloseTab.parse({ worktree: WT, tabId: 'tab-1', reason })
      expect(parsed).toMatchObject({ tabId: 'tab-1', reason })
    }
  })

  it('accepts a reasonless payload from legacy clients', () => {
    // Why: version skew — old clients never send a reason; the close must
    // still validate and keep its legacy user-close semantics.
    const parsed = CloseTab.parse({ worktree: WT, tabId: 'tab-1' })
    expect(parsed.tabId).toBe('tab-1')
    expect(parsed.reason).toBeUndefined()
  })

  it('rejects an unknown close reason', () => {
    expect(() =>
      CloseTab.parse({ worktree: WT, tabId: 'tab-1', reason: 'transport-glitch' })
    ).toThrow()
  })
})

describe('UpdatePaneLayout.root (untrusted remote pane-layout tree)', () => {
  it('accepts a valid split tree', () => {
    const parsed = UpdatePaneLayout.parse({
      worktree: WT,
      tabId: 'tab',
      root: {
        type: 'split',
        direction: 'horizontal',
        first: { type: 'leaf', leafId: 'a' },
        second: { type: 'leaf', leafId: 'b' },
        ratio: 0.5
      }
    })
    expect(parsed.root).toMatchObject({ type: 'split', direction: 'horizontal' })
  })

  it('accepts a null root', () => {
    expect(UpdatePaneLayout.parse({ worktree: WT, tabId: 'tab', root: null }).root).toBeNull()
  })

  it('rejects an over-deep tree instead of overflowing the stack', () => {
    // Build a tree deeper than the cap (64) without recursion in the test.
    let node: unknown = { type: 'leaf', leafId: 'x' }
    for (let i = 0; i < 5000; i++) {
      node = {
        type: 'split',
        direction: 'vertical',
        first: node,
        second: { type: 'leaf', leafId: 'y' }
      }
    }
    expect(() => UpdatePaneLayout.parse({ worktree: WT, tabId: 'tab', root: node })).toThrow()
  })

  it('rejects a leaf with an invalid leafId', () => {
    expect(() =>
      UpdatePaneLayout.parse({ worktree: WT, tabId: 'tab', root: { type: 'leaf', leafId: '' } })
    ).toThrow()
  })

  it('rejects an unknown node type', () => {
    expect(() =>
      UpdatePaneLayout.parse({ worktree: WT, tabId: 'tab', root: { type: 'bogus' } })
    ).toThrow()
  })

  it('rejects a ratio outside 0..1', () => {
    expect(() =>
      UpdatePaneLayout.parse({
        worktree: WT,
        tabId: 'tab',
        root: {
          type: 'split',
          direction: 'horizontal',
          first: { type: 'leaf', leafId: 'a' },
          second: { type: 'leaf', leafId: 'b' },
          ratio: 5
        }
      })
    ).toThrow()
  })
})
