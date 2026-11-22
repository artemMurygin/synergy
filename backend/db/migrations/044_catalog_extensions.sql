-- Расширения поиска для каталога программ и курсов: vector (эмбеддинги, HNSW) и pg_search (BM25, ParadeDB).
-- Бинарники расширений на сервере должны быть установлены заранее (shared_preload_libraries='pg_search').
-- Порядок важен: pg_search зависит от pgvector.
-- Откат: DROP EXTENSION IF EXISTS pg_search; DROP EXTENSION IF EXISTS vector;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_search;
