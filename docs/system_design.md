# 数据脱敏工具 P0+P1 增量实现设计

> 架构师：高见远（software-architect）
> 状态：设计稿 v1.0（纯设计，未改动任何代码）
> 适用范围：Tauri v2（Rust）+ React 18 + TS + Vite + Tailwind + SheetJS(xlsx) + Tesseract.js + Vitest
> 上游输入：产品经理功能完善建议清单（P0 3 项 / P1 14 项），均已与现有代码核对

---

## Part A：系统设计

## 1. 实现方案（Implementation Approach）

### 1.1 核心难点分析

| 难点 | 现状 | 关键对策 |
|------|------|----------|
| 表格全量导出 | `FileMode.applyAndExport` 基于 `preview`（仅前 11 行）重建工作表，全量数据丢失 | 引入 `TableFile` 数据模型，加载时保留全量 `rows`，导出走完整数据管线（加载→配置→掩码→写出） |
| 多工作表/多文件 | 只取 `wb.Sheets[wb.SheetNames[0]]`、只处理 `paths[0]` | `tableFiles: TableFile[]` 数组 + 按文件路径维护列配置（`colConfigs[filePath]`），批量导出 |
| spans 明细（P0-3） | `masker.ts` 内部已有 `accepted: RawMatch[]`（含位置/类型/原值/优先级），但只返回 text/count | 把匹配+去重叠逻辑抽成 `collectSpans` 导出，`maskText` 复用并附带 `spans`——**不改匹配算法，回归风险最小** |
| 跨模式共享配置 | TextMode/FileMode 各自 `useState`，均传 `custom: []` | 新增 `AppConfigContext`（selectedTypes/mode/customRules/colConfigs）+ localStorage 持久化 |
| 正则合法性+实时预览（P1-7） | `compileCustomRule` 已对非法正则抛错 | UI 层 try/catch 就地提示；实时预览直接复用 `collectSpans`/`maskText`（单规则 = `types: []` + `custom: [rule]`） |
| Tauri 文件交互 | 已有 `read_file`/`read_file_chunk`/`write_file`/`write_file_append`/`file_size` | 新增 `file_exists` 命令支持覆盖确认；拖拽用 `@tauri-apps/api/webviewWindow` 的 `onDragDropEvent`（比 HTML5 `File.path` 更可靠） |
| 文本/代码导出扩展名 | 一律 `.masked.txt` | 新增纯函数 `buildOutputName(path)`：`xxx.py → xxx.masked.py`，无扩展名才回退 `.masked.txt` |

### 1.2 架构模式

沿用现有 **引擎纯函数（Model）+ 组件（View/ViewModel）** 的分层，新增一层薄薄的**共享配置与工具层**：

```
┌─────────────────────────────────────────────────────┐
│  View 层（组件）                                      │
│  TextMode / FileMode / ModelMode / RuleManager /     │
│  DetectPreview / DiffView / HistoryPanel / SafetyLights│
├─────────────────────────────────────────────────────┤
│  ViewModel 层（Context + Hook）                      │
│  AppConfigContext（配置状态 + 持久化读写）             │
├─────────────────────────────────────────────────────┤
│  lib 工具层（纯函数 / 轻副作用）                       │
│  storage / history / activityLog / safety / diff     │
├─────────────────────────────────────────────────────┤
│  engine 层（纯函数，已测）                            │
│  masker / mask / replace / rules / customRule /      │
│  types / tableUtils(新) / ocr                        │
├─────────────────────────────────────────────────────┤
│  Tauri 后端（commands.rs）                           │
│  read_file / write_file / … / file_exists(新)        │
└─────────────────────────────────────────────────────┘
```

设计原则：
1. **engine/lib 保持纯函数**：不 import React、不碰 DOM，全部可被 Vitest 单测（延续现有 25 个测试全绿的做法）。
2. **组件不持有业务算法**：表格掩码、列识别、diff、安全检查全部下沉到 `engine/tableUtils.ts`、`engine/diff.ts`、`engine/safety.ts`。
3. **增量不破坏**：`MaskResult` 只做**新增字段**（spans），不改 `text`/`count` 语义；`maskText` 行为保持回归兼容。

### 1.3 关键技术选型

- **不新增第三方依赖**。CSV 导出直接复用 SheetJS（`XLSX.write(wb, {bookType:'csv'})` 或 `XLSX.utils.sheet_to_csv`）；diff 用自实现行级 LCS；拖拽用 Tauri 官方 API；确认对话框用已安装的 `@tauri-apps/plugin-dialog` 的 `ask()`。
- **localStorage**：Tauri webview 原生支持，用于配置持久化（P1-1）、历史（P1-10）、日志（P1-12）。只存配置/元数据，**绝不存内容**。
- **Rust 侧最小改动**：只新增 `file_exists`（覆盖确认用），其余全部前端解决。

---

## 2. 文件清单（File List）

图例：★ 新增文件 ｜ ✎ 修改文件 ｜ 🧪 测试文件

### engine 层
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src/engine/types.ts` | ✎ | 新增 `ColMode`、`MaskSpanDetail`、`SafetyCheckResult`、`HistoryEntry`、`LogEntry`、`DiffLine`；`MaskResult` 增加 `spans: MaskSpanDetail[]` |
| `src/engine/masker.ts` | ✎ | 抽取并导出 `collectSpans(text, opts): MaskSpanDetail[]`；`maskText` 内部复用并在返回中附带 spans |
| `src/engine/tableUtils.ts` | ★ | `TableFile` 类型、`guessColModes`（表头关键词+内容采样）、`maskTable`（全量行掩码）、`buildOutputName`（保留原扩展名） |
| `src/engine/safety.ts` | ★ | `RED_KEYWORDS` 常量、`checkInput(text)` 返回字符数+红灯命中 |
| `src/engine/diff.ts` | ★ | `diffLines(original, masked): DiffLine[]` 行级 LCS diff |
| `src/engine/__tests__/collectSpans.test.ts` | 🧪 | 新增：spans 明细正确性（位置/类型/原值/长度、重叠去重、自定义规则） |
| `src/engine/__tests__/tableUtils.test.ts` | 🧪 | 新增：表头猜测、内容采样、maskTable 全量、buildOutputName |
| `src/engine/__tests__/safety.test.ts` | 🧪 | 新增：红灯关键词、字符数 |
| `src/engine/__tests__/diff.test.ts` | 🧪 | 新增：行级 diff 增删 |
| `src/engine/__tests__/masker.test.ts` | ✎🧪 | 追加 spans 断言（回归 + 新字段） |

### lib 层（新增）
| 文件 | 类型 | 说明 |
|------|------|------|
| `src/lib/storage.ts` | ★ | `STORAGE_KEYS`、`loadJSON<T>`、`saveJSON`、`appendJSON<T>`（localStorage 封装，带 try/catch） |
| `src/lib/history.ts` | ★ | `addHistoryEntry` / `getHistory` / `clearHistory`（元数据，不含内容） |
| `src/lib/activityLog.ts` | ★ | `appendLog` / `getLog` / `exportLogToFile`（保存对话框 + `write_file_append` 追加导出） |

### context 层（新增）
| 文件 | 类型 | 说明 |
|------|------|------|
| `src/context/AppConfigContext.tsx` | ★ | `AppConfigProvider` + `useAppConfig()`；状态：selectedTypes / mode / customRules / colConfigs；读写 localStorage |

### components 层
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src/components/RuleManager.tsx` | ★ | P0-1 自定义规则管理 UI：列表（启用/删除）+ 表单（名称/正则/flags/方式/保留前后位/替换串）+ 正则校验 + P1-7 实时预览测试台 |
| `src/components/DetectPreview.tsx` | ★ | P0-3 检测结果高亮预览：按类型着色 spans |
| `src/components/DiffView.tsx` | ★ | P1-6 通用 diff 视图：行级高亮（inline/split） |
| `src/components/HistoryPanel.tsx` | ★ | P1-10/P1-12 历史+日志展示、清空、日志导出 |
| `src/components/SafetyBanner.tsx` | ★ | P1-11 输入安全提示条：字符数 + 红灯命中警告（内联小组件） |
| `src/components/TextMode.tsx` | ✎ | 接入 Context（types/mode/customRules）；加 RuleManager、检测按钮、DiffView、SafetyBanner、清空确认 |
| `src/components/FileMode.tsx` | ✎ | P0-2 大重构：全量导出、RULES 全集、多 Sheet、多文件批量、csv；P1-3 拖拽；P1-4 列识别；P1-5 扩展名；P1-9 批量；P1-13 覆盖确认；P1-6 列级对比 |
| `src/components/ModelMode.tsx` | ✎ | P1-8 原文并排 diff、复制、导出；P1-11 安全提示 |
| `src/components/SafetyLights.tsx` | ✎ | P1-2 展开内容补齐（纯静态） |
| `src/App.tsx` | ✎ | 包 `AppConfigProvider`；新增"操作记录"Tab（HistoryPanel） |

### Tauri 后端
| 文件 | 类型 | 改动说明 |
|------|------|----------|
| `src-tauri/src/commands.rs` | ✎ | 新增 `file_exists(path) -> Result<bool,String>` |
| `src-tauri/src/lib.rs` | ✎ | 注册 `file_exists` 命令 |

### 文档与示例
| 文件 | 类型 | 说明 |
|------|------|------|
| `docs/README.md` | ★ | P1-14 使用文档 |
| `docs/examples/sample.csv` | ★ | 示例表格数据（含手机/身份证/邮箱等） |
| `docs/examples/sample.txt` | ★ | 示例文本数据 |
| `docs/examples/sample.json` | ★ | 示例代码/配置数据 |

---

## 3. 数据结构与接口（Data Structures and Interfaces）

### 3.1 类型扩展（`src/engine/types.ts`）

```ts
/** 表格列处理方式（从 FileMode 局部类型提升为全局类型） */
export type ColMode = 'keep' | 'mask' | 'replace';

/** 单个命中片段的明细（检测/高亮/diff 共用） */
export interface MaskSpanDetail {
  start: number;                       // 原文偏移（UTF-16 code unit，与 JS slice 一致）
  end: number;
  type: BuiltinType | 'custom';
  ruleId?: string;                     // custom 时为规则 id
  label: string;                       // 中文标签：内置 rule.label 或自定义规则 name
  value: string;                       // 原值（未脱敏）
  length: number;                      // value.length
}

/** 脱敏结果（新增 spans，向后兼容） */
export interface MaskResult {
  text: string;
  count: number;
  spans: MaskSpanDetail[];             // 按 start 升序，已去重叠
}

/** 输入安全检查结果 */
export interface SafetyCheckResult {
  charCount: number;
  redHits: string[];                   // 命中的红灯关键词（去重）
  redCount: number;
}

/** 本地操作历史条目（元数据，不含内容） */
export interface HistoryEntry {
  ts: string;                          // ISO 8601
  mode: 'text' | 'file' | 'model';
  types: string[];
  count: number;
  outputPath?: string;
  fileName?: string;
  durationMs?: number;
}

/** 脱敏日志条目（不含敏感内容） */
export interface LogEntry {
  ts: string;
  fileName: string;
  rows?: number;
  count: number;
  durationMs: number;
}

/** diff 行 */
export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}
```

### 3.2 masker 接口变更（`src/engine/masker.ts`）

```ts
export interface MaskOptions {
  types: BuiltinType[];
  mode: MaskMode;
  custom: CustomRule[];                // 不变
}

/** 仅扫描不修改：返回命中明细（检测模式 / 正则测试台 / 列识别采样共用） */
export function collectSpans(text: string, opts: MaskOptions): MaskSpanDetail[];

/** 原签名保持，返回值新增 spans 字段 */
export function maskText(text: string, opts: MaskOptions): MaskResult;
```

实现要点：把现有 `maskText` 中「匹配 raw → 排序 → 去重叠 → accepted」逻辑原样抽到 `collectSpans`，并补 `label`（内置取 `RULES.find(r=>r.type).label`，custom 取 `compileCustomRule().name`）；`maskText` 先 `const spans = collectSpans(...)`，再对 spans 从后往前替换，最后 `return { text: result, count, spans }`。**匹配算法零改动**。

### 3.3 共享配置 Context（`src/context/AppConfigContext.tsx`）

```ts
export interface AppConfig {
  selectedTypes: BuiltinType[];
  mode: MaskMode;
  customRules: CustomRule[];
  /** key = 文件绝对路径；value = 列索引 → 处理方式 */
  colConfigs: Record<string, Record<number, ColMode>>;
}

export interface AppConfigCtx extends AppConfig {
  setSelectedTypes(t: BuiltinType[]): void;
  setMode(m: MaskMode): void;
  setCustomRules(r: CustomRule[]): void;
  setColConfigsFor(filePath: string, cfg: Record<number, ColMode>): void;
}

export function AppConfigProvider(props: { children: ReactNode }): JSX.Element;
export function useAppConfig(): AppConfigCtx;
```

持久化约定：`AppConfigProvider` 初始化时 `loadJSON` 三个 key，每次 setter 同时 `saveJSON`（见共享知识 §8 的 key 命名）。

### 3.4 表格工具（`src/engine/tableUtils.ts`）

```ts
import type { ColMode, MaskOptions, BuiltinType } from './types';

export interface TableFile {
  path: string;
  sheetName: string;
  headers: string[];
  rows: string[][];                    // 全量行，含表头行
}

/** 内容采样仅用低噪音类型：避免 amount/name/address 在纯数字/中文列上误报 */
export const SAMPLE_TYPES: BuiltinType[] = ['phone', 'idcard', 'bankcard', 'email', 'ip', 'plate', 'im'];
export const SAMPLE_LIMIT = 10;        // 前 10 行采样
export const SAMPLE_RATIO = 0.5;       // >50% 命中即标记

/**
 * 列识别增强（P1-4）：
 * 1) 表头关键词匹配（手机/phone、身份证/id、邮箱/email、银行卡/bank/account、姓名/name、地址/addr、
 *    IP、车牌/plate、QQ/微信/im、金额/amount、以及自定义规则名）
 * 2) 内容采样：对未命中表头的列取前 SAMPLE_LIMIT 个非空单元格，用 SAMPLE_TYPES 跑 collectSpans，
 *    命中率 > SAMPLE_RATIO 则标记 'mask'
 * 返回 modes 与 hints（hints 用于 UI 展示"为什么标这一列"）
 */
export function guessColModes(headers: string[], rows: string[][]): {
  modes: Record<number, ColMode>;
  hints: Record<number, string>;
};

/** 全量行掩码（P0-2 核心）：对每列按 colModes 处理，返回新 rows 与总替换处数 */
export function maskTable(rows: string[][], colModes: Record<number, ColMode>, opts: MaskOptions): {
  rows: string[][];
  count: number;
};

/** 保留原扩展名（P1-5）：'a/b.py' → 'a/b.masked.py'；无扩展名 → 'a/b.masked.txt' */
export function buildOutputName(path: string): string;
```

### 3.5 其余 lib 接口

```ts
// src/lib/storage.ts
export const STORAGE_KEYS = {
  selectedTypes: 'dm.selectedTypes',
  mode: 'dm.mode',
  customRules: 'dm.customRules',
  colConfigs: 'dm.colConfigs',
  history: 'dm.history',
  log: 'dm.log',
} as const;
export function loadJSON<T>(key: string, fallback: T): T;
export function saveJSON(key: string, value: unknown): void;      // JSON.stringify + try/catch
export function appendJSON<T>(key: string, entry: T, max = 100): T[];  // 追加并截断

// src/lib/history.ts
export function addHistoryEntry(e: Omit<HistoryEntry, 'ts'>): void;  // ts 自动补
export function getHistory(): HistoryEntry[];
export function clearHistory(): void;

// src/lib/activityLog.ts
export function appendLog(e: Omit<LogEntry, 'ts'>): void;
export function getLog(): LogEntry[];
export async function exportLogToFile(): Promise<string | null>;  // save 对话框 + write_file_append，返回路径

// src/engine/safety.ts
export const RED_KEYWORDS: string[] = ['配方', '客户名单', '财务明细', '员工个人信息', '未公开战略', '合同单据'];
export function checkInput(text: string): SafetyCheckResult;

// src/engine/diff.ts
export function diffLines(original: string, masked: string): DiffLine[];  // 行级 LCS
```

### 3.6 组件 Props 接口

```tsx
// RuleManager.tsx（P0-1 + P1-7）
interface RuleManagerProps {
  rules: CustomRule[];
  onChange: (rules: CustomRule[]) => void;   // 增删改/启停都会触发
}
// 内部含：规则列表（开关/删除）、编辑表单、正则校验错误就地显示、测试台（样例输入 + 命中高亮 + 掩码/替换预览）

// DetectPreview.tsx（P0-3）
interface DetectPreviewProps {
  text: string;
  spans: MaskSpanDetail[];                   // 按 start 升序
}

// DiffView.tsx（P1-6）
interface DiffViewProps {
  original: string;
  masked: string;
  mode?: 'inline' | 'split';                 // 默认 inline
}

// HistoryPanel.tsx（P1-10/P1-12）
interface HistoryPanelProps {
  history: HistoryEntry[];
  logs: LogEntry[];
  onClearHistory: () => void;
  onExportLog: () => void;
}

// SafetyBanner.tsx（P1-11）
interface SafetyBannerProps {
  text: string;                              // 输入内容
}
```

### 3.7 Tauri 后端新增命令

```rust
// src-tauri/src/commands.rs
#[tauri::command]
pub fn file_exists(path: String) -> Result<bool, String> {
    Ok(std::path::PathBuf::from(path).exists())
}
```

---

## 4. 程序调用流（Program Call Flow）

完整时序图见 `docs/sequence-diagram.mermaid`，此处给出关键流程文字版：

### 4.1 文本脱敏（含检测 + diff）
```
用户输入 → TextMode 点击"检测"
  → collectSpans(input, {types, mode, custom})   // 仅扫描
  → 按 type 聚合统计 → 渲染 DetectPreview（高亮）
用户点击"脱敏"
  → maskText(input, opts) → {text, count, spans}
  → setOutput / setCount / 记录 HistoryEntry（addHistoryEntry）
  → DiffView(original=input, masked=output) 行级高亮
```

### 4.2 表格批量脱敏导出（P0-2 重构后）
```
pickFile（或拖拽 onDragDropEvent）
  → 按扩展名分流：文本/代码/图片直接逐文件掩码（使用 selectedTypes + customRules，
    buildOutputName 保留扩展名，file_exists + ask() 覆盖确认，appendLog）
  → 表格文件：read_file → XLSX.read(buf) → for each SheetNames:
      sheet_to_json(header:1) → TableFile{path, sheetName, headers, rows}
      → tableFiles.push
  → 每个 TableFile 初始化 colConfigs[path] = guessColModes(headers, rows)
      （表头关键词 + 前 10 行内容采样 >50%）
  → UI 展示当前文件预览 + 每列表头下拉（keep/mask/replace）
  → applyAndExport:
      for each TableFile:
        maskTable(rows, colConfigs[path], opts) → {rows, count}
        XLSX.utils.aoa_to_sheet / book_append_sheet（多 sheet 同名保留）
      统一写一个 wb（多文件多 sheet）或按文件分别写
      格式 = 'xlsx' | 'csv'（下拉选择）
      file_exists(outName) ? ask('覆盖？') : 直接 write_file
      appendLog({fileName, rows, count, durationMs})
```

### 4.3 自定义规则管理（P0-1 + P1-7）
```
RuleManager 表单输入 → 正则合法性：
  compileCustomRule(草稿规则)  try/catch → 错误就地显示（红字）
合法后：
  测试台样例输入 → collectSpans(sample, {types:[], custom:[草稿]}) → 命中高亮
    → maskText(sample, {types:[], custom:[草稿]}) → 掩码/替换预览
保存 → onChange(rules) → AppConfigContext.setCustomRules → saveJSON('dm.customRules')
TextMode/FileMode 读取 customRules 传入 maskText / maskTable
```

### 4.4 模型脱敏（P1-8）
```
输入 → 调用 proxy_local（后端校验仅 localhost）
  → 返回 output → DiffView(input, output) 并排/高亮
  → 复制按钮 navigator.clipboard.writeText(output)
  → 导出按钮：save 对话框 → write_file（file_exists + ask 覆盖确认）
```

---

## 5. 待确认项（Anything UNCLEAR）

1. **表格多文件导出的输出形态**：多文件批量时是「每个输入文件各出一个输出文件（同名 .masked.xlsx/.csv）」还是「合并成一个多 sheet 工作簿」？设计默认**前者**（各出一个，语义清晰、便于核对），UI 上提供切换。需产品确认。
2. **检测模式的触发范围（文件模式）**：表格预览列级检测默认只统计「当前预览 10 行」还是全量？设计默认**预览行**（性能考虑），全量检测依赖 P0-2 完成后再评估。需产品确认。
3. **红灯拦截强度**：命中红灯关键词时设计为「警告条 + 确认后仍可继续」（不硬阻断，避免误伤），是否可接受？如需硬阻断请产品确认。
4. **自定义规则在表格列的应用方式**：设计为「列配置选择 mask/replace 时，统一把该列的选中类型（含自定义规则全集）作用于每个单元格」；是否需要在列级额外勾选具体规则子集？默认不做（降低 UI 复杂度）。
5. **日志/历史存储上限**：历史默认 100 条、日志默认 500 条（超出截断）；本地文件日志导出路径由用户保存对话框决定。阈值是否合适待确认。

---

## Part B：任务分解

## 6. 所需依赖包（Required Packages）

**无新增运行时依赖**。全部复用现有依赖：
```
- react@^18.3.1: UI 框架（现有）
- @tauri-apps/api@^2.0.0: invoke / webviewWindow（拖拽 onDragDropEvent）（现有）
- @tauri-apps/plugin-dialog@^2.0.0: open / save / ask（覆盖确认、导出）（现有）
- xlsx@^0.18.5: 表格读写 + csv 导出（现有）
- vitest@^2.0.4: 测试（现有）
```

---

## 7. 任务列表（Task List，按依赖排序，共 5 个）

> 硬性约束：≤5 任务、每任务 ≥3 文件、按功能层次分组、T01 为基础设施。

### T01 项目基础设施：引擎扩展 + 后端命令 + 存储模块（P0-3 引擎侧、P1-13 后端侧）

**目的**：所有后续任务的地基——spans 明细、file_exists、localStorage 封装。

| 文件 | 动作 |
|------|------|
| `src/engine/types.ts` | ✎ 新增 `MaskSpanDetail`、`ColMode`、`SafetyCheckResult`、`HistoryEntry`、`LogEntry`、`DiffLine`；`MaskResult` + `spans` |
| `src/engine/masker.ts` | ✎ 抽取导出 `collectSpans`；`maskText` 返回 spans（匹配算法不动） |
| `src/engine/__tests__/masker.test.ts` | ✎ 追加 spans 回归断言（text/count 不变 + spans 明细正确） |
| `src/engine/__tests__/collectSpans.test.ts` | 🧪 新增（位置/类型/原值/长度、重叠去重、自定义规则 label） |
| `src/lib/storage.ts` | ★ 新增（STORAGE_KEYS / loadJSON / saveJSON / appendJSON） |
| `src-tauri/src/commands.rs` | ✎ 新增 `file_exists` |
| `src-tauri/src/lib.rs` | ✎ 注册 `file_exists` |

**测试要求**：`npm run test` 全绿（原 25 个 + 新增 ≥6 个）；重点验证 `maskText` 对旧调用方零破坏（`text`/`count` 断言不变）。
**依赖**：无（起点）。
**优先级**：P0。

### T02 数据层：共享配置 Context + 纯函数工具（P1-1、P1-4 引擎侧、P1-6 引擎侧、P1-10/P1-12 数据侧）

**目的**：跨模式共享配置与持久化；列识别/diff/安全/历史/日志的纯函数就绪。

| 文件 | 动作 |
|------|------|
| `src/context/AppConfigContext.tsx` | ★ 新增（Provider + useAppConfig，读写 localStorage） |
| `src/engine/tableUtils.ts` | ★ 新增（TableFile / guessColModes / maskTable / buildOutputName） |
| `src/engine/safety.ts` | ★ 新增（RED_KEYWORDS / checkInput） |
| `src/engine/diff.ts` | ★ 新增（diffLines） |
| `src/lib/history.ts` | ★ 新增（addHistoryEntry / getHistory / clearHistory） |
| `src/lib/activityLog.ts` | ★ 新增（appendLog / getLog / exportLogToFile） |
| `src/App.tsx` | ✎ 包一层 `AppConfigProvider`（不改 Tab 结构） |
| `src/engine/__tests__/tableUtils.test.ts` | 🧪 新增 |
| `src/engine/__tests__/safety.test.ts` | 🧪 新增 |
| `src/engine/__tests__/diff.test.ts` | 🧪 新增 |

**测试要求**：guessColModes（表头关键词命中 + 内容采样 >50% + 采样排除 amount/name/address 防误报）、maskTable（全量行、列配置 keep/mask/replace、返回 count 正确）、buildOutputName（`a.py→a.masked.py`、`a→a.masked.txt`）、checkInput（红灯命中/字符数）、diffLines（增删行）、storage（localStorage 注入 mock 后 round-trip）。
**依赖**：T01。
**优先级**：P0（context 是 P0-1/P0-2 的前置）。

### T03 核心组件：自定义规则管理 + 检测模式 + 文本模式整合（P0-1、P0-3 UI、P1-6 文本、P1-7、P1-11）

**目的**：P0 自定义正则 UI 与检测模式落地；文本模式完成全部体验增强。

| 文件 | 动作 |
|------|------|
| `src/components/RuleManager.tsx` | ★ 新增（规则 CRUD/启停/删除 + 正则校验 + 实时预览测试台） |
| `src/components/DetectPreview.tsx` | ★ 新增（spans 高亮预览 + 按类型统计） |
| `src/components/DiffView.tsx` | ★ 新增（行级 LCS 高亮，inline/split） |
| `src/components/SafetyBanner.tsx` | ★ 新增（字符数 + 红灯警告） |
| `src/components/TextMode.tsx` | ✎ 接入 useAppConfig（types/mode/customRules 来自 Context）；加 RuleManager、检测按钮、DiffView 开关、SafetyBanner、清空确认、替换处数来自 count |

**测试要求**：组件级以「纯函数已覆盖」为主（逻辑均在 engine），UI 走人工冒烟；补一条 vitest：RuleManager 正则校验分支（可用 `compileCustomRule` 间接覆盖，已在 customRule.test.ts 有非法正则用例，此处仅验证 UI 接线不抛错）。
**依赖**：T01、T02。
**优先级**：P0。

### T04 文件模式重构：表格全量导出 + 批量 + csv + 文件增强（P0-2、P1-3、P1-4 UI、P1-5、P1-9、P1-13）

**目的**：P0 表格正确性修复 + 文件模式全部 P1 增强。改动面最大，独立成任务。

| 文件 | 动作 |
|------|------|
| `src/components/FileMode.tsx` | ✎ 大重构：TableFile 全量数据模型；RULES 全集（改用 Context.selectedTypes）；多 Sheet 循环；多文件批量（复用 colConfigs）；xlsx+csv 导出；拖拽（onDragDropEvent）；guessColModes 接入；buildOutputName 保留扩展名；file_exists+ask 覆盖确认；文本/图片路径同步应用 customRules 与 selectedTypes；列级对比视图 |
| `src/components/DetectPreview.tsx` | ✎ 复用（表格预览列级检测统计） |
| `src/components/SafetyBanner.tsx` | ✎ 复用（大文件路径同样提示） |
| `src/engine/tableUtils.ts` | ✎ 按需补充（如 csv 行转义工具） |
| `src/engine/__tests__/tableUtils.test.ts` | ✎ 追加 csv 相关纯函数用例 |

**测试要求**：maskTable 全量行（非 preview）；guessColModes 采样路径；buildOutputName；导出文件名与格式分支。FileMode 的 Tauri 交互（read_file/write_file/对话框）为人工冒烟项。
**依赖**：T01、T02（T03 不阻塞本任务，两任务可并行）。
**优先级**：P0。

### T05 收尾：模型模式增强 + 安全指南 + 历史面板 + 文档（P1-2、P1-8、P1-10 UI、P1-12 UI、P1-14）

**目的**：剩余 P1 体验项与交付文档。

| 文件 | 动作 |
|------|------|
| `src/components/ModelMode.tsx` | ✎ 原文并排 diff（DiffView）、复制、导出（save+write_file+覆盖确认）、SafetyBanner |
| `src/components/SafetyLights.tsx` | ✎ 展开版补齐：三步流程细节、黄灯 6 类场景详述、正确/错误做法示例（纯静态文案） |
| `src/components/HistoryPanel.tsx` | ★ 新增（历史 + 日志列表、清空、导出日志） |
| `src/App.tsx` | ✎ 新增"操作记录"Tab；各模式完成后记录 HistoryEntry |
| `docs/README.md` | ★ 使用文档 |
| `docs/examples/sample.csv` / `sample.txt` / `sample.json` | ★ 示例数据 |

**测试要求**：静态文案无需单测；ModelMode 复制/导出走人工冒烟；整体回归 `npm run test` + `npm run build`（tsc 严格检查新增类型）。
**依赖**：T03、T04。
**优先级**：P1。

---

## 8. 共享知识（Shared Knowledge）

### 8.1 localStorage key 命名（统一前缀 `dm.`，只存配置/元数据，不存内容）
```
dm.selectedTypes   → BuiltinType[]
dm.mode            → 'mask' | 'replace'
dm.customRules     → CustomRule[]
dm.colConfigs      → Record<filePath, Record<colIdx, ColMode>>
dm.history         → HistoryEntry[]（上限 100）
dm.log             → LogEntry[]（上限 500）
```
所有读写必须走 `src/lib/storage.ts`（try/catch，避免 JSON 损坏崩溃）。

### 8.2 自定义规则在文件模式的统一应用约定
- 文本/代码/图片文件：`maskText(text, { types: selectedTypes, mode, custom: customRules })`（**替换掉硬编码 `TYPES` 与 `custom: []`**）。
- 表格单元格：`maskTable(rows, colConfigs[path], { types: selectedTypes, mode: colMode==='replace'?'replace':'mask', custom: customRules })`——列级 `replace` 时 mode 取 replace，否则 mask；**所有选中类型 + 自定义规则同时作用于单元格**。
- `FileMode` 中删除局部常量 `TYPES`，统一从 Context 读取。

### 8.3 列配置持久化语义
- `colConfigs[filePath]` 以**绝对路径**为 key；同一文件再次打开时恢复配置。
- `guessColModes` 返回的 modes 写入 `colConfigs[path]` 作为初始值；用户手动改下拉后实时更新 Context。

### 8.4 内容采样防误报（重要风险规避）
- 内容采样仅用 `SAMPLE_TYPES = ['phone','idcard','bankcard','email','ip','plate','im']`，**排除 amount/name/address**（金额正则 `\d+(\.\d{1,2})?` 会把普通数字列全标上；姓名/地址中文正则噪音大）。
- 采样取每列前 10 个**非空**单元格，命中率 >50% 才标记；表头命中优先。

### 8.5 覆盖确认约定
- 所有写文件路径（文本/代码/图片/表格/模型导出/日志导出）统一流程：`file_exists(path)` → `ask('文件已存在，是否覆盖？')` → 确认后 `write_file`（或 `write_file_append`）。

### 8.6 扩展名约定
- 文本/代码/图片/模型导出统一用 `buildOutputName(path)`：`原路径 + '.masked' + 原扩展名`；无扩展名回退 `.masked.txt`。
- 表格导出：`原路径去扩展名 + '.masked.' + (xlsx|csv)`。

### 8.7 组件 Props 约定
- `RuleManager` / `DetectPreview` / `DiffView` / `HistoryPanel` / `SafetyBanner` 均为**受控组件**，props 见 §3.6；不自行读写 localStorage（由 App/模式组件通过 Context 或 props 注入）。
- `DiffView` 的 `mode` 默认 `'inline'`；文件模式列级对比用 `split`。

### 8.8 历史/日志记录点（统一在各模式 run/export 完成处调用）
- 文本模式：`addHistoryEntry({mode:'text', types, count, durationMs})`
- 文件模式：每文件完成后 `appendLog({fileName, rows, count, durationMs})` + 汇总 `addHistoryEntry({mode:'file', ...})`
- 模型模式：`addHistoryEntry({mode:'model', count:0, durationMs})`
- **严禁**把输入/输出内容写入历史或日志。

### 8.9 接口变更兼容性
- `MaskResult` 仅新增 `spans`，现有 25 个测试全部只断言 `text`/`count`，**不会因字段新增而失败**（无 deep-equal 整对象断言，已核对 masker.test.ts）。
- `maskText` 签名不变；`compileCustomRule`/`applyCustomRule`/`RULES` 不变。

---

## 9. 任务依赖图（Task Dependency Graph）

```mermaid
graph LR
  T01[T01 基础设施<br/>引擎spans+file_exists+storage] --> T02[T02 数据层<br/>Context+tableUtils+safety+diff+history/log]
  T02 --> T03[T03 核心组件<br/>RuleManager+检测+TextMode]
  T02 --> T04[T04 文件模式重构<br/>表格全量导出+批量+csv+拖拽]
  T03 --> T05[T05 收尾<br/>ModelMode+安全指南+历史面板+文档]
  T04 --> T05
```

---

## 10. 风险提示（与现有代码的冲突点）

| 风险 | 等级 | 说明与对策 |
|------|------|-----------|
| `maskText` 接口变更波及测试/调用方 | 低 | 仅新增 `spans` 字段，签名不变；已在 T01 追加回归断言。**禁止**修改 `text`/`count` 语义或匹配/去重叠算法。 |
| 全类型默认开启导致表格误伤 | 中 | `amount` 正则 `\d+(\.\d{1,2})?` 会把订单号/年份等数字列全掩码；`name` 中文 2-4 字噪音大。对策：内容采样排除这 3 类（§8.4）；列配置默认 `keep`，只有表头命中或采样命中才 mask。 |
| `im`（\d{5,11}）与 `bankcard`（\d{16,19}）重叠 | 低 | masker 已按优先级+位置去重叠；表格场景同理，无需额外处理。 |
| FileMode 大重构回归面大 | 中 | T04 改动集中在单文件，但涉及状态模型整体替换（preview→tableFiles）。要求：先落 `tableUtils` 纯函数测试，再改组件；人工冒烟清单：单表 xlsx、多表、csv、拖拽、覆盖确认。 |
| 拖拽 API 可用性 | 中 | 优先用 `@tauri-apps/api/webviewWindow` 的 `onDragDropEvent`（返回 `paths`）；若版本不支持，回退 HTML5 `dataTransfer.files[].path`（Tauri webview 桌面端可用）。实现时需同时 `preventDefault` dragover 以阻止浏览器打开文件。 |
| localStorage 在 Tauri 环境的可用性 | 低 | Tauri webview 支持 localStorage；但崩溃恢复需 try/catch（storage.ts 已覆盖）。测试环境 node 无 localStorage，测试用 `vi.stubGlobal` mock（T02 测试要求）。 |
| 大文件分块与检测/自定义规则叠加 | 中 | `maskLargeFile` 分块逻辑依赖换行切分；接入 customRules 后单块内正则跨块边界可能漏检（与现状一致）。对策：保持分块语义不变，文档注明「超大文件按块处理，跨块敏感串可能漏检」，不引入复杂状态机。 |
| 多 Sheet 同名 sheet 冲突（导出合并时） | 低 | 按文件分别导出时无此问题（默认方案）；若用户选合并导出，sheet 名加文件前缀去重。 |
| tsc 严格模式新增类型 | 低 | `MaskSpanDetail.label` 等新增字段必须全量初始化；T05 收尾跑 `npm run build` 兜底。 |

---

*（设计完）*
