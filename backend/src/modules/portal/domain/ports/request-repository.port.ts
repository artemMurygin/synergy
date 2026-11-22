import type { LinkedRequestSnapshot } from '../../contracts/linked-request-snapshot';
import type { IdeaRequest } from '../idea-request';
import type { RequestStatusKind } from '../request-decision';

export abstract class RequestRepository {
    /**
     * Без `expected` — вставка новой заявки (`new`). С `expected` — условное обновление
     * `WHERE decision = expected`; 0 строк → перечитать и бросить `RequestNotFoundError`,
     * `RequestAlreadyTakenError` (ожидалась `new`, фактически `under_review`) или
     * `RequestAlreadyDecidedError`. Вставка пишет и анкету v2, и вложения по порядку;
     * файл, уже занятый другой заявкой, -> `RequestAttachmentInUseError`. Условное обновление
     * решения анкету и вложения не трогает.
     */
    abstract save(request: IdeaRequest, expected?: RequestStatusKind): Promise<void>;
    /**
     * Удаляет связь «заявка - файл» в текущей транзакции; позиции остальных вложений не
     * пересчитываются. `false` — связи уже нет (например, её удалил параллельный запрос).
     */
    abstract removeAttachment(requestId: string, fileId: string): Promise<boolean>;
    abstract findById(id: string): Promise<IdeaRequest | null>;
    /** Снимок принятых заявок навыка; читается в той же транзакции, что смена статуса. */
    abstract listLinkedToSkill(skillId: string): Promise<LinkedRequestSnapshot[]>;
}
