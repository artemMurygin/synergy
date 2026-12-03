import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../../../auth/interface/http/decorators';
import { CATALOG_EDITOR_STATIC_DIR } from '../../catalog-editor.tokens';

interface AssetSpec {
    /** Путь относительно каталога статики. */
    readonly path: string;
    readonly contentType: string;
}

const JS = 'text/javascript; charset=utf-8';
const CSS = 'text/css; charset=utf-8';

/** Белый список: на страницу отдаются только эти имена, всё прочее - 404 (без внешних ресурсов). */
const ASSETS: Readonly<Record<string, AssetSpec>> = {
    'app.js': { path: 'app.js', contentType: JS },
    'auth.js': { path: 'auth.js', contentType: JS },
    'api.js': { path: 'api.js', contentType: JS },
    'commands.js': { path: 'commands.js', contentType: JS },
    'dom.js': { path: 'dom.js', contentType: JS },
    'dialogs.js': { path: 'dialogs.js', contentType: JS },
    'edit-flow.js': { path: 'edit-flow.js', contentType: JS },
    'reference-model.js': { path: 'reference-model.js', contentType: JS },
    'records-grid.js': { path: 'records-grid.js', contentType: JS },
    'columns.js': { path: 'columns.js', contentType: JS },
    'organisations-grid.js': { path: 'organisations-grid.js', contentType: JS },
    'qualification-grid.js': { path: 'qualification-grid.js', contentType: JS },
    'dictionaries-grid.js': { path: 'dictionaries-grid.js', contentType: JS },
    'styles.css': { path: 'styles.css', contentType: CSS },
    'tabulator.min.js': { path: 'vendor/tabulator.min.js', contentType: JS },
    'tabulator.min.css': { path: 'vendor/tabulator.min.css', contentType: CSS },
};

/** Шрифты Raleway и Onest лежат в `fonts/`; имя - без каталогов и точек подряд. */
const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*\.woff2$/;

function resolveAsset(file: string): AssetSpec | null {
    const listed = Object.hasOwn(ASSETS, file) ? ASSETS[file] : undefined;
    if (listed !== undefined) return listed;
    return FONT_NAME.test(file) ? { path: `fonts/${file}`, contentType: 'font/woff2' } : null;
}

/** Страница редактора каталога: статика из `backend/static/catalog-editor`, без авторизации. */
@ApiExcludeController()
@Public()
@Controller('catalog-editor')
export class CatalogEditorPageController {
    constructor(@Inject(CATALOG_EDITOR_STATIC_DIR) private readonly staticDir: string) {}

    @Get()
    async page(@Res() res: Response): Promise<void> {
        await this.send(res, 'index.html', 'text/html; charset=utf-8');
    }

    @Get('assets/:file')
    async asset(@Param('file') file: string, @Res() res: Response): Promise<void> {
        const spec = resolveAsset(file);
        if (spec === null) throw new NotFoundException();
        await this.send(res, spec.path, spec.contentType);
    }

    private async send(res: Response, path: string, contentType: string): Promise<void> {
        let body: Buffer;
        try {
            body = await readFile(join(this.staticDir, path));
        } catch {
            throw new NotFoundException();
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
    }
}
