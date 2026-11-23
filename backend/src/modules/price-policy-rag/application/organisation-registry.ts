import type { CatalogWarning, OrganisationRow } from '../domain/catalog-plan';
import type { IdGenerator } from './id-generator';

interface MutableOrganisation {
    readonly id: string;
    readonly name: string;
    notes: string | null;
}

export class OrganisationRegistry {
    private readonly organisationByName = new Map<string, MutableOrganisation>();
    private readonly collectedWarnings: CatalogWarning[] = [];

    constructor(private readonly generateId: IdGenerator) {}

    idOf(name: string): string | null {
        return this.ensure(name)?.id ?? null;
    }

    setNotes(name: string, text: string): void {
        const organisation = this.ensure(name);
        const notes = text.trim();
        if (!organisation || notes === '') {
            return;
        }
        if (organisation.notes === null) {
            organisation.notes = notes;
            return;
        }
        if (organisation.notes !== notes) {
            this.collectedWarnings.push({
                kind: 'org_about',
                value: organisation.name,
                sourceIds: [],
            });
        }
    }

    rows(): OrganisationRow[] {
        return [...this.organisationByName.values()].map((organisation) => ({
            id: organisation.id,
            name: organisation.name,
            notes: organisation.notes,
        }));
    }

    warnings(): CatalogWarning[] {
        return [...this.collectedWarnings];
    }

    private ensure(rawName: string): MutableOrganisation | null {
        const name = rawName.trim();
        if (name === '') {
            return null;
        }
        const existing = this.organisationByName.get(name);
        if (existing) {
            return existing;
        }
        const created: MutableOrganisation = { id: this.generateId(), name, notes: null };
        this.organisationByName.set(name, created);
        return created;
    }
}
