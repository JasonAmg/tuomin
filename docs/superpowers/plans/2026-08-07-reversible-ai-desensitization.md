# Reversible AI Desensitization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Safely replace sensitive content with stable placeholders for AI processing, retain only an AES-GCM encrypted local mapping bundle, and restore AI-returned text or supported files with an explicit passphrase.

**Architecture:** A pure engine owns placeholder allocation, bundle encryption/decryption, and strict restoration reporting. TextMode uses it for interactive content. FileMode shares one mapping across a file export and restores supported text/table files. Existing mask and fake-replace paths remain unchanged.

**Tech Stack:** React 18, TypeScript, Vitest, Web Crypto API (PBKDF2 SHA-256 plus AES-GCM), Tauri dialogs, SheetJS.

---

### Task 1: Add stable reversible placeholders

**Files:**

- Create: `src/engine/reversible.ts`
- Create: `src/engine/__tests__/reversible.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { createReversibleMask, restoreText } from '../reversible';

const phone = { start: 3, end: 14, type: 'custom' as const, label: '手机号', value: '13812345678', length: 11 };

it('reuses a placeholder for identical sensitive values', () => {
  const result = createReversibleMask('电话 13812345678；备用 13812345678', [phone, { ...phone, start: 18, end: 29 }]);
  expect(result.text).toBe('电话 【手机号_001】；备用 【手机号_001】');
  expect(result.mapping.entries).toHaveLength(1);
});

it('restores exact placeholders and reports unknown placeholders', () => {
  const masked = createReversibleMask('电话 13812345678', [phone]);
  const result = restoreText('请联系【手机号_001】或【手机号_999】', masked.mapping);
  expect(result.text).toBe('请联系13812345678或【手机号_999】');
  expect(result.restored).toEqual(['【手机号_001】']);
  expect(result.unknown).toEqual(['【手机号_999】']);
});
```

- [ ] **Step 2: Verify the test fails**

Run: `npm test -- src/engine/__tests__/reversible.test.ts`

Expected: FAIL because `../reversible` does not exist.

- [ ] **Step 3: Implement the smallest engine API**

```ts
export interface ReversibleMappingEntry { placeholder: string; value: string; label: string; }
export interface ReversibleMapping { format: 'dm-reversible-map'; version: 1; entries: ReversibleMappingEntry[]; }
export function emptyMapping(): ReversibleMapping;
export function createReversibleMask(text: string, spans: MaskSpanDetail[], mapping?: ReversibleMapping): ReversibleMaskResult;
export function restoreText(text: string, mapping: ReversibleMapping): RestoreResult;
```

Allocate placeholders in the form `【label_001】` by label/value, process spans right-to-left, never mutate the input mapping, and replace only full known placeholders. Report known placeholders missing from returned content and placeholder-shaped unknown values without fuzzy matching.

- [ ] **Step 4: Verify the test passes**

Run: `npm test -- src/engine/__tests__/reversible.test.ts`

Expected: PASS with 2 tests.

- [ ] **Step 5: Commit**

```bash
git add src/engine/reversible.ts src/engine/__tests__/reversible.test.ts
git commit -m "feat: add reversible placeholder mapping"
```

### Task 2: Encrypt mapping bundles

**Files:**

- Modify: `src/engine/reversible.ts`
- Modify: `src/engine/__tests__/reversible.test.ts`

- [ ] **Step 1: Add a failing encryption test**

```ts
import { decryptMapping, encryptMapping } from '../reversible';

it('round-trips a mapping only with the correct passphrase', async () => {
  const mapping = createReversibleMask('电话 13812345678', [phone]).mapping;
  const bundle = await encryptMapping(mapping, 'correct horse battery staple');
  expect(JSON.stringify(bundle)).not.toContain('13812345678');
  await expect(decryptMapping(bundle, 'wrong passphrase')).rejects.toThrow('口令错误或映射包已损坏');
  await expect(decryptMapping(bundle, 'correct horse battery staple')).resolves.toEqual(mapping);
});
```

- [ ] **Step 2: Verify the test fails**

Run: `npm test -- src/engine/__tests__/reversible.test.ts`

Expected: FAIL because encryption functions are absent.

- [ ] **Step 3: Implement the authenticated bundle**

```ts
export interface EncryptedMappingBundle {
  format: 'dm-reversible-map'; version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: 310000; salt: string };
  cipher: { name: 'AES-GCM'; iv: string; ciphertext: string };
}
export async function encryptMapping(mapping: ReversibleMapping, passphrase: string): Promise<EncryptedMappingBundle>;
export async function decryptMapping(bundle: EncryptedMappingBundle, passphrase: string): Promise<ReversibleMapping>;
```

Reject empty passphrases. Use a random 16-byte salt, random 12-byte IV, PBKDF2 SHA-256 with 310000 iterations, and AES-GCM-256. Store only base64 salt/IV/ciphertext. Validate format/version before decrypting. Normalize all decrypt failures to `口令错误或映射包已损坏`.

- [ ] **Step 4: Verify the test passes**

Run: `npm test -- src/engine/__tests__/reversible.test.ts`

Expected: PASS for correct-password, wrong-password, and no-plaintext coverage.

- [ ] **Step 5: Commit**

```bash
git add src/engine/reversible.ts src/engine/__tests__/reversible.test.ts
git commit -m "feat: encrypt reversible mapping bundles"
```

### Task 3: Repair text risk state and add text restore UI

**Files:**

- Modify: `src/components/TextMode.tsx`
- Modify: `src/engine/dataRisk.test.ts`
- Modify: `src/engine/__tests__/reversible.test.ts`

- [ ] **Step 1: Add the exact example regression assertion**

```ts
it('classifies the text-mode example as red', () => {
  const text = '客户张三 手机13812345678 身份证11010119900307601X 邮箱alice@example.com 银行卡6222021234567890123 地址北京市海淀区中关村大街1号';
  expect(classifyText(text).level).toBe('red');
});
```

- [ ] **Step 2: Verify the risk test baseline**

Run: `npm test -- src/engine/dataRisk.test.ts`

Expected: PASS; the existing defect is the UI event path rather than classification.

- [ ] **Step 3: Implement TextMode controls**

Use `onInputChange(EXAMPLE)` for the example button instead of direct `setInput`. Add a “可还原替换” mode, password input, separate encrypted-map download, and “还原” beside “脱敏”. In reversible mode call `collectSpans`, `createReversibleMask`, and `encryptMapping`; only placeholder text enters output. Restore current output only after `decryptMapping`, display restored/unknown/missing counts, and clear password/bundle state on reset.

- [ ] **Step 4: Verify text behavior**

Run: `npm test -- src/engine/dataRisk.test.ts src/engine/__tests__/reversible.test.ts && npm run build`

Expected: tests pass and TypeScript emits no errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/TextMode.tsx src/engine/dataRisk.test.ts src/engine/reversible.ts src/engine/__tests__/reversible.test.ts
git commit -m "feat: add reversible text desensitization"
```

### Task 4: Add reversible table/text file export and restore

**Files:**

- Modify: `src/components/FileMode.tsx`
- Modify: `src/tableUtils.ts`
- Modify: `src/tableUtils.test.ts`
- Modify: `src/engine/reversible.ts`
- Modify: `src/engine/__tests__/reversible.test.ts`

- [ ] **Step 1: Add a shared-mapping table test**

```ts
it('shares one reversible placeholder across cells', () => {
  const first = createReversibleMask('13812345678', [phone]);
  const second = createReversibleMask('备用 13812345678', [{ ...phone, start: 3, end: 14 }], first.mapping);
  expect(second.text).toBe('备用 【手机号_001】');
});
```

- [ ] **Step 2: Verify the test fails before file wiring**

Run: `npm test -- src/tableUtils.test.ts src/engine/__tests__/reversible.test.ts`

Expected: FAIL until table/file processing accepts one accumulated mapping.

- [ ] **Step 3: Implement reversible export**

Add a FileMode “可还原替换” toggle and password field. For each export action create one `emptyMapping()`; use `collectSpans` plus `createReversibleMask` for every text segment and table cell, carrying forward the mapping. After all AI-safe output files write successfully, encrypt that mapping and save a separately selected `.dm-map.json` file through Tauri. Never include it in an output workbook, CSV, or text file; do not write it when no output succeeded.

- [ ] **Step 4: Implement supported file restoration**

Add a “还原文件” action. Select an AI-returned `txt`, `csv`, `xls`, or `xlsx` and a separate `.dm-map.json`; decrypt before writing output. Apply `restoreText` to text content or every table cell, write a `.restored` result, and show aggregate restored/unknown/missing counts. Explicitly reject image, doc/docx/ppt/pptx, and PDF restoration in this release.

- [ ] **Step 5: Verify file tests and build**

Run: `npm test -- src/tableUtils.test.ts src/engine/__tests__/reversible.test.ts && npm run build`

Expected: PASS and a production build.

- [ ] **Step 6: Commit**

```bash
git add src/components/FileMode.tsx src/tableUtils.ts src/tableUtils.test.ts src/engine/reversible.ts src/engine/__tests__/reversible.test.ts
git commit -m "feat: add reversible file export and restore"
```

### Task 5: Document and verify the safe AI workflow

**Files:**

- Modify: `docs/README.md`

- [ ] **Step 1: Add safe-use instructions**

Document this exact sequence: choose “可还原替换”, save the map locally, upload only the masked file to AI, then import the AI result plus the local map and supply the same passphrase. State that unknown/missing placeholders require review and that the map must never be uploaded.

- [ ] **Step 2: Run full verification**

Run: `npm test && npm run build`

Expected: all Vitest tests pass and Vite builds successfully.

- [ ] **Step 3: Manually verify the desktop UI**

Fill the example and confirm the banner turns red. Create a reversible result and confirm its visible content has only placeholders. Restore a preserved placeholder with the correct passphrase. Then try a wrong passphrase and a changed placeholder; neither must reveal source data.

- [ ] **Step 4: Commit**

```bash
git add docs/README.md
git commit -m "docs: explain reversible AI workflow"
```

