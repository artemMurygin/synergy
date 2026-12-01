import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = __dirname;

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sources(path);
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
    });
}

function importsOf(file: string): string[] {
    const text = readFileSync(file, 'utf8');
    return [...text.matchAll(/(?:from|import)\s+'([^']+)'/g)].map((m) => m[1]);
}

function offenders(files: string[], isForbidden: (spec: string) => boolean): string[] {
    return files.flatMap((file) =>
        importsOf(file)
            .filter(isForbidden)
            .map((spec) => `${relative(ROOT, file)} -> ${spec}`),
    );
}

describe('site-monitor dependency direction', () => {
    it('domain does not import application, infrastructure, interface or NestJS', () => {
        const found = offenders(
            sources(join(ROOT, 'domain')),
            (spec) =>
                spec.startsWith('@nestjs/') ||
                /(^|\/)(application|infrastructure|interface)(\/|$)/.test(spec),
        );
        expect(found).toEqual([]);
    });

    it('application does not import infrastructure or the HTTP layer', () => {
        const found = offenders(
            sources(join(ROOT, 'application')),
            (spec) =>
                /(^|\/)(infrastructure|interface)(\/|$)/.test(spec) ||
                spec.includes('shared/http/'),
        );
        expect(found).toEqual([]);
    });

    it('the module uses only the contracts of telegram and a fixed set of auth entry points', () => {
        const allowedAuth = new Set([
            'auth/auth.module',
            'auth/auth.tokens',
            'auth/interface/http/decorators',
            'auth/application/access-scope-resolver',
        ]);
        const found = offenders(sources(ROOT), (spec) => {
            const rest = /^(?:(?:\.\.\/)+|.*\/modules\/)(auth|telegram)\/(.*)$/.exec(spec);
            if (rest === null) return false;
            const path = rest[2];
            if (rest[1] === 'telegram') {
                return !(path.startsWith('contracts/') || path === 'telegram.module');
            }
            return !allowedAuth.has(`auth/${path}`);
        });
        expect(found).toEqual([]);
    });
});
