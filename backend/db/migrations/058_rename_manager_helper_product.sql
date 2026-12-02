-- Продукт manager-helper переименован в «Помощник МП». Сидер не перезаписывает имена существующих
-- продуктов, поэтому имя в уже развёрнутых базах меняем миграцией (если его не меняли вручную).
-- Откат (ручной): UPDATE portal_products SET name = 'Manager Helper' WHERE slug = 'manager-helper';
--   DELETE FROM schema_migrations WHERE name = '058';

UPDATE portal_products
SET name = 'Помощник МП'
WHERE slug = 'manager-helper'
  AND name = 'Manager Helper'
  AND NOT EXISTS (
      SELECT 1 FROM portal_products WHERE lower(btrim(name)) = lower(btrim('Помощник МП'))
  );
