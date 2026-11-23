-- Метка звонка VocalAI (`mark`) — GUID-строка, а не число (выяснено по реальному ответу API).
-- Откат: ALTER TABLE vocal_ai_calls ALTER COLUMN mark TYPE DOUBLE PRECISION USING NULL;
ALTER TABLE vocal_ai_calls ALTER COLUMN mark TYPE TEXT USING mark::text;
