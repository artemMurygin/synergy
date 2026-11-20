import { z } from 'zod';

const optionalText = z.string().nullable().optional();
const optionalNumber = z.number().nullable().optional();
const optionalFlag = z.boolean().nullable().optional();
const optionalDate = z.string().nullable().optional();
const identifier = z.union([z.string(), z.number()]);
const optionalIdentifier = identifier.nullable().optional();
const optionalJsonObject = z.record(z.string(), z.unknown()).nullable().optional();
const numericOrText = z.union([z.string(), z.number()]).nullable().optional();

const fileInfoSchema = z.object({
    file_id: optionalNumber,
    name: optionalText,
    extension: optionalText,
    size_kb: optionalNumber,
    duration_seconds: optionalNumber,
    is_deleted: optionalFlag,
});

const metricScoreItemSchema = z.object({
    metricId: identifier,
    metricGroupId: optionalIdentifier,
    title: optionalText,
    scoreValue: optionalNumber,
    maxScore: optionalNumber,
    isSumScore: optionalFlag,
    reason: optionalText,
    recommendations: optionalText,
    isException: optionalFlag,
    citations: z.array(z.number().int()).nullable().optional(),
    editedBy: optionalIdentifier,
    editedAt: optionalDate,
});

const tagValueSchema = z.object({
    id: identifier,
    value: optionalIdentifier,
});

const tagSchema = z.object({
    id: identifier,
    title: optionalText,
    values: z.array(tagValueSchema).nullable().optional(),
});

const summaryItemSchema = z.object({
    id: identifier,
    title: optionalText,
    summary: optionalText,
});

const totalScoreSchema = z
    .object({ score: optionalNumber, maxScore: optionalNumber })
    .nullable()
    .optional();

export const callCardSchema = z.object({
    id: z.number().int().positive(),
    managerId: optionalText,
    manager: optionalText,
    client: optionalText,
    callType: optionalText,
    spaceId: optionalNumber,
    connectionTitle: optionalText,
    createdAt: optionalDate,
    callCompletedAt: optionalDate,
    scoredAt: optionalDate,
    rescoredAt: optionalDate,
    mark: optionalNumber,
    totalScore: totalScoreSchema,
    fileInfo: fileInfoSchema.nullable().optional(),
    managerSpeechSpeed: numericOrText,
    managerSpeechPart: numericOrText,
    clientSpeechSpeed: numericOrText,
    clientSpeechPart: numericOrText,
    emotions: z.unknown().optional(),
    isTranscription: optionalFlag,
    isScored: optionalFlag,
    transcriptionFailedAttempts: optionalNumber,
    field1: optionalText,
    field2: optionalText,
    field3: optionalText,
    field4: optionalText,
    field5: optionalText,
    field6: optionalText,
    fieldAi: optionalText,
    additionalFields: optionalJsonObject,
    callMetadata: optionalJsonObject,
    metricScore: z.array(metricScoreItemSchema).nullable().optional(),
    tags: z.array(tagSchema).nullable().optional(),
    summaries: z.array(summaryItemSchema).nullable().optional(),
});

export const listCallsResponseSchema = z.object({
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
    totalCalls: z.number().int().nonnegative().optional(),
    items: z.array(callCardSchema),
});

const transcriptLineSchema = z.object({
    id: z.number().int(),
    speakerName: optionalText,
    speakerRole: optionalText,
    startTime: optionalNumber,
    endTime: optionalNumber,
    text: optionalText,
});

const groupScoreSchema = z.object({
    id: identifier,
    name: optionalText,
    scoreSum: optionalNumber,
    scoreSumMax: optionalNumber,
});

export const callDetailSchema = callCardSchema.extend({
    groups: z.array(groupScoreSchema).nullable().optional(),
    transcription: z.array(transcriptLineSchema).nullable().optional(),
});

function listOf<TItem extends z.ZodType>(
    item: TItem,
): z.ZodUnion<
    [
        z.ZodArray<TItem>,
        z.ZodPipe<
            z.ZodObject<{ items: z.ZodArray<TItem> }>,
            z.ZodTransform<z.output<TItem>[], { items: z.output<TItem>[] }>
        >,
    ]
> {
    return z.union([
        z.array(item),
        z.object({ items: z.array(item) }).transform((envelope) => envelope.items),
    ]);
}

const campaignSchema = z.object({ id: z.number().int(), title: optionalText });

export const userMeSchema = z.object({
    campaigns: z.array(campaignSchema).nullable().optional(),
});

const spaceSchema = z.object({
    id: z.number().int(),
    title: optionalText,
    description: optionalText,
    createdAt: optionalDate,
    isActive: optionalFlag,
});
export const spacesSchema = listOf(spaceSchema);

const projectListItemSchema = z.object({
    id: identifier,
    title: optionalText,
    description: optionalText,
    totalCalls: optionalNumber,
    isActive: optionalFlag,
});
export const projectsSchema = listOf(projectListItemSchema);

export const projectInfoSchema = projectListItemSchema.extend({
    spaceId: optionalNumber,
    connectionId: optionalNumber,
    connectionTitle: optionalText,
    connectionField1Title: optionalText,
    connectionField2Title: optionalText,
    connectionField3Title: optionalText,
    connectionField4Title: optionalText,
    connectionField5Title: optionalText,
    connectionField6Title: optionalText,
    connectionFieldAiTitle: optionalText,
});

export const checklistSettingsSchema = z.object({
    isActive: optionalFlag,
    minScore: optionalNumber,
    maxScore: optionalNumber,
    problemCall: z
        .object({ mode: optionalText, threshold: optionalNumber, unit: optionalText })
        .nullable()
        .optional(),
});

const metricGroupSchema = z.object({
    id: identifier,
    name: optionalText,
    color: optionalText,
    isActive: optionalFlag,
});
export const metricGroupsSchema = listOf(metricGroupSchema);

const metricSchema = z.object({
    id: identifier,
    metricGroupId: optionalIdentifier,
    title: optionalText,
    description: optionalText,
    examples: optionalText,
    recommendationsPrompt: optionalText,
    exceptions: optionalText,
    color: optionalText,
    minScore: optionalNumber,
    maxScore: optionalNumber,
    isSumScore: optionalFlag,
    isRecommendationsActive: optionalFlag,
    isActive: optionalFlag,
    createdAt: optionalDate,
    grades: z
        .array(z.object({ value: z.number(), description: optionalText }))
        .nullable()
        .optional(),
});
export const metricsSchema = listOf(metricSchema);

const referenceTagValueSchema = z.object({
    id: identifier,
    value: optionalIdentifier,
    description: optionalText,
    color: optionalText,
    position: optionalNumber,
    isActive: optionalFlag,
});

const referenceTagSchema = z.object({
    id: identifier,
    title: optionalText,
    type: optionalText,
    prompt: optionalText,
    isActive: optionalFlag,
    isVisibleToManager: optionalFlag,
    createdAt: optionalDate,
    updatedAt: optionalDate,
    values: z.array(referenceTagValueSchema).nullable().optional(),
});
export const tagsSchema = listOf(referenceTagSchema);

export type CallCard = z.infer<typeof callCardSchema>;
export type CallDetailResponse = z.infer<typeof callDetailSchema>;
export type ProjectInfo = z.infer<typeof projectInfoSchema>;
export type ChecklistSettings = z.infer<typeof checklistSettingsSchema>;
export type ProjectListItem = z.infer<typeof projectListItemSchema>;
export type SpaceResponse = z.infer<typeof spaceSchema>;
export type CampaignResponse = z.infer<typeof campaignSchema>;
export type MetricGroupResponse = z.infer<typeof metricGroupSchema>;
export type MetricResponse = z.infer<typeof metricSchema>;
export type TagResponse = z.infer<typeof referenceTagSchema>;
