import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Body, Controller, Get, Inject, NotFoundException, Patch, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/interface/http/decorators';
import { type ManiacCardsState, ManiacCardsStateService } from './maniac-cards-state.service';
import { MANIAC_CARDS_STATIC_DIR } from './maniac-cards.tokens';

interface UpdateStatusBody {
    key: string;
    status: string;
}

interface UpdateCheckBody {
    key: string;
    index: number;
    checked: boolean;
}

@ApiExcludeController()
@Public()
@Controller('maniac-cards')
export class ManiacCardsController {
    constructor(
        @Inject(MANIAC_CARDS_STATIC_DIR) private readonly staticDir: string,
        private readonly stateService: ManiacCardsStateService,
    ) {}

    @Get()
    async page(@Res() res: Response): Promise<void> {
        let body: Buffer;
        try {
            body = await readFile(join(this.staticDir, 'index.html'));
        } catch {
            throw new NotFoundException();
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
    }

    @Get('state')
    getState(): ManiacCardsState {
        return this.stateService.getState();
    }

    @Patch('state/status')
    async updateStatus(@Body() body: UpdateStatusBody): Promise<{ ok: true }> {
        await this.stateService.updateStatus(body.key, body.status);
        return { ok: true };
    }

    @Patch('state/check')
    async updateCheck(@Body() body: UpdateCheckBody): Promise<{ ok: true }> {
        await this.stateService.updateCheck(body.key, body.index, body.checked);
        return { ok: true };
    }
}
