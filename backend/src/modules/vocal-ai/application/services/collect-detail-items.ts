import type { Call } from '../../domain/entities/call.entity';
import type { CallDetailQueueItem } from '../../domain/ports/call-detail-queue.port';
import type { CallRepositoryPort } from '../../domain/ports/call-repository.port';

/**
 * Calls whose detail has to be (re)loaded: new ones, ones whose scoring/transcription version
 * changed, and ones without a synced detail. The version is the current one of the card, so the
 * queue deduplicates repeated enqueues of the same call version.
 */
export async function collectDetailItems(
    callRepository: Pick<CallRepositoryPort, 'findDetailVersions'>,
    calls: readonly Call[],
): Promise<CallDetailQueueItem[]> {
    if (calls.length === 0) {
        return [];
    }
    const storedVersions = await callRepository.findDetailVersions(
        calls.map((call) => call.callId.value),
    );
    return calls
        .filter((call) => call.needsDetail(storedVersions.get(call.callId.value) ?? null))
        .map((call) => ({
            callId: call.callId.value,
            projectId: call.projectId,
            version: call.currentDetailVersion,
        }));
}
