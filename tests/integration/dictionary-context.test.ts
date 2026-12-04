import { readFile } from 'node:fs/promises'
import { URL } from 'node:url'
import { describe, it, expect, beforeAll } from 'vitest'
import { MainlandTermsRule } from '../../src/core/rules/mainland-terms'
import { DictionaryManager } from '../../src/core/dictionary-manager'
import { DictLoadStrategyFactory } from '../../src/core/dictionary-loading-strategies'
import { compileRows, parseCSV } from '../../src/core/dictionary-compiler'
import type { CompiledDict, DictEntry } from '../../src/types'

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
  const built = new Map<string, CompiledDict>()
  const replacementsIn = async (text: string): Promise<string[]> =>
    (await rule.check(text)).flatMap(issue => issue.suggestions ?? [])

  beforeAll(async () => {
    const manager = new DictionaryManager()
    const strategy = DictLoadStrategyFactory.create({}, true)
    const names = await strategy.getDictionaries({}, manager)
    for (const name of names) {
      built.set(name, await manager.loadDictionary(name))
    }
    rule = new MainlandTermsRule(manager)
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
    ['更新後重啟伺服器', '重新啟動'],
    ['研究人機交互的設計', '互動'],
    // README 的程式碼範例：檢查的是大陸寫法的文字，語境關鍵字要包含軟件、程序這類寫法
    ['這個軟件用於處理用戶數據', '使用者'],
    ['這個軟件用於處理用戶數據', '資料'],
    // 大陸寫法的技術文字：語境關鍵字要認得大陸寫法（內存、服務器、函數）
    ['把這塊內存設為只讀', '唯讀'],
    ['在服務器上部署三個節點的集群', '叢集'],
    ['登錄後修改用戶名稱', '使用者']
  ])('still flags the domain sense: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).toContain(replacement)
  })

  // 這些詞在台灣沒有正當用法，建議詞只適合其中一義時也要報（不自動改），不能靠領域語境才比對
  it.each([
    ['這段視頻很好看。', '影片'],
    ['請把信息寄給我。', '資訊'],
    ['這支激光筆很亮。', '雷射'],
    ['他買了一台磁盤陣列。', '磁碟'],
    ['把圖示拖到程序塢。', 'Dock'],
    ['設定網絡鉤子。', '網路'],
    ['部署失敗就回滾。', '復原'],
    ['修改註冊表。', '登錄'],
    ['先粘貼文字。', '貼上'],
    ['加入收藏夾。', '書籤'],
    ['存儲空間不足。', '儲存體'],
    ['他傳了表情包。', '貼圖包'],
    ['這篇是軟文。', '業配文'],
    ['系統的併發性。', '並行性'],
    ['這是克隆羊。', '複製'],
    ['這個接口壞了。', '介面'],
    ['車上的激光雷達。', '光達']
  ])('flags mainland-only terms without a domain cue: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).toContain(replacement)
  })

  // 語境線索在 CSV 寫台灣用詞，大陸寫法的技術文字也要認得（函式／函數、呼叫／調用）
  it.each([
    ['調用這個函數會返回結果', '函式'],
    ['在函數中調用另一個方法', '呼叫'],
    ['操作系統調度進程', '行程'],
    ['先設置好默認值', '預設']
  ])('reads domain cues in mainland spelling: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).toContain(replacement)
  })

  // 建議詞只對其中一義，所以只提示、不自動改
  it.each([
    ['實驗室保存克隆羊的樣本', '複製'],
    ['這個收藏夾裡有三個書籤', '書籤'],
    ['接收衛星傳回的即時視頻訊號', '影片'],
    ['請留下一則信息', '資訊'],
    ['請確認存儲設備的容量', '儲存體'],
    ['這篇軟文沒有收取贊助', '業配文']
  ])('flags but does not autofix a mainland-only term whose suggestion fits one sense: %s', async (text, replacement) => {
    expect(await replacementsIn(text)).toContain(replacement)
    expect(await rule.fix(text)).toBe(text)
  })

  it('does not report any built-in Taiwan suggestion as a mainland term', async () => {
    const taiwanTerms = new Set(
      [...built.values()].flatMap(dict => Object.values(dict.lookup).map(entry => entry.taiwan))
    )
    expect(taiwanTerms.size).toBeGreaterThan(0)
    const flagged: string[] = []
    for (const term of [...taiwanTerms].sort()) {
      const suggestions = await replacementsIn(term)
      if (suggestions.length > 0) flagged.push(`${term} → ${suggestions.join(', ')}`)
    }
    expect(flagged).toEqual([])
  })

  it.each([
    ['API 回傳錯誤代碼', '程式碼'],
    ['C2C 是一種商業模式', '消費者對消費者'],
    ['Chrome 使用者協議已更新', '協定'],
    ['Facebook 上傳個人資料須留意隱私', '個人檔案'],
    ['Facebook 貼文提到這個社區的居民', '社群'],
    ['Google 公布記者的訪談調查', '問卷'],
    ['Instagram 照片裡的表情很自然', '表情符號'],
    ['Linux 系統日誌已備份', '系統記錄'],
    ['macOS 剪貼板', '剪貼簿'],
    ['主管完成了員工績效評估', '績效考核'],
    ['他有智能障礙', '智慧'],
    ['企業資料治理需要制度', '公司治理'],
    ['伺服器的錯誤日誌每天備份', '錯誤記錄'],
    ['使用迭代法解方程式', '疊代'],
    ['供應商的磁盤陣列並未採用 RAID', '磁碟陣列', '供應商的磁碟陣列並未採用 RAID'],
    ['倉庫', '版本庫'],
    ['值班人員待機', '待命'],
    ['光學研究評估望遠鏡的角分辨率', '解析度'],
    ['光照造成的高光', '精選'],
    ['光達或稱激光雷達', '光達'],
    ['光達或稱激光雷達', '雷射'],
    ['光達的別名是激光雷達，常用於測距', '光達'],
    ['光達的別名是激光雷達，常用於測距', '雷射'],
    ['公司安排員工培訓', '訓練'],
    ['公司的長期演進', '長期演進技術'],
    ['公司目前現金流充足', '現金流量'],
    ['函式參數決定報表類型', '型別'],
    ['函數圖形在轉折處有斷點', '中斷點'],
    ['動物分類分成兩個子類', '子類別'],
    ['台電電纜埋在地下', '纜線'],
    ['員工辭職後自行創業', '離職'],
    ['商業大數據分析人才養成班', '巨量資料'],
    ['回收站收玻璃', '資源回收筒'],
    ['國字號選手出賽', '字型大小'],
    ['在 API 加入加密密鑰', 'Secret'],
    ['在 API 加入加密密鑰', '密鑰'],
    ['在 Instagram 發文感謝粉絲到場', '追蹤者'],
    ['在 Linux 學習日語會話', '工作階段'],
    ['在單元測試裡用斷言檢查回傳值', '宣告'],
    ['函數裡用斷言檢查返回值', '宣告'],
    ['在留言區分享如何回復健康', '回覆'],
    ['在社群平台上發現新物種', '探索'],
    ['在臉書分享我的故事', '限時動態'],
    ['在臉書分享這篇電影評論', '留言'],
    ['在臉書關注議題', '追蹤中'],
    ['基金將資產變現', '營利'],
    ['壁紙發霉了', '桌布'],
    ['壓縮機驅動器需要保養', '磁碟機'],
    ['大樓管理員很親切', '系統管理員'],
    ['委托同事代為領件', '委派'],
    ['學校公布代理教師的招聘需求', '招募'],
    ['學校網站主頁更新了', '粉絲專頁'],
    ['審計部辦理公司審計', '稽核'],
    ['工作可掛起後再恢復', '停止回應'],
    ['工程製圖的視圖', '檢視'],
    ['市民向警察舉報竊案', '檢舉'],
    ['帳號狀態已更新', '動態'],
    ['恆星的質量很大', '品質'],
    ['應用程式啟動後顯示首頁', '啟動'],
    ['應用程式啟動後顯示首頁', '開機'],
    ['我們正在進行數據分析', '資料分析'],
    ['我買了一張貼紙', '貼圖'],
    ['我默認了這項安排', '預設'],
    ['指針停在十二點', '指標'],
    ['掌握全局才能定案', '全域'],
    ['政府授予港口碼頭特許經營權', '加盟'],
    ['文章以病毒式傳播擴散開來', '爆紅'],
    ['新功能用 GPU 處理 3D 圖像', '影像'],
    ['新系統已通過產品認證', '驗證'],
    ['旅客打電話退訂房間', '取消訂閱'],
    ['旅行日誌寫了三頁', '記錄'],
    ['曲面上的網格', '格線'],
    ['書中把這些分類稱為話題標籤', '標籤'],
    ['本研究估算網路平均丟包率', '封包遺失'],
    ['材料的剪切強度', '剪下'],
    ['檢查給水管線的接口', '介面'],
    ['水位溢出', '溢位'],
    ['法院核發搜索票', '搜尋'],
    ['法院調用人力', '呼叫'],
    ['球員犯了雙擊的規則', '按兩下'],
    ['生物技術與新藥研發', '生物科技'],
    ['用快捷鍵截圖', '擷圖'],
    ['用筆電的熱鍵調整亮度', '快速鍵'],
    ['用膠水粘貼兩片木板', '貼上'],
    ['用臉書分享我收藏的郵票', '已儲存'],
    ['由公理導出定理', '匯出'],
    ['登山嚮導帶大家走步道', '精靈'],
    ['研究分析網路系統的傳輸性能', '效能'],
    ['社群的網路覆蓋率提升了', '觸及率'],
    ['程式導入資料庫後再進行測試', '匯入'],
    ['程式的執行器處理工作', '致動器'],
    ['程式複製檔案', '複寫'],
    ['系統處理異常流量', '例外'],
    ['網卡壞了', '網路卡'],
    ['老師在講台做教學演示', '簡報'],
    ['聯合國維和進程', '處理程序'],
    ['聯合國維和進程', '行程'],
    ['自駕車的光達或稱激光雷達', '雷射'],
    ['衙役出示一面令牌', '代號'],
    ['衙役出示一面令牌', '權杖'],
    ['裝置內建光學雷達掃描儀', '掃描器'],
    ['請下載申請文件', '檔案'],
    ['請保管這份電影拷貝', '複製'],
    ['請勿在列車運行時開門', '執行時期'],
    ['請在報表中記錄日誌記錄的筆數', '日誌紀錄'],
    ['請從 Windows 開啟控制台', '主控台'],
    ['請更換 USB 適配器的接頭', '轉接頭'],
    ['請計算函數的極限', '函式'],
    ['讓垂直段落兩端對齊', '左右對齊'],
    ['財報附註含租金收入', '營收'],
    ['資安人員定期備份事件日誌', '事件記錄'],
    ['資料庫行政事務由小組處理', '交易'],
    ['軟體測試項目有三項', '專案'],
    ['這個 CSS 網站提到企業的布局', '版面配置'],
    ['這個 JavaScript 生成器能傳回數值', '產生器'],
    ['這則臉書貼文給我的印象很好', '曝光'],
    ['這套工具透過外掛增加可擴展性', '可擴縮性'],
    ['這套工具透過外掛增加可擴展性', '擴充性'],
    ['這家供貨商今天交貨', '供應商'],
    ['這家券商期權業務包含期貨', '選擇權'],
    ['這張保單列出保險範圍', '保障範圍'],
    ['這張顯卡能再用兩年', '顯示卡'],
    ['這把迴旋鏢飛回來了', '迴力鏢'],
    ['這是基準測試工具而非效能測試工具', '效能測試工具'],
    ['這次的回歸測試結果正常', '迴歸測試'],
    ['這次紀錄的是操作數而非耗時', '運算元'],
    ['這題算術有三種算法', '演算法'],
    ['連假住房需要加價', '加成'],
    ['道路交通調度', '排程'],
    ['避免模型過擬合', '過度擬合'],
    ['醫院完成病歷歸檔', '封存'],
    ['重載車輛不得通過橋梁', '多載'],
    ['開啟網頁時看到頁面錯誤', '分頁錯誤'],
    ['電力變換器安裝在機房', 'Transformer'],
    ['電力變換器安裝在機房', '轉換器'],
    ['電話總機與交換機', '交換器'],
    ['音頻放大器', '音訊'],
    ['點雲教材寫著「光達又稱激光雷達」', '光達'],
    ['點雲教材寫著「光達又稱激光雷達」', '雷射']
  ])('preserves %s (no %s suggestion)', async (text, replacement, fixed = text) => {
    const { processedText } = await rule.preprocess(text)
    expect(await replacementsIn(text)).not.toContain(replacement)
    expect(await replacementsIn(processedText)).not.toContain(replacement)
    expect(await rule.fix(text)).toBe(fixed)
  })

  it.each([
    ['這個軟體的質量很好', '品質', false],
    ['在搜尋框輸入關鍵字以搜索資料', '搜尋', false],
    ['可連接第三方的智能燈具', '智慧', false],
    ['請呼叫函數並讀取結果', '函式', false],
    ['用 root 權限切換為管理員', '系統管理員', false],
    ['在應用程式設定調整默認選項', '預設', false],
    ['程式透過 API 調用函式', '呼叫', false],
    ['依 PID 結束這個進程', '行程', false],
    ['在 Windows 工作管理員查看進程', '處理程序', false],
    ['Git 倉庫有三個分支', '版本庫', false],
    ['在 Windows 事件檢視器匯出日誌', '記錄', false],
    ['用 Windows 事件檢視器開啟事件日誌', '事件記錄', false],
    ['用 Windows 事件檢視器開啟系統日誌', '系統記錄', false],
    ['用 Windows 事件檢視器讀取錯誤日誌', '錯誤記錄', false],
    ['伺服器使用 HTTP 協議傳送資料', '協定', false],
    ['從 UEFI 開機磁碟啟動', '開機', false],
    ['請更換 USB 適配器的接頭', '轉接器', false],
    ['請更換藍牙接收器的適配器', '轉接頭', false],
    ['請開啟 Instagram 的「發現」分頁', '探索', false],
    ['CPU 調度多個工作', '排程', false],
    ['記憶體位址交給指針變數儲存', '指標', false],
    ['整數溢出使程式中止', '溢位', false],
    ['登入後建立會話並存入 Cookie', '工作階段', false],
    ['此泛型的類型來自型別宣告', '型別', false],
    ['在內控系統設定內部審計', '稽核', false],
    ['這個排序算法的時間複雜度較低', '演算法', false],
    ['將光碟插入驅動器', '磁碟機', false],
    ['馬達的執行器負責控制閥門', '致動器', false],
    ['乙太網路交換機支援 VLAN', '交換器', false],
    ['請透過 MMC 開啟控制檯', '主控台', false],
    ['請在 Windows 檔案總管拷貝檔案', '複製', false],
    ['在 Windows 用 Win+V 開啟剪貼板', '剪貼簿', false],
    ['請用 CSV 功能導出名單', '匯出', false],
    ['用 Ctrl+X 剪切選取的文字', '剪下', false],
    ['請從安裝程式啟動嚮導', '精靈', false],
    ['在桌面設定更換壁紙', '桌布', false],
    ['在顯示設定中打開網格', '格線', false],
    ['在聊天室的選擇器挑一張貼紙', '貼圖', false],
    ['在 Facebook 建立品牌主頁', '粉絲專頁', false],
    ['在 Instagram 的限時動態建立高光', '精選', false],
    ['在 Instagram 把貼文歸檔', '封存', false],
    ['從電源選單切換為待機', '待命', false],
    ['在 Windows 桌面開啟回收站', '資源回收筒', false],
    ['4G 網路採用長期演進', '長期演進技術', false],
    ['播放 MP3 音頻錄音', '音訊', false],
    ['從介面選單切換視圖', '檢視', false],
    ['在程式碼中避免使用全局變數', '全域', false],
    ['可在字型設定調整字號', '字型大小', false],
    ['用 HDMI 電纜連接螢幕', '纜線', false],
    ['在快速鍵設定頁重新指定熱鍵', '快速鍵', false],
    ['在文件術語表將「截圖」改為統一用語', '擷圖', false],
    ['請在正式品名欄輸入「顯卡」', '顯示卡', false],
    ['在正式品名欄標明網卡型號', '網路卡', false],
    ['定成本價後計算成本加價', '加成', false],
    ['請展開縮寫 C2C', '消費者對消費者', false],
    ['用投影片進行演示', '簡報', false],
    ['開發者提交 JavaScript 代碼', '程式碼', false],
    ['請用 try/catch 捕捉異常', '例外', false],
    ['在主從節點間複製資料', '複寫', false],
    ['請在發佈面板更新狀態', '動態', false],
    ['在限時發佈工具建立故事', '限時動態', false],
    ['在公開頁面編輯個人資料', '個人檔案', false],
    ['在追蹤清單查看粉絲', '追蹤者', false],
    ['請在追蹤清單切換到關注分頁', '追蹤中', false],
    ['在貼文下方新增評論', '留言', false],
    ['從聊天輸入框插入表情', '表情符號', false],
    ['後台顯示廣告投放的印象次數', '曝光', false],
    ['請透過邀請連結加入線上社區', '社群', false],
    ['在貼文選單按下收藏', '已儲存', false],
    ['自駕車搭載激光雷達感測器', '光達', true],
    ['用高功率激光切割金屬', '雷射', true],
    ['在 SQL 交易失敗時回滾這筆更新', '復原', false],
    ['依照工作排程把執行緒掛起', '暫停', false],
    ['在 Kubernetes YAML 建立密鑰物件', 'Secret', false],
    ['在 macOS 設定中自動隱藏程序塢', 'Dock', false],
    ['USB-C 轉接器支援雷電 4', 'Thunderbolt', false],
    ['聊天視窗傳來一個表情包', '貼圖包', false],
    ['請查看廣告後台的覆蓋率', '觸及率', false],
    ['請填寫這份線上調查', '問卷', false],
    ['有注意力機制的變換器模型', 'Transformer', false],
    ['叢集的水平擴展能力決定可擴展性', '可擴縮性', false],
    ['單核心的執行緒也具備併發性', '並行性', false],
    ['在 C# 宣告事件的委託型別', '委派', false],
    ['在宣告相同名稱的方法時可以重載', '多載', false],
    ['JavaScript 運行時負責載入模組', '執行時期', false],
    ['用 Git 克隆此版本庫', '複製', false],
    ['在表格中填寫聯絡信息', '資訊', false],
    ['在 SDK 設計新的 API 接口', '介面', false],
    ['系統為新主機配置存儲', '儲存體', false],
    ['上傳一段已剪接的視頻', '影片', false],
    ['用路徑列尋找 .json 文件', '檔案', false],
    ['請從 CSV 導入資料', '匯入', false],
    ['登入時使用 OAuth 認證', '驗證', false],
    ['本季營業收入增加', '營收', false],
    ['這份買權契約是歐式期權', '選擇權', false],
    ['這家連鎖餐廳採用特許經營', '加盟', false],
    ['請董事會改善治理制度', '公司治理', false],
    ['SQL 若未執行 commit 則事務沒有提交', '交易', false],
    ['由開發團隊立項的項目下週開始', '專案', false],
    ['可以調整螢幕分辨率', '解析度', false],
    ['把文件放入平板掃描儀', '掃描器', false],
    ['資料伺服器採用 RAID 5 磁盤陣列', '磁碟陣列', false],
    ['請設定 Web API 的網絡鉤子端點', 'Webhook', false],
    ['虛擬記憶體發生頁面錯誤', '分頁錯誤', false],
    ['從 regedit 檢查 Windows 註冊表', '登錄', false],
    ['請在貼文輸入 #話題標籤', '標籤', false],
    ['請從電子報底部退訂', '取消訂閱', false],
    ['平台可讓創作者以廣告變現', '營利', false],
    ['品牌付費合作的軟文今天上線', '業配文', false],
    ['攝影師在術語表中將迴旋鏢列為攝影道具', '迴力鏢', false],
    ['請用貼文選單舉報這篇違規貼文', '檢舉', false],
    ['在 Firefox 書籤功能中匯入收藏夾', '書籤', false],
    ['用 Ctrl+V 粘貼文字', '貼上', false],
    ['請用滑鼠雙擊檔案', '按兩下', false],
    ['在橫排段落設定兩端對齊', '左右對齊', false],
    ['這台相機可用 JPG 格式儲存圖像', '影像', false],
    ['用除錯器設定斷點', '中斷點', false],
    ['這個運算子的左操作數不可為零', '運算元', false],
    ['該物件導向語言的子類會繼承屬性', '子類別', false],
    ['請在聊天室內回復訊息', '回覆', false],
    ['CSS Grid 可以調整佈局', '版面配置', false],
    ['請在 Instagram 開啟短視頻分頁', 'Reels 分頁', false],
    ['請在 YouTube 開啟短視頻分頁', 'Shorts 分頁', false],
    ['用 OAuth 存取令牌存取 API', '權杖', false],
    ['用二進制表示整數', '二進位', null],
    ['在 C++ 呼叫析構函數', '解構函式', null],
    ['這門課介紹生物信息學', '生物資訊學', null],
    ['模型採用循環神經網絡', '循環神經網路', null],
    ['本週須提交可交付成果', '交付成果', null],
    ['這個排序的算法效率很高。', '演算法', false],
    ['短視頻', '短影音', true],
    ['請製作這支短視頻參賽', '短影音', true]
  ])('suggests %s → %s', async (text, replacement, fixable) => {
    const issues = await rule.check(text)
    expect(issues.flatMap(issue => issue.suggestions ?? [])).toContain(replacement)
    if (fixable !== null) {
      const issue = issues.find(item => item.suggestions?.includes(replacement))
      expect(issue?.fixable).toBe(fixable)
    }
  })

  it.each([
    ['CSS Grid 可以調整布局', '版面配置'],
    ['CSS Grid 可以調整佈局', '版面配置'],
    ['他在貼文底下点赞', '按讚'],
    ['他在貼文底下點讚', '按讚'],
    ['他在貼文底下點贊', '按讚'],
    ['我用彙編語言寫了範例', '組合語言'],
    ['我用匯編語言寫了範例', '組合語言'],
    ['我用汇编语言寫了範例', '組合語言'],
    ['此系統使用分佈式賬本', '分散式帳本'],
    ['此系統使用分布式賬本', '分散式帳本'],
    ['此系統使用分布式账本', '分散式帳本'],
    ['程式以二进制表示整數', '二進位'],
    ['程式以二進制表示整數', '二進位'],
    ['程式以二進製表示整數', '二進位'],
    ['這套系統採用分布式架構', '分散式'],
    ['這套系統採用分佈式架構', '分散式']
  ])('keeps the normalized spelling matchable: %s → %s', async (text, replacement) => {
    const { processedText } = await rule.preprocess(text)
    expect(await replacementsIn(text)).toContain(replacement)
    expect(await replacementsIn(processedText)).toContain(replacement)
  })

  it.each([
    ['software-development', '命令', 'command', '指令'],
    ['hardware-3c', '調制解調器', 'modem', '數據機'],
    ['software-development', '委託', 'delegate', '委派'],
    ['operating-system', '控制檯', 'console', '主控台'],
    ['ai-emerging-tech', '分佈式賬本', 'distributed-ledger-normalized', '分散式帳本'],
    ['network-cloud', '分佈式', 'distributed-normalized', '分散式'],
    ['software-development', '彙編語言', 'assembly-language-normalized', '組合語言'],
    ['social-media', '點贊', 'like-normalized', '按讚'],
    ['user-interface', '佈局', 'layout-normalized', '版面配置'],
    ['core', '二進製', 'binary-normalized', '二進位'],
    ['software-development', '二進製', 'binary-normalized', '二進位']
  ])('builds %s lookup for %s (%s)', (dictionary, term, id, replacement) => {
    expect(built.get(dictionary)?.lookup[`${term}_${id.replaceAll('-', '_')}`]?.taiwan).toBe(replacement)
  })
})

// 只在有品質線索時提示「質量」，保留物理用法；語境敏感詞不自動修正（CONTRIBUTING.md）
describe('質量 with quality cues means 品質 (core dictionary)', () => {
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
  ])('suggests 質量 → 品質 without autofix: %s', async text => {
    const issues = await rule.check(text)
    expect(issues.flatMap(issue => issue.suggestions ?? [])).toContain('品質')
    expect(await rule.fix(text)).toBe(text)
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

describe('English glosses in the dictionary compiler', () => {
  // JSON 查找表只保留比對資料；英文釋義在建置器的編譯結果驗證。
  const entries = new Map<string, DictEntry[]>()
  beforeAll(async () => {
    for (const name of ['ai-emerging-tech', 'business-finance', 'core', 'hardware-3c', 'network-cloud', 'operating-system', 'social-media', 'software-development', 'user-interface']) {
      const subdir = name === 'core' ? 'core' : 'domains'
      const source = new URL(`../../dictionaries-csv/${subdir}/${name}.csv`, import.meta.url)
      const content = await readFile(source, 'utf8')
      entries.set(name, compileRows(parseCSV(content), source.pathname))
    }
  })

  it.each([
    ['core', 'binary', 'binary numeral system'],
    ['software-development', 'binary', 'binary numeral system'],
    ['operating-system', 'hang', 'suspend'],
    ['ai-emerging-tech', 'genome-sequencing', 'gene sequencing'],
    ['ai-emerging-tech', 'crispr', 'gene editing'],
    ['network-cloud', 'websocket', 'network socket'],
    ['network-cloud', 'ingress', 'Ingress controller'],
    ['hardware-3c', 'displayport', 'display output port'],
    ['social-media', 'gif', 'animated image'],
    ['social-media', 'meme', 'sticker pack'],
    ['social-media', 'viral', 'viral spread'],
    ['social-media', 'engagement', 'engagement rate'],
    ['social-media', 'reach', 'reach rate'],
    ['business-finance', 'survey', 'questionnaire'],
    ['business-finance', 'margin', 'profit margin'],
    ['business-finance', 'merger', 'M&A'],
    ['business-finance', 'termination', 'dismissal'],
    ['user-interface', 'profile', 'configuration file'],
    ['user-interface', 'header-text', 'heading'],
    ['ai-emerging-tech', 'tokenization', 'word segmentation'],
    ['hardware-3c', 'wifi', 'wireless network'],
    ['social-media', 'boomerang', 'boomerang']
  ])('compiles the English gloss for %s/%s', (dictionary, id, english) => {
    expect(entries.get(dictionary)?.find(entry => entry.id === id)?.english).toBe(english)
  })
})
