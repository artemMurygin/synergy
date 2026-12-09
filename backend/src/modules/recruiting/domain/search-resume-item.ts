interface Named {
    name?: string | null;
}

/** Поля элемента выдачи hh (в формате ответа API); проверка формата - в адаптере hh. */
export interface SearchResumeItemFields {
    id: string;
    alternate_url: string;
    title?: string | null;
    age?: number | null;
    area?: Named | null;
    salary?: { amount?: number | null; currency?: string | null } | null;
    total_experience?: { months?: number | null } | null;
    experience?:
        | {
              company?: string | null;
              position?: string | null;
              start?: string | null;
              end?: string | null;
              area?: Named | null;
          }[]
        | null;
    education?: {
        level?: Named | null;
        primary?:
            | {
                  name?: string | null;
                  organization?: string | null;
                  result?: string | null;
                  year?: number | null;
              }[]
            | null;
    } | null;
    citizenship?: Named[] | null;
}

export class SearchResumeItem {
    private constructor(readonly fields: SearchResumeItemFields) {}

    static of(fields: SearchResumeItemFields): SearchResumeItem {
        return new SearchResumeItem(fields);
    }

    get id(): string {
        return this.fields.id;
    }

    get alternateUrl(): string {
        return this.fields.alternate_url;
    }
}
