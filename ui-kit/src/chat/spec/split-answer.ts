export type AnswerSegment =
  | { kind: 'prose'; text: string }
  | { kind: 'spec'; body: string; closed: boolean }

const SPEC_FENCE_OPEN = /^\s*```spec\s*$/
const FENCE_CLOSE = /^\s*```\s*$/
const PATCH_LINE = /^\s*\{"op"/
const HAS_SPEC = /```spec|^\s*\{"op"/m

/** Cheap check for the fast path: no spec block and no bare patch lines means a plain markdown answer. */
export function hasSpecBlocks(text: string): boolean {
  return HAS_SPEC.test(text)
}

/**
 * Splits an answer into prose and spec blocks, keeping their order.
 * generative-frame merges all prose and all patches of an answer, so the position of a widget is lost there.
 * A block is a ```spec fence (an unclosed one runs to the end of the text) or a run of bare patch lines.
 */
export function splitAnswer(text: string): AnswerSegment[] {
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

  for (const line of text.split('\n')) {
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
    } else if (PATCH_LINE.test(line)) {
      flushProse()
      block = [line]
      bare = true
    } else {
      prose.push(line)
    }
  }
  if (block) flushBlock(bare)
  flushProse()
  return segments
}
