import { describe, expect, it } from 'vitest';
import { TRANSCRIPTION_CONFIG } from '../../../transcription.config';
import {
    MeetingTranscriptionQueueModule,
    meetingTranscriptionJobOptions,
} from './meeting-transcription-queue.module';

describe('MeetingTranscriptionQueueModule', () => {
    it('registers the meeting-transcription queue', () => {
        const imports: unknown = Reflect.getMetadata('imports', MeetingTranscriptionQueueModule);
        expect(JSON.stringify(imports)).toContain('meeting-transcription');
    });

    it('takes attempts from TRANSCRIPTION_CONFIG and retries with an exponential 30 s backoff', () => {
        const options = meetingTranscriptionJobOptions();

        expect(options.attempts).toBe(TRANSCRIPTION_CONFIG.base.attempts);
        expect(options.backoff).toEqual({ type: 'exponential', delay: 30_000 });
    });
});
