import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SPEC_WIDGETS_PROMPT } from './spec-widgets-prompt';

// Contract ui-kit -> backend: the reference file is generated from the ui-kit catalog
// (UPDATE_CONTRACT=1 in ui-kit/src/chat/spec/widgets-prompt.contract.test.ts); the constant must equal it.
const FIXTURE = resolve(process.cwd(), '../ui-kit/src/chat/spec/widgets-prompt.fixture.txt');

describe('SPEC_WIDGETS_PROMPT (контракт с каталогом ui-kit)', () => {
    it('равна эталонному файлу из ui-kit', () => {
        expect(existsSync(FIXTURE)).toBe(true);
        expect(SPEC_WIDGETS_PROMPT).toBe(readFileSync(FIXTURE, 'utf8'));
    });
});
