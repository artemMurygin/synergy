# UI Design: sales-prompter-poc

## Источник дизайна
- **.pen файл**: `design/synergy-design.pen`
- **Фрейм приложения**: Изолированный PoC-пакет `sales-prompter/` (два top-level экрана в `design/synergy-design.pen`)
- **UI Kit / Токены**: переменные дизайна `$t:surface`, `$t:surface-alt`, `$t:surface-sunken`, `$t:border`, `$t:border-strong`, `$t:ink`, `$t:ink-80`, `$t:ink-60`, `$t:brand-red`, `$t:brand-red-soft`, `$t:info`, `$t:info-soft`, `$t:success`, `$t:success-soft`, `$t:r-sm`, `$t:r-md`, `$t:r-lg`, `$t:r-xl`, `$t:r-pill`, `$t:font-ui`.

---

## Экраны
| Page (из architecture.md) | Имя фрейма в .pen | Node ID | Размеры | Переиспользованные / применённые токены | Статус |
|---|---|---|---|---|---|
| `StudioView` | `Sales Prompter · StudioView` | `f3Os1x` | `1280 × 860` | Токены UI Kit (`$t:*`), карточки, бейджи, стерео-плеер, Silero VAD, телеметрия `T0..T4` | ready |
| `OverlayView` | `Sales Prompter · OverlayView` | `diXGV` | `380 × 540` | Токены UI Kit (`$t:*`), компактная панель `alwaysOnTop`, этап воронки, стриминг подсказки | ready |

## Ключевые состояния экранов
| Экран | Состояние | Как показано | Node ID |
|---|---|---|---|
| `StudioView` | Активное воспроизведение с расчётом задержек `T0..T4` | Основной артборд (плеер + транскрипт + таблица задержек) | `f3Os1x` |
| `OverlayView` | Активная подсказка на возражение клиента | Основной артборд (этап «Отработка возражений», 2 тезиса + бейдж `870 мс`) | `diXGV` |

## Новые компоненты UI Kit
Новые мастера в библиотеку не добавлялись: для PoC-пакета `sales-prompter/` используются базовые токены `$t:*` из `design/synergy-design.pen`.

## Отклонения от architecture.md
Отклонений нет.

---

## Confirmation Checklist
- [x] Спроектированы все Pages из `architecture.md` (`StudioView`, `OverlayView`)
- [x] Использованы токены UI Kit (`$t:*`) в светлой теме
- [x] Проверено отсутствие overflow/clipping по скриншотам
- [x] Пользователь посмотрел экраны в Pencil и подтвердил дизайн
- [x] Пользователь подтвердил переход к `tasks.md`
