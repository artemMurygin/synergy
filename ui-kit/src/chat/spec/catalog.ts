import { defineCatalog } from 'generative-frame/spec'

const CELL = { type: ['string', 'number', 'null'] } as const

const FIELD = {
  type: 'object',
  properties: {
    label: { type: 'string', description: 'Field caption' },
    value: { ...CELL, description: 'Field value' },
    format: { type: 'string', description: 'One of: text, number, rub, percent (default text)' },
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
                format: { type: 'string', description: 'One of: text, number, rub, percent (default text)' },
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
          subtitle: { type: 'string', description: 'Short line under the title, for example the program id' },
          fields: { type: 'array', description: 'Main fields', items: FIELD },
          sections: {
            type: 'array',
            description: 'Groups of fields with a heading',
            items: {
              type: 'object',
              required: ['title', 'fields'],
              properties: {
                title: { type: 'string', description: 'Section heading' },
                fields: { type: 'array', items: FIELD },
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
  'No more than two ProgramList blocks per answer.',
  'Take numbers only from the data you have; never invent values.',
  'Put the most important columns first.',
  'Every column needs a key and a label; the format of a column or field is one of text, number, rub, percent.',
  'Every program row needs a title (the program name, never repeated as a column) and may have an id; values are keyed by column key.',
  'visibleRows, if you set it, is a whole number from 1 to 20.',
  'A ProgramCard field needs a label and a value.',
  'When the user asks for the details of one program (for example the message "Расскажи подробнее о программе «…» (id)"), answer with one ProgramCard block: the title, a subtitle with the id, the main fields you have (organization, form, duration, start) and sections for the prices and the entrance requirements. Add a short sentence before it.',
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
  '{"op":"add","path":"/elements/programs","value":{"type":"ProgramList","props":{"title":"Matching programs","columns":[{"key":"price","label":"Price per year","format":"rub"},{"key":"form","label":"Form"}],"rows":[{"title":"Marketing","id":"P-101","values":{"price":240000,"form":"Full-time"}},{"title":"Law","id":"P-102","values":{"price":210000,"form":"Part-time"}}],"visibleRows":3},"children":[]}}',
  '```',
].join('\n')

/** Prompt section that teaches the model to answer with widgets (spec mode, inline). */
export function buildSpecWidgetsPrompt(): string {
  const base = catalog.prompt({ mode: 'inline', customRules: SPEC_RULES, omitExample: true })
  return `${base}\n\n${SPEC_EXAMPLE}`
}
