import { describe, expect, it } from 'vitest';
import { ForeignRemoteDocumentError } from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { GoogleFile } from '../../../domain/google/google-file';
import { RemoteFileId } from '../../../domain/google/remote-file-id';

const make = (binding: ChatBinding | null): GoogleFile =>
    GoogleFile.of({
        id: RemoteFileId.of('f1'),
        kind: 'document',
        title: 'Отчёт',
        binding,
        version: 3,
        webViewLink: 'https://docs.google.com/document/d/f1',
    });

describe('GoogleFile.assertBoundTo', () => {
    it('проходит для файла этого чата', () => {
        const file = make(ChatBinding.of({ threadId: 't1', userId: 'u', kind: 'document' }));
        expect(() => {
            file.assertBoundTo('t1');
        }).not.toThrow();
    });

    it('бросает для файла другого чата', () => {
        const file = make(ChatBinding.of({ threadId: 't2', userId: 'u', kind: 'document' }));
        expect(() => {
            file.assertBoundTo('t1');
        }).toThrow(ForeignRemoteDocumentError);
    });

    it('бросает для непривязанного файла', () => {
        expect(() => {
            make(null).assertBoundTo('t1');
        }).toThrow(ForeignRemoteDocumentError);
    });
});
