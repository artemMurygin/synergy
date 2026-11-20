export const meta = {
  name: 'fill-unified-batch',
  description: 'Пачка заполнения сводной таблицы программ (change programs-unified-table, D6–D10): подготовка CLI, извлечение агентами по чанкам, валидация, исправление, выборочная проверка, новые поля, слияние, сверка, покрытие',
  whenToUse: 'Пачки 1+ (лист прайса ЦП + его МБ) и пачка 0 (происхождение дизайна). args: { batch: "01-spo", book: "cp", sheet: "СПО", mbSheet: "МБ СПО", write?: false, sampleRate?: 0.1, chunk?: 15 } или { batch: "00-design", write?: false }. Без write:true в Google ничего не пишется (merge/provenance-design в --dry-run, add-fields не запускается).',
  phases: [
    { title: 'Prepare', detail: 'CLI: header, manifest, link, extract-input -> список чанков', model: 'haiku' },
    { title: 'Extract', detail: 'агент на чанк: chunk-NN.output.json и предложения новых полей', model: 'sonnet' },
    { title: 'Validate', detail: 'CLI validate (D6, D9)', model: 'haiku' },
    { title: 'Fix', detail: 'один раунд исправления отказов и повторный validate', model: 'sonnet' },
    { title: 'Verify sample', detail: 'выборка 10% (не меньше 5) + все рискованные значения -> chunk-NN.review.json', model: 'opus' },
    { title: 'Fields', detail: 'слияние предложений новых полей -> new-fields.approved.json; add-fields при write', model: 'opus' },
    { title: 'Merge', detail: 'CLI merge (или --dry-run), reconcile, coverage', model: 'haiku' },
    { title: 'Provenance', detail: 'пачка 0: CLI provenance-design (с записью при write)', model: 'haiku' },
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
const MB_SHEET = A.mbSheet || ''
const SAMPLE_RATE = typeof A.sampleRate === 'number' ? A.sampleRate : 0.1
const CHUNK = A.chunk || 15
if (!DESIGN && !SHEET) throw new Error('args.sheet обязателен для пачки с листом прайса (например "СПО")')

const ROOT = '/Users/artemmurygin/Desktop/СИНЕРГИЯ/Проекты'
const BACKEND = ROOT + '/backend'
const DIR = BACKEND + '/src/modules/price-policy-rag/data/unified/batches/' + BATCH
const CLI = 'cd "' + BACKEND + '" && npm run -s programs:unified --'
const CHANGE = ROOT + '/openspec/changes/programs-unified-table'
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

// ---------- 1. Prepare ----------
phase('Prepare')
const prep = await agent([
  'Подготовка пачки ' + BATCH + ' сводной таблицы программ: книга ' + BOOK + ', лист прайса «' + SHEET + '»' + (MB_SHEET ? ', МБ «' + MB_SHEET + '»' : '') + '.',
  NET,
  'Выполни по порядку (из каждой команды бери JSON-итог):',
  '1. `' + CLI + ' header --batch ' + BATCH + '` -> fields.',
  '2. `' + CLI + ' manifest --book ' + BOOK + ' --sheet ' + SHEET + '` -> программ в манифесте.',
  '3. `' + CLI + ' link --book ' + BOOK + ' --sheet ' + SHEET + '` -> кратко способы связи с МБ (summary.byRelation) в linkSummary.',
  '4. `' + CLI + ' extract-input --book ' + BOOK + ' --sheet ' + SHEET + ' --batch ' + BATCH + ' --chunk ' + CHUNK + '` -> programs, existing (как строки «manifestId -> ПРГ»).',
  'Затем для каждого файла ' + DIR + '/chunk-NN.input.json выясни число программ (длина массива programs), например: `node -e` с JSON.parse по каждому файлу. Верни chunks: [{chunk, programs}].',
  'Ничего не правь. При ошибке любой команды верни ok=false и error с текстом ошибки.',
].join('\n'), { ...CHEAP, label: 'prepare ' + BATCH, schema: PREPARE_SCHEMA })
if (!prep || !prep.ok || !prep.chunks || prep.chunks.length === 0) {
  return { batch: BATCH, ok: false, stage: 'Prepare', error: (prep && prep.error) || 'нет чанков' }
}
const CHUNKS = prep.chunks.slice().sort((a, b) => a.chunk - b.chunk)
log('Манифест: ' + prep.programs + ' программ, чанков: ' + CHUNKS.length + '; уже в таблице: ' + (prep.existing || []).length)

// ---------- правила извлечения ----------
const EXTRACT_RULES = [
  'Правила (design.md D1–D3, D6, D9 в ' + CHANGE + '/design.md):',
  '- Одна программа манифеста = одна запись в programs. Каждая программа входа должна быть в ответе: либо values, либо dropReason (почему строка не программа или не переносится).',
  '- Каждое значение берётся только из ячейки входа; source — её адрес ровно как в поле ref входа (`ЦП!СПО!H29`). Ячейки, которых нет во входе, использовать нельзя. Ячейки из redacted (секреты) не использовать.',
  '- method — одно из: `скопировано` (ячейка целиком), `разобрано` (часть ячейки: цена, срок, акция), `протянуто` (значение из заголовка факультета/блока: source = facultyHeader.ref), `по ссылке` (ячейка связанной строки МБ/квалификации из related), `выведено` (значения нет в ячейке, выведено по смыслу: note обязательна, такое значение всегда смотрит эксперт).',
  '- Ячейка вида «цена1/цена2 срок» (например «310 000/ 255 000 3 г 10 мес») разбирается: цена 1-го года, цена следующих лет, срок — в соответствующие поля формы и базы, method `разобрано`, source та же ячейка. Цифры пиши как в ячейке («290 000»), без нормализации; срок — как в ячейке («3 г 10 мес»).',
  '- Форму и базу (ПКО / ПКО онлайн / ПВО / ДО / ДО с преподавателем; 9 кл. / 11 кл. / СПО / ВО, гарантия трудоустройства) определяй по заголовку колонки (header ячейки). Не путай колонки: цена ПВО не может попасть в поле ПКО.',
  '- `Да` / `-` / пусто различать: `Да` в поле «Есть…» — только если в колонке формы/базы есть цена (method `выведено`, note «есть цена в <ячейка>»); `-` — только если в ячейке прайса стоит «-» или «нет»; если ячейка пуста — поле не заполнять.',
  '- Тексты МБ переносятся целиком, без сокращений и пересказа, в поля content.* (по смыслу колонки МБ из header), method `по ссылке`, source — ячейка МБ. content.mb_ref: `<лист МБ>!<строка>` и в скобках способ связи из related[].via, method `выведено`, note = via.',
  '- Гиперссылка: если у ячейки-источника есть hyperlinks и поле про материал/ссылку (тип «текст + ссылка»), положи одну из них в hyperlink (ровно строкой из входа).',
  '- Не заполняй program.id, program.seq_no, service.batch, service.review_status — их ставит слияние.',
  '- Секреты (логины, пароли, платёжные ссылки, доступы к LMS) не переносить никогда.',
  '- Поле, для которого нет колонки в fields.json, не выдумывай и не подставляй в чужое поле: добавь предложение в файл предложений (см. ниже) и можешь выдать значение с этим новым fieldId — оно пройдёт валидацию и будет записано, только если поле утвердят.',
  '- programs[].existingProgramId означает, что программа уже есть в таблице (дизайн): всё равно извлеки все значения — слияние их не перезапишет, а расхождения отметит.',
].join('\n')

const OUTPUT_FORMAT = [
  'Формат ответа (JSON-файл, UTF-8):',
  '{ "chunk": N, "programs": [ { "manifestId": "ЦП!СПО!R29", "values": [ { "fieldId": "offer.pko.grade9.price_first_year", "value": "310 000", "source": "ЦП!СПО!H29", "method": "разобрано", "note": "", "hyperlink": "" } ] }, { "manifestId": "ЦП!СПО!R40", "dropReason": "..." } ] }',
  'Поля note и hyperlink можно опускать, если пусты.',
  'Формат предложений новых полей — массив: [ { "id": "offer.pko.grade9.promo", "group": "Форма: ПКО", "subgroup": "База: 9 классов", "title": "Акция", "meaning": "...", "type": "текст", "source": "ЦП: СПО!J (текст «с 01.09»)", "example": "с 01.09" } ]. id — латиница через точки по образцу fields.json; group — существующая группа шапки, если поле к ней относится.',
].join('\n')

// ---------- 2. Extract ----------
phase('Extract')
const extracted = await parallel(CHUNKS.map((c) => () => agent([
  'Ты извлекаешь значения программ из сырых ячеек прайса ЦП и МБ в поля сводной таблицы (пачка ' + BATCH + ', чанк ' + c.chunk + ' из ' + CHUNKS.length + ', программ: ' + c.programs + ').',
  'Вход: `' + chunkPath(c.chunk, 'input') + '` (программы с ячейками строки прайса: ref, column, header, value, hyperlinks; related — строки МБ/квалификации по итогу связи; facultyHeader — заголовок факультета выше).',
  'Словарь полей: `' + DIR + '/fields.json` (id, column, group, subgroup, title, meaning, type, values, source). Прочитай его целиком перед работой.',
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
    'Вход: `' + chunkPath(c.chunk, 'input') + '`; словарь: `' + DIR + '/fields.json`; ответ, который правишь: `' + chunkPath(c.chunk, 'output') + '`.',
    EXTRACT_RULES,
    'Для каждого отказа найди нужное значение в сырых ячейках входа и исправь value/source/method/note/hyperlink. Если подтверждающей ячейки нет — удали значение (не выдумывай). Значения, не попавшие в отказы, не трогай. Пропущенные программы (missingPrograms) добавь со значениями или dropReason.',
    'Коды: number-not-in-cell — цифр нет в ячейке; text-not-in-cell — текста нет в ячейке; source-not-in-input — ячейки нет во входе; not-header-source — `протянуто` не из facultyHeader; derived-without-note — у `выведено` нет note; unknown-field — нет поля (предложи его в `' + chunkPath(c.chunk, 'new-fields.proposed') + '`, если оно правда нужно); hyperlink-not-in-cell — ссылка не из hyperlinks ячейки; secret-* — удалить.',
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
  '2. Плюс во всех программах чанка: все значения с method `выведено`; все значения программ, у которых related[relation=methodical_base].via — `по названию (ссылка неверна)`, `по названиям` или `переопределение` (проверь, что строка МБ действительно про эту программу: название, квалификация, факультет).',
  'Для каждого значения сверь по сырым ячейкам входа: значение есть в ячейке source; смысл колонки (header ячейки) соответствует полю (meaning/title в fields.json): форма, база, первый год / следующие годы, гарантия трудоустройства; тексты МБ перенесены целиком и из правильной строки МБ.',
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
  'Слияние предложений новых полей словаря (D2) для пачки ' + BATCH + '.',
  'Предложения: все файлы `' + DIR + '/chunk-NN.new-fields.proposed.json`. Текущий словарь: `' + DIR + '/fields.json` (колонки сводной таблицы).',
  'Слей предложения без дублей: одно поле на один смысл и источник; если смысл уже покрыт полем fields.json — отклони с причиной «есть поле <id>». Отклони поля с секретами и поля, не относящиеся к программе с дипломом. Проверь, что id — латиница через точки по образцу fields.json, group — существующая группа шапки (или новая группа, если поле не подходит ни к одной), title — короткий заголовок для строки 3.',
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
  'Слияние пачки ' + BATCH + ' в сводную таблицу (D7, D8).',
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
