import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ManiacCardsStateService } from './maniac-cards-state.service';
import { ManiacCardsController } from './maniac-cards.controller';
import { MANIAC_CARDS_STATE_FILE, MANIAC_CARDS_STATIC_DIR } from './maniac-cards.tokens';

@Module({
    controllers: [ManiacCardsController],
    providers: [
        {
            provide: MANIAC_CARDS_STATIC_DIR,
            useValue: resolve(process.cwd(), 'static/maniac-cards'),
        },
        {
            provide: MANIAC_CARDS_STATE_FILE,
            useFactory: (): string => {
                const envPath = process.env.MANIAC_CARDS_STATE_FILE?.trim();
                return envPath !== undefined && envPath !== ''
                    ? envPath
                    : resolve(process.cwd(), 'data/maniac-cards/state.json');
            },
        },
        ManiacCardsStateService,
    ],
})
export class ManiacCardsModule {}
