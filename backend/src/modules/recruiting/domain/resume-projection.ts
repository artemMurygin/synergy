import { type SearchResumeItem } from './search-resume-item';

export interface ProjectionExperience {
    company: string | null;
    position: string | null;
    start: string | null;
    end: string | null;
    area: string | null;
}

export interface ProjectionEducationEntry {
    name: string | null;
    organization: string | null;
    result: string | null;
    year: number | null;
}

export interface ResumeProjection {
    key: string;
    title: string | null;
    age: number | null;
    area: string | null;
    salary: { amount: number | null; currency: string | null } | null;
    totalExperienceMonths: number | null;
    experience: ProjectionExperience[];
    education: { level: string | null; primary: ProjectionEducationEntry[] };
    citizenship: string[];
}

export const ResumeProjection = {
    fromSearchItem(item: SearchResumeItem, key: string): ResumeProjection {
        const fields = item.fields;
        return {
            key,
            title: fields.title ?? null,
            age: fields.age ?? null,
            area: fields.area?.name ?? null,
            salary: fields.salary
                ? { amount: fields.salary.amount ?? null, currency: fields.salary.currency ?? null }
                : null,
            totalExperienceMonths: fields.total_experience?.months ?? null,
            experience: (fields.experience ?? []).map((entry) => ({
                company: entry.company ?? null,
                position: entry.position ?? null,
                start: entry.start ?? null,
                end: entry.end ?? null,
                area: entry.area?.name ?? null,
            })),
            education: {
                level: fields.education?.level?.name ?? null,
                primary: (fields.education?.primary ?? []).map((entry) => ({
                    name: entry.name ?? null,
                    organization: entry.organization ?? null,
                    result: entry.result ?? null,
                    year: entry.year ?? null,
                })),
            },
            citizenship: (fields.citizenship ?? []).flatMap((entry) =>
                typeof entry.name === 'string' && entry.name !== '' ? [entry.name] : [],
            ),
        };
    },
};
