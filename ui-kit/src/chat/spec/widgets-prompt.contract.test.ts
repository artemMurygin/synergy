import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildSpecWidgetsPrompt } from './catalog'

// Контракт ui-kit -> backend: эталон инструкции лежит рядом (UPDATE_CONTRACT=1 перезаписывает),
// backend сверяет с ним константу SPEC_WIDGETS_PROMPT (spec-widgets-prompt.contract.spec.ts).
const FIXTURE = resolve(__dirname, 'widgets-prompt.fixture.txt')

describe('инструкция по блокам spec (контракт с backend)', () => {
  const actual = buildSpecWidgetsPrompt()
  if (process.env.UPDATE_CONTRACT === '1') {
    writeFileSync(FIXTURE, actual)
  }

  it('buildSpecWidgetsPrompt() совпадает с эталонным файлом', () => {
    expect(existsSync(FIXTURE)).toBe(true)
    expect(actual).toBe(readFileSync(FIXTURE, 'utf8'))
  })
})
