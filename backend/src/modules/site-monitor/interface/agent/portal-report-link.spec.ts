import { describe, expect, it } from 'vitest';
import { portalReportLink } from './portal-report-link';

describe('portalReportLink', () => {
    const portal = 'https://portal.example.ru';

    it('builds a day link', () => {
        expect(portalReportLink(portal, { date: '2026-11-30' })).toBe(
            'https://portal.example.ru/site-monitor/2026-11-30',
        );
    });

    it('trims trailing slash of the portal url', () => {
        expect(portalReportLink(`${portal}/`, { date: '2026-11-30' })).toBe(
            'https://portal.example.ru/site-monitor/2026-11-30',
        );
    });

    it.each(['added', 'removed', 'reliability'] as const)('adds tab=%s', (tab) => {
        expect(portalReportLink(portal, { date: '2026-11-30', tab })).toBe(
            `https://portal.example.ru/site-monitor/2026-11-30?tab=${tab}`,
        );
    });

    it('encodes the card id', () => {
        expect(portalReportLink(portal, { date: '2026-11-30', card: 'a b/c&d' })).toBe(
            'https://portal.example.ru/site-monitor/2026-11-30?card=a%20b%2Fc%26d',
        );
    });

    it('returns null without portal url', () => {
        expect(portalReportLink(null, { date: '2026-11-30', tab: 'added' })).toBeNull();
    });
});
