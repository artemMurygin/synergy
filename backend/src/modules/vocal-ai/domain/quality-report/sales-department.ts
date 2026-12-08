const CITY_BY_SUFFIX: Readonly<Record<string, string>> = {
    ЯР: 'Ярославль',
    ВР: 'Воронеж',
    УЛ: 'Ульяновск',
};

const CITY_PATTERN = /^(\d+(?:\.\d+)?)\s*(ЯР|ВР|УЛ)$/i;

/** Отдел продаж из field3 звонка; сопоставление с базой по key, не по label. */
export class SalesDepartment {
    private constructor(
        readonly key: string,
        readonly label: string,
    ) {
        Object.freeze(this);
    }

    static fromFieldValue(raw: string | null | undefined): SalesDepartment | null {
        const key = raw?.trim();
        if (key === undefined || key === '') return null;
        const match = CITY_PATTERN.exec(key);
        if (!match) return new SalesDepartment(key, key);
        const city = CITY_BY_SUFFIX[match[2].toUpperCase()];
        return new SalesDepartment(key, `${city} · ОП ${match[1]}`);
    }

    equals(other: SalesDepartment): boolean {
        return this.key === other.key;
    }
}
