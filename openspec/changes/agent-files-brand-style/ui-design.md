# UI Design: agent-files-brand-style

## Источник дизайна
- **.pen файл**: `design/design-kit.lib.pen` (UI Kit бренда). Экраны приложений не меняются, поэтому `design/synergy-design.pen` не затронут: мастер-слайды — часть бренда, а не экранов приложения (согласовано с пользователем 16.12.2026).
- **Фрейм**: «Мастер-слайды», node id `yeLol`
- **UI Kit**: токены файла (`$ink`, `$ink-40/60/80`, `$surface`, `$surface-alt`, `$surface-sunken`, `$border`, `$brand-red`, `$font-display` = Onest, `$font-ui` = Raleway) и векторный логотип `Synergy Logo` (`d1TNs7`, копии в мастерах).

Масштаб: 16:9 — 1920×1080 px (144 px = 1 in, 2 px = 1 pt), A4 — 794×1123 px (96 px = 1 in, 1 px = 0,75 pt). Поле слайда 108 px = 0,75 in, поле A4 60 px ≈ 16 мм. Узлы `ph:*` — плейсхолдеры мастера, остальные узлы — неизменяемые элементы мастера. Тексты внутри — пример заполнения.

---

## Экраны
Экранов приложений нет (см. architecture.md, «Frontend — UI Model»). Спроектированы 13 мастер-слайдов для `synergy-brand/masters.js` (11 для 16:9, 2 для A4):

| Мастер (architecture.md, `brand.masters`) | Имя фрейма в .pen | Node ID | Формат | Плейсхолдеры | Неизменяемые элементы | Статус |
|---|---|---|---|---|---|---|
| `TITLE` | Master / TITLE | `LiCeM` | 16:9, фон `$ink`, красный знак справа (обрез краем) | `ph:title` (Onest 600, 88 px), `ph:subtitle` (Raleway 500, 36 px, `$ink-40`), `ph:meta` (24 px, `$ink-60`) | белый логотип 320×40 слева сверху, красный маркер 64×8 над заголовком | ready |
| `SECTION` | Master / SECTION | `CEuPH` | 16:9, фон `$surface-alt` | `ph:number` (Onest 500, 200 px, `$brand-red`), `ph:title` (Onest 600, 80 px), `ph:subtitle` (32 px, `$ink-60`) | логотип 208×26 внизу слева, номер слайда внизу справа | ready |
| `CONTENT` | Master / CONTENT | `Xzjbj` | 16:9, белый | `ph:title` (Onest 600, 64 px, до 2 строк), `ph:body` (x 108, y 330, 1704×600; Raleway 36 px, маркеры `$ink`) | маркер 48×6, логотип, номер слайда | ready |
| `TWO_COLUMNS` | Master / TWO_COLUMNS | `MzLGn` | 16:9, белый | `ph:title`, `ph:left`, `ph:right` (колонки по 820 px, зазор 64; линия `$border` 2 px, заголовок Onest 600 44 px, текст 32 px) | маркер, логотип, номер слайда | ready |
| `KEY_NUMBERS` | Master / KEY_NUMBERS | `BaZkq` | 16:9, белый | `ph:title`, `ph:numbers` (1–3 колонки: линия, значение Onest 500 96 px, подпись 30 px `$ink-60`; одна колонка акцентная — красные линия 4 px и значение), `ph:source` (22 px, `$ink-40`) | маркер, логотип, номер слайда | ready |
| `A4_PAGE` | Master / A4_PAGE | `kfc3c` | A4 книжная, белый | `ph:meta` (13 px справа сверху), `ph:title` (Onest 600, 32 px), `ph:subtitle` (15 px, `$ink-60`), `ph:body` (x 60, y 236, 674×800; разделы: заголовок Onest 600 19 px, текст Raleway 14 px) | логотип 168×21 слева сверху, маркер 32×4, линия и подпись «Университет «Синергия»» и номер страницы внизу | ready |
| `SECTION_RED` | Master / SECTION_RED | `HOL5X` | 16:9, фон `$brand-red` | `ph:number` (белый, 200 px), `ph:title` (белый, 80 px) | белый знак 15% справа, белый логотип внизу | ready |
| `CONTENT_DARK` | Master / CONTENT_DARK | `REmdU` | 16:9, фон `$ink` | `ph:title` (белый, 64 px), `ph:body` (шаги: номер `$brand-red` 96 px, подпись белая 44 px, текст `$ink-40` 30 px) | маркер, белый знак 6% внизу справа, логотип с белой надписью | ready |
| `KEY_NUMBERS_TILES` | Master / KEY_NUMBERS_TILES | `jokWU` | 16:9, белый | `ph:title`, `ph:tiles` (1–3 плашки, радиус 24, отступ 48, цвета по `tilePalette`: красная, тёмная, `$info-soft`) | маркер, логотип | ready |
| `IMAGE_SPLIT` | Master / IMAGE_SPLIT | `XDjjQ` | 16:9, белый | `ph:image` (правая половина 960×1080, тип `pic`), `ph:title` (56 px), `ph:body` (32 px) | красная полоса 16 px по шву, маркер, логотип | ready |
| `STATEMENT` | Master / STATEMENT | `EA51a` | 16:9, фон `$brand-red-soft` | `ph:quote` (Onest 500, 72 px), `ph:attribution` (30 px, `$ink-60`) | красные кавычки «, логотип | ready |
| `CLOSING` | Master / CLOSING | `p64io` | 16:9, фон `$brand-red` | `ph:headline` (белый, 84 px), `ph:contacts` (30 px, белый 80%) | белый знак 15% справа сверху, белый логотип | ready |
| `A4_COVER` | Master / A4_COVER | `Gxda9` | A4 книжная, красная шапка 300 px | `ph:title` (белый, 36 px), `ph:subtitle` (14 px), `ph:body` (x 60, y 336, 674×700: ряд фактов-плашек, разделы) | белый знак 15% в шапке, белый логотип, подвал | ready |

## Ключевые состояния экранов
| Экран | Состояние | Как показано | Node ID |
|---|---|---|---|
| `KEY_NUMBERS` | 1, 2 или 3 цифры | макет показывает 3; при 1–2 колонки растягиваются на ширину поля (`masterArea`) | `BaZkq` |
| `IMAGE_SPLIT` | нет фото | половина `$surface-sunken` с белым знаком 6% | `XDjjQ` |
| `TITLE` | без подзаголовка | пустой `ph:subtitle` не рисуется (свойство плейсхолдера pptxgenjs) | `LiCeM` |

Полоса-призыв (красная, белый текст, одна на документ) не входит в мастер `A4_PAGE`: в pptxgenjs нельзя скрыть неизменяемый элемент мастера, поэтому агент добавляет её поверх в нижней части `ph:body` по правилу скилла.

## Новые компоненты UI Kit
| Компонент | Node ID (reusable-мастер) | Где используется | Почему существующего компонента недостаточно |
|---|---|---|---|
| Master / TITLE | `LiCeM` | `synergy-brand/masters.js` | в ките нет слайдов: только веб-компоненты |
| Master / SECTION | `CEuPH` | то же | то же |
| Master / CONTENT | `Xzjbj` | то же | то же |
| Master / TWO_COLUMNS | `MzLGn` | то же | то же |
| Master / KEY_NUMBERS | `BaZkq` | то же | то же |
| Master / A4_PAGE | `kfc3c` | то же | то же |
| Master / SECTION_RED, CONTENT_DARK, KEY_NUMBERS_TILES, IMAGE_SPLIT, STATEMENT, CLOSING, A4_COVER | `HOL5X`, `REmdU`, `jokWU`, `XDjjQ`, `EA51a`, `p64io`, `Gxda9` | то же | расширение палитры по просьбе пользователя: красные, тёмные и мягкие плоскости, фото, знак как мотив |

## Отклонения от architecture.md
Нет. По просьбе пользователя набор расширен с 6 до 13 мастеров (красные, тёмные, мягкие плоскости, фото, цитата, закрытие, обложка A4), правила цвета в брендбуке смягчены: красные плоскости разрешены на разделах, закрытии, обложке A4 и одной плашке, с ограничением ритма. Попутно уточнены значения бренда под макеты: поле слайда 0,75 in (было 0,6), шкала `typeScale.slide` (обложка 44 pt, раздел 40 pt, заголовок 32 pt, подзаголовок колонки 22 pt, цифра 48 pt, текст 18 pt) и список мастеров в `backend/brand/brand.json`.

---

## Confirmation Checklist
- [x] Спроектированы все Pages из architecture.md (страниц нет; спроектированы 6 мастер-слайдов)
- [x] Везде, где был подходящий мастер-компонент UI Kit — использован `ref` на него, а не пересоздан с нуля (токены и логотип кита)
- [x] Новые компоненты (если есть) сохранены как reusable-мастера (`<Имя> / Master`)
- [x] Нет overflow/clipping (layout проверен на каждом мастере)
- [x] Пользователь посмотрел экраны (в Pencil или по скриншотам) и подтвердил дизайн (16.12.2026, фото: от пользователя, иначе заливка со знаком)
- [x] Пользователь подтвердил переход к tasks.md
