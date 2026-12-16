# Каталог бренда Synergy (`backend/brand/`)

Единый источник фирменного стиля для агентов-документов (`src/modules/agent-files`). Корень каталога задаётся `brandRoot` в `AGENT_FILES_CONFIG` (по умолчанию `join(process.cwd(), 'brand')`, в образе `/app/brand`).

## Состав

| Путь | Назначение |
| --- | --- |
| `brand.json` | Цвета, серии графиков, шрифты (`display`, `body`, `files`), шкала типографики, раскладка, пути `assets`. Проверяется Zod-схемой `BrandCatalog` при старте |
| `assets/` | Логотипы (`logo`, `logo-white`, `mark`) и знак (`sign-red`, `sign-white-15`, `sign-white-06`) в PNG и SVG |
| `fonts/` | Onest и Raleway (TTF 400/500/600/700) и `OFL.txt`; в образе копируются в `/usr/share/fonts/synergy` |
| `lib/synergy-brand/` | Модуль для скриптов `run_script`: `index.js` (значения и помощники), `masters.js` (мастера pptxgenjs) |

Правила стиля для агента — в скилле `interface/agent/skills/brand/brand-style` (источник `/brand`), не здесь.

## Как менять бренд

1. Источник — фрейм «Мастер-слайды» (`yeLol`) и токены в `design/design-kit.lib.pen` (только через `mcp__pencil__*`). Сначала меняется дизайн, затем каталог.
2. Цвета, шрифты, типографика, раскладка — правка `brand.json` (поменяйте `version`). Все пути в `assets` и `fonts.files` должны существовать: иначе backend не стартует и назовёт файл.
3. Новый или изменённый шрифт: положить TTF в `fonts/`, указать в `fonts.files` и `fonts.display`/`fonts.body`; лицензия — в `OFL.txt`. Для локальной работы установить шрифт в систему (macOS: «Шрифтная книга»).
4. Логотипы и знак: заменить файлы в `assets/`, сохранив имена; `logoAspect` берётся из файла.
5. Мастера: координаты, фон и плейсхолдеры зашиты в `lib/synergy-brand/masters.js` вручную по макету Pencil. Слайды 16:9: `TITLE`, `SECTION`, `SECTION_RED`, `CONTENT`, `CONTENT_DARK`, `TWO_COLUMNS`, `KEY_NUMBERS`, `KEY_NUMBERS_TILES`, `IMAGE_SPLIT`, `STATEMENT`, `CLOSING`; A4: `A4_COVER`, `A4_PAGE`. Новый мастер: добавить в `NAMES`, описать сборку и `masterArea`, обновить `references/synergy-brand.md` скилла и тесты `spec/infrastructure/brand`.
6. Модуль `synergy-brand` — CommonJS без зависимостей, значения заморожены; читает `../../brand.json`. Он лежит в `brand/lib`, а не в `node_modules`: скрипту доступно только чтение каталога.

После правок: `npx vitest run src/modules/agent-files`, затем `npm run typecheck`. Подробности по экспорту и откату — `src/modules/agent-files/README.md`.
