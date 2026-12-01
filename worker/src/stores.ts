/**
 * 收店家的雷達（台派雷達、書店雷達、景點雷達，美食品味手動新增的店家）共用：每個雷達自己的店家類型。
 * 類型的 key 各雷達不重複（名稱一樣的共用 key，例如飲料、酒吧），所以分享連結、補充說明照 key 查名稱就好（storeTypeName）。
 */
import { bookTypes } from './books';
import { sightTypes } from './sights';
import { foodShopTypes } from './food';
import type { ModuleId } from './modules';
import { storeTypes } from './taipai';

/** 這個雷達的店家類型（判讀、修改表單只能選這些；包括管理者新增的，customTypes.ts） */
export const storeTypesOf = (module: ModuleId): Record<string, string> => (module === 'books' ? bookTypes() : module === 'sights' ? sightTypes() : module === 'food' ? foodShopTypes() : storeTypes());
/** 是這個雷達的店家類型 */
export const isStoreTypeOf = (module: ModuleId, v: unknown): v is string => typeof v === 'string' && Object.prototype.hasOwnProperty.call(storeTypesOf(module), v);
/** 店家類型的名稱（所有雷達、包括管理者新增的）；不是店家類型的是 undefined */
export const storeTypeName = (key: string): string | undefined => storeTypes()[key] ?? bookTypes()[key] ?? foodShopTypes()[key] ?? sightTypes()[key];
