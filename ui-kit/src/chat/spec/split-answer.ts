export type AnswerSegment =
  | { kind: 'prose'; text: string }
  | { kind: 'spec'; body: string; closed: boolean }

const SPEC_FENCE_OPEN = /^\s*```spec\s*$/
const FENCE_CLOSE = /^\s*```\s*$/
/** Start of an opening line that is still being typed: `, ``, ```, ```s ... ```spe. */
const PARTIAL_OPEN = /^\s*(`|``|```|```s|```sp|```spe)$/
const PATCH_LINE = /^\s*\{"op"/
const CODE_FENCE = /^\s*```/
const HAS_SPEC = /^\s*```spec\s*$|^\s*\{"op"/m

/** Cheap check for the fast path: no spec block and no bare patch lines means a plain markdown answer. */
export function hasSpecBlocks(text: string): boolean {
  return HAS_SPEC.test(text)
}

/**
 * Splits an answer into prose and spec blocks, keeping their order.
 * generative-frame merges all prose and all patches of an answer, so the position of a widget is lost there.
 * While streaming, an incomplete opening line at the very end is hidden.
 * A block is a ```spec fence (an unclosed one runs to the end of the text) or a run of bare patch lines.
 */
export function splitAnswer(text: string, streaming = false): AnswerSegment[] {
  const segments: AnswerSegment[] = []
  let prose: string[] = []
  let block: string[] | null = null
  let bare = false

  const flushProse = () => {
    const joined = prose.join('\n')
    if (joined.trim() !== '') segments.push({ kind: 'prose', text: joined })
    prose = []
  }
  const flushBlock = (closed: boolean) => {
    if (block) segments.push({ kind: 'spec', body: block.join('\n'), closed })
    block = null
    bare = false
  }

  /** Inside an ordinary markdown code fence: patch-like lines there are code, a lone ``` there is its closing line. */
  let inCode = false
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    if (block) {
      if (bare) {
        if (PATCH_LINE.test(line)) {
          block.push(line)
          continue
        }
        flushBlock(true)
      } else if (FENCE_CLOSE.test(line)) {
        flushBlock(true)
        continue
      } else {
        block.push(line)
        continue
      }
    }
    if (SPEC_FENCE_OPEN.test(line)) {
      flushProse()
      block = []
    } else if (!inCode && PATCH_LINE.test(line)) {
      flushProse()
      block = [line]
      bare = true
    } else if (streaming && index === lines.length - 1 && !inCode && PARTIAL_OPEN.test(line)) {
      // the opening line of a block is not typed out yet: do not flash it as prose
    } else {
      if (CODE_FENCE.test(line)) inCode = !inCode
      prose.push(line)
    }
  }
  if (block) flushBlock(bare)
  flushProse()
  return segments
}
