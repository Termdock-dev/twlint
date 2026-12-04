import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { buildDictionary, compileRows, parseCSV } from '../../src/core/dictionary-compiler'
import { findFlaggedSuggestions } from '../../tools/dict-self-check'

const HEADER = 'id,taiwan,china_simplified,china_traditional,english,confidence,category,reason,domain,match_type'

describe('findFlaggedSuggestions (dict:build self-check)', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'twlint-self-check-'))
    const write = async (name: string, rows: string[]) => {
      const entries = compileRows(parseCSV([HEADER, ...rows].join('\n')), name)
      await writeFile(join(dir, `${name}.json`), JSON.stringify(buildDictionary(entries, name, '0.0.0')))
    }
    // 一份詞庫建議「倉庫」，另一份把「倉庫」當成大陸用語
    await write('logistics', ['warehouse,倉庫,货仓,貨倉,warehouse,0.9,mainland-term,test,business,exact'])
    await write('software', ['repository,版本庫,仓库,倉庫,repository,0.9,mainland-term,test,tech,exact'])
  })

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('reports a suggestion that another dictionary flags', async () => {
    expect(await findFlaggedSuggestions(dir, ['logistics', 'software'])).toEqual(['倉庫 → 版本庫'])
  })

  it('reports nothing when only the suggesting dictionary is loaded', async () => {
    expect(await findFlaggedSuggestions(dir, ['logistics'])).toEqual([])
  })
})
