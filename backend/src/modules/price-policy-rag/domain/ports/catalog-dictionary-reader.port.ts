import type { CommonQueryMethods } from 'slonik';
import type { CatalogDictionaries } from '../catalog-dictionaries';

/** Чтение справочников каталога из БД (D12). */
export abstract class CatalogDictionaryReaderPort {
    /** Справочники с кешем в памяти на `dictionaryCacheTtlMs`. */
    abstract read(): Promise<CatalogDictionaries>;

    /** Справочники без кеша через переданное соединение (транзакцию загрузчика или редактора). */
    abstract readFresh(connection: CommonQueryMethods): Promise<CatalogDictionaries>;
}
