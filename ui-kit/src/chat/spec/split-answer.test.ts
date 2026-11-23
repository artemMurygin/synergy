import { describe, expect, it } from 'vitest'
import { hasSpecBlocks, splitAnswer } from './split-answer'

const P = '{"op":"add","path":"/root","value":"a"}'

describe('ordinary code fences', () => {
  it('does not take a fence that only starts with spec for a block', () => {
    expect(hasSpecBlocks('```specification\nтекст\n```')).toBe(false)
    expect(hasSpecBlocks(`\`\`\`spec\n${P}\n\`\`\``)).toBe(true)
  })

  it('keeps patch-like lines inside an ordinary code fence as prose', () => {
    const text = `Пример:\n\`\`\`json\n${P}\n\`\`\`\nГотово`
    expect(splitAnswer(text).map((s) => s.kind)).toEqual(['prose'])
  })

  it('does not hide the closing line of an ordinary code fence while streaming', () => {
    const text = 'Код:\n```js\nconst a = 1\n```'
    expect(splitAnswer(text, true)).toEqual([{ kind: 'prose', text }])
  })

  it('still hides an unfinished opening line outside a code fence', () => {
    expect(splitAnswer('Вывод\n```', true)).toEqual([{ kind: 'prose', text: 'Вывод' }])
  })
})

describe('splitAnswer', () => {
  it('returns one prose segment for a plain text', () => {
    expect(splitAnswer('Просто текст')).toEqual([{ kind: 'prose', text: 'Просто текст' }])
  })

  it('handles a block at the start', () => {
    expect(splitAnswer(`\`\`\`spec\n${P}\n\`\`\`\nПосле`)).toEqual([
      { kind: 'spec', body: P, closed: true },
      { kind: 'prose', text: 'После' },
    ])
  })

  it('handles a block at the end', () => {
    expect(splitAnswer(`До\n\`\`\`spec\n${P}\n\`\`\``)).toEqual([
      { kind: 'prose', text: 'До' },
      { kind: 'spec', body: P, closed: true },
    ])
  })

  it('handles several blocks in order', () => {
    const text = `a\n\`\`\`spec\n${P}\n\`\`\`\nb\n\`\`\`spec\n${P}\n\`\`\`\nc`
    expect(splitAnswer(text).map((s) => s.kind)).toEqual(['prose', 'spec', 'prose', 'spec', 'prose'])
  })

  it('treats bare patch lines as one block', () => {
    expect(splitAnswer(`a\n${P}\n${P}\nb`)).toEqual([
      { kind: 'prose', text: 'a' },
      { kind: 'spec', body: `${P}\n${P}`, closed: true },
      { kind: 'prose', text: 'b' },
    ])
  })

  it('runs an unclosed fence to the end of the text', () => {
    expect(splitAnswer(`a\n\`\`\`spec\n${P}\n{"op":"ad`)).toEqual([
      { kind: 'prose', text: 'a' },
      { kind: 'spec', body: `${P}\n{"op":"ad`, closed: false },
    ])
  })

  it('does not treat an ordinary code fence as a block', () => {
    expect(splitAnswer('```js\nx\n```').map((s) => s.kind)).toEqual(['prose'])
  })

  describe('while streaming', () => {
    it.each(['`', '``', '```', '```s', '```sp', '```spe'])('hides the incomplete opening line %j', (tail) => {
      expect(splitAnswer(`Текст\n${tail}`, true)).toEqual([{ kind: 'prose', text: 'Текст' }])
    })

    it('hides the opening line when it is the whole text', () => {
      expect(splitAnswer('``', true)).toEqual([])
    })

    it('keeps the incomplete line as prose when not streaming', () => {
      expect(splitAnswer('Текст\n``')).toEqual([{ kind: 'prose', text: 'Текст\n``' }])
    })

    it('does not hide a backtick in the middle of a line', () => {
      expect(splitAnswer('Вызов `foo', true)).toEqual([{ kind: 'prose', text: 'Вызов `foo' }])
    })

    it('does not hide an incomplete line that is followed by more text', () => {
      expect(splitAnswer('``\nещё', true)).toEqual([{ kind: 'prose', text: '``\nещё' }])
    })

    it('still opens a block on a complete fence', () => {
      expect(splitAnswer('```spec', true)).toEqual([{ kind: 'spec', body: '', closed: false }])
    })
  })
})
