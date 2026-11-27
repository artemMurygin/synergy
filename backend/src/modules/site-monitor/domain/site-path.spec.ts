import { describe, expect, it } from 'vitest';
import { InvalidSitePathError, SitePath } from './site-path';

describe('SitePath', () => {
    it('takes pathname from a full url', () => {
        expect(SitePath.from('https://synergy.ru/about/team?x=1#top').value).toBe('/about/team');
    });

    it('accepts a bare path and strips trailing slash', () => {
        expect(SitePath.from('/about/').value).toBe('/about');
        expect(SitePath.from('https://synergy.ru/').value).toBe('/');
    });

    it('rejects garbage', () => {
        expect(() => SitePath.from('')).toThrow(InvalidSitePathError);
        expect(() => SitePath.from('about')).toThrow(InvalidSitePathError);
    });

    it('checks containment by segments', () => {
        const about = SitePath.from('/about');
        expect(SitePath.from('/about').isWithin(about)).toBe(true);
        expect(SitePath.from('/about/team').isWithin(about)).toBe(true);
        expect(SitePath.from('/about-us').isWithin(about)).toBe(false);
        expect(SitePath.from('/other/about').isWithin(about)).toBe(false);
        expect(SitePath.from('/anything').isWithin(SitePath.from('/'))).toBe(true);
    });

    it('returns first two segments as section', () => {
        expect(SitePath.from('/a/b/c/d').section().value).toBe('/a/b');
        expect(SitePath.from('/a/b').section().value).toBe('/a/b');
        expect(SitePath.from('/a').section().value).toBe('/a');
        expect(SitePath.from('/').section().value).toBe('/');
    });
});
