import { z } from 'zod';
import { InvalidSearchItemError } from '../../domain/errors';
import { SearchResumeItem } from '../../domain/search-resume-item';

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

/**
 * Проверка сырого элемента выдачи hh (snake_case) - задача адаптера, не домена.
 * @throws InvalidSearchItemError элемент не соответствует схеме
 */
export function parseSearchResumeItem(raw: unknown): SearchResumeItem {
    const result = searchResumeItemSchema.safeParse(raw);
    if (!result.success) {
        throw new InvalidSearchItemError(`Некорректный элемент выдачи hh: ${result.error.message}`);
    }
    return SearchResumeItem.of(result.data);
}
