#!/usr/bin/env node
/**
 * Создаёт GitHub release для текущей версии до запуска electron-builder.
 * Без этого шага electron-builder параллельно собирает несколько артефактов
 * (zip + dmg для mac, exe + zip для win), и каждый из них при --publish always
 * независимо проверяет "есть ли релиз" — из-за гонки оба иногда решают, что
 * релиза ещё нет, и GitHub отвечает 422 "Published releases must have a valid tag"
 * на вторую попытку создания. Если релиз уже существует, все параллельные
 * загрузчики просто заливают в него файлы.
 */
const { execSync } = require('node:child_process')
const { version } = require('../package.json')

const owner = 'artemMurygin'
const repo = 'synergy'
const tag = `v${version}`
const token = process.env.GH_TOKEN
if (!token) {
  console.error('GH_TOKEN не задан — пропускаю создание релиза (electron-builder создаст его сам)')
  process.exit(0)
}

// target_commitish must point at a commit GitHub already has, so the current
// branch is pushed first — otherwise release creation fails with "tag_name is
// not a valid tag" / "target_commitish invalid" on an unpushed HEAD.
const branch = execSync('git rev-parse --abbrev-ref HEAD').toString().trim()
console.log(`Пушу ${branch} в origin перед созданием релиза…`)
execSync(`git push origin ${branch}`, { stdio: 'inherit' })

const sha = execSync('git rev-parse HEAD').toString().trim()

async function main() {
  const existing = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/${tag}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
  })
  if (existing.status === 200) {
    console.log(`Релиз ${tag} уже существует — ничего не создаю`)
    return
  }
  if (existing.status !== 404) {
    throw new Error(`Не удалось проверить релиз ${tag}: ${existing.status} ${await existing.text()}`)
  }

  const created = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ tag_name: tag, target_commitish: sha, name: version, draft: false, prerelease: false })
  })
  if (!created.ok) {
    throw new Error(`Не удалось создать релиз ${tag}: ${created.status} ${await created.text()}`)
  }
  console.log(`Создан релиз ${tag} на коммит ${sha}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
