import { describe, expect, it } from 'vitest';
import { formatMaterialLinks } from './material-links';

const cell = (
    value: string,
    links: { text: string; url: string }[] = [],
): { value: string; links: { text: string; url: string }[] } => ({
    value,
    links,
});

describe('formatMaterialLinks', () => {
    it('одна ссылка без значимой подписи -> URL', () => {
        expect(
            formatMaterialLinks(
                cell('Учебный план', [{ text: 'Учебный план', url: 'https://a/1' }]),
                'Учебный план',
            ),
        ).toBe('https://a/1');
        expect(formatMaterialLinks(cell('#', [{ text: '#', url: 'https://a/1' }]), 'Бриф')).toBe(
            'https://a/1',
        );
        expect(formatMaterialLinks(cell('', [{ text: '', url: 'https://a/1' }]), 'Бриф')).toBe(
            'https://a/1',
        );
    });

    it('одна ссылка со значимой подписью -> «подпись: URL»', () => {
        expect(
            formatMaterialLinks(
                cell('План 2024.pdf', [{ text: 'План 2024.pdf', url: 'https://a/1' }]),
                'Учебный план',
            ),
        ).toBe('План 2024.pdf: https://a/1');
    });

    it('несколько ссылок -> строки «подпись: URL»', () => {
        expect(
            formatMaterialLinks(
                cell('A B', [
                    { text: 'A', url: 'https://a/1' },
                    { text: 'B', url: 'https://a/2' },
                ]),
                'Презентация',
            ),
        ).toBe('A: https://a/1\nB: https://a/2');
    });

    it('в списке подпись # отбрасывается', () => {
        expect(
            formatMaterialLinks(
                cell('', [
                    { text: 'A', url: 'https://a/1' },
                    { text: '#', url: 'https://a/2' },
                ]),
                'Презентация',
            ),
        ).toBe('A: https://a/1\nhttps://a/2');
    });

    it('без ссылок - текст как есть', () => {
        expect(formatMaterialLinks(cell(' см. у менеджера '), 'Бриф')).toBe('см. у менеджера');
    });

    it('«Нет ссылки в реестре» и пусто -> null', () => {
        expect(formatMaterialLinks(cell('Нет ссылки в реестре'), 'Бриф')).toBeNull();
        expect(formatMaterialLinks(cell(''), 'Бриф')).toBeNull();
        expect(formatMaterialLinks(cell('-'), 'Бриф')).toBeNull();
    });
});
