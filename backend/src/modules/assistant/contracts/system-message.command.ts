import { z } from 'zod';

export const TRANSCRIPT_TOPICS = ['meeting-transcript.ready', 'meeting-transcript.failed'] as const;

export const SCREENING_TOPICS = [
    'resume-screening.completed',
    'resume-screening.failed',
    'resume-screening.cancelled',
] as const;

/** What the system message is about; notifications pick their type by it. */
export const SYSTEM_MESSAGE_TOPICS = [...TRANSCRIPT_TOPICS, ...SCREENING_TOPICS] as const;

export type SystemMessageTopic = (typeof SYSTEM_MESSAGE_TOPICS)[number];
export type TranscriptTopic = (typeof TRANSCRIPT_TOPICS)[number];
export type ScreeningTopic = (typeof SCREENING_TOPICS)[number];

export const transcriptSubjectSchema = z.object({
    fileId: z.string().min(1),
    fileName: z.string().min(1),
});

/** `title` carries the number and the name of the task, e.g. "№42 Менеджеры ВЭД". */
export const screeningSubjectSchema = z.object({
    screeningId: z.string().min(1),
    title: z.string().min(1),
});

export type TranscriptSubject = z.infer<typeof transcriptSubjectSchema>;
export type ScreeningSubject = z.infer<typeof screeningSubjectSchema>;

/** The subject depends on the topic: a file for transcriptions, a task for screenings. */
export const systemMessageSubjectSchema = z.union([
    transcriptSubjectSchema,
    screeningSubjectSchema,
]);
export type SystemMessageSubject = TranscriptSubject | ScreeningSubject;

/** The pair topic + subject: a topic is only valid together with its own kind of subject. */
export const topicSubjectSchema = z.union([
    z.object({ topic: z.enum(TRANSCRIPT_TOPICS), subject: transcriptSubjectSchema }),
    z.object({ topic: z.enum(SCREENING_TOPICS), subject: screeningSubjectSchema }),
]);

export type TopicSubject = z.infer<typeof topicSubjectSchema>;

export function isScreeningTopic(topic: SystemMessageTopic): topic is ScreeningTopic {
    return (SCREENING_TOPICS as readonly string[]).includes(topic);
}

export function isScreeningSubject(subject: SystemMessageSubject): subject is ScreeningSubject {
    return 'screeningId' in subject;
}

const baseSchema = z.object({
    sessionId: z.string().min(1),
    ownerId: z.string().min(1),
    text: z.string().min(1),
    /** Ids of files of the owner shown under the message, in this order. */
    attachments: z.array(z.string().min(1)),
    /** Idempotency key, usually the id of the source domain event. */
    dedupKey: z.string().min(1),
});

/** `subject` is the object of the message for notifications: never the message text. */
export const systemMessageCommandSchema = z.union([
    baseSchema.extend({ topic: z.enum(TRANSCRIPT_TOPICS), subject: transcriptSubjectSchema }),
    baseSchema.extend({ topic: z.enum(SCREENING_TOPICS), subject: screeningSubjectSchema }),
]);

/** A message of the agent to post into a chat without a question of the user. */
export type SystemMessageCommand = z.infer<typeof systemMessageCommandSchema>;
