import { defineCatalog } from 'generative-frame/spec'

/** Maximum number of rows the Table widget renders. */
export const TABLE_MAX_ROWS = 200

export const catalog = defineCatalog({
  components: {
    Table: {
      description:
        'Table of data. Use it to compare items or to list 3 or more rows with the same fields. ' +
        'Do not use it for a single value or a short list that reads fine as a sentence.',
      props: {
        type: 'object',
        required: ['columns', 'rows'],
        properties: {
          title: { type: 'string', description: 'Short caption above the table' },
          columns: {
            type: 'array',
            minItems: 1,
            description: 'Columns in display order',
            items: {
              type: 'object',
              required: ['key', 'label'],
              properties: {
                key: { type: 'string', description: 'Key of the value in each row' },
                label: { type: 'string', description: 'Column header' },
                align: { type: 'string', enum: ['left', 'right'] },
                format: { type: 'string', enum: ['text', 'number', 'currency', 'percent'] },
              },
            },
          },
          rows: {
            type: 'array',
            description: `Rows as objects keyed by column key; at most ${String(TABLE_MAX_ROWS)} are shown`,
            items: {
              type: 'object',
              additionalProperties: { type: ['string', 'number', 'null'] },
            },
          },
        },
      },
    },
  },
})

/** Rules appended to the spec prompt of the agent; keep them stable. */
export const SPEC_RULES: readonly string[] = [
  'The root element is always a Table; the only type you may use is Table. Never use Stack, Heading, Text, Button or any other type, and ignore any rule above that asks for a heading or sections.',
  'Write the conclusion as plain text first, then add the table block.',
  'No more than two tables per answer.',
  'Take numbers only from the data you have; never invent values.',
  'Do not repeat the table rows in the text line by line.',
]

/** Table-only example in the output protocol of the prompt (the default example uses types outside the catalog). */
export const SPEC_EXAMPLE = [
  '## Example',
  '',
  'Top managers by revenue:',
  '',
  '```spec',
  '{"op":"add","path":"/root","value":"managers"}',
  '{"op":"add","path":"/elements/managers","value":{"type":"Table","props":{"title":"Revenue by manager","columns":[{"key":"name","label":"Manager"},{"key":"sum","label":"Revenue","format":"currency"}],"rows":[{"name":"Ivanov","sum":1200000},{"name":"Petrov","sum":950000}]},"children":[]}}',
  '```',
].join('\n')

/** Prompt section that teaches the model to answer with widgets (spec mode, inline). */
export function buildSpecWidgetsPrompt(): string {
  const base = catalog.prompt({ mode: 'inline', customRules: SPEC_RULES, omitExample: true })
  return `${base}\n\n${SPEC_EXAMPLE}`
}
