import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOG_EDITOR_STATIC_DIR } from '../../../catalog-editor.tokens';
import { CatalogEditorPageController } from '../../../interface/http/catalog-editor-page.controller';
import {
    startCatalogHttpFixture,
    type CatalogHttpFixture,
} from '../../../../price-policy-rag/interface/http/testing/catalog-http-fixture';

describe('CatalogEditorPageController', () => {
    let fixture: CatalogHttpFixture;
    let dir: string;
    const get = (path: string): Promise<Response> => fetch(`${fixture.base}/catalog-editor${path}`);

    beforeAll(async () => {
        dir = mkdtempSync(join(tmpdir(), 'catalog-editor-static-'));
        mkdirSync(join(dir, 'vendor'));
        mkdirSync(join(dir, 'fonts'));
        writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Редактор</title>');
        writeFileSync(join(dir, 'app.js'), 'export const a = 1;');
        writeFileSync(join(dir, 'styles.css'), 'body{margin:0}');
        writeFileSync(join(dir, 'vendor', 'tabulator.min.js'), 'var T=1;');
        writeFileSync(join(dir, 'fonts', 'Onest.woff2'), 'font');
        writeFileSync(join(dir, 'secret.txt'), 'секрет');
        fixture = await startCatalogHttpFixture({
            controllers: [CatalogEditorPageController],
            providers: [{ provide: CATALOG_EDITOR_STATIC_DIR, useValue: dir }],
        });
    });
    afterAll(async () => {
        await fixture.app.close();
        rmSync(dir, { recursive: true, force: true });
    });

    it('GET /catalog-editor отдаёт index.html без токена', async () => {
        const res = await get('');
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        expect(res.headers.get('cache-control')).toBe('no-cache');
        expect(await res.text()).toContain('Редактор');
    });

    it.each([
        ['app.js', 'text/javascript'],
        ['styles.css', 'text/css'],
        ['tabulator.min.js', 'text/javascript'],
        ['Onest.woff2', 'font/woff2'],
    ])('GET assets/%s: верный Content-Type', async (file, type) => {
        const res = await get(`/assets/${file}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain(type);
        expect(res.headers.get('cache-control')).toBe('no-cache');
    });

    it.each([
        ['файл вне белого списка', 'secret.txt'],
        ['неизвестный файл', 'nope.js'],
        ['обход каталога', '..%2Fsecret.txt'],
        ['обход каталога через ..', '..%2F..%2Fpackage.json'],
        ['index.html не как ассет', 'index.html'],
        ['файл из белого списка, которого нет на диске', 'auth.js'],
    ])('404: %s', async (_name, file) => {
        expect((await get(`/assets/${file}`)).status).toBe(404);
    });
});
