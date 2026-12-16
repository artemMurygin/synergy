import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { PersonalReportSettingsPort } from '../../application/personal-report/personal-report-settings.port';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID = 'vocal-ai-personal-report';
const TIMEZONE = 'Europe/Moscow';

@Injectable()
export class VocalAiPersonalReportScheduler implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_PERSONAL_REPORT) private readonly queue: Queue,
        private readonly settings: PersonalReportSettingsPort,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { pattern: this.settings.cron, tz: TIMEZONE },
            {
                name: JOB_NAMES.SEND_PERSONAL_REPORTS,
                data: {},
                opts: {
                    attempts: this.settings.attempts,
                    backoff: { type: 'exponential', delay: this.settings.backoffMs },
                },
            },
        );
    }
}
