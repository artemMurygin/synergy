import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAiVision, type VisionChatModel } from './openai-vision';

const image = { data: Buffer.from('JPEGBYTES'), mediaType: 'image/jpeg' };
const logger = { setContext: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() };
const dataUrl = `data:image/jpeg;base64,${Buffer.from('JPEGBYTES').toString('base64')}`;

function fakeModel(content: unknown = 'Текст на картинке'): {
    model: VisionChatModel;
    invoke: ReturnType<typeof vi.fn>;
} {
    const invoke = vi.fn().mockResolvedValue({ content });
    return { model: { invoke }, invoke };
}

describe('OpenAiVision', () => {
    afterEach(() => vi.restoreAllMocks());

    it('sends the image as a data URL with the describe-and-transcribe prompt', async () => {
        const { model, invoke } = fakeModel();

        const result = await new OpenAiVision(model, 800, logger as never).describe(image);

        expect(result.text).toBe('Текст на картинке');
        const [messages] = invoke.mock.calls[0] as [{ content: unknown }[]];
        const parts = messages.at(-1)?.content as { type: string; [k: string]: unknown }[];
        expect(parts.find((p) => p.type === 'image_url')).toEqual({
            type: 'image_url',
            image_url: { url: dataUrl },
        });
        const text = parts.find((p) => p.type === 'text')?.text as string;
        expect(text).toMatch(/опиши/i);
        expect(text).toMatch(/перепиши/i);
    });

    it('asks the given question instead of the default prompt', async () => {
        const { model, invoke } = fakeModel();

        await new OpenAiVision(model, 800, logger as never).describe(image, 'Какая сумма в чеке?');

        const [messages] = invoke.mock.calls[0] as [{ content: unknown }[]];
        const parts = messages.at(-1)?.content as { type: string; text?: string }[];
        const text = parts.find((p) => p.type === 'text')?.text;
        expect(text).toContain('Какая сумма в чеке?');
        expect(text).not.toMatch(/перепиши/i);
    });

    it('limits the answer with max_tokens', async () => {
        const { model, invoke } = fakeModel();

        await new OpenAiVision(model, 800, logger as never).describe(image);

        expect(invoke.mock.calls[0][1]).toMatchObject({ max_tokens: 800 });
    });

    it('joins text parts of a multi-part answer', async () => {
        const { model } = fakeModel([
            { type: 'text', text: 'Первая' },
            { type: 'text', text: 'вторая' },
        ]);

        const result = await new OpenAiVision(model, 800, logger as never).describe(image);

        expect(result.text).toBe('Первая\nвторая');
    });

    it('does not put the image into logs', async () => {
        const { model } = fakeModel();

        await new OpenAiVision(model, 800, logger as never).describe(image);

        const logged = JSON.stringify(Object.values(logger).flatMap((fn) => fn.mock.calls));
        expect(logged).not.toContain(Buffer.from('JPEGBYTES').toString('base64'));
        expect(logged).not.toContain('data:image');
    });

    it('propagates model errors without the image in the message', async () => {
        const invoke = vi.fn().mockRejectedValue(new Error('timeout'));

        await expect(
            new OpenAiVision({ invoke }, 800, logger as never).describe(image),
        ).rejects.toThrow('timeout');
    });
});
