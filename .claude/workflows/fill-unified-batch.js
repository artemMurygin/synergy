export const meta = {
  name: 'fill-unified-batch',
  description: 'Пачка заполнения сводной таблицы программ (change programs-unified-table, D6–D10): подготовка CLI, извлечение агентами по чанкам, валидация, исправление, выборочная проверка, новые поля, слияние, сверка, покрытие',
  whenToUse: 'Пачки 1+ (лист прайса ЦП + его МБ), пачки второго прогона 1б (change programs-unified-table-extras: target "courses" — лист «Курсы и ДПО (новая шапка)», ID КРС-NNNN; target "reference" — «Справочники (новая шапка)», СПР-NNNN) и пачка 0 (происхождение дизайна). args: { batch: "01-spo", book: "cp", sheet: "СПО", mbSheet: "МБ СПО" | mbSheets: ["МБ БАК", "МБ ПО", "МБ квалификация"], target?: "programs" | "courses" | "reference", write?: false, sampleRate?: 0.1, chunk?: 15 } или { batch: "00-design", write?: false }. Дозаполнение полей уже слитой пачки по существующим chunk-NN.input.json: { batch: "01-spo", fieldsOnly: ["org.name", "program.level"], write?: false }. Без write:true в Google ничего не пишется (merge/provenance-design в --dry-run, add-fields не запускается).',
  phases: [
    { title: 'Prepare', detail: 'CLI: header, manifest, link, extract-input -> список чанков', model: 'haiku' },
    { title: 'Extract', detail: 'агент на чанк: chunk-NN.output.json и предложения новых полей', model: 'sonnet' },
    { title: 'Validate', detail: 'CLI validate (D6, D9)', model: 'haiku' },
    { title: 'Fix', detail: 'один раунд исправления отказов и повторный validate', model: 'sonnet' },
    { title: 'Verify sample', detail: 'выборка 10% (не меньше 5) + все рискованные значения -> chunk-NN.review.json', model: 'opus' },
    { title: 'Fields', detail: 'слияние предложений новых полей -> new-fields.approved.json; add-fields при write', model: 'opus' },
    { title: 'Merge', detail: 'CLI merge (или --dry-run), reconcile, coverage', model: 'haiku' },
    { title: 'Provenance', detail: 'пачка 0: CLI provenance-design (с записью при write)', model: 'haiku' },
    { title: 'Supplement', detail: 'fieldsOnly: дозаполнение полей слитой пачки (extract -> validate --supplement -> fix -> merge --supplement + reconcile)', model: 'sonnet' },
    { title: 'Report', detail: 'итог пачки' },
  ],
}

// ---------- параметры ----------
const A = args || {}
if (!A.batch || !/^[\w.-]+$/.test(A.batch)) throw new Error('args.batch обязателен: id пачки, например "01-spo" или "00-design"')
const BATCH = A.batch
const DESIGN = BATCH === '00-design'
const WRITE = A.write === true
const BOOK = A.book || 'cp'
const SHEET = A.sheet
// Листы МБ пачки: mbSheets: ["МБ БАК", "МБ ПО", "МБ квалификация"] или один mbSheet. Строки связанных листов
// extract-input берёт по всем правилам связи листа прайса (PRICE_LINK_RULES); список нужен для проверки в Prepare.
if (A.mbSheets !== undefined && (!Array.isArray(A.mbSheets) || !A.mbSheets.every((s) => typeof s === 'string' && s !== ''))) {
  throw new Error('args.mbSheets: массив имён листов МБ, например ["МБ БАК", "МБ ПО", "МБ квалификация"]')
}
const MB_SHEETS = Array.isArray(A.mbSheets) ? A.mbSheets : A.mbSheet ? [A.mbSheet] : []
const MB_SHEET = MB_SHEETS.map((s) => '«' + s + '»').join(', ')
const SAMPLE_RATE = typeof A.sampleRate === 'number' ? A.sampleRate : 0.1
const CHUNK = A.chunk || 15
// Целевой лист сводной таблицы (D12 change programs-unified-table-extras): programs — лист программ (ПРГ), courses — курсы и ДПО (КРС), reference — справочники (СПР)
const TARGETS = {
  programs: { sheet: 'Программы (новая шапка)', idPrefix: 'ПРГ', record: 'программа с дипломом', recordPlural: 'программ' },
  courses: { sheet: 'Курсы и ДПО (новая шапка)', idPrefix: 'КРС', record: 'продукт (курс, программа ДПО, MBA, пакет, школьный или детский продукт)', recordPlural: 'продуктов' },
  reference: { sheet: 'Справочники (новая шапка)', idPrefix: 'СПР', record: 'запись справочника (ставка, скидка, способ оплаты, группа продуктов, партнёр, конкурент, мероприятие, внешний источник)', recordPlural: 'записей' },
}
const TARGET = A.target || 'programs'
if (!TARGETS[TARGET]) throw new Error('args.target: programs | courses | reference')
const T = TARGETS[TARGET]
const EXTRAS = TARGET !== 'programs'
if (EXTRAS && (BATCH === '00-design' || Array.isArray(A.fieldsOnly))) throw new Error('args.target courses|reference: только обычная пачка (без 00-design и fieldsOnly)')
const FIELDS_ONLY = Array.isArray(A.fieldsOnly) ? A.fieldsOnly : null
if (FIELDS_ONLY && (DESIGN || FIELDS_ONLY.length === 0 || !FIELDS_ONLY.every((f) => typeof f === 'string' && /^[a-z][\w.]*$/.test(f)))) {
  throw new Error('args.fieldsOnly: непустой массив ID полей, например ["org.name", "program.level"]; для пачки 0 не поддерживается')
}
if (!DESIGN && !FIELDS_ONLY && !SHEET) throw new Error('args.sheet обязателен для пачки с листом прайса (например "СПО")')

const ROOT = '/Users/artemmurygin/Desktop/СИНЕРГИЯ/Проекты'
const BACKEND = ROOT + '/backend'
const DIR = BACKEND + '/src/modules/price-policy-rag/data/unified/batches/' + BATCH
const CLI = 'cd "' + BACKEND + '" && npm run -s programs:unified --'
const CHANGE = ROOT + '/openspec/changes/programs-unified-table'
const CHANGE_1B = ROOT + '/openspec/changes/programs-unified-table-extras'
const TARGET_FLAG = EXTRAS ? ' --target ' + TARGET : ''
const DOMAINS = '`docs.google.com`, `*.googleusercontent.com`, `sheets.googleapis.com`, `oauth2.googleapis.com`, `www.googleapis.com`'
const NET = 'Команды CLI ходят в Google ключом сервисного аккаунта (GOOGLE_SERVICE_ACCOUNT_KEY_FILE из backend/.env, содержимое ключа не выводи и не читай). Если песочница отклонит сеть, повтори команду с allowed_domains: ' + DOMAINS + '. Строку про `keyFilename` в выводе игнорируй.'
const CHEAP = { model: 'haiku', effort: 'low' }
const pad = (n) => String(n).padStart(2, '0')
const chunkPath = (n, kind) => DIR + '/chunk-' + pad(n) + '.' + kind + '.json'

// ---------- схемы ----------
const PREPARE_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    error: { type: 'string' },
    fields: { type: 'integer' },
    programs: { type: 'integer', description: 'программ в манифесте' },
    chunks: { type: 'array', items: { type: 'object', properties: {
      chunk: { type: 'integer' }, programs: { type: 'integer' } }, required: ['chunk', 'programs'] } },
    existing: { type: 'array', items: { type: 'string' }, description: 'строки "manifestId -> ПРГ-NNNN" программ, уже бывших в таблице' },
    linkSummary: { type: 'string', description: 'кратко: способы связи с МБ из итога link' },
  },
  required: ['ok', 'chunks'],
}

const EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    chunk: { type: 'integer' },
    programs: { type: 'integer' },
    values: { type: 'integer' },
    dropped: { type: 'integer' },
    proposedFields: { type: 'integer' },
    notes: { type: 'string' },
  },
  required: ['chunk', 'programs', 'values'],
}

const VALIDATE_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    error: { type: 'string' },
    passed: { type: 'integer' },
    rejected: { type: 'integer' },
    missingOutputs: { type: 'array', items: { type: 'integer' } },
    missingPrograms: { type: 'array', items: { type: 'string' } },
    chunks: { type: 'array', items: { type: 'object', properties: {
      chunk: { type: 'integer' }, passed: { type: 'integer' }, rejected: { type: 'integer' } }, required: ['chunk', 'rejected'] } },
  },
  required: ['ok', 'rejected', 'chunks'],
}

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    chunk: { type: 'integer' },
    fixed: { type: 'integer' },
    removed: { type: 'integer' },
    notes: { type: 'string' },
  },
  required: ['chunk', 'fixed', 'removed'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    chunk: { type: 'integer' },
    sampledPrograms: { type: 'array', items: { type: 'string' } },
    checkedValues: { type: 'integer' },
    errors: { type: 'integer', description: 'находок с verdict = ошибка' },
    doubts: { type: 'integer', description: 'находок с verdict = сомнение' },
    notes: { type: 'string' },
  },
  required: ['chunk', 'sampledPrograms', 'checkedValues', 'errors', 'doubts'],
}

const FIELDS_SCHEMA = {
  type: 'object',
  properties: {
    proposed: { type: 'integer', description: 'предложений всего (до слияния)' },
    approved: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, group: { type: 'string' }, column: { type: 'string' } }, required: ['id', 'group'] } },
    rejected: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] } },
    addFieldsRun: { type: 'boolean' },
    error: { type: 'string' },
  },
  required: ['proposed', 'approved', 'rejected', 'addFieldsRun'],
}

const MERGE_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    error: { type: 'string' },
    dryRun: { type: 'boolean' },
    newPrograms: { type: 'integer' },
    existingPrograms: { type: 'integer' },
    originRows: { type: 'integer' },
    divergent: { type: 'integer' },
    excludedByReview: { type: 'integer' },
    skippedUnknownField: { type: 'integer' },
    reconcileOk: { type: 'boolean', description: 'итог reconcile; false, если не запускался' },
    reconcileMismatches: { type: 'integer' },
    coverage: { type: 'object', properties: {
      transferred: { type: 'integer' }, dropped: { type: 'integer' }, unparsed: { type: 'integer' }, discrepancy: { type: 'integer' } } },
  },
  required: ['ok'],
}

const PROVENANCE_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    error: { type: 'string' },
    dryRun: { type: 'boolean' },
    matched: { type: 'integer' },
    unmatched: { type: 'array', items: { type: 'string' } },
    values: { type: 'integer' },
    confirmed: { type: 'integer' },
    diverges: { type: 'integer' },
    notFound: { type: 'integer' },
    originRows: { type: 'integer' },
  },
  required: ['ok'],
}

// ---------- пачка 0: происхождение дизайна ----------
if (DESIGN) {
  phase('Prepare')
  const prep = await agent([
    'Подготовка пачки 0 (происхождение 50 программ дизайна) сводной таблицы программ.',
    NET,
    'Выполни: `' + CLI + ' header --batch ' + BATCH + '` и верни число полей (fields). Ничего не правь.',
    'Верни ok=false и error, если команда упала. chunks — пустой массив.',
  ].join('\n'), { ...CHEAP, label: 'prepare 00-design', schema: PREPARE_SCHEMA })
  if (!prep || !prep.ok) return { batch: BATCH, ok: false, stage: 'Prepare', error: prep && prep.error }

  phase('Provenance')
  const prov = await agent([
    'Пачка 0: поиск ячеек-источников значений 50 программ дизайна (design.md D8, задачи 5.1–5.2 в ' + CHANGE + '/tasks.md).',
    NET,
    'Выполни ровно одну команду: `' + CLI + ' provenance-design --batch ' + BATCH + (WRITE ? '' : ' --dry-run') + '`.',
    WRITE ? 'Это запись в лист «Происхождение» сводной таблицы. Если команда сообщает, что строки пачки уже есть, не повторяй и не обходи: верни ok=false с этим текстом.' : 'Это dry-run: в Google ничего не пишется.',
    'Из JSON-вывода перенеси matched, unmatched (как строки «ПРГ — причина»), values, confirmed, diverges, notFound, originRows, dryRun.',
    'Ничего не правь руками ни в файлах, ни в Google.',
  ].join('\n'), { ...CHEAP, label: 'provenance-design', schema: PROVENANCE_SCHEMA })

  phase('Report')
  const report = {
    batch: BATCH,
    write: WRITE,
    ok: !!(prov && prov.ok),
    provenance: prov,
    files: DIR + (WRITE ? '/provenance-design.md' : '/provenance-design-plan.md'),
  }
  log('Пачка 0: подтверждено ' + (prov && prov.confirmed) + ', расходится ' + (prov && prov.diverges) + ', без источника ' + (prov && prov.notFound) + (WRITE ? '' : ' (dry-run)'))
  return report
}

// «Вуз» и «Уровень»: в ячейках строки их нет, их задаёт лист / блок / заголовок факультета (решение эксперта: ставят агенты)
const DICTIONARY_FILE = DIR + '/dictionary-values.json'
const CONTEXT_RULE = [
  '- ОБЯЗАТЕЛЬНО у каждой программы (кроме dropReason) заполни «Вуз» (`org.name`) и «Уровень» (`program.level`). В ячейках строки их обычно нет — выведи из контекста: книга (book входа; ЦП — основная таблица Синергии), лист (sheet входа), блок (programs[].block и blockHeader), заголовок факультета/вуза над строкой (facultyHeader), код направления, сопоставленная строка МБ (related). method `выведено`; note вида «по листу-источнику ЦП!СПО (блок «СПО», факультет «<facultyHeader.text>»)»; source — facultyHeader.ref, если он есть, иначе blockHeader.ref, иначе ячейка названия программы из cells.',
  '- Значения «Вуза» и «Уровня» — строго из утверждённых справочников (они же в `' + DICTIONARY_FILE + '`, fields; combinations — сочетания строк дизайна с листом прайса). Другое написание валидатор отклонит (код not-in-dictionary).',
  '  Уровень (единый справочник): «СПО» (колледж, среднее профессиональное) | «БАК» (бакалавриат: код NN.03.NN) | «СПЦ» (специалитет: код NN.05.NN или «(СПЦ)»/«специалитет» в названии) | «МАГ» (магистратура: код NN.04.NN) | «АСП» (аспирантура, ассистентура-стажировка: коды N.N.N, NN.09.NN) | «ОРД» (ординатура: код NN.08.NN). Старые написания «Колледж», «Бак», «бакалавриат» не используются. В блоке «высшее образование»/«бакалавриат» уровень выбирай по коду направления.',
  '  Вуз: «Синергия» | «МТИ» | «МАП» | «БГИ» | «СПИГ» | «ЮФУ» | «ВИВТ» | «Синергия Омск» | «Синергия Черкесск» | «Цифровой колледж Синергия Якутск» | «Колледж цифровых профессий Синергия Мурманск» | «Академия Синергия Барнаул» | «Академия Синергия Воронеж» | «Академия Синергия Самара» | «Академия Синергия Челябинск» | «Синергия Дубай».',
  '  Лист/блок -> вуз: ЦП!СПО, БАК/СПЦ, МАГ, АСП/ОРД -> «Синергия»; ЦП!МТИ -> «МТИ»; ЦП!МАП -> «МАП»; ЦП!ЮФУ/БГИ/СПИГ: блок «БГИ · …» (Балтийский гуманитарный институт) -> «БГИ», «СПИГ · …» (Санкт-Петербургский институт гостеприимства) -> «СПИГ», «ЮФУ · …» (Южный федеральный университет) -> «ЮФУ», «ВИВТ · …» (Воронежский институт высоких технологий) -> «ВИВТ»; ЦП!Филиалы: «Омский филиал · …» -> «Синергия Омск», «Карачаево-Черкесский филиал · …» -> «Синергия Черкесск», «Цифровой колледж Якутск · …» -> «Цифровой колледж Синергия Якутск», «Колледж цифровых профессий Мурманск · …» -> «Колледж цифровых профессий Синергия Мурманск», «Академия Синергия <город> · …» -> «Академия Синергия <город>»; ЦП!Дубай -> «Синергия Дубай».',
  '  Строки дизайна ПРГ-0001..0050 для ориентира: ЦП!СПО -> Синергия / СПО; ЦП!БАКСПЦ -> Синергия / БАК или СПЦ (ПРГ-0018); ЦП!МАГ -> Синергия / МАГ; ЦП!АСПОРД блок «аспирантура» -> Синергия / АСП, блок «ординатура» -> Синергия / ОРД; ЦП!МТИ блок «колледж» -> МТИ / СПО (ПРГ-0040), «бакалавриат» -> МТИ / БАК (ПРГ-0041..0042); ЦП!МАП блок «колледж» -> МАП / СПО (ПРГ-0043..0045), «бакалавриат» -> МАП / БАК (ПРГ-0046..0050).',
  '  ЦП!Международка: «Малазийский филиал · …», «Тайский филиал · …» — вуза в справочнике нет: `org.name` не заполняй (notes), уровень — по блоку и коду. МБ у Международки только у Тайского филиала (related по ссылке); у Малайзии МБ нет — тексты МБ не подбирай. Книга ТФ («Театральный факультет»): лист — карточка одного продукта; программа — строка 4 (ID, цена за год, срок), строки карточки — related с relation `card` (мастера, учебный план, площадка, прослушивание, вопросы: источник для content.*, method `по ссылке`). ТФ!Колледж -> «Синергия» / «СПО», ТФ!Специалитет -> «Синергия» / «СПЦ», ТФ!Магистратура -> «Синергия» / «МАГ»; source — facultyHeader.ref.',
  '  Если подходящего значения нет (MBA, дополнительное образование, курсы, вуз вне справочника) — поле не заполняй и напиши об этом в notes; новых написаний не придумывай.',
].join('\n')

// Решения пользователя 21.11: сроки в каноне, «-» = пусто, «Да» по цене, УП ссылкой
const DECISION_RULES = [
  '- Срок (любое поле `*.duration*`) пиши сразу в каноне: «N г» | «N г M мес» | «M мес» (как у эксперта: «4 г», «4 г 6 мес», «10 мес», «6 мес»). Перевод: «5 лет», «5 л», «5л.» -> «5 г»; «3 года», «1 год» -> «3 г», «1 г»; «4 г 6 м», «4г 6м», «5л 6м», «5 лет 6 мес» -> «4 г 6 мес», «5 г 6 мес»; «6 месяцев», «2 месяца» -> «6 мес», «2 мес»; «4,5 года», «5,5 лет» -> «4 г 6 мес», «5 г 6 мес»; голое «4,6» / «5,6» в колонке срока (прайсы ЦП) -> «4 г 6 мес» / «5 г 6 мес». method `разобрано`, source — ячейка со сроком, note — исходный текст: «в ячейке «4,6»». Неоднозначный срок («6 лет/5 лет 6 мес.», «2,3 года», «уточнить») не переводи и не записывай — опиши в notes. Срок не в каноне валидатор отклонит (код duration-not-canonical).',
  '- «-», «—», «–» в ячейке и пустая ячейка — одно и то же: прочерк значением не пиши никогда, поле оставь пустым (валидатор отклонит прочерк кодом dash-placeholder). Слово «нет» — это значение, его переносить можно.',
  '- «Есть…» (`offer.<форма>.<база>.available`): если в ячейке цены этой формы/базы есть цена — поставь «Да», method `выведено`, source — ячейка с ценой, note «есть цена». Нет цены (ячейка пуста или «-») — поле не заполняй.',
  '- Учебный план (`program.material.up`, «УП/ПП»): бери ссылкой из ЦП — текст ячейки ЦП ровно как есть (общая ссылка вида «УП/ПП МАГ») и её гиперссылку в hyperlink, method `скопировано`. Имя конкретного УП не подставляй и не выводи.',
  '- Срок только в заголовке колонки (в ячейке одна цена, а header ячейки — «11 кл (ЕГЭ) 4 г 6 мес», «ПКО Очная 4 г», «Формы обучения / ДО 4 г 6 мес»): заполни поле срока этой формы и базы, source — та же ячейка цены, method `разобрано`, note «в заголовке колонки «<header>»». Валидатор подтверждает такой срок заголовком колонки ячейки-источника. Несколько сроков в заголовке («СПО 3 г 6 мес НПО 4 г …») — бери срок, подписанный базой поля.',
  '- facultyHeader — заголовок факультета/уровня. notes[] — пометки листа над строкой («Набор закрыт», «ПО - Профессиональное обучение …», «Программа Старт Up …», регламент скидок): это не факультет и не источник «Вуза»/«Уровня»; в `program.faculty` их не пиши. «Набор закрыт» в notes или ячейке цены — в примечание к цене (`*.note`) формы, если такое поле есть, иначе в notes ответа.',
  '- Форма по заголовку колонки или колонке «Форма обучения»: «ПКО»/«Очная»/«классического обучения очная» -> `offer.pko.*`; «ПКО онлайн» -> `offer.pko_online.*`; «ПВО» (вечерняя, 2 раза в будни) -> `offer.pvo_full.*` — только если в заголовке буквально «ПВО»; «ПВО очно-заочная» -> `offer.pvo_mixed.*`; «Очно-заочная» у вузов-партнёров и филиалов без слова «дистанционн» -> `offer.pvo_mixed.*`; «Дистанционное обучение … очно-заочн…», «ДО», «Заочная», «с применением дистанционных технологий» -> `offer.distance.*`; «ПВД»/«выходного дня» -> `offer.pvd_*`. Форму, которой нет в словаре («Дистанционная Очная … Вебинары», «Гибридная»), в похожую не подставляй — предложи новое поле.',
  '- База по уровню программы: БАК/СПЦ -> `grade11` (и `spo`, если в заголовке/ячейке «на базе СПО», «СПО»); МАГ, АСП, ОРД -> `vo`; колледж (СПО) -> `grade9`/`grade11` по «9 кл»/«11 кл» в ячейке или заголовке. Если база не указана (колледж без «9 кл»/«11 кл») — цену не записывай, опиши в notes. Цена за семестр («80 750 ₽/семестр») — не цена года: только в `*.note` формы.',
  '- ЮФУ/БГИ/СПИГ: одна программа может занимать несколько строк подряд (строка на форму обучения или базу) — каждая строка манифеста остаётся отдельной записью со своими ячейками. Связанная строка МБ подобрана по названию: если в ней колонка вуза (B, «Учебное заведение», например «БГИ СПО», «ЮФУ ВО») не совпадает с вузом блока — тексты МБ не переноси, отметь в notes.',
].join('\n')

// ---------- правила извлечения ----------
// Правила второго прогона (change programs-unified-table-extras, D12–D14): продукты и справочники вместо программ с дипломом
const EXTRA_RULES = [
  'Правила второго прогона (design.md D12–D14 в ' + CHANGE_1B + '/design.md; общие решения D1–D11 — в ' + CHANGE + '/design.md):',
  '- Запись — ' + T.record + '. Одна строка манифеста = одна запись в programs (поле manifestId), даже если запись похожа на соседнюю (один курс у нескольких специальностей, тариф × форма): либо values, либо dropReason (почему строка не запись).',
  '- Начни с sourceHint входа: там держатель, смысл колонок и особенности листа. Заголовок колонки — header ячейки (многоуровневый: «ОПТИМА / Со скидкой / Новый клиент (5%)»).',
  '- Держатель (`product.holder` / `ref.holder`): из колонки «Держатель…», если она есть (`скопировано`); иначе выведи из контекста — sourceHint, книга (book входа), лист, заголовок раздела над строкой (facultyHeader): method `выведено`, note «по книге «…», лист «…»», source — ячейка названия записи. Если контекст держателя не называет — не заполняй.',
  '- Направление / раздел (`product.direction`, `ref.section`): колонка «Сфера»/«Направление»/«Факультет» (`скопировано`) или заголовок раздела над строкой (facultyHeader: method `протянуто`, source = facultyHeader.ref). Пометки листа (notes[]) — не раздел.',
  '- Вид программы (`product.kind`) — как в ячейке или заголовке раздела (ПП, ПК, ДО, ПО, МВА, СПЦ, СПО, ДПО, лагерь); не придумывай свои названия.',
  '- Срок (любое поле `*.duration*`) — сразу в каноне: «N г» | «N г M мес» | «M мес» | «N нед» | «N дн». «6 месяцев» -> «6 мес», «12 месяцев» -> «1 г», «24 месяца» -> «2 г», «2 года» -> «2 г», «3 дня» -> «3 дн», «2 недели» -> «2 нед», «1 мес.» -> «1 мес». method `разобрано`, note — исходный текст. Неоднозначное («Смотри шпаргалку», «7-14 дней», «2/4 мес 5 декабря», «уточнить») не переводи и не записывай — опиши в notes.',
  '- Срок и часы в одной ячейке («3 месяца (72 часа)», «24 месяца (1800 часов)», «520 часов (6 месяцев)») — два значения из одной ячейки: срок в `product.duration`, часы в `product.hours`, оба `разобрано`. Часы (`*.hours*`) — только число («256 в т.ч. 16 часов практики» -> «256», note с исходным текстом).',
  '- Стоимость — цифры как в ячейке, без нормализации и пересчёта: «228 900 ₽» -> «228 900», «130.000» -> «130.000», «р.20 000» -> «20 000», «от 120 000» -> «120 000» с note «от». Несколько цен в ячейке («189 000 / 75 600», «Для студентов …: 12 500 ₽. Стандартная стоимость: 25 000 ₽», «43 000 ( с июля будет 60 000)») — каждая в своё поле по смыслу (основная — в `product.price`, остальные — предложи поля), `разобрано`. Цены тарифов и скидочные цены по категориям — отдельные поля по тарифу: `offer.<тариф>.price_base`, `offer.<тариф>.price_<категория>`, `offer.<тариф>.hours` (тариф латиницей: basic, optima, premium, …).',
  '- Валюта (`product.currency`) — только если знак или слово валюты есть в ячейке цены или её заголовке («₽», «руб.», «р.», «$», «AED»): значение как в источнике, method `разобрано`. Валюту «по умолчанию» не выводи.',
  '- Процент из xlsx-выгрузки приходит долей («0.15», «0.03»): пиши как в ячейке («0.15») с note «доля = 15%» — пересчитанное «15%» валидатор не подтвердит.',
  '- «-», «—», «–» и пустая ячейка — пусто: прочерк значением не пиши никогда (валидатор отклонит dash-placeholder). «+» в колонке-признаке (трудоустройство, стажировки) — значение «Да», method `выведено`, note «в ячейке «+»». Слово «нет» — значение.',
  '- Ссылки и материалы (презентация, учебный план, лендинг, бриф, промо-урок, ссылка держателя): значение — текст ячейки ровно как есть, гиперссылку — в hyperlink (`скопировано`); если текст ячейки — сам URL, значение = URL. Имя файла или ссылку не выдумывай; ячейку с несколькими ссылками («Презентация Учебный план») переноси одной строкой с одной из её гиперссылок, остальное — в notes.',
  '- related с relation `card` — строки карточки или общие строки листа (педагоги, FAQ, «Стоимость любого курса - 7 500 руб.»): источник для описаний и общих значений, method `по ссылке`, source — ячейка этой строки. related с relation `methodical_base` (МБ) — описание в content.* целиком, method `по ссылке`.',
  '- Тексты описаний (описание, УТП, о программе, преподаватели, для кого, результат) переносятся целиком, без сокращений и пересказа.',
  '- Не переносить: контакты сотрудников (ФИО ответственных, телефоны, почта, Telegram), логины и пароли, доступы к демо-курсам, внутренние инструкции по оформлению сделок.',
  '- Поле без колонки в fields.json — предложение нового поля (D2) по образцу: `product.*` — паспорт продукта, `offer.<тариф|форма>.*` — цены/часы/сроки тарифа, `content.*` — описания (about, teachers, disciplines, careers, audience, result, extra), `ref.*` — поля справочника (например ref.rate.<форма>.<уровень>, ref.discount.period). group — существующая группа шапки («Продукт», «Стоимость и срок», «Материалы», «Справочник») или новая («Тариф: Оптима», «Описание»).',
  '- Не заполняй ' + (TARGET === 'reference' ? '`ref.id`' : '`product.id`') + ', service.batch, service.review_status — их ставит слияние.',
].join('\n')

const EXTRACT_RULES = EXTRAS ? [
  '- Каждое значение берётся только из ячейки входа; source — её адрес ровно как в поле ref входа. Ячейки, которых нет во входе, использовать нельзя. Ячейки из redacted (секреты) не использовать.',
  '- method — одно из: `скопировано` (ячейка целиком), `разобрано` (часть ячейки), `протянуто` (заголовок раздела: source = facultyHeader.ref), `по ссылке` (ячейка related: card или МБ), `выведено` (значения нет в ячейке, выведено по смыслу: note обязательна, такое значение всегда смотрит эксперт).',
  '- Гиперссылка: если у ячейки-источника есть hyperlinks и поле про материал/ссылку (тип «текст + ссылка»), положи одну из них в hyperlink (ровно строкой из входа).',
  '- Поле, для которого нет колонки в fields.json, не выдумывай и не подставляй в чужое поле: добавь предложение в файл предложений (см. ниже) и можешь выдать значение с этим новым fieldId — оно пройдёт валидацию и будет записано, только если поле утвердят.',
  EXTRA_RULES,
].join('\n') : [
  'Правила (design.md D1–D3, D6, D9 в ' + CHANGE + '/design.md):',
  '- Одна программа манифеста = одна запись в programs. Каждая программа входа должна быть в ответе: либо values, либо dropReason (почему строка не программа или не переносится).',
  '- Каждое значение берётся только из ячейки входа; source — её адрес ровно как в поле ref входа (`ЦП!СПО!H29`). Ячейки, которых нет во входе, использовать нельзя. Ячейки из redacted (секреты) не использовать.',
  '- method — одно из: `скопировано` (ячейка целиком), `разобрано` (часть ячейки: цена, срок, акция), `протянуто` (значение из заголовка факультета/блока: source = facultyHeader.ref), `по ссылке` (ячейка связанной строки МБ/квалификации из related), `выведено` (значения нет в ячейке, выведено по смыслу: note обязательна, такое значение всегда смотрит эксперт).',
  '- Ячейка вида «цена1/цена2 срок» (например «310 000/ 255 000 3 г 10 мес») разбирается: цена 1-го года, цена следующих лет, срок — в соответствующие поля формы и базы, method `разобрано`, source та же ячейка. Цифры пиши как в ячейке («290 000»), без нормализации; срок — в каноне (см. ниже).',
  '- Форму и базу (ПКО / ПКО онлайн / ПВО / ДО / ДО с преподавателем; 9 кл. / 11 кл. / СПО / ВО, гарантия трудоустройства) определяй по заголовку колонки (header ячейки). Не путай колонки: цена ПВО не может попасть в поле ПКО.',
  '- Тексты МБ переносятся целиком, без сокращений и пересказа, в поля content.* (по смыслу колонки МБ из header), method `по ссылке`, source — ячейка МБ. content.mb_ref: `<лист МБ>!<строка>` и в скобках способ связи из related[].via, method `выведено`, note = via.',
  '- related[].crossedWith: ссылка этой строки прайса перекрещена с другой строкой (ссылки двух строк ведут на строки МБ друг друга). Строка МБ в related подобрана по названию — используй её, но сверь название программы; в note content.mb_ref добавь «ссылка перекрещена с <crossedWith>».',
  '- Гиперссылка: если у ячейки-источника есть hyperlinks и поле про материал/ссылку (тип «текст + ссылка»), положи одну из них в hyperlink (ровно строкой из входа).',
  '- Не заполняй program.id, program.seq_no, service.batch, service.review_status — их ставит слияние.',
  '- Секреты (логины, пароли, платёжные ссылки, доступы к LMS) не переносить никогда.',
  '- Поле, для которого нет колонки в fields.json, не выдумывай и не подставляй в чужое поле: добавь предложение в файл предложений (см. ниже) и можешь выдать значение с этим новым fieldId — оно пройдёт валидацию и будет записано, только если поле утвердят.',
  '- programs[].existingProgramId означает, что программа уже есть в таблице (дизайн): всё равно извлеки все значения — слияние их не перезапишет, а расхождения отметит.',
  CONTEXT_RULE,
  DECISION_RULES,
].join('\n')

const OUTPUT_FORMAT = EXTRAS ? [
  'Формат ответа (JSON-файл, UTF-8):',
  '{ "chunk": N, "programs": [ { "manifestId": "ДПО МТИ!Общий реестр!R4", "values": [ { "fieldId": "product.name", "value": "Безопасность строительства", "source": "ДПО МТИ!Общий реестр!B4", "method": "скопировано" }, { "fieldId": "product.duration", "value": "4 мес", "source": "ДПО МТИ!Общий реестр!W4", "method": "разобрано", "note": "в ячейке «4 месяца»" } ] }, { "manifestId": "ДПО МТИ!Общий реестр!R9", "dropReason": "..." } ] }',
  'Поля note и hyperlink можно опускать, если пусты.',
  'Формат предложений новых полей — массив: [ { "id": "offer.optima.price_base", "group": "Тариф: Оптима", "subgroup": "", "title": "Базовая стоимость", "meaning": "...", "type": "деньги", "source": "ДПО МТИ: Общий реестр!K (ОПТИМА / Базовая стоимость)", "example": "50000" } ]. id — латиница через точки по образцу fields.json; type — «текст», «деньги», «число», «срок», «текст + ссылка».',
].join('\n') : [
  'Формат ответа (JSON-файл, UTF-8):',
  '{ "chunk": N, "programs": [ { "manifestId": "ЦП!СПО!R29", "values": [ { "fieldId": "offer.pko.grade9.price_first_year", "value": "310 000", "source": "ЦП!СПО!H29", "method": "разобрано", "note": "", "hyperlink": "" } ] }, { "manifestId": "ЦП!СПО!R40", "dropReason": "..." } ] }',
  'Поля note и hyperlink можно опускать, если пусты.',
  'Формат предложений новых полей — массив: [ { "id": "offer.pko.grade9.promo", "group": "Форма: ПКО", "subgroup": "База: 9 классов", "title": "Акция", "meaning": "...", "type": "текст", "source": "ЦП: СПО!J (текст «с 01.09»)", "example": "с 01.09" } ]. id — латиница через точки по образцу fields.json; group — существующая группа шапки, если поле к ней относится.',
].join('\n')

// ---------- дозаполнение полей слитой пачки (fieldsOnly) ----------
if (FIELDS_ONLY) {
  const FIELD_LIST = FIELDS_ONLY.map((f) => '`' + f + '`').join(', ')
  const SUPP_SCHEMA = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      error: { type: 'string' },
      dryRun: { type: 'boolean' },
      candidates: { type: 'integer', description: 'deferred из вывода merge --supplement' },
      written: { type: 'integer' },
      alreadyWritten: { type: 'integer' },
      existingProgram: { type: 'integer' },
      nonEmpty: { type: 'integer' },
      nonEmptyCells: { type: 'array', items: { type: 'string' } },
      notFound: { type: 'integer' },
      noColumn: { type: 'integer' },
      originRows: { type: 'integer' },
      reconcileOk: { type: 'boolean', description: 'false, если reconcile не запускался (dry-run)' },
      reconcileMismatches: { type: 'integer' },
    },
    required: ['ok'],
  }

  phase('Prepare')
  const sprep = await agent([
    'Подготовка дозаполнения полей ' + FIELD_LIST + ' уже слитой пачки ' + BATCH + ' сводной таблицы программ.',
    NET,
    '1. Проверь, что есть `' + DIR + '/merge.json` (пачка слита). Если нет — верни ok=false, error «пачка не слита».',
    '2. `' + CLI + ' header --batch ' + BATCH + '` — обновит fields.json и словарь эксперта dictionary-values.json. Верни fields.',
    '3. extract-input НЕ запускай: входы chunk-NN.input.json уже есть и должны остаться как при слиянии. Для каждого `' + DIR + '/chunk-NN.input.json` через `node -e` посчитай programs (длина programs) и сколько из них с existingProgramId. Верни chunks: [{chunk, programs}] и existing как строки «chunk NN: K программ дизайна».',
    'Ничего не правь. При ошибке верни ok=false и error.',
  ].join('\n'), { ...CHEAP, label: 'prepare fieldsOnly ' + BATCH, schema: PREPARE_SCHEMA })
  if (!sprep || !sprep.ok || !sprep.chunks || sprep.chunks.length === 0) {
    return { batch: BATCH, fieldsOnly: FIELDS_ONLY, ok: false, stage: 'Prepare', error: (sprep && sprep.error) || 'нет чанков' }
  }
  const SCHUNKS = sprep.chunks.slice().sort((a, b) => a.chunk - b.chunk)
  const suppPath = (n, kind) => DIR + '/chunk-' + pad(n) + '.supplement.' + kind + '.json'
  const SUPP_RULES = [
    'Правила дозаполнения (design.md D6, D9 в ' + CHANGE + '/design.md):',
    '- Заполняешь ТОЛЬКО поля ' + FIELD_LIST + '. Других полей в ответе быть не должно.',
    '- Программы с existingProgramId (строки дизайна) НЕ включай в ответ вовсе: их не трогаем. Остальные программы входа — все, у каждой values с этими полями (или dropReason, если строка не программа).',
    '- method — одно из: `скопировано` | `разобрано` | `протянуто` (source = facultyHeader.ref) | `по ссылке` (ячейка связанной строки МБ) | `выведено` (note обязательна). source — адрес ячейки ровно как ref входа.',
    CONTEXT_RULE,
  ].join('\n')
  log('Дозаполнение ' + FIELD_LIST + ': чанков ' + SCHUNKS.length + ', программ ' + SCHUNKS.reduce((n, c) => n + c.programs, 0) + ' (программы дизайна пропускаются)')

  phase('Extract')
  const sext = await parallel(SCHUNKS.map((c) => () => agent([
    'Ты дозаполняешь поля ' + FIELD_LIST + ' программ уже слитой пачки ' + BATCH + ' (чанк ' + c.chunk + ' из ' + SCHUNKS.length + ', программ: ' + c.programs + ').',
    'Вход: `' + chunkPath(c.chunk, 'input') + '` (book, sheet; у программ: block, faculty, facultyHeader, blockHeader, cells, related). Словарь полей: `' + DIR + '/fields.json` (прочитай записи этих полей). Словарь эксперта: `' + DICTIONARY_FILE + '`.',
    SUPP_RULES,
    'Формат ответа (JSON-файл, UTF-8): { "chunk": ' + c.chunk + ', "programs": [ { "manifestId": "ЦП!СПО!R7", "values": [ { "fieldId": "org.name", "value": "Синергия", "source": "ЦП!СПО!B6", "method": "выведено", "note": "по листу-источнику ЦП!СПО (блок «СПО», факультет «…»)" } ] } ] }',
    'Запиши ответ в `' + suppPath(c.chunk, 'output') + '` (перезапиши, если есть). Файлы chunk-NN.output.json / validated.json НЕ трогай. Проверь, что файл — валидный JSON (`node -e "JSON.parse(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" <файл>`). В Google ничего не пиши, CLI не запускай.',
    'Верни сводку: chunk, programs (сколько программ в ответе), values, dropped, proposedFields=0, notes (где значения не нашлось в словаре и почему).',
  ].join('\n\n'), { model: 'sonnet', label: 'supplement chunk ' + pad(c.chunk), phase: 'Extract', schema: EXTRACT_SCHEMA })))
  const sextOk = sext.filter(Boolean)
  if (sextOk.length < SCHUNKS.length) log('Дозаполнение не вернуло результат для ' + (SCHUNKS.length - sextOk.length) + ' чанков: они попадут в missingOutputs валидатора')

  const svalidatePrompt = (round) => [
    'Валидация дозаполнения пачки ' + BATCH + ' (раунд ' + round + '). Сеть не нужна.',
    'Выполни: `' + CLI + ' validate --supplement --fields ' + FIELDS_ONLY.join(',') + ' --batch ' + BATCH + '`. Код возврата 1 означает, что у части чанков нет supplement.output — перенеси missingOutputs.',
    'Затем для каждого ' + DIR + '/chunk-NN.supplement.validated.json возьми chunk, summary.passed и summary.rejected (через `node -e`).',
    'Верни ok (команда отработала), passed, rejected, missingOutputs, missingPrograms и chunks: [{chunk, passed, rejected}]. Ничего не правь.',
  ].join('\n')
  phase('Validate')
  let sval = await agent(svalidatePrompt(1), { ...CHEAP, label: 'validate --supplement', phase: 'Validate', schema: VALIDATE_SCHEMA })
  if (!sval || !sval.ok) return { batch: BATCH, fieldsOnly: FIELDS_ONLY, ok: false, stage: 'Validate', error: sval && sval.error }
  const sFirstRejected = sval.rejected
  log('Валидация дозаполнения: прошло ' + sval.passed + ', отказов ' + sval.rejected)

  phase('Fix')
  const sToFix = sval.chunks.filter((c) => c.rejected > 0)
  let sfixes = []
  if (sToFix.length > 0) {
    sfixes = (await parallel(sToFix.map((c) => () => agent([
      'Исправь отказы валидатора в дозаполнении (пачка ' + BATCH + ', чанк ' + c.chunk + ', отказов: ' + c.rejected + '). Это единственный раунд исправления (D6).',
      'Отказы с причинами: массив rejected в `' + suppPath(c.chunk, 'validated') + '`. Вход: `' + chunkPath(c.chunk, 'input') + '`; словарь эксперта: `' + DICTIONARY_FILE + '`; правишь `' + suppPath(c.chunk, 'output') + '`.',
      SUPP_RULES,
      'Коды: not-in-dictionary — замени на значение из справочника по контексту строки (уровень — СПО | БАК | СПЦ | МАГ | АСП | ОРД) или удали значение, если подходящего нет; dash-placeholder — удали значение; existing-program — удали программу дизайна из ответа; not-supplement-field — удали значение; derived-without-note — добавь note; source-not-in-input / not-header-source — поправь source/method. Пропущенные программы (missingPrograms) добавь. Значения без отказов не трогай.',
      'Перезапиши `' + suppPath(c.chunk, 'output') + '` валидным JSON. CLI не запускай, в Google не пиши.',
      'Верни chunk, fixed, removed, notes.',
    ].join('\n\n'), { model: 'sonnet', label: 'fix supplement ' + pad(c.chunk), phase: 'Fix', schema: FIX_SCHEMA })))).filter(Boolean)
    sval = await agent(svalidatePrompt(2), { ...CHEAP, label: 'validate --supplement (повтор)', phase: 'Fix', schema: VALIDATE_SCHEMA })
    if (!sval || !sval.ok) return { batch: BATCH, fieldsOnly: FIELDS_ONLY, ok: false, stage: 'Fix', error: sval && sval.error }
    log('После исправления: прошло ' + sval.passed + ', отказов ' + sval.rejected + ' (в таблицу не попадут)')
  } else {
    log('Отказов нет: исправление не нужно')
  }

  phase('Supplement')
  const smerge = await agent([
    'Запись дозаполнения пачки ' + BATCH + ' в сводную таблицу: только ПУСТЫЕ ячейки полей ' + FIELD_LIST + ' в строках новых программ пачки (ищутся по ID программы), плюс строки «Происхождения»; программы дизайна и занятые ячейки не трогаются.',
    NET,
    WRITE
      ? 'Выполни ровно одну команду: `' + CLI + ' merge --supplement --batch ' + BATCH + '` — она сама запускает reconcile (код 2 = есть расхождения сверки: это не ошибка запуска, перенеси reconcile.ok и reconcile.mismatches). Если команда сообщает об изменении листа (ревизия) — НЕ повторяй и не обходи: верни ok=false и error.'
      : 'Выполни ровно одну команду: `' + CLI + ' merge --supplement --batch ' + BATCH + ' --dry-run` — только план, в Google ничего не пишется (reconcileOk=false).',
    'Из JSON-вывода: dryRun, candidates = deferred, written, alreadyWritten, existingProgram, nonEmpty, nonEmptyCells (если есть), notFound, noColumn, originRows, reconcileOk = reconcile.ok, reconcileMismatches = reconcile.mismatches.',
    'Ничего не правь руками ни в файлах, ни в Google. ok=false — только если команда упала.',
  ].join('\n\n'), { ...CHEAP, label: WRITE ? 'merge --supplement' : 'merge --supplement --dry-run', schema: SUPP_SCHEMA })

  phase('Report')
  const sreport = {
    batch: BATCH,
    fieldsOnly: FIELDS_ONLY,
    write: WRITE,
    ok: !!(smerge && smerge.ok) && (!WRITE || !!smerge.reconcileOk),
    values: { extracted: sextOk.reduce((n, e) => n + (e.values || 0), 0), passed: sval.passed, rejectedFirstRound: sFirstRejected, rejectedFinal: sval.rejected, missingOutputs: sval.missingOutputs || [], missingPrograms: sval.missingPrograms || [] },
    notes: sextOk.filter((e) => e.notes).map((e) => 'чанк ' + pad(e.chunk) + ': ' + e.notes),
    fixes: sfixes.map((f) => ({ chunk: f.chunk, fixed: f.fixed, removed: f.removed })),
    merge: smerge,
    files: DIR + '/chunk-NN.supplement.*.json, ' + DIR + (WRITE ? '/merge-supplement.json' : '/merge-supplement-plan.json'),
  }
  log('Дозаполнение ' + BATCH + ': прошло ' + sval.passed + ', отказов ' + sval.rejected + ', записано ' + (smerge && smerge.written) + ', уже было ' + (smerge && smerge.alreadyWritten) + ', занято ' + (smerge && smerge.nonEmpty) + (WRITE ? ', сверка ' + (smerge && smerge.reconcileOk ? 'ок' : 'не ок') : ' (dry-run)'))
  return sreport
}

// ---------- 1. Prepare ----------
phase('Prepare')
const prep = await agent([
  'Подготовка пачки ' + BATCH + ' сводной таблицы (целевой лист «' + T.sheet + '»): книга ' + BOOK + ', лист-источник «' + SHEET + '»' + (MB_SHEET ? ', МБ ' + MB_SHEET : '') + '.',
  NET,
  'Выполни по порядку (из каждой команды бери JSON-итог):',
  '1. `' + CLI + ' header --batch ' + BATCH + TARGET_FLAG + '` -> fields (заодно пишет словарь эксперта dictionary-values.json' + (EXTRAS ? '; пачка привязывается к листу «' + T.sheet + '», ID ' + T.idPrefix + '-NNNN; ошибка «уже привязана к целевому листу» — верни ok=false' : '') + ').',
  '2. `' + CLI + ' manifest --book ' + BOOK + ' --sheet ' + SHEET + '` -> программ в манифесте.',
  '3. `' + CLI + ' link --book ' + BOOK + ' --sheet ' + SHEET + '` -> кратко способы связи с МБ (summary.byRelation) в linkSummary.',
  '4. `' + CLI + ' extract-input --book ' + BOOK + ' --sheet ' + SHEET + ' --batch ' + BATCH + ' --chunk ' + CHUNK + '` -> programs, existing (как строки «manifestId -> ПРГ»).',
  'Затем для каждого файла ' + DIR + '/chunk-NN.input.json выясни число программ (длина массива programs), например: `node -e` с JSON.parse по каждому файлу. Верни chunks: [{chunk, programs}].',
  'В linkSummary добавь: summary.crossed из итога link (перекрещённые ссылки, если есть) и листы related[].sheet во входах с числом строк по каждому' + (MB_SHEETS.length ? '; если среди них есть лист не из списка ' + JSON.stringify(MB_SHEETS) + ' — напиши это первой фразой linkSummary («лист вне списка: ...»), но ok не снимай.' : '.'),
  'Ничего не правь. При ошибке любой команды верни ok=false и error с текстом ошибки.',
].join('\n'), { ...CHEAP, label: 'prepare ' + BATCH, schema: PREPARE_SCHEMA })
if (!prep || !prep.ok || !prep.chunks || prep.chunks.length === 0) {
  return { batch: BATCH, ok: false, stage: 'Prepare', error: (prep && prep.error) || 'нет чанков' }
}
const CHUNKS = prep.chunks.slice().sort((a, b) => a.chunk - b.chunk)
log('Манифест: ' + prep.programs + ' программ, чанков: ' + CHUNKS.length + '; уже в таблице: ' + (prep.existing || []).length)

// ---------- 2. Extract ----------
phase('Extract')
const extracted = await parallel(CHUNKS.map((c) => () => agent([
  (EXTRAS
    ? 'Ты извлекаешь значения из сырых ячеек листа-источника в поля листа «' + T.sheet + '» сводной таблицы; запись — ' + T.record + ' (пачка ' + BATCH + ', чанк ' + c.chunk + ' из ' + CHUNKS.length + ', записей: ' + c.programs + ').'
    : 'Ты извлекаешь значения программ из сырых ячеек прайса ЦП и МБ в поля сводной таблицы (пачка ' + BATCH + ', чанк ' + c.chunk + ' из ' + CHUNKS.length + ', программ: ' + c.programs + ').'),
  'Вход: `' + chunkPath(c.chunk, 'input') + '` (book и sheet — книга и лист-источник; программы с ячейками строки прайса: ref, column, header (многоуровневый заголовок колонки), value, hyperlinks; related — строки МБ/квалификации по итогу связи; block — блок листа; facultyHeader — заголовок факультета выше; notes — пометки листа над строкой; blockHeader — шапка блока).',
  'Словарь полей: `' + DIR + '/fields.json` (id, column, group, subgroup, title, meaning, type, values, source). Прочитай его целиком перед работой.' + (EXTRAS ? ' Во входе есть target (целевой лист) и sourceHint (подсказка по листу-источнику) — прочитай sourceHint первым.' : ' Словарь эксперта для «Вуза» и «Уровня»: `' + DICTIONARY_FILE + '`.'),
  EXTRACT_RULES,
  OUTPUT_FORMAT,
  'Запиши ответ в `' + chunkPath(c.chunk, 'output') + '` (перезапиши, если есть). Предложения новых полей — в `' + chunkPath(c.chunk, 'new-fields.proposed') + '` (пустой массив [], если предложений нет).',
  'Проверь, что файл — валидный JSON (`node -e "JSON.parse(require(\'fs\').readFileSync(process.argv[1],\'utf8\'))" <файл>`). В Google ничего не пиши, CLI не запускай.',
  'Верни сводку: chunk, programs, values (всего значений), dropped, proposedFields, notes (что было неоднозначно).',
].join('\n\n'), { model: 'sonnet', label: 'extract chunk ' + pad(c.chunk), phase: 'Extract', schema: EXTRACT_SCHEMA })))
const extractedOk = extracted.filter(Boolean)
if (extractedOk.length < CHUNKS.length) log('Извлечение не вернуло результат для ' + (CHUNKS.length - extractedOk.length) + ' чанков: они попадут в missingOutputs валидатора')

// ---------- 3. Validate ----------
const validatePrompt = (round) => [
  'Валидация пачки ' + BATCH + ' (раунд ' + round + '). Сеть не нужна.',
  'Выполни: `' + CLI + ' validate --batch ' + BATCH + '`. Код возврата 1 означает, что у части чанков нет output — это не ошибка запуска, просто перенеси missingOutputs.',
  'Затем для каждого ' + DIR + '/chunk-NN.validated.json возьми chunk, summary.passed и summary.rejected (например через `node -e`).',
  'Верни ok (команда отработала), passed, rejected, missingOutputs, missingPrograms и chunks: [{chunk, passed, rejected}]. Ничего не правь.',
].join('\n')
phase('Validate')
let validation = await agent(validatePrompt(1), { ...CHEAP, label: 'validate', phase: 'Validate', schema: VALIDATE_SCHEMA })
if (!validation || !validation.ok) return { batch: BATCH, ok: false, stage: 'Validate', error: validation && validation.error }
const firstRejected = validation.rejected
log('Валидация: прошло ' + validation.passed + ', отказов ' + validation.rejected)

// ---------- 4. Fix (один раунд) ----------
phase('Fix')
const toFix = validation.chunks.filter((c) => c.rejected > 0)
let fixes = []
if (toFix.length > 0) {
  fixes = (await parallel(toFix.map((c) => () => agent([
    'Исправь отказы валидатора в ответе агента извлечения (пачка ' + BATCH + ', чанк ' + c.chunk + ', отказов: ' + c.rejected + '). Это единственный раунд исправления (D6).',
    'Отказы с причинами: массив rejected в `' + chunkPath(c.chunk, 'validated') + '` (manifestId, fieldId, value, source, method, code, reason).',
    'Вход: `' + chunkPath(c.chunk, 'input') + '`; словарь: `' + DIR + '/fields.json`; словарь эксперта: `' + DICTIONARY_FILE + '`; ответ, который правишь: `' + chunkPath(c.chunk, 'output') + '`.',
    EXTRACT_RULES,
    'Для каждого отказа найди нужное значение в сырых ячейках входа и исправь value/source/method/note/hyperlink. Срок (`*.duration*`), которого нет в тексте ячейки, может стоять в заголовке её колонки (header во входе): тогда оставь значение, source — ячейка цены этой колонки, method `разобрано`, note «в заголовке колонки «…»» — не удаляй. Если подтверждающей ячейки нет ни в тексте, ни в заголовке колонки — удали значение (не выдумывай). Значения, не попавшие в отказы, не трогай. Пропущенные программы (missingPrograms) добавь со значениями или dropReason.',
    'Коды: number-not-in-cell — цифр нет в ячейке; text-not-in-cell — текста нет в ячейке; source-not-in-input — ячейки нет во входе; not-header-source — `протянуто` не из facultyHeader; derived-without-note — у `выведено` нет note; unknown-field — нет поля (предложи его в `' + chunkPath(c.chunk, 'new-fields.proposed') + '`, если оно правда нужно); hyperlink-not-in-cell — ссылка не из hyperlinks ячейки; not-in-dictionary — «Вуз»/«Уровень» не из справочника: возьми значение справочника по контексту строки (уровень — СПО | БАК | СПЦ | МАГ | АСП | ОРД) или удали; duration-not-canonical — переведи срок в канон «N г» | «N г M мес» | «M мес» (method `разобрано`, note — исходный текст ячейки) или удали неоднозначный; dash-placeholder — удали значение (прочерк = пусто); secret-* — удалить.',
    'Перезапиши `' + chunkPath(c.chunk, 'output') + '` валидным JSON. CLI не запускай, в Google не пиши.',
    'Верни chunk, fixed, removed, notes.',
  ].join('\n\n'), { model: 'sonnet', label: 'fix chunk ' + pad(c.chunk), phase: 'Fix', schema: FIX_SCHEMA })))).filter(Boolean)
  validation = await agent(validatePrompt(2), { ...CHEAP, label: 'validate (повтор)', phase: 'Fix', schema: VALIDATE_SCHEMA })
  if (!validation || !validation.ok) return { batch: BATCH, ok: false, stage: 'Fix', error: validation && validation.error }
  log('После исправления: прошло ' + validation.passed + ', отказов ' + validation.rejected + ' (они в очереди эксперта, в таблицу не попадут)')
} else {
  log('Отказов нет: исправление не нужно')
}

// ---------- 5. Verify sample ----------
phase('Verify sample')
const totalPrograms = CHUNKS.reduce((n, c) => n + c.programs, 0)
const wantTotal = Math.min(totalPrograms, Math.max(5, Math.ceil(totalPrograms * SAMPLE_RATE)))
let left = wantTotal
const quota = CHUNKS.map((c, i) => {
  const share = i === CHUNKS.length - 1 ? left : Math.min(left, c.programs, Math.max(1, Math.round(wantTotal * c.programs / totalPrograms)))
  left -= share
  return { chunk: c.chunk, programs: c.programs, sample: Math.max(0, Math.min(c.programs, share)) }
})
log('Выборка: ' + wantTotal + ' программ из ' + totalPrograms + ' (' + quota.map((q) => pad(q.chunk) + ':' + q.sample).join(', ') + ') + все рискованные значения')
const reviews = (await parallel(quota.map((q) => () => agent([
  'Ты эксперт-проверяющий извлечения (D10). Пачка ' + BATCH + ', чанк ' + q.chunk + '.',
  'Файлы: вход `' + chunkPath(q.chunk, 'input') + '`, прошедшие значения `' + chunkPath(q.chunk, 'validated') + '` (programs[].values), словарь `' + DIR + '/fields.json`.',
  'Что проверить:',
  '1. Выборку из ' + q.sample + ' программ чанка (выбери разнообразно: разные факультеты и формы обучения, хотя бы одну строку на каждую форму, встречающуюся в чанке; программы с existingProgramId можно брать). Для каждой — все значения.',
  '2. Плюс во всех программах чанка: все значения с method `выведено`; все значения программ, у которых related[relation=methodical_base].via — `по названию (ссылка неверна)`, `по названиям` или `переопределение`, или note связи «название не сверено» (правило trustLink), а также с related[].crossedWith (перекрещённые ссылки — каждую такую программу отметь хотя бы `сомнением` с пояснением, какую строку МБ взяли) (проверь, что строка МБ действительно про эту программу: название, квалификация, факультет).',
  (EXTRAS
    ? 'Для каждого значения сверь по сырым ячейкам входа: значение есть в ячейке source; смысл колонки (header ячейки) соответствует полю (meaning/title в fields.json): тариф, категория скидки, форма, срок против часов, базовая цена против скидочной; держатель и раздел соответствуют sourceHint и заголовку раздела; тексты перенесены целиком; контактов сотрудников и доступов нет.'
    : 'Для каждого значения сверь по сырым ячейкам входа: значение есть в ячейке source; смысл колонки (header ячейки) соответствует полю (meaning/title в fields.json): форма, база, первый год / следующие годы, гарантия трудоустройства; тексты МБ перенесены целиком и из правильной строки МБ.'),
  'Запиши находки в `' + chunkPath(q.chunk, 'review') + '`: { "findings": [ { "manifestId": "...", "fieldId": "...", "verdict": "ошибка" | "сомнение" | "ок", "comment": "..." } ] }. `ошибка` — только подтверждённая по ячейкам (такое значение исключается из слияния); `сомнение` — уходит эксперту; `ок` можно не перечислять. Если ошибок нет — findings: [].',
  'Не правь output/validated, CLI не запускай, в Google не пиши.',
  'Верни chunk, sampledPrograms (manifestId), checkedValues, errors, doubts, notes.',
].join('\n\n'), { model: 'opus', label: 'verify chunk ' + pad(q.chunk), phase: 'Verify sample', schema: REVIEW_SCHEMA })))).filter(Boolean)
const reviewErrors = reviews.reduce((n, r) => n + r.errors, 0)
const reviewDoubts = reviews.reduce((n, r) => n + r.doubts, 0)
log('Проверка: ошибок ' + reviewErrors + ' (исключаются из слияния), сомнений ' + reviewDoubts)

// ---------- 6. Fields ----------
phase('Fields')
const fields = await agent([
  'Слияние предложений новых полей словаря (D2) для пачки ' + BATCH + ' (целевой лист «' + T.sheet + '»; строки словаря этого листа — с колонкой «Целевой лист»).',
  'Предложения: все файлы `' + DIR + '/chunk-NN.new-fields.proposed.json`. Текущий словарь: `' + DIR + '/fields.json` (колонки сводной таблицы).',
  'Слей предложения без дублей: одно поле на один смысл и источник; если смысл уже покрыт полем fields.json — отклони с причиной «есть поле <id>». Отклони поля с секретами и контактами сотрудников и поля, не относящиеся к записи листа «' + T.sheet + '» (' + T.record + '). Проверь, что id — латиница через точки по образцу fields.json, group — существующая группа шапки (или новая группа, если поле не подходит ни к одной), title — короткий заголовок для строки 3.',
  'Запиши утверждённые в `' + DIR + '/new-fields.approved.json` — массив объектов ровно с полями: id, group, subgroup (пустая строка, если нет), title, meaning, type, source, example. Если утверждать нечего — запиши [].',
  'Если какое-то утверждённое поле получило другой id, чем в предложениях, поправь fieldId этих значений в `' + DIR + '/chunk-NN.output.json` и затем выполни `' + CLI + ' validate --batch ' + BATCH + '` (сеть не нужна).',
  WRITE
    ? NET + '\nЕсли утверждено хотя бы одно поле, выполни `' + CLI + ' add-fields --batch ' + BATCH + '` (вставка колонок в конец групп, шапка, строки словаря). Если команда упала — верни error, addFieldsRun=false, ничего не исправляй в Google руками. Затем перевыполни `' + CLI + ' header --batch ' + BATCH + '`, чтобы fields.json содержал новые колонки.'
    : 'Режим без записи: add-fields НЕ запускай (addFieldsRun=false).',
  'Верни proposed, approved [{id, group, column (если add-fields отработал)}], rejected [{id, reason}], addFieldsRun.',
].join('\n\n'), { model: 'opus', label: 'fields', schema: FIELDS_SCHEMA })

// ---------- 7. Merge ----------
phase('Merge')
const merge = await agent([
  'Слияние пачки ' + BATCH + ' в лист «' + T.sheet + '» сводной таблицы (D7, D8; новые ID — ' + T.idPrefix + '-NNNN, лист берётся из target.json пачки).',
  NET,
  WRITE
    ? '1. `' + CLI + ' merge --batch ' + BATCH + '` — запись строк и «Происхождения». Если команда сообщает, что пачка уже слита или лист изменился (ревизия), НЕ повторяй и не обходи: верни ok=false и error.\n2. `' + CLI + ' reconcile --batch ' + BATCH + '` (код 2 = есть расхождения; перенеси ok и число mismatches).\n3. `' + CLI + ' coverage --batch ' + BATCH + '` (код 2 = расхождение покрытия не 0).'
    : '1. `' + CLI + ' merge --batch ' + BATCH + ' --dry-run` — только план, в Google ничего не пишется.\n2. reconcile НЕ запускай (reconcileOk=false).\n3. `' + CLI + ' coverage --batch ' + BATCH + '`.',
  'Из JSON-вывода merge: dryRun, newPrograms = длина newPrograms, existingPrograms = длина existingPrograms, originRows = plan.originRows, divergent, excludedByReview, skippedUnknownField. Из coverage: transferred, dropped, unparsed, discrepancy.',
  'Ничего не правь руками ни в файлах, ни в Google. ok=false — только если merge упал.',
].join('\n\n'), { ...CHEAP, label: WRITE ? 'merge' : 'merge --dry-run', schema: MERGE_SCHEMA })

// ---------- 8. Report ----------
phase('Report')
const extractedValues = extractedOk.reduce((n, e) => n + (e.values || 0), 0)
const report = {
  batch: BATCH,
  target: TARGET,
  sheet: T.sheet,
  idPrefix: T.idPrefix,
  write: WRITE,
  ok: !!(merge && merge.ok),
  programs: { manifest: prep.programs, existing: (prep.existing || []).length, chunks: CHUNKS.length },
  values: { extracted: extractedValues, passed: validation.passed, rejectedFirstRound: firstRejected, rejectedFinal: validation.rejected, missingOutputs: validation.missingOutputs || [], missingPrograms: validation.missingPrograms || [] },
  fixes: fixes.map((f) => ({ chunk: f.chunk, fixed: f.fixed, removed: f.removed })),
  review: { sampled: reviews.reduce((n, r) => n + r.sampledPrograms.length, 0), checkedValues: reviews.reduce((n, r) => n + r.checkedValues, 0), errors: reviewErrors, doubts: reviewDoubts, files: DIR + '/chunk-NN.review.json' },
  newFields: fields ? { proposed: fields.proposed, approved: fields.approved, rejected: fields.rejected, addFieldsRun: fields.addFieldsRun, error: fields.error } : null,
  merge,
  coverage: merge && merge.coverage,
  reconcile: merge ? { ok: merge.reconcileOk, mismatches: merge.reconcileMismatches } : null,
  linkSummary: prep.linkSummary,
  files: DIR,
}
log('Итог ' + BATCH + ': программ ' + prep.programs + ', значений прошло ' + validation.passed + ', отказов ' + validation.rejected + ', новых полей ' + (fields ? fields.approved.length : '?') + ', ошибок проверки ' + reviewErrors + ', расхождение покрытия ' + (merge && merge.coverage ? merge.coverage.discrepancy : '?') + (WRITE ? ', сверка ' + (merge && merge.reconcileOk ? 'ок' : 'не ок') : ' (без записи)'))
return report
