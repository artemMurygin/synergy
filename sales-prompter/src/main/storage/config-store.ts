import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { PrompterConfigSchema, type PrompterConfig } from '../../shared/contracts'

const DEFAULT_CONFIG_FILENAME = 'prompter-config.json'

/**
 * Reads, migrates defaults, and persists `PrompterConfig` in a JSON file inside `userData`.
 */
export class ConfigStore {
  private readonly filePath: string

  constructor(userDataDir: string, fileName: string = DEFAULT_CONFIG_FILENAME) {
    this.filePath = join(userDataDir, fileName)
  }

  getFilePath(): string {
    return this.filePath
  }

  load(): PrompterConfig {
    if (!existsSync(this.filePath)) {
      return PrompterConfigSchema.parse({})
    }

    try {
      const raw = readFileSync(this.filePath, 'utf-8')
      const parsed: unknown = JSON.parse(raw)
      return PrompterConfigSchema.parse(parsed)
    } catch {
      return PrompterConfigSchema.parse({})
    }
  }

  save(config: PrompterConfig): PrompterConfig {
    const validated = PrompterConfigSchema.parse(config)
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, `${JSON.stringify(validated, null, 2)}\n`, 'utf-8')
    return validated
  }
}
