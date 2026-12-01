import { defineCatalog } from 'generative-frame/spec'

const CELL = { type: ['string', 'number', 'boolean', 'null'] } as const

const FIELD = {
  type: 'object',
  properties: {
    label: { type: 'string', description: 'Field caption' },
    value: { ...CELL, description: 'Field value' },
    format: { type: 'string', description: 'One of: text, number, rub, percent, flag (default text)' },
  },
} as const

export const catalog = defineCatalog({
  components: {
    ProgramList: {
      description:
        'List of education programs as a table (a carousel on narrow screens). Use it to compare or list 2 or more programs with the same fields. ' +
        'Each row has a button that asks for details of the program. Do not use it for a single program or a short list that reads fine as a sentence.',
      props: {
        type: 'object',
        required: ['columns', 'rows'],
        properties: {
          title: { type: 'string', description: 'Short caption above the list' },
          columns: {
            type: 'array',
            minItems: 1,
            description: 'Columns in display order; the most important first',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string', description: 'Key of the value in each row' },
                label: { type: 'string', description: 'Column header' },
                align: { type: 'string', description: 'left or right' },
                format: { type: 'string', description: 'One of: text, number, rub, percent, flag (default text)' },
              },
            },
          },
          rows: {
            type: 'array',
            description: 'Programs, one row each',
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description:
                    'Program name, required; shown as the first column (table) or the card heading, so do not repeat it in columns',
                },
                id: { type: 'string', description: 'Program identifier from the data' },
                group: {
                  type: 'string',
                  description: 'Group the row belongs to, for example the education level; rows are shown under group headings',
                },
                values: {
                  type: 'object',
                  description: 'Values keyed by column key',
                  additionalProperties: CELL,
                },
              },
            },
          },
          visibleRows: {
            type: 'number',
            description:
              'How many rows are visible before the rest is collapsed (table only, whole number 1 to 20, default 3)',
          },
        },
      },
    },
    ProgramCard: {
      description:
        'Card with the details of one program: title, subtitle, fields and optional sections. Use it when the answer is about a single program.',
      props: {
        type: 'object',
        required: ['title', 'fields'],
        properties: {
          title: { type: 'string', description: 'Program name' },
          id: { type: 'string', description: 'Program or course identifier from the data, for example ПРГ-0160 or КРС-0143' },
          subtitle: { type: 'string', description: 'Short line under the title, for example the program id' },
          fields: { type: 'array', description: 'Main fields', items: FIELD },
          sections: {
            type: 'array',
            description: 'Groups of fields with a heading',
            items: {
              type: 'object',
              required: ['title'],
              properties: {
                title: { type: 'string', description: 'Section heading' },
                fields: { type: 'array', items: FIELD },
                text: { type: 'string', description: 'Free text of the section, shown after the fields' },
              },
            },
          },
        },
      },
    },
  },
})

/** Rules appended to the spec prompt of the agent; keep them stable. */
export const SPEC_RULES: readonly string[] = [
  'The only types you may use are ProgramList and ProgramCard; the root element is one of them. Ignore any rule above that asks for another type, a heading or sections.',
  'Write the conclusion as plain text first, then add the block.',
  'When the answer lists two or more programs or courses, a ProgramList block is required: do not replace it with a text list or a text table.',
  'Every row has a group copied from the data: the education level of the program in Russian (for example «Бакалавриат»), or «Курсы» for a course; a program without a level has no group. Rows copied from the data group «Подходящие курсы» keep that group and go last in the block. Never translate group names.',
  'When the data has the group «Подходящие курсы», answer with a ProgramList block even for one program plus those courses; when the user asked only for programs, do not add courses.',
  'Build columns and fields only from filled values: never write empty values, dashes or "no data"; skip a column or field that has no value.',
  'For a feature that is either present or absent (for example state support) use the flag format with the value true; leave it out when absent.',
  'No more than two ProgramList blocks per answer.',
  'Take numbers only from the data you have; never invent values.',
  'Put the most important columns first.',
  'Every column needs a key and a label; the format of a column or field is one of text, number, rub, percent, flag.',
  'Every program row needs a title (the program name, never repeated as a column) and may have an id; values are keyed by column key.',
  'visibleRows, if you set it, is a whole number from 1 to 20.',
  'A ProgramCard field needs a label and a value; copy the id of the program or course into the id of the card. The host shows the documents and the price on top of the card, so do not repeat them.',
  'When the user asks for the details of one program or course (for example the message "Расскажи подробнее о программе «…» (id)" or "о курсе"), answer with one ProgramCard block, including for a course: the title, a subtitle with the id, every fact from the "Данных карточки" (fields) and a section for each group of facts; put long free text into the section text.',
  'Copy addresses (a curriculum, a presentation and similar) into the fields and the text of a ProgramCard in full and unchanged, as plain text with no markdown link markup: the host makes them clickable.',
  'Do not repeat the rows in the text line by line.',
]

/** ProgramList example in the output protocol of the prompt (the default example uses types outside the catalog). */
export const SPEC_EXAMPLE = [
  '## Example',
  '',
  'Two programs match your request:',
  '',
  '```spec',
  '{"op":"add","path":"/root","value":"programs"}',
  '{"op":"add","path":"/elements/programs","value":{"type":"ProgramList","props":{"title":"Matching programs","columns":[{"key":"price","label":"Price per year","format":"rub"},{"key":"form","label":"Form"}],"rows":[{"title":"Marketing","id":"P-101","group":"Бакалавриат","values":{"price":240000,"form":"Full-time"}},{"title":"Law","id":"P-102","group":"Магистратура","values":{"price":210000,"form":"Part-time"}}],"visibleRows":3},"children":[]}}',
  '```',
].join('\n')

/** Generic sections of the library prompt that our components do not need. */
const GENERIC_SECTIONS = ['## Actions', '## Expressions', '## Visibility and repetition'] as const

/** Cuts the generic sections (state, expressions, repeat) the catalog components do not use. Throws when a heading is gone. */
export function trimGenericPrompt(prompt: string): string {
  let result = prompt
  for (const heading of GENERIC_SECTIONS) {
    const start = result.indexOf(`${heading}\n`)
    if (start === -1) throw new Error(`Generic prompt section not found: ${heading}`)
    const next = result.indexOf('\n## ', start + heading.length)
    result = next === -1 ? result.slice(0, start) : result.slice(0, start) + result.slice(next + 1)
  }
  return stripUnusedProtocol(result)
}

/** Drops the protocol lines about state, visibility, repeat, events and watchers: the catalog components use none of them. */
function stripUnusedProtocol(prompt: string): string {
  return prompt
    .split('\n')
    .filter((line) => !line.includes('`/state') && !line.includes('depend on state'))
    .map((line) =>
      line.startsWith('A spec is flat:')
        ? 'A spec is flat: `{ "root": id, "elements": { id: element } }`. An element is `{ "type", "props", "children": [ids] }`. Children are ids, never nested elements.'
        : line,
    )
    .join('\n')
}

/** Prompt section that teaches the model to answer with widgets (spec mode, inline). */
export function buildSpecWidgetsPrompt(): string {
  const base = trimGenericPrompt(catalog.prompt({ mode: 'inline', customRules: SPEC_RULES, omitExample: true }))
  return `${base}\n\n${SPEC_EXAMPLE}`
}
