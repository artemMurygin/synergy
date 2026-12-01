import { describe, expect, it } from 'vitest';
import { buildCallUrl } from './call-url';

describe('buildCallUrl', () => {
    it('строит ссылку на карточку звонка', () => {
        expect(buildCallUrl('https://vocal.example.com', 's1', 'p1', '42')).toBe(
            'https://vocal.example.com/space/s1/project/p1/calls/42',
        );
    });

    it('убирает завершающий слэш базового адреса', () => {
        expect(buildCallUrl('https://vocal.example.com/', 's1', 'p1', '42')).toBe(
            'https://vocal.example.com/space/s1/project/p1/calls/42',
        );
        expect(buildCallUrl('https://vocal.example.com///', 's1', 'p1', '42')).toBe(
            'https://vocal.example.com/space/s1/project/p1/calls/42',
        );
    });

    it('кодирует сегменты', () => {
        expect(buildCallUrl('https://h.io', 'a/b', 'p 1', 'c?#')).toBe(
            'https://h.io/space/a%2Fb/project/p%201/calls/c%3F%23',
        );
    });

    it('возвращает null, если spaceId неизвестен', () => {
        expect(buildCallUrl('https://h.io', null, 'p1', '42')).toBeNull();
    });
});
