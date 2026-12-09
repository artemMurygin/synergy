import { z } from 'zod';
import { InvalidSearchItemError } from './errors';

const namedSchema = z.object({ name: z.string().nullish() }).loose();

const searchResumeItemSchema = z
    .object({
        id: z.string().min(1),
        alternate_url: z.string().min(1),
        title: z.string().nullish(),
        age: z.number().nullish(),
        area: namedSchema.nullish(),
        salary: z
            .object({ amount: z.number().nullish(), currency: z.string().nullish() })
            .loose()
            .nullish(),
        total_experience: z.object({ months: z.number().nullish() }).loose().nullish(),
        experience: z
            .array(
                z
                    .object({
                        company: z.string().nullish(),
                        position: z.string().nullish(),
                        start: z.string().nullish(),
                        end: z.string().nullish(),
                        area: namedSchema.nullish(),
                    })
                    .loose(),
            )
            .nullish(),
        education: z
            .object({
                level: namedSchema.nullish(),
                primary: z
                    .array(
                        z
                            .object({
                                name: z.string().nullish(),
                                organization: z.string().nullish(),
                                result: z.string().nullish(),
                                year: z.number().nullish(),
                            })
                            .loose(),
                    )
                    .nullish(),
            })
            .loose()
            .nullish(),
        citizenship: z.array(namedSchema).nullish(),
    })
    .loose();

export type SearchResumeItemFields = z.infer<typeof searchResumeItemSchema>;

export class SearchResumeItem {
    private constructor(readonly fields: SearchResumeItemFields) {}

    static parse(raw: unknown): SearchResumeItem {
        const result = searchResumeItemSchema.safeParse(raw);
        if (!result.success) {
            throw new InvalidSearchItemError(
                `Некорректный элемент выдачи hh: ${result.error.message}`,
            );
        }
        return new SearchResumeItem(result.data);
    }

    get id(): string {
        return this.fields.id;
    }

    get alternateUrl(): string {
        return this.fields.alternate_url;
    }
}
