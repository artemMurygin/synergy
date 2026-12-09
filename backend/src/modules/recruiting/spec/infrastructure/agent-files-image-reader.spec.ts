import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ImageUnreadableError } from '../../../agent-files/contracts/read-attached-image.port';
import { AgentFilesImageReader } from '../../infrastructure/agent-files-image-reader';

const ctx = AgentRunContext.create({ userId: 'u-1', threadId: 't-1' });

describe('AgentFilesImageReader', () => {
    it('delegates to the agent-files contract with the same arguments', async () => {
        const read = vi.fn().mockResolvedValue('текст портрета');
        const reader = new AgentFilesImageReader({ read });

        await expect(reader.read(ctx, 'f-1', 'вопрос')).resolves.toBe('текст портрета');
        expect(read).toHaveBeenCalledWith(ctx, 'f-1', 'вопрос');
    });

    it('lets ImageUnreadableError through', async () => {
        const read = vi.fn().mockRejectedValue(new ImageUnreadableError('нет'));
        const reader = new AgentFilesImageReader({ read });

        await expect(reader.read(ctx, 'f-1', 'q')).rejects.toBeInstanceOf(ImageUnreadableError);
    });
});
