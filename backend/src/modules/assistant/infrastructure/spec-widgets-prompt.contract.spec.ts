import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';

// Контракт ui-kit -> backend: эталон генерируется из каталога ui-kit
// (UPDATE_CONTRACT=1 в ui-kit/src/chat/spec/widgets-prompt.contract.test.ts), константа должна ему равняться.
const FIXTURE = resolve(process.cwd(), '../ui-kit/src/chat/spec/widgets-prompt.fixture.txt');

describe('SPEC_WIDGETS_PROMPT (контракт с каталогом ui-kit)', () => {
    it('равна эталонному файлу из ui-kit', () => {
        expect(existsSync(FIXTURE)).toBe(true);
        expect(SPEC_WIDGETS_PROMPT).toBe(readFileSync(FIXTURE, 'utf8'));
    });
});
