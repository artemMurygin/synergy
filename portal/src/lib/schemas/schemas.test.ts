import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  agentSchema,
  archiveSchema,
  downloadLinkSchema,
  storedFileSchema,
  catalogSchema,
  pageSchema,
  profileSchema,
  requestSchema,
  roleSchema,
  skillDetailSchema,
  skillSchema,
  skillsByAgentSchema
} from './index'

const request = {
  id: 'r1',
  title: 'Сверка актов',
  currentProcess: 'Сверяю акты вручную',
  desiredOutcome: null,
  dataSources: null,
  companyBenefit: null,
  priorUsage: null,
  attachments: [],
  frequency: { count: 5, period: 'week' },
  minutesPerRun: 20,
  peopleCount: 3,
  status: { code: 'new', label: 'Новая' },
  author: { id: 'u1', login: 'anna', fullName: 'Иванова Анна' },
  reviewer: null,
  takenAt: null,
  effortHours: null,
  rejectReason: null,
  skill: null,
  createdAt: '2026-01-01T00:00:00.000Z'
}

describe('requestSchema (form v2)', () => {
  const attachment = { fileId: 'f1', name: 'акты.xlsx', mediaType: 'application/vnd.ms-excel', kind: 'document', sizeBytes: 10, status: 'active' }

  it('parses v2 fields and attachments', () => {
    const parsed = requestSchema.parse({
      ...request,
      desiredOutcome: 'Результат',
      dataSources: '1С',
      companyBenefit: 'Выгода',
      priorUsage: { used: true, details: 'Макросы' },
      attachments: [attachment, { ...attachment, fileId: 'f2', kind: 'image', status: 'deleted' }]
    })
    expect(parsed.priorUsage).toEqual({ used: true, details: 'Макросы' })
    expect(parsed.attachments).toHaveLength(2)
  })

  it('rejects a response with description instead of currentProcess', () => {
    const { currentProcess: _c, ...rest } = request
    expect(requestSchema.safeParse({ ...rest, description: 'Сверяю' }).success).toBe(false)
  })

  it('rejects an attachment of kind recording', () => {
    expect(requestSchema.safeParse({ ...request, attachments: [{ ...attachment, kind: 'recording' }] }).success).toBe(false)
  })
})

describe('downloadLinkSchema and storedFileSchema', () => {
  it('parses a download link', () => {
    expect(downloadLinkSchema.parse({ url: 'http://x/y', expiresAt: '2026-01-01T00:00:00.000Z' }).url).toBe('http://x/y')
  })

  it('parses a stored file and tolerates extra fields', () => {
    const parsed = storedFileSchema.parse({ id: 'f1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 5, status: 'active', extra: 1 })
    expect(parsed.kind).toBe('image')
  })
})

describe('requestSchema', () => {
  it('parses a new request without reviewer', () => {
    const parsed = requestSchema.parse(request)
    expect(parsed.status.code).toBe('new')
    expect(parsed.reviewer).toBeNull()
  })

  it('parses an under_review request with reviewer, takenAt and effortHours', () => {
    const parsed = requestSchema.parse({
      ...request,
      status: { code: 'under_review', label: 'На рассмотрении' },
      reviewer: { id: 'd1', login: 'dev', fullName: 'Петров Пётр' },
      takenAt: '2026-01-02T00:00:00.000Z',
      effortHours: 16
    })
    expect(parsed.reviewer).toEqual({ id: 'd1', login: 'dev', fullName: 'Петров Пётр' })
    expect(parsed.takenAt).toBe('2026-01-02T00:00:00.000Z')
    expect(parsed.effortHours).toBe(16)
  })

  it('no longer accepts the pending status code', () => {
    expect(requestSchema.safeParse({ ...request, status: { code: 'pending', label: 'x' } }).success).toBe(false)
  })

  it('parses a rejected request with a reason', () => {
    const parsed = requestSchema.parse({
      ...request,
      status: { code: 'rejected', label: 'Отклонена' },
      rejectReason: 'Уже есть'
    })
    expect(parsed.rejectReason).toBe('Уже есть')
  })

  it('parses an accepted request with its skill', () => {
    const parsed = requestSchema.parse({
      ...request,
      status: { code: 'in_dev', label: 'В разработке' },
      skill: { id: 's1', name: 'Сверка', description: 'd' }
    })
    expect(parsed.skill?.name).toBe('Сверка')
  })

  it('rejects an unknown status code or period', () => {
    expect(requestSchema.safeParse({ ...request, status: { code: 'x', label: 'x' } }).success).toBe(false)
    expect(requestSchema.safeParse({ ...request, frequency: { count: 1, period: 'year' } }).success).toBe(false)
  })
})

describe('skillSchema', () => {
  const skill = {
    id: 's1',
    name: 'Сверка',
    description: '',
    status: 'planned',
    agent: { id: 'a1', name: 'Ассистент' },
    requestsCount: 2,
    createdAt: '2026-01-01T00:00:00.000Z',
    statusChangedAt: '2026-01-02T00:00:00.000Z',
    nextStatuses: ['in_dev'],
    archivedAt: null,
    products: [{ id: 'p1', slug: 'manager', name: 'Manager' }]
  }
  it('parses a skill', () => {
    const parsed = skillSchema.parse(skill)
    expect(parsed.requestsCount).toBe(2)
    expect(parsed.nextStatuses).toEqual(['in_dev'])
    expect(parsed.archivedAt).toBeNull()
  })
  it('accepts rework and an archive date', () => {
    const parsed = skillSchema.parse({ ...skill, status: 'rework', archivedAt: '2026-02-01T00:00:00.000Z' })
    expect(parsed.status).toBe('rework')
    expect(parsed.archivedAt).toBe('2026-02-01T00:00:00.000Z')
  })
  it('rejects an unknown next status', () => {
    expect(skillSchema.safeParse({ ...skill, nextStatuses: ['done'] }).success).toBe(false)
  })
  it('rejects an unknown status', () => {
    expect(skillSchema.safeParse({ ...skill, status: 'done' }).success).toBe(false)
  })
})

describe('agentSchema', () => {
  it('parses an agent with several products', () => {
    const agent = {
      id: 'a1',
      name: 'Ассистент',
      products: [
        { id: 'p1', slug: 'control-center', name: 'Control Center' },
        { id: 'p2', slug: 'telegram', name: 'Telegram-бот' }
      ]
    }
    expect(agentSchema.parse(agent).products.map((p) => p.name)).toEqual(['Control Center', 'Telegram-бот'])
  })
  it('rejects the old single product shape', () => {
    expect(agentSchema.safeParse({ id: 'a1', name: 'A', product: { id: 'p1', name: 'M' } }).success).toBe(false)
  })
})

describe('request status with rework', () => {
  it('accepts rework as a request status code', () => {
    const request = {
      id: 'r1',
      title: 't',
      currentProcess: '',
      desiredOutcome: null,
      dataSources: null,
      companyBenefit: null,
      priorUsage: null,
      attachments: [],
      frequency: { count: 1, period: 'day' },
      minutesPerRun: 1,
      peopleCount: 1,
      status: { code: 'rework', label: 'Доработка' },
      author: { id: 'u', login: 'l', fullName: 'F' },
      reviewer: { id: 'd', login: 'd', fullName: 'D' },
      takenAt: '2026-01-01T00:00:00.000Z',
      effortHours: 8,
      rejectReason: null,
      skill: null,
      createdAt: '2026-01-01T00:00:00.000Z'
    }
    expect(requestSchema.parse(request).status.code).toBe('rework')
  })
})

describe('catalogSchema', () => {
  const product = { id: 'p1', slug: 'control-center', name: 'Control Center', departments: [{ id: 'd1', name: 'КЦ 1' }] }
  const catalog = {
    products: [
      {
        ...product,
        agents: [
          {
            id: 'a1',
            slug: 'assistant',
            name: 'Ассистент',
            status: { code: 'working', label: 'Работает' },
            products: [product],
            skills: [
              {
                id: 's1',
                name: 'Сверка',
                description: 'd',
                status: 'testing',
                statusChangedAt: '2026-01-02T00:00:00.000Z',
                nextStatuses: ['launched', 'rework']
              }
            ]
          }
        ]
      },
      { id: 'p2', slug: 'web', name: 'Веб', departments: [], agents: [] }
    ]
  }
  it('parses a catalog response', () => {
    const parsed = catalogSchema.parse(catalog)
    expect(parsed.products[0].agents[0].status.code).toBe('working')
    expect(parsed.products[0].agents[0].skills[0].nextStatuses).toEqual(['launched', 'rework'])
    expect(parsed.products[1].agents).toEqual([])
    expect(parsed.products[0].departments).toEqual([{ id: 'd1', name: 'КЦ 1' }])
    expect(parsed.products[0].agents[0].products[0].departments).toHaveLength(1)
  })
  it('rejects an unknown skill status', () => {
    const bad = structuredClone(catalog)
    bad.products[0].agents[0].skills[0].status = 'done'
    expect(catalogSchema.safeParse(bad).success).toBe(false)
  })
  it('rejects an unknown agent status code', () => {
    const bad = structuredClone(catalog)
    bad.products[0].agents[0].status.code = 'archived'
    expect(catalogSchema.safeParse(bad).success).toBe(false)
  })
})

describe('archiveSchema', () => {
  const product = { id: 'p1', slug: 'web', name: 'Веб' }
  const archive = {
    agents: [{ id: 'a1', name: 'Ассистент', products: [product], skillsCount: 3, archivedAt: '2026-02-01T00:00:00.000Z' }],
    skills: [
      {
        id: 's1',
        name: 'Сверка',
        agent: { id: 'a2', name: 'Бот' },
        products: [product],
        status: 'rework',
        archivedAt: '2026-02-02T00:00:00.000Z'
      }
    ]
  }
  it('parses an archive response', () => {
    const parsed = archiveSchema.parse(archive)
    expect(parsed.agents[0].skillsCount).toBe(3)
    expect(parsed.skills[0].status).toBe('rework')
  })
  it('rejects an unknown skill status', () => {
    const bad = structuredClone(archive)
    bad.skills[0].status = 'done'
    expect(archiveSchema.safeParse(bad).success).toBe(false)
  })
})

describe('profileSchema', () => {
  const base = {
    id: 'u1',
    login: 'dev',
    mustChangePassword: false,
    roles: ['developer'],
    fullName: 'Иванов Иван Иванович',
    lastName: 'Иванов',
    firstName: 'Иван',
    middleName: 'Иванович',
    position: 'Аналитик',
    department: { id: 'd1', name: 'Бухгалтерия' }
  }

  it('parses a profile with roles, name parts, position and department', () => {
    const p = profileSchema.parse(base)
    expect(p.roles).toEqual(['developer'])
    expect(p.fullName).toBe('Иванов Иван Иванович')
    expect(p.lastName).toBe('Иванов')
    expect(p.position).toBe('Аналитик')
    expect(p.department).toEqual({ id: 'd1', name: 'Бухгалтерия' })
  })

  it('accepts the admin role', () => {
    expect(profileSchema.parse({ ...base, roles: ['admin', 'developer'] }).roles).toEqual(['admin', 'developer'])
    expect(roleSchema.parse('admin')).toBe('admin')
  })

  it('parses a profile without name parts, position and department', () => {
    const p = profileSchema.parse({
      ...base,
      fullName: 'dev',
      lastName: null,
      firstName: null,
      middleName: null,
      position: null,
      department: null
    })
    expect(p.fullName).toBe('dev')
    expect(p.department).toBeNull()
    expect(p.middleName).toBeNull()
  })

  it('rejects an unknown role, a missing roles field and a missing fullName', () => {
    expect(profileSchema.safeParse({ ...base, roles: ['root'] }).success).toBe(false)
    expect(profileSchema.safeParse({ ...base, roles: undefined }).success).toBe(false)
    expect(profileSchema.safeParse({ ...base, fullName: undefined }).success).toBe(false)
  })
})

describe('pageSchema', () => {
  const schema = pageSchema(z.object({ id: z.string() }))
  it('parses a page', () => {
    expect(schema.parse({ items: [{ id: 'a' }], total: 1, limit: 20, page: 0 }).total).toBe(1)
  })
  it('rejects a page without total', () => {
    expect(schema.safeParse({ items: [], limit: 20, page: 0 }).success).toBe(false)
  })
})

describe('skillDetailSchema', () => {
  const skill = {
    id: 's1',
    name: 'Сверка',
    description: '',
    status: 'planned',
    agent: { id: 'a1', name: 'Ассистент' },
    requestsCount: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    statusChangedAt: '2026-01-02T00:00:00.000Z',
    nextStatuses: ['in_dev'],
    archivedAt: null,
    products: [{ id: 'p1', slug: 'manager', name: 'Manager' }]
  }
  const linked = { id: 'r1', title: 'Заявка', author: { id: 'u1', login: 'anna', fullName: 'Иванова Анна' }, createdAt: '2026-01-01T00:00:00.000Z' }

  it('parses requests as an array or null', () => {
    expect(skillDetailSchema.parse({ ...skill, requests: [linked] }).requests).toEqual([linked])
    expect(skillDetailSchema.parse({ ...skill, requests: null }).requests).toBeNull()
  })

  it('rejects a response without the requests field', () => {
    expect(skillDetailSchema.safeParse(skill).success).toBe(false)
  })

  it('rejects an invalid request date', () => {
    expect(skillDetailSchema.safeParse({ ...skill, requests: [{ ...linked, createdAt: 'вчера' }] }).success).toBe(false)
  })
})

describe('skillsByAgentSchema', () => {
  it('rejects a group without the agent', () => {
    expect(skillsByAgentSchema.safeParse({ groups: [{ products: [], skills: [] }], total: 0 }).success).toBe(false)
  })

  it('parses empty groups', () => {
    expect(skillsByAgentSchema.parse({ groups: [], total: 0 })).toEqual({ groups: [], total: 0 })
  })
})
