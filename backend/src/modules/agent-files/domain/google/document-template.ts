import { InvalidRemoteSpecError, UnknownTemplateError } from '../errors';
import { GoogleFileKind } from './google-file-kind';

const KEY = /^[a-z0-9-]+$/;

export interface DocumentTemplateInput {
    key: string;
    kind: GoogleFileKind;
    fileId: string;
    title: string;
    purpose: string;
}

/** Шаблон из настроек: файл-образец на общем диске и назначение для выбора агентом. */
export class DocumentTemplate {
    private constructor(
        readonly key: string,
        readonly kind: GoogleFileKind,
        readonly fileId: string,
        readonly title: string,
        readonly purpose: string,
    ) {}

    static of(input: DocumentTemplateInput): DocumentTemplate {
        if (!KEY.test(input.key))
            throw new InvalidRemoteSpecError(
                `Ключ шаблона «${input.key}» некорректен: допустимы a-z, 0-9 и «-»`,
            );
        if (!GoogleFileKind.is(input.kind))
            throw new InvalidRemoteSpecError(`Неизвестный вид шаблона «${input.key}»`);
        if (!input.fileId.trim())
            throw new InvalidRemoteSpecError(`У шаблона «${input.key}» не задан fileId`);
        if (!input.title.trim())
            throw new InvalidRemoteSpecError(`У шаблона «${input.key}» пустое название`);
        if (!input.purpose.trim())
            throw new InvalidRemoteSpecError(`У шаблона «${input.key}» пустое назначение`);
        return new DocumentTemplate(
            input.key,
            input.kind,
            input.fileId,
            input.title,
            input.purpose,
        );
    }
}

export class TemplateCatalog {
    private constructor(private readonly templates: readonly DocumentTemplate[]) {}

    static of(templates: readonly DocumentTemplate[]): TemplateCatalog {
        const seen = new Set<string>();
        for (const template of templates) {
            if (seen.has(template.key))
                throw new InvalidRemoteSpecError(`Ключ шаблона «${template.key}» повторяется`);
            seen.add(template.key);
        }
        return new TemplateCatalog([...templates]);
    }

    find(key: string, kind: GoogleFileKind): DocumentTemplate {
        const found = this.templates.find((t) => t.key === key && t.kind === kind);
        if (!found)
            throw new UnknownTemplateError(
                `Шаблон «${key}» для вида ${kind} не найден. Список — gtemplates_list`,
            );
        return found;
    }

    list(kind?: GoogleFileKind): DocumentTemplate[] {
        return this.templates.filter((t) => kind === undefined || t.kind === kind);
    }
}
