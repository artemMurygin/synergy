# UI Design: roles-and-access-control

## Источник дизайна
- **.pen файл**: `design/synergy-design.pen`
- **Фрейм приложения**: `Portal` (`t2DLO`). Секции: `QI6qU` «Компоненты ролей» (мастера) и `k9iUe` «26 · Роли и доступ (roles-and-access-control)» (экраны и состояния), обе в конце фрейма Portal.
- **UI Kit**: reusable-мастера в этом же файле: `Button / Master` (`t:CnrxI`), `Badge / Master` (`t:WtYcj`), `Field / Master` (`t:h9QWY`), `Avatar / Master` (`t:I1GQf`), `Switch / Master` (`t:giayC`), `Run Notice / Master` (`t:UgECu`), а также мастера портала: `Checkbox / Master` (`F0rv3`), `ConfirmDialog / Master` (`thrBz`), `HeadPicker / Master` (`MphXJ`), `Sidebar / Master` (`F7I1R`), `Nav Item / Master` (`OmQXU`), `Mobile Top Bar / Master` (`CciAk`).
- **Каркас**: экраны 1440 построены на боковой панели из `nPSlS` «21 · Навигация · боковая панель» (Sidebar 240 + Main), 360 — `Mobile Top Bar` и выезжающая панель. Почему не верхняя шапка — см. «Отклонения».

---

## Экраны
| Page (из architecture.md) | Имя фрейма в .pen | Node ID | Breakpoints (1440 / 390) | Переиспользованные компоненты UI Kit | Статус (draft/ready) |
|---|---|---|---|---|---|
| `RolesPage` `/admin/roles` | Роли · 1440 (вариант `i4xM8H`) | `E2GoPV` | 1440 | Sidebar, Nav Item, Button, Badge («Системная»), кнопки-иконки на Button | draft |
| `RolesPage` `/admin/roles` | Роли · 360 (вариант `mBfcm`) | `G99EW1` | 360 (карточки вместо таблицы) | Mobile Top Bar, Button, Badge | draft |
| `RolePage` `/admin/roles/new` | Роль · создание · 1440 (вариант `vy6pM`) | `tFk5r` | 1440 | Sidebar, Field, Permission Row, ScopeSelect, Switch, Button | draft |
| `RolePage` `/admin/roles/:id`, кастомная | Роль · Руководитель отдела · 1440 | `PgD5z` | 1440 | Sidebar, Field, Permission Row, ScopeSelect, Switch, Button («Удалить роль») | draft |
| `RolePage`, системная `admin` (только чтение) | Роль · Администратор · только чтение · 1440 | `SQfgd` | 1440 | Sidebar, Badge, Run Notice (info), Field (lock), Permission Row (ScopeSelect disabled) | draft |
| `RolePage`, системная `developer` / `employee` | Роль · Разработчик · системная · 1440 | `NvH0K` | 1440 | Sidebar, Badge, Run Notice (info), Field (lock), Permission Row, Button | draft |
| `RolePage` `/admin/roles/:id`, кастомная | Роль · Руководитель отдела · 360 (вариант `i4ywR`) | `HwP7t` | 360 | Mobile Top Bar, Field, Permission Row (в столбик), ScopeSelect, Switch, Button | draft |
| `EmployeePage` `/admin/employees/:id` | Карточка сотрудника · роли и начальник · 1440 (вариант `AS5yM`) | `FW0pe` | 1440 | Sidebar, Checkbox, HeadPicker (как `ManagerSelect`), Field, Run Notice, Button, Avatar, Badge | draft |
| `EmployeePage` `/admin/employees/:id` | Карточка сотрудника · роли и начальник · 360 (вариант `CNVm2`) | `KeoDE` | 360 | Mobile Top Bar, Checkbox, HeadPicker, Field, Run Notice, Button | draft |
| `EmployeeCreatePage` `/admin/employees/new` | Новый сотрудник · начальник · 1440 (вариант `Oi9xS`) | `G6RHyX` | 1440 (360 не нужен: колонка полей та же, разметка не меняется) | Sidebar, Field, HeadPicker, Checkbox, Button | draft |
| Навигация (`features/shell`), пункт «Роли» | в боковой панели каждого экрана 1440 (например, `gKpzn` в `E2GoPV`); меню 360: Роли · 360 · меню открыто | `EnZpI` | 1440 / 360 | Sidebar (`Group · Администрирование`: Сотрудники, Отделы, Роли), Nav Item (иконка `shield-check`) | draft |

## Ключевые состояния экранов
| Экран | Состояние | Как показано (отдельный артборд / вариант компонента) | Node ID (если отдельный артборд) |
|---|---|---|---|
| RolesPage | Загрузка (скелетон) | артборд в «Вариант · Роли · состояния» (`XzOEn`) | `gn6Mf` |
| RolesPage | Пусто: только системные роли, кастомных нет, CTA «Создать роль» | артборд | `fkqsP` |
| RolesPage | Ошибка загрузки + «Повторить» | артборд | `ICD0X` |
| RolePage / RolesPage | Подтверждение удаления роли, фокус на «Отмена» | ConfirmDialog на подложке | `IhiVE` (диалог `X5Ivn`) |
| RolePage / RolesPage | 409 `ROLE_IN_USE` «Роль назначена 8 сотрудникам — снимите её у них», кнопки удаления нет | ConfirmDialog с предупреждением | `rMkzI` (диалог `CSIyB`) |
| RolePage / RolesPage | Удаление в процессе («Удаляем…») | ConfirmDialog | `RMtlJ` (диалог `vS4KJ`) |
| RolePage | 409 `ROLE_NAME_TAKEN` у поля «Название» | фрагмент карточки «Основное» | `h41mL` |
| RolePage | Валидация: пустое название | фрагмент карточки «Основное» | `X0XHhH` |
| RolePage | Сохранение в процессе (кнопка «Сохраняем…» с индикатором, поля приглушены) | фрагмент карточки «Основное» | `RU18I` |
| RolePage · 360 | 409 `ROLE_IN_USE`: лист снизу | артборд 360 | `znU0v` |
| RolePage | Системная `admin`: только чтение, «Права администратора изменить нельзя» | отдельный экран 1440 | `SQfgd` |
| RolePage | Системная `developer`/`employee`: «Системная роль: удалить и переименовать нельзя», имя заблокировано | отдельный экран 1440 | `NvH0K` |
| RolesPage / RolePage | Не-админ | отдельного экрана нет: пунктов администрирования нет в панели (существующий `STqB0` / `NG90d` в «21 · Навигация»), прямой переход на `/admin/roles` — редирект `RequireRole` на стартовую страницу, как у «Сотрудники» и «Отделы» | — |
| EmployeePage | ManagerSelect открыт: поиск, «Без начальника», сам сотрудник исключён | фрагмент в «Вариант · Карточка сотрудника · состояния» (`dZ69r`) | `iNpW9` |
| EmployeePage | Начальник не назначен (поле очищено) | фрагмент | `AmDVX` |
| EmployeePage | 409 `MANAGER_CYCLE` у поля «Нельзя назначить: этот сотрудник подчиняется текущему» | фрагмент | `Vh4uG` |
| EmployeePage | 409 снятие роли `admin` с последнего активного администратора | фрагмент карточки «Роли» | `NPS1D` |
| EmployeePage | 409 администратор снимает `admin` с себя | фрагмент карточки «Роли» | `Y8Stw` |

## Новые компоненты UI Kit
| Компонент | Node ID (reusable-мастер) | Где используется | Почему существующего компонента недостаточно |
|---|---|---|---|
| `ScopeSelect / Master` | `CIWd7` (состояния и открытый список: `aPn3f`, `inmh7` в «Компоненты ролей» `QI6qU`) | ячейка матрицы прав (`PermissionMatrix`) на всех экранах RolePage | Общий select области «Нет / Свои / Отдела / Подчинённые / Все» (в коде `components/ui/scope-select`). Построен на `Field / Master` как триггер; отдельного select-мастера в UI Kit нет |
| `Permission Row / Master` | `neT27` (варианты: `SuF3O`) | строки `PermissionMatrix` на RolePage 1440 и 360 (на 360 — инстанс с вертикальной раскладкой) | Строка «право + описание + код + ScopeSelect или Switch» повторяется 6 раз на каждом экране; готовой строки матрицы нет |
| Бейдж «Системная» | без мастера: инстанс `Badge / Master` с нейтральной заливкой (пример `RDjh6`) | RolesPage, RolePage | Хватает существующего Badge |

## Отклонения от architecture.md
1. **Каркас и навигация — боковая панель, а не верхняя шапка.** Ветка `feat/portal-sidebar-navigation` и секция «21 · Навигация» заменяют верхнюю шапку боковой панелью. Поэтому пункт «Роли» нарисован в группе «Администрирование» боковой панели (после «Отделы», иконка `shield-check`) и в выезжающем меню 360, а не в Top Bar. Мастер `Sidebar / Master` (`F7I1R`) не менялся, чтобы не трогать готовые экраны: группа администрирования переопределена в инстансах. **Вопрос:** добавить «Роли» прямо в мастер `F7I1R` при реализации? Это изменит все экраны секции 21. Если портал остаётся на верхней шапке, то пункт добавляется в Top Bar так же, после «Отделы».
2. **Где лежат новые мастера.** `ScopeSelect / Master` и `Permission Row / Master` лежат в разделе «Компоненты ролей» фрейма Portal, рядом с «Компоненты админки», а не в библиотеке `design-kit.lib.pen`. В `.claude/rules/design-system.md` для CC/MH сказано рисовать новые элементы сначала в UI Kit. **Вопрос:** переносить ли их в библиотеку? Если `ScopeSelect` будет общим компонентом `components/ui`, то портал, скорее всего, пользуется своим `components/ui`, а не `@synergy/ui-kit`.
3. **`ManagerSelect` нарисован инстансом `HeadPicker / Master`.** Новый мастер не заводился: пункт «Снять руководителя» переименован в «Без начальника». Сотрудник исключается из своего же списка. В коде это отдельный `ManagerSelect` в `features/employees`, внешне такой же, как HeadPicker.
4. **Роли на странице создания сотрудника.** В `EmployeeCreatePage` группа «Роли» тоже переделана на справочник ролей (раньше было 2 чекбокса), чтобы совпадать с карточкой. В architecture.md для `EmployeeCreatePage` указано только поле «Начальник». **Вопрос:** подтвердить, что назначать роли при создании можно из справочника.
5. **Не-админ.** Отдельной заглушки в макетах и в коде нет: `RequireRole` делает редирект на стартовую страницу. Новый экран не рисовался.
6. **Системная `employee`.** Её права, как и у `developer`, редактируются (экран `NvH0K`, в подписи указано «так же employee»). В списке ролей у неё в колонке «Сотрудников» стоит «все, всегда». В карточке сотрудника она показана неактивным отмеченным чекбоксом «действует всегда». Это значение вычисляется на фронте. **Вопрос:** API отдаёт для `employee` число назначений или фронт подставляет текст?
7. **Колонка кода права** (`tasks.read` и т. п.) в строке матрицы показана на 1440 как подсказка для администратора, на 360 скрыта. Если код показывать не нужно, его можно убрать из мастера.

---

## Confirmation Checklist
<!-- Агент: выведи этот список пользователю явным текстом перед завершением артефакта -->
- [ ] Спроектированы все Pages из architecture.md (десктоп + мобильный там, где он нужен)
- [ ] Везде, где был подходящий мастер-компонент UI Kit — использован `ref` на него, а не пересоздан с нуля
- [ ] Новые компоненты (если есть) сохранены как reusable-мастера (`<Имя> / Master`)
- [ ] Нет overflow/clipping (layout проверен на каждом экране)
- [ ] Пользователь посмотрел экраны (в Pencil или по скриншотам) и подтвердил дизайн
- [ ] Пользователь подтвердил переход к tasks.md
