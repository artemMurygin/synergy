import { Injectable } from '@nestjs/common';
import { HhResumeSearchPort } from '../domain/ports/hh-resume-search.port';
import { type SearchParams } from '../domain/search-params';
import { RecruitingPermissionGuard } from './recruiting-permission-guard';

export const PREVIEW_DEPTH = 2000;
export const PREVIEW_SAMPLES = 5;

export interface PreviewSearchInput {
    userId: string;
    search: SearchParams;
}

export interface SearchSample {
    title: string | null;
    area: string | null;
    experienceMonths: number | null;
}

export interface SearchPreview {
    found: number;
    available: number;
    samples: SearchSample[];
}

@Injectable()
export class PreviewSearchUseCase {
    constructor(
        private readonly guard: RecruitingPermissionGuard,
        private readonly search: HhResumeSearchPort,
    ) {}

    async execute(input: PreviewSearchInput): Promise<SearchPreview> {
        await this.guard.ensureCanScreen(input.userId);
        const page = await this.search.searchPage(input.search, 0, PREVIEW_SAMPLES);
        return {
            found: page.found,
            available: Math.min(page.found, PREVIEW_DEPTH),
            samples: page.items.slice(0, PREVIEW_SAMPLES).map((item) => ({
                title: item.fields.title ?? null,
                area: item.fields.area?.name ?? null,
                experienceMonths: item.fields.total_experience?.months ?? null,
            })),
        };
    }
}
