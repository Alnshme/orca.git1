// @vitest-environment happy-dom
import { Terminal } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function nextEventLoop(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0))
}

function openTerminal(): {
  emitted: string[]
  terminal: Terminal
  textarea: HTMLTextAreaElement
} {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const terminal = new Terminal()
  terminal.open(container)
  const textarea = terminal.textarea
  if (!textarea) {
    throw new Error('xterm helper textarea was not created')
  }
  const emitted: string[] = []
  terminal.onData((data) => emitted.push(data))
  return { emitted, terminal, textarea }
}

function startComposition(textarea: HTMLTextAreaElement, text: string): void {
  textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  textarea.dispatchEvent(new CompositionEvent('compositionupdate', { data: text, bubbles: true }))
  textarea.value = text
}

function dispatchKeypress(textarea: HTMLTextAreaElement, text: string): void {
  const keypress = new KeyboardEvent('keypress', { key: text, bubbles: true })
  // happy-dom omits Chromium's legacy charCode field that xterm still reads.
  Object.defineProperty(keypress, 'charCode', { value: text.charCodeAt(0) })
  textarea.dispatchEvent(keypress)
}

type CompositionHelperInternals = {
  _pendingKeypressData: string
  _isSendingComposition: boolean
  _sendCompositionInput: (input: string) => void
}

function compositionHelperOf(terminal: Terminal): CompositionHelperInternals {
  return (
    terminal as unknown as {
      _core: { _compositionHelper: CompositionHelperInternals }
    }
  )._core._compositionHelper
}

/**
 * Why: CodeRabbit flagged the xterm-patch merge heuristic as untested for edge
 * cases. Drive `_sendCompositionInput` directly so we cover empty strings,
 * full duplicates, prefix/suffix overlaps, no-overlap, and surrogate pairs
 * without depending on full composition event timing.
 */
function mergeCompositionInput(
  terminal: Terminal,
  keypress: string,
  compositionInput: string
): string {
  const helper = compositionHelperOf(terminal)
  const emitted: string[] = []
  const dispose = terminal.onData((data) => emitted.push(data))
  helper._pendingKeypressData = keypress
  helper._sendCompositionInput(compositionInput)
  dispose.dispose()
  return emitted.join('')
}

describe('xterm IME composition de-duplication', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 10 })
    } as unknown as CanvasRenderingContext2D)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })

  describe('_sendCompositionInput merge heuristic', () => {
    it.each([
      {
        name: 'empty keypress keeps composition candidate',
        keypress: '',
        input: '한',
        expected: '한'
      },
      {
        name: 'empty composition keeps keypress',
        keypress: '한',
        input: '',
        expected: '한'
      },
      {
        name: 'both empty emits nothing',
        keypress: '',
        input: '',
        expected: ''
      },
      {
        name: 'full duplicate is not repeated',
        keypress: '한',
        input: '한',
        expected: '한'
      },
      {
        name: 'keypress is a suffix of composition (partial suffix overlap)',
        keypress: '한',
        input: '가한',
        expected: '가한'
      },
      {
        name: 'keypress is a prefix of composition (partial prefix containment)',
        keypress: '한',
        input: '한a',
        expected: '한a'
      },
      {
        name: 'composition is a prefix of keypress',
        keypress: '한ab',
        input: '한',
        expected: '한ab'
      },
      {
        name: 'no shared edge concatenates keypress then composition',
        keypress: '한',
        input: 'a',
        expected: '한a'
      },
      {
        name: 'overlapping edge prefers composition-first when longer',
        keypress: 'bc',
        input: 'ab',
        expected: 'abc'
      },
      {
        name: 'repeated characters do not double-emit full keypress',
        keypress: 'aa',
        input: 'a',
        expected: 'aa'
      },
      {
        name: 'surrogate-pair emoji composition is preserved whole',
        keypress: '👍',
        input: '👍!',
        expected: '👍!'
      },
      {
        name: 'surrogate-pair keypress not duplicated when composition matches',
        keypress: '👍',
        input: '👍',
        expected: '👍'
      }
    ])('$name', ({ keypress, input, expected }) => {
      const { terminal } = openTerminal()
      expect(mergeCompositionInput(terminal, keypress, input)).toBe(expected)
      expect(compositionHelperOf(terminal)._pendingKeypressData).toBe('')
      terminal.dispose()
    })
  })

  it('emits a post-composition IBus Hangul keypress only once', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '한')
    await nextEventLoop()

    // Why: IBus clears at compositionend, then restores the same commit after
    // xterm's keypress path has already emitted it.
    textarea.value = ''
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    const compositionHelper = (
      terminal as unknown as {
        _core: {
          _compositionHelper: {
            _isSendingComposition: boolean
            _pendingKeypressData: string
          }
        }
      }
    )._core._compositionHelper
    expect(compositionHelper._isSendingComposition).toBe(true)
    dispatchKeypress(textarea, '한')
    expect(compositionHelper._pendingKeypressData).toBe('한')
    expect(emitted).toEqual([])
    textarea.value = '한'
    textarea.dispatchEvent(
      new InputEvent('input', { data: '한', inputType: 'insertText', bubbles: true })
    )
    await nextEventLoop()

    expect(emitted.join('')).toBe('한')
    terminal.dispose()
  })

  it('preserves composition-first order when keypress overlaps its suffix', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '가한')
    await nextEventLoop()

    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    dispatchKeypress(textarea, '한')
    await nextEventLoop()

    expect(emitted.join('')).toBe('가한')
    terminal.dispose()
  })

  it('emits unmatched keypress before propagated composition text', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '한')
    await nextEventLoop()

    textarea.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'a', bubbles: true }))
    textarea.value = 'a'
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    dispatchKeypress(textarea, '한')
    await nextEventLoop()

    expect(emitted.join('')).toBe('한a')
    terminal.dispose()
  })

  it('does not repeat keypress contained before propagated composition text', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '한')
    await nextEventLoop()

    textarea.dispatchEvent(
      new CompositionEvent('compositionupdate', { data: '한a', bubbles: true })
    )
    textarea.value = '한a'
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    dispatchKeypress(textarea, '한')
    await nextEventLoop()

    expect(emitted.join('')).toBe('한a')
    terminal.dispose()
  })

  it('merges multiple deferred keypresses with partial textarea overlap', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '한')
    await nextEventLoop()

    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    dispatchKeypress(textarea, 'a')
    dispatchKeypress(textarea, 'b')
    textarea.value = '한a'
    await nextEventLoop()

    expect(emitted.join('')).toBe('한ab')
    terminal.dispose()
  })

  it('reconciles buffered keypress before immediate keydown finalization', async () => {
    const { emitted, terminal, textarea } = openTerminal()
    startComposition(textarea, '한')
    await nextEventLoop()

    textarea.value = ''
    textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    dispatchKeypress(textarea, '한')
    textarea.value = '한'
    const keydown = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true })
    Object.defineProperty(keydown, 'keyCode', { value: 65 })
    textarea.dispatchEvent(keydown)
    await nextEventLoop()

    expect(emitted.join('')).toBe('한a')
    terminal.dispose()
  })
})
