import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const UUID_EXAMPLE = '2cdc8ab1-6d50-49cc-ba14-54e4ac7ec231';
const VERDICTS = ['Зачет', 'Незачет'] as const;

export class EssayCheckBody {
    @ApiProperty({ description: 'Essay topic, 1-500 characters', example: 'Тема сочинения' })
    topic!: string;

    @ApiPropertyOptional({
        description: 'Essay text; exactly one of text or file',
        maxLength: 30000,
    })
    text?: string;

    @ApiPropertyOptional({
        type: 'string',
        format: 'binary',
        description: 'docx or pdf file; exactly one of text or file',
    })
    file?: unknown;
}

export class EssayCheckAcceptedResponse {
    @ApiProperty({ example: UUID_EXAMPLE })
    id!: string;

    @ApiProperty({ enum: ['queued'] })
    status!: 'queued';
}

export class EvaluationItemResponse {
    @ApiProperty({ example: 'К1' })
    name!: string;

    @ApiProperty({ example: 'Соответствие теме' })
    description!: string;

    @ApiProperty()
    comment!: string;

    @ApiProperty({ enum: VERDICTS })
    verdict!: (typeof VERDICTS)[number];
}

export class EssayCheckResultResponse {
    @ApiProperty({ enum: ['Зачет', 'Незачет'] })
    verdict!: 'Зачет' | 'Незачет';

    @ApiProperty({ example: 392 })
    wordCount!: number;

    @ApiProperty()
    summary!: string;

    @ApiProperty({ type: EvaluationItemResponse, description: 'Volume requirement' })
    requirement!: EvaluationItemResponse;

    @ApiProperty({ type: [EvaluationItemResponse], description: 'К1-К5 in order' })
    criteria!: EvaluationItemResponse[];

    @ApiProperty({ type: [String], description: 'Up to 5; empty when the essay was not graded' })
    recommendations!: string[];
}

export class EssayCheckErrorResponse {
    @ApiProperty({ example: 'ESSAY_CHECK_FAILED' })
    code!: string;

    @ApiProperty({ example: 'Не удалось проверить сочинение, попробуйте ещё раз' })
    message!: string;
}

export class EssayCheckViewResponseDto {
    @ApiProperty({ example: UUID_EXAMPLE })
    id!: string;

    @ApiProperty({ enum: ['queued', 'processing', 'done', 'failed'] })
    status!: 'queued' | 'processing' | 'done' | 'failed';

    @ApiProperty()
    topic!: string;

    @ApiProperty({ example: '2026-01-10T10:00:00.000Z' })
    createdAt!: string;

    @ApiPropertyOptional({ example: '2026-01-10T10:01:00.000Z' })
    completedAt?: string;

    @ApiPropertyOptional({ type: EssayCheckResultResponse, description: 'Only when done' })
    result?: EssayCheckResultResponse;

    @ApiPropertyOptional({
        example: `/essay-checks/${UUID_EXAMPLE}/report.pdf`,
        description: 'Only when done',
    })
    reportUrl?: string;

    @ApiPropertyOptional({ type: EssayCheckErrorResponse, description: 'Only when failed' })
    error?: EssayCheckErrorResponse;
}
