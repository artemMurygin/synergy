import { Module } from '@nestjs/common';
import { AssistantModule } from '../../assistant/assistant.module';
import { TRANSCRIPTION_CONFIG } from '../transcription.config';
import { TranscriptionModule } from '../transcription.module';
import { MeetingChatEventSubscriptions } from './application/meeting-chat-event-subscriptions';
import {
    NotifyChatOnTranscriptFinished,
    NotifyChatOnTranscriptFinishedSettings,
} from './application/notify-chat-on-transcript-finished.subscriber';
import { MeetingChatPort } from './domain/ports/meeting-chat.port';
import { AssistantMeetingChat } from './infrastructure/assistant/assistant-meeting-chat';

/**
 * Сообщение в чат по результату расшифровки. Отдельный модуль, потому что `assistant` сам
 * зависит от `transcription` (специалист по встречам): так зависимости остаются без цикла.
 */
@Module({
    imports: [TranscriptionModule, AssistantModule],
    providers: [
        NotifyChatOnTranscriptFinished,
        MeetingChatEventSubscriptions,
        { provide: MeetingChatPort, useClass: AssistantMeetingChat },
        {
            provide: NotifyChatOnTranscriptFinishedSettings,
            useFactory: (): NotifyChatOnTranscriptFinishedSettings => ({
                maxRecordingSec: TRANSCRIPTION_CONFIG.base.maxDurationSec,
            }),
        },
    ],
})
export class MeetingChatModule {}
