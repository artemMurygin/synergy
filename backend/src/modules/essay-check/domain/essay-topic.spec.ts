import { describe, expect, it } from 'vitest';
import { EssayCheckInvalidInputError } from './errors';
import { EssayTopic } from './essay-topic';

describe('EssayTopic', () => {
    it('обрезает пробелы по краям', () => {
        expect(EssayTopic.create('  Что такое добро?  ').value).toBe('Что такое добро?');
    });

    it('пустая и пробельная тема отклоняется', () => {
        expect(() => EssayTopic.create('')).toThrow(EssayCheckInvalidInputError);
        expect(() => EssayTopic.create('   ')).toThrow(EssayCheckInvalidInputError);
    });

    it('500 символов допустимы, 501 — нет', () => {
        expect(EssayTopic.create('т'.repeat(500)).value).toHaveLength(500);
        expect(() => EssayTopic.create('т'.repeat(501))).toThrow(EssayCheckInvalidInputError);
    });
});
