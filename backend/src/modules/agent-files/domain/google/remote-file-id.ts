import { InvalidRemoteFileIdError } from '../errors';

export type RemoteFileId = string & { readonly __brand: 'RemoteFileId' };

const PATTERN = /^[A-Za-z0-9_-]{1,200}$/;

/** Идентификатор файла Google Drive: только `[A-Za-z0-9_-]`, длина 1..200. */
export const RemoteFileId = {
    of(value: string): RemoteFileId {
        if (!PATTERN.test(value))
            throw new InvalidRemoteFileIdError(
                'Некорректный идентификатор файла Google: допустимы буквы, цифры, «-» и «_», до 200 символов',
            );
        return value as RemoteFileId;
    },
};
