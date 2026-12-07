import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { QualityReportSettings } from '../config/quality-report-settings';
import { JOB_NAMES, QUEUE_NAMES } from './queue.constants';

const SCHEDULER_ID = 'vocal-ai-quality-report';
const TIMEZONE = 'Europe/Moscow';

@Injectable()
export class VocalAiQualityReportScheduler implements OnApplicationBootstrap {
    constructor(
        @InjectQueue(QUEUE_NAMES.VOCAL_AI_QUALITY_REPORT) private readonly queue: Queue,
        private readonly settings: QualityReportSettings,
    ) {}

    async onApplicationBootstrap(): Promise<void> {
        await this.register();
    }

    async register(): Promise<void> {
        await this.queue.upsertJobScheduler(
            SCHEDULER_ID,
            { pattern: this.settings.cron, tz: TIMEZONE },
            {
                name: JOB_NAMES.SEND_QUALITY_REPORT,
                data: {},
                opts: {
                    attempts: this.settings.attempts,
                    backoff: { type: 'exponential', delay: this.settings.backoffMs },
                },
            },
        );
    }
}
