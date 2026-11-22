-- Поисковые документы каталога: один документ на программу или курс (summary для поиска, content_hash, эмбеддинг).
-- Владелец — (owner_type, owner_id) без FK: удаление документа делает загрузчик в транзакции удаления владельца.
-- Индексы: BM25 (ParadeDB, стеммер russian) по summary и HNSW (cosine) по embedding. Design D7 change programs-catalog-core.
-- Откат: DROP TABLE search_documents;
CREATE TABLE search_documents (
    owner_type TEXT NOT NULL CHECK (owner_type IN ('program', 'course')),
    owner_id UUID NOT NULL,
    summary TEXT NOT NULL CHECK (btrim(summary) <> ''),
    content_hash TEXT NOT NULL CHECK (btrim(content_hash) <> ''),
    search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('russian', summary)) STORED,
    embedding vector(1536),
    embedding_model TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_type, owner_id),
    CHECK (embedding IS NULL OR embedding_model IS NOT NULL)
);

CREATE INDEX search_documents_bm25_idx ON search_documents
    USING paradedb (owner_id, (summary::pdb.simple('stemmer=russian')));

CREATE INDEX search_documents_embedding_hnsw_idx ON search_documents
    USING hnsw (embedding vector_cosine_ops);
