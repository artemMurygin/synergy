import { describe, expect, it } from 'vitest';
import { EssayCheckInvalidInputError, EssayTextTooLongError } from './errors';
import { countWords, EssayText } from './essay-text';

const words = (n: number): string => Array.from({ length: n }, () => 'слово').join(' ');

describe('countWords', () => {
    it('считает пример из spec как 12 слов', () => {
        expect(
            countWords(
                'Как писал М.Ю. Лермонтов, всё-таки 5 лет — это срок, а всё же не вечность.',
            ),
        ).toBe(12);
    });

    it('слова через дефис — одно слово, «всё же» — два', () => {
        expect(countWords('всё-таки')).toBe(1);
        expect(countWords('всё же')).toBe(2);
    });

    it('инициалы с фамилией — одно слово, с пробелом и без', () => {
        expect(countWords('М.Ю. Лермонтов')).toBe(1);
        expect(countWords('М. Ю. Лермонтов')).toBe(1);
        expect(countWords('А. Пушкин')).toBe(1);
    });

    it('числа цифрами и символы не считаются; «пять лет» — два слова', () => {
        expect(countWords('5 лет')).toBe(1);
        expect(countWords('пять лет')).toBe(2);
        expect(countWords('— 2024 ... !? «» (1)')).toBe(0);
    });

    it('служебные слова учитываются', () => {
        expect(countWords('и в на не а')).toBe(5);
    });

    it('пустая строка — 0', () => {
        expect(countWords('')).toBe(0);
    });
});

describe('EssayText.create', () => {
    it('нормализует NFC, переводы строк, пробелы, мягкие переносы и нулевые пробелы', () => {
        const raw = 'й дом\r\nпро­бел​  и\t\tещё ﻿тут';
        const text = EssayText.create(raw);
        expect(text.value).toBe('й дом\nпробел и ещё тут');
        expect(text.value.normalize('NFC')).toBe(text.value);
        expect(text.value).not.toContain('\r');
    });

    it('считает слова и хранит wordCount', () => {
        const text = EssayText.create(
            'Как писал М.Ю. Лермонтов, всё-таки 5 лет — это срок, а всё же не вечность.',
        );
        expect(text.wordCount).toBe(12);
    });

    it('0 слов — EssayCheckInvalidInputError', () => {
        expect(() => EssayText.create('')).toThrow(EssayCheckInvalidInputError);
        expect(() => EssayText.create('  123 — !!! \n')).toThrow(EssayCheckInvalidInputError);
    });

    it('больше 2000 слов — EssayTextTooLongError', () => {
        expect(() => EssayText.create(words(2001))).toThrow(EssayTextTooLongError);
    });

    it('2000 слов допустимы', () => {
        expect(EssayText.create(words(2000)).wordCount).toBe(2000);
    });

    it('больше 30 000 символов — EssayTextTooLongError', () => {
        expect(() => EssayText.create('а'.repeat(30001))).toThrow(EssayTextTooLongError);
    });

    it('120 слов допустимы', () => {
        expect(EssayText.create(words(120)).wordCount).toBe(120);
    });
});
