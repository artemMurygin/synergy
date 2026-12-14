import { describe, expect, it } from 'vitest';
import { ChatBinding } from '../../../domain/google/chat-binding';

describe('ChatBinding', () => {
    const binding = ChatBinding.of({ threadId: 't1', userId: 'u1', kind: 'document' });

    it('переводится в appProperties', () => {
        expect(binding.toAppProperties()).toEqual({
            synergyThreadId: 't1',
            synergyUserId: 'u1',
            synergyKind: 'document',
        });
    });

    it('восстанавливается из appProperties', () => {
        const restored = ChatBinding.fromAppProperties(binding.toAppProperties());
        expect(restored).toEqual(binding);
    });

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['пусто', {}],
        ['нет userId', { synergyThreadId: 't', synergyKind: 'document' }],
        ['нет threadId', { synergyUserId: 'u', synergyKind: 'document' }],
        ['нет kind', { synergyThreadId: 't', synergyUserId: 'u' }],
        ['неизвестный kind', { synergyThreadId: 't', synergyUserId: 'u', synergyKind: 'x' }],
        ['пустой threadId', { synergyThreadId: '', synergyUserId: 'u', synergyKind: 'document' }],
    ])('неполные свойства (%s) дают null', (_name, props) => {
        expect(ChatBinding.fromAppProperties(props)).toBeNull();
    });
});
