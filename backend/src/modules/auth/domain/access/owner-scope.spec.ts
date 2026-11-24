import { describe, expect, it } from 'vitest';
import { OwnerScope } from './owner-scope';

describe('OwnerScope', () => {
    it('all includes any owners, even an empty list', () => {
        const scope = OwnerScope.all();
        expect(scope.isAll).toBe(true);
        expect(scope.isEmpty).toBe(false);
        expect(scope.includes(['u1'])).toBe(true);
        expect(scope.includes([])).toBe(true);
    });

    it('a set includes an object when any of its owners is in the set', () => {
        const scope = OwnerScope.of(['u1', 'u2']);
        expect(scope.isAll).toBe(false);
        expect(scope.includes(['x', 'u2'])).toBe(true);
        expect(scope.includes(['x', 'y'])).toBe(false);
        expect(scope.includes([])).toBe(false);
    });

    it('an empty set means denial', () => {
        const scope = OwnerScope.none();
        expect(scope.isEmpty).toBe(true);
        expect(scope.includes(['u1'])).toBe(false);
        expect(OwnerScope.of([]).isEmpty).toBe(true);
    });

    it('union of sets merges the ids', () => {
        const merged = OwnerScope.of(['a']).union(OwnerScope.of(['b', 'a']));
        expect([...merged.userIds].sort()).toEqual(['a', 'b']);
        expect(merged.isAll).toBe(false);
    });

    it('union with all is all', () => {
        expect(OwnerScope.of(['a']).union(OwnerScope.all()).isAll).toBe(true);
        expect(OwnerScope.all().union(OwnerScope.of(['a'])).isAll).toBe(true);
    });

    it('union with none keeps the other side', () => {
        expect([...OwnerScope.none().union(OwnerScope.of(['a'])).userIds]).toEqual(['a']);
    });

    it('is immutable', () => {
        const source = ['a'];
        const scope = OwnerScope.of(source);
        source.push('b');
        expect(scope.includes(['b'])).toBe(false);
        const merged = scope.union(OwnerScope.of(['c']));
        expect([...scope.userIds]).toEqual(['a']);
        expect([...merged.userIds].sort()).toEqual(['a', 'c']);
        expect(Object.isFrozen(scope)).toBe(true);
    });
});
