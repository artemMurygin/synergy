import { ForeignRemoteDocumentError } from '../errors';
import { type ChatBinding } from './chat-binding';
import { type GoogleFileKind } from './google-file-kind';
import { type RemoteFileId } from './remote-file-id';

export interface GoogleFileProps {
    id: RemoteFileId;
    kind: GoogleFileKind;
    title: string;
    binding: ChatBinding | null;
    version: number;
    webViewLink: string;
}

/** Google-файл на общем диске; менять и выдавать можно только файлы своего чата. */
export class GoogleFile {
    private constructor(private readonly props: GoogleFileProps) {}

    static of(props: GoogleFileProps): GoogleFile {
        return new GoogleFile(props);
    }

    get id(): RemoteFileId {
        return this.props.id;
    }
    get kind(): GoogleFileKind {
        return this.props.kind;
    }
    get title(): string {
        return this.props.title;
    }
    get binding(): ChatBinding | null {
        return this.props.binding;
    }
    get version(): number {
        return this.props.version;
    }
    get webViewLink(): string {
        return this.props.webViewLink;
    }

    assertBoundTo(threadId: string): void {
        if (this.props.binding?.threadId !== threadId)
            throw new ForeignRemoteDocumentError(
                'Файл создан не в этом чате — менять его нельзя. Создайте новый файл.',
            );
    }
}
