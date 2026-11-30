import { describe, it, expect, beforeAll } from 'vitest'
import { MainlandTermsRule } from '../../src/core/rules/mainland-terms'
import { DictionaryManager } from '../../src/core/dictionary-manager'

// 驗證實際詞庫資料的語境設定，所以讀建置出來的詞庫檔；所有案例共用一次載入
describe('Dictionary context rules (built dictionaries)', () => {
  let rule: MainlandTermsRule

  beforeAll(async () => {
    const dictManager = new DictionaryManager()
    await dictManager.loadDictionary('user-interface')
    rule = new MainlandTermsRule(dictManager)
  })

  it('does not flag 替換 in ordinary Taiwanese prose', async () => {
    // 取自 CONTRIBUTING.md
    const issues = await rule.check('用於明確的替換，例如「軟體」的寫法')
    expect(issues.find(issue => issue.suggestions?.includes('取代'))).toBeUndefined()
  })

  it('still flags 替換 in the editor find-and-replace sense', async () => {
    const issues = await rule.check('按 Ctrl+H 開啟查找替換')
    expect(issues.some(issue => issue.suggestions?.includes('取代'))).toBe(true)
  })
})

// 保守立場：台灣一般文章也常用的詞只在特定語境才報。例句取自台灣人寫的文件
describe('Conservative context for general-usage terms (all built-in dictionaries)', () => {
  let rule: MainlandTermsRule
  const replacementsIn = async (text: string): Promise<string[]> =>
    (await rule.check(text)).flatMap(issue => issue.suggestions ?? [])

  beforeAll(async () => {
    const dictManager = new DictionaryManager()
    for (const name of ['core', 'business-finance', 'hardware-3c', 'network-cloud', 'operating-system',
      'social-media', 'software-development', 'user-interface', 'ai-emerging-tech']) {
      await dictManager.loadDictionary(name)
    }
    rule = new MainlandTermsRule(dictManager)
  })

  it.each([
    ['引用論文數據時，必須比對實驗條件', '資料'],
    ['主題屬於防曬成分科學集群', '叢集'],
    ['其中 65% 回報經期前後痘痘會惡化', '報酬'],
    ['用了半年，選購時找得到明確濃度數字的版本', '數位的'],
    ['可以觀察上線後的用戶回饋再微調', '使用者'],
    ['只要標了「無 X」就合規', '法規遵循'],
    ['前列腺素再去激活黑色素細胞', '啟用'],
    ['講經前痘的臨床統計，不能斷言因果鏈', '宣告'],
    ['不擦防曬等於重啟黑色素訊號', '重新啟動'],
    ['判斷是否保留、微調或回復原狀', '回覆'],
    // 「交互」本身是一個詞（交互作用會被詞邊界擋掉，驗證不到語境規則）
    ['兩種酸類可以交互使用', '互動'],
    ['我用螢幕截圖給你看', '擷圖'],
    ['電腦的電源要接好', '電源供應器'],
    // 語境關鍵字本身是台灣常用詞時（產品、文件、條件）會把一般文章拉回來
    ['激活黑色素細胞的產品', '啟用'],
    ['這份文件引用的數據', '資料'],
    ['在證據不足的條件下，不能斷言因果關係', '宣告']
  ])('does not flag general usage: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).not.toContain(replacement)
  })

  it.each([
    ['從資料庫讀取數據後寫入 JSON 檔案', '資料'],
    ['在 Kubernetes 上部署三個節點的集群', '叢集'],
    ['這檔基金的年化回報約 6%', '報酬'],
    ['登入後在帳號設定裡修改用戶名稱', '使用者'],
    ['輸入產品金鑰激活 Windows', '啟用'],
    ['在單元測試裡用斷言檢查回傳值', '宣告'],
    ['更新後重啟伺服器', '重新啟動'],
    ['研究人機交互的設計', '互動'],
    // README 的程式碼範例：檢查的是大陸寫法的文字，語境關鍵字要包含軟件、程序這類寫法
    ['這個軟件用於處理用戶數據', '使用者'],
    ['這個軟件用於處理用戶數據', '資料'],
    // 大陸寫法的技術文字：語境關鍵字要認得大陸寫法（內存、服務器、函數）
    ['把這塊內存設為只讀', '唯讀'],
    ['在服務器上部署三個節點的集群', '叢集'],
    ['函數裡用斷言檢查返回值', '宣告'],
    ['登錄後修改用戶名稱', '使用者']
  ])('still flags the domain sense: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).toContain(replacement)
  })
})

// 台灣的「質量」只指物理的 mass；指 quality 的「質量」一律是大陸用法，不需要品質管理的語境才報
describe('質量 outside physics is the mainland word for 品質 (core dictionary)', () => {
  let dictManager: DictionaryManager
  let rule: MainlandTermsRule

  beforeAll(async () => {
    dictManager = new DictionaryManager()
    await dictManager.loadDictionary('core')
    rule = new MainlandTermsRule(dictManager)
  })

  it.each([
    // README 範例經過簡體字修正後的句子
    '這個軟體的質量很好，我們使用了先進的演算法。',
    '產品的質量很好',
    '提高代碼質量',
    '軟體質量測試結果'
  ])('flags and fixes 質量 → 品質: %s', async text => {
    const issues = await rule.check(text)
    expect(issues.flatMap(issue => issue.suggestions ?? [])).toContain('品質')
    expect(await rule.fix(text)).toBe(text.replace('質量', '品質'))
  })

  it.each([
    '物體的質量守恆',
    '質量為 5 公斤的物體',
    '密度等於質量除以體積',
    '物理學裡的質量與重量不同',
    '計算質量的公式是 m = ρV',
    '質量的國際單位是千克',
    // 「髮質」接「量尺」、「水質」接「量測」，不是一個詞
    '髮質量尺、圖例、雷達共用',
    '河川水質量測結果',
    '身體質量指數超過 24'
  ])('leaves 質量 alone in physics or across words: %s', async text => {
    const issues = await rule.check(text)
    expect(issues.flatMap(issue => issue.suggestions ?? [])).not.toContain('品質')
    expect(await rule.fix(text)).toBe(text)
  })
})
