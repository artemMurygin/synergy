/**
 * Manual reference run on the real model (paid): 5 essays from the "Примеры проверки сочинений.docx".
 * Usage: npm run essay-check:eval -- [path to docx]  (needs OPENROUTER_API_KEY in backend/.env)
 * Prints verdict and word count per example against the reference; nothing is written to the DB.
 */
import { readFileSync } from 'node:fs';
import { config } from 'dotenv';
import JSZip from 'jszip';
import { EssayEvaluation } from '../../src/modules/essay-check/domain/essay-evaluation';
import { EssayRules } from '../../src/modules/essay-check/domain/essay-rules';
import type { RawGrading } from '../../src/modules/essay-check/domain/raw-grading';
import { ESSAY_CHECK_CONFIG } from '../../src/modules/essay-check/essay-check.config';
import { EssayText } from '../../src/modules/essay-check/domain/essay-text';
import { LlmIndependenceChecker } from '../../src/modules/essay-check/infrastructure/independence/llm-independence-checker';
import {
    createEssayGradingModel,
    OpenRouterEssayGrader,
} from '../../src/modules/essay-check/infrastructure/openrouter/openrouter-essay-grader';

config({ quiet: true });

const DEFAULT_DOCX = 'data/synergy.ru/Примеры проверки сочинений.docx';
// Paragraph index of the topic in the document body (tables removed) and the reference outcome.
const EXAMPLES = [
    { topicAt: 0, words: 392, verdict: 'Зачет' },
    { topicAt: 21, words: 389, verdict: 'Незачет', note: 'unique-ness fail, no external anti-plagiarism' },
    { topicAt: 41, words: 358, verdict: 'Зачет' },
    { topicAt: 71, words: 396, verdict: 'Зачет' },
    { topicAt: 98, words: 352, verdict: 'Зачет' },
] as const;
const VERDICT_PARAGRAPHS = new Set(['Зачёт', 'Незачёт']);

const decode = (s: string): string =>
    s
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');

async function paragraphs(path: string): Promise<string[]> {
    const zip = await JSZip.loadAsync(readFileSync(path));
    const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
    const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? '';
    const withoutTables = body.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, '<TBL/>');
    const blocks = withoutTables.match(/<w:p[ >][\s\S]*?<\/w:p>|<TBL\/>/g) ?? [];
    return blocks.map((block) =>
        block === '<TBL/>'
            ? ''
            : decode(
                  [...block.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''),
              ),
    );
}

const ATTEMPTS = 2; // as the BullMQ job: attempts 2

async function gradeWithRetry(
    grader: OpenRouterEssayGrader,
    input: { topic: string; text: string },
): Promise<RawGrading> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await grader.grade(input);
        } catch (error) {
            if (attempt >= ATTEMPTS) throw error;
            console.log(`   attempt ${attempt} failed, retrying`);
        }
    }
}

async function main(): Promise<void> {
    const path = process.argv[2] ?? DEFAULT_DOCX;
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not set: the reference run is skipped');
    const { model: modelName, llmTimeoutSec } = ESSAY_CHECK_CONFIG.base;
    const timeoutMs = llmTimeoutSec * 1000;
    const grader = new OpenRouterEssayGrader({
        modelName,
        timeoutMs,
        createModel: () =>
            createEssayGradingModel({
                apiKey,
                baseURL: process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
                modelName,
                timeoutMs,
            }),
    });
    const paras = await paragraphs(path);
    console.log(`model ${modelName}`);
    for (const [index, example] of EXAMPLES.entries()) {
        const topic = (paras[example.topicAt] ?? '').trim();
        const essayParts: string[] = [];
        for (let i = example.topicAt + 1; i < paras.length; i += 1) {
            const text = (paras[i] ?? '').trim();
            if (VERDICT_PARAGRAPHS.has(text)) break;
            if (text) essayParts.push(text);
        }
        const essay = EssayText.create(essayParts.join('\n'));
        const grading = await gradeWithRetry(grader, { topic, text: essay.value });
        const independence = await new LlmIndependenceChecker().check({
            text: essay.value,
            grading,
        });
        const result = EssayEvaluation.evaluate({
            essay,
            grading,
            independence,
            rules: EssayRules.default,
        });
        const verdicts = result.criteria.map((c) => `${c.name}:${c.verdict}`).join(' ');
        console.log(
            `#${index + 1} words ${result.wordCount} (reference ${example.words}) verdict ${result.verdict} (reference ${example.verdict}) | ${verdicts} | independence ${independence.passed}`,
        );
        console.log(`   K5: ${result.criteria[4]?.comment ?? ''}`);
    }
}

main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
