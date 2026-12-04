// 每個台灣建議詞本身都不能被內建詞庫報成大陸用語，否則照建議改完的文字還會再被報。

import { DictionaryManager } from '../src/core/dictionary-manager.js'
import { MainlandTermsRule } from '../src/core/rules/mainland-terms.js'

export async function findFlaggedSuggestions(dictionariesPath: string, names: string[]): Promise<string[]> {
  const manager = new DictionaryManager(dictionariesPath)
  const taiwanTerms = new Set<string>()
  for (const name of names) {
    const dict = await manager.loadDictionary(name)
    for (const entry of Object.values(dict.lookup)) taiwanTerms.add(entry.taiwan)
  }

  const rule = new MainlandTermsRule(manager)
  const flagged: string[] = []
  for (const term of [...taiwanTerms].sort()) {
    const suggestions = (await rule.check(term)).flatMap(issue => issue.suggestions ?? [])
    if (suggestions.length > 0) flagged.push(`${term} → ${suggestions.join(', ')}`)
  }
  return flagged
}
