# 数据脱敏工具

本地运行的数据脱敏桌面应用（Tauri v2）。文本 / 文件 / 表格 / 图片 / 本地模型多模式脱敏，**数据不出本机**。

## 功能

- **文本脱敏**：粘贴文本，由「规则库」驱动的手机号/身份证/银行卡/邮箱/姓名/地址/IP/车牌/QQ微信/金额等规则；"检测"模式高亮命中片段；"对比"查看行级 diff；**支持 Ctrl+V 直接粘贴截图**，自动 OCR 出文字并脱敏，同时生成打码图可下载（免截图保存再上传）
- **文件脱敏**：文本/代码/图片（OCR）/表格（xlsx/csv）批量脱敏；表格列自动识别（表头关键词 + 内容采样），**表头行不掩码、数据行全局默认掩码**、sheetName 单独存放；列级 keep/mask/replace/full，支持把当前列处理方式保存到「用户列规则库」供以后自动匹配；Word/PPT/PDF 上传即走元数据清除；保留原扩展名导出（`xxx.py → xxx.masked.py`）；覆盖确认
- **规则库（可导入导出）**：内置通用/财务/IT/人事四套域规则库，随包发布只读；用户可**新建多个自定义规则库**，在每个用户库内增删规则（掩码/替换 + 友好编辑）；支持按库激活开关、按分类折叠浏览、搜索规则；单库**导入（按 id 合并/重命名）/导出 JSON**
- **文档元数据清除**：「文件脱敏」中「清除文档元数据」按钮，对 docx/xlsx/pptx（OOXML 作者/公司/批注作者）与 pdf（Info 字典作者/创建者/标题）做尽力清除，输出 `<原名>.cleaned.<ext>`
- **模型脱敏**：调用本地模型端点（仅允许 localhost/127.0.0.1）做语义脱敏，原文与结果并排、复制、导出
- **历史记录**：操作历史（100 条）与脱敏日志（500 条），仅存元数据（时间/模式/类型/处数/耗时），**不含敏感内容**；可导出日志
- **安全提示**：输入安全红绿灯指南；红灯关键词（配方/客户名单/财务明细等）命中时黄色警告条提示（不阻断）

## 运行 / 打包

```bash
# 安装依赖
npm install

# 前端开发（仅浏览器，Tauri 命令不可用）
npm run dev

# 桌面应用开发（需 Rust 工具链）
npm run tauri dev

# 测试与类型检查
npm run test        # vitest
npx tsc --noEmit    # 类型检查

# 打包安装包（macOS .dmg / Windows .msi 等）
npm run tauri build
```

## 技术栈

| 层 | 技术 |
|----|------|
| 桌面壳 | Tauri v2（Rust） |
| 前端 | React 18 + TypeScript + Vite + Tailwind CSS |
| 表格 | SheetJS（xlsx） |
| 图片 OCR | Tesseract.js |
| 测试 | Vitest |

## 安全模型

1. **数据不出本机**：全部处理在本地完成；无任何数据上传。模型脱敏仅允许调用 `localhost` / `127.0.0.1` 端点（后端强制校验）。
2. **只存配置不存内容**：localStorage 仅持久化配置（激活库、模式、用户/导入库、列配置）与元数据（历史/日志），**绝不写入输入或输出内容**。内置库随包发布；用户/导入库存应用数据目录 `rulelib.<id>.json`。
3. **覆盖确认**：所有写文件前检查目标是否存在，经确认对话框后才覆盖。
4. **红灯提示**：输入含配方、客户名单、财务明细、员工个人信息、未公开战略、合同单据等关键词时给出警告（不阻断，由用户判断）。
5. **超大数据分块**：超大文件按块（50MB）处理，跨块敏感串可能漏检——文档与 UI 均有注明。

## 目录结构（src）

```
src/
  engine/           纯函数引擎（masker/mask/maskStrategy/replace/rules/customRule/libraryManager/types/officeMeta）
    rules/builtin/  内置规则库 JSON（general/finance/it/hr）+ 静态索引
  components/       视图组件（TextMode/FileMode/ModelMode/LibraryManager/DetectPreview/DiffView/SafetyBanner/SafetyLights/HistoryPanel）
  context/          AppConfigContext（跨模式共享配置 + 持久化 + 迁移）
  migration.ts      v1 一次性迁移（旧 customRules → custom 用户库）
  storage.ts        localStorage 封装（dm. 前缀，try/catch 容错）
  tableUtils.ts     表格列识别/掩码纯函数
  safety.ts         红灯关键词检测
  diff.ts           行级 LCS diff
  history.ts        操作历史
  activityLog.ts    脱敏日志
src-tauri/          Tauri 后端（read_file/write_file/file_exists/strip_document_metadata/proxy_local 等命令）
```

## 示例数据

`examples/` 目录提供虚构示例（`sample.csv` / `sample.txt`），含手机号/身份证/邮箱/银行卡/姓名/地址等字段，仅用于功能演示，请勿用于真实数据。
