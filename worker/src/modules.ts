/**
 * 模組：同一套雷達、地圖、清單、回報，換不同主題的資料。
 * current 洋流（發放、活動、固定據點，加上官方航線、新聞）；dog 寵物友善（原本叫狗狗陪伴，2026-12-03 使用者說改成寵物友善：
 * 寵物友善店家、寵物活動、照顧寵物的徵人和可照顧、走失協尋與送養，代碼照舊）；
 * badminton 羽球臨打（招臨打、找臨打）；food 美食品味（餐車、市集出攤，網友推薦的店，揪團吃飯）；
 * work 找工作（短期、兼職、工讀的徵人，和想找這類工作的人）；taipai 台派雷達（台派店家：名稱、地點、營業時間、店家類型）；
 * books 書店雷達（獨立書店、二手書店：跟台派雷達一樣是店家）；sights 景點雷達（2026-12-02，景點：一樣是店家那套）；
 * party 政黨雷達的市政問題（2026-12-06，只有管理者能回報：某個地點的市政問題，一樣是店家那套，沒有營業時間；選舉塗色在網頁）。
 * 每則貼文記在一個模組（posts.module），事件跟著貼文；判讀說明照模組換。
 */
export type ModuleId = 'current' | 'dog' | 'badminton' | 'food' | 'work' | 'taipai' | 'books' | 'sights' | 'party';

export const MODULE_IDS: readonly ModuleId[] = ['current', 'dog', 'badminton', 'food', 'work', 'taipai', 'books', 'sights', 'party'];
export const DEFAULT_MODULE: ModuleId = 'current';

export const isModule = (v: unknown): v is ModuleId => typeof v === 'string' && (MODULE_IDS as readonly string[]).includes(v);
export const moduleOf = (v: unknown): ModuleId => (isModule(v) ? v : DEFAULT_MODULE);

/** 收店家的雷達：一家店一筆（名稱、地點、營業時間、類型），不是單次的，放上雷達後一年內都顯示 */
export const STORE_MODULES: readonly ModuleId[] = ['taipai', 'books', 'sights', 'party'];
/** 只有管理者能回報的雷達（2026-12-06 使用者說政黨雷達的回報只開放管理員；2026-12-11 使用者說公民雷達開放給所有人、送管理者審核，現在沒有） */
export const ADMIN_ONLY_MODULES: readonly ModuleId[] = [];
/** 管理者以外的回報按確認是送給管理者審核、通過才放上雷達（台派 2026-12-11；公民雷達的市政問題 2026-12-11 開放所有人回報時） */
export const REVIEW_MODULES: readonly ModuleId[] = ['taipai', 'party'];
export const isStoreModule = (m: ModuleId): boolean => STORE_MODULES.includes(m);
