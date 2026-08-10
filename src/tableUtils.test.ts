// src/tableUtils.test.ts
import { describe, it, expect } from 'vitest';
import type { ColMode } from './engine/types';
import type { MaskOptions } from './engine/masker';
import { guessColModes, maskTable, fullMask, SAMPLE_TYPES, detectHeaderRow } from './tableUtils';

describe('guessColModes', () => {
  it('表头关键词命中（中文）', () => {
    const { modes, hints } = guessColModes(['手机号', '姓名', '备注'], []);
    expect(modes[0]).toBe('mask');
    expect(modes[1]).toBe('mask');
    expect(modes[2]).toBe('mask'); // 无关键词列按全局默认 mask
    expect(hints[0]).toContain('表头');
  });

  it('表头关键词命中（英文/金额）', () => {
    const { modes } = guessColModes(['email', 'address', 'total'], []);
    expect(modes[0]).toBe('mask');
    expect(modes[1]).toBe('mask');
    expect(modes[2]).toBe('mask');
  });

  it('短英文词不误伤（valid/ship/time 不含 id/ip/im，按全局默认 mask）', () => {
    const { modes } = guessColModes(['valid', 'ship', 'time'], []);
    expect(modes[0]).toBe('mask');
    expect(modes[1]).toBe('mask');
    expect(modes[2]).toBe('mask');
  });

  it('内容采样命中（>50%）标 mask', () => {
    const { modes, hints } = guessColModes(['col1'], [
      ['13812345678'],
      ['13912345678'],
    ]);
    expect(modes[0]).toBe('mask');
    expect(hints[0]).toContain('内容采样命中 2/2');
  });

  it('内容采样未命中仍按全局默认 mask', () => {
    const { modes } = guessColModes(['col2'], [['hello'], ['world']]);
    expect(modes[0]).toBe('mask');
  });

  it('内容采样恰 50% 仍按全局默认 mask', () => {
    const { modes } = guessColModes(['col3'], [['13812345678'], ['hello']]);
    expect(modes[0]).toBe('mask');
  });

  it('全局默认下 amount/name 列仍标 mask（采样排除已非必要）', () => {
    const amountCol = guessColModes(['col4'], [['123.45'], ['67.89']]);
    expect(amountCol.modes[0]).toBe('mask');
    const nameCol = guessColModes(['col5'], [['张三'], ['李四']]);
    expect(nameCol.modes[0]).toBe('mask');
  });

  it('无任何命中时全部默认 mask', () => {
    const { modes, hints } = guessColModes(['a', 'b', 'c'], [['x', 'y', 'z']]);
    expect(modes).toEqual({ 0: 'mask', 1: 'mask', 2: 'mask' });
    expect(hints).toEqual({});
  });

  it('SAMPLE_TYPES 不含 amount/name/address', () => {
    expect(SAMPLE_TYPES).not.toContain('amount');
    expect(SAMPLE_TYPES).not.toContain('name');
    expect(SAMPLE_TYPES).not.toContain('address');
  });

  it('仓储/工厂类自由文本列命中规则库 → 标 full（整列打码）', () => {
    const headers = ['区域代号', '区域名称', '厂别', '厂名', '仓库系统别', '仓库系统别名称', '仓库代号', '仓库名称', '备注'];
    const { modes, hints } = guessColModes(headers, []);
    for (let i = 0; i < 8; i++) {
      expect(modes[i], `列${i} ${headers[i]}`).toBe('full');
      expect(hints[i]).toContain('整列打码');
    }
    expect(modes[8]).toBe('mask'); // 无关键词列按全局默认 mask
  });

  it('具体关键词优先于宽泛关键词（区域名称 不被 区域 抢先）', () => {
    const { modes } = guessColModes(['区域名称'], []);
    expect(modes[0]).toBe('full');
  });
});

describe('maskTable', () => {
  const OPTS: MaskOptions = { types: ['phone', 'idcard', 'name'], mode: 'mask', custom: [] };

  it('全量行处理：keep 列原样、mask 列整格掩码、replace 列整格替换', () => {
    const rows = [
      ['手机号', '姓名', '备注'],
      ['13812345678', '张三', '普通备注'],
      ['13912345678', '李四', '另一行'],
    ];
    const colModes: Record<number, ColMode> = { 0: 'mask', 1: 'replace', 2: 'keep' };
    const res = maskTable(rows, colModes, OPTS);
    expect(res.rows[0]).toEqual(['手机号', '姓名', '备注']); // 表头原样
    expect(res.rows[1][0]).toBe('***********'); // mask 整格打码
    expect(res.rows[1][1]).not.toBe('张三'); // replace 整格 tokenize
    expect(res.rows[1][2]).toBe('普通备注');
    expect(res.rows[2][0]).toBe('***********');
    expect(res.rows[2][2]).toBe('另一行');
  });

  it('返回总替换处数 count 正确', () => {
    const rows = [
      ['手机号', '身份证'],
      ['13812345678', '11010119900307601X'],
      ['13912345678', '11010119900307602X'],
    ];
    const colModes: Record<number, ColMode> = { 0: 'mask', 1: 'mask' };
    const res = maskTable(rows, colModes, OPTS);
    expect(res.count).toBe(4); // 2 行 × 2 列各命中 1 处
  });

  it('表头行即使列配置为 mask 也不被掩码', () => {
    const rows = [['手机号'], ['13812345678']];
    const colModes: Record<number, ColMode> = { 0: 'mask' };
    const res = maskTable(rows, colModes, OPTS);
    expect(res.rows[0][0]).toBe('手机号');
  });

  it('未配置列按全局默认掩码（命中规则即脱敏）', () => {
    const rows = [['h'], ['13812345678']];
    const res = maskTable(rows, {}, OPTS);
    expect(res.rows[1][0]).toBe('138****5678'); // 未配置列走敏感类型局部脱敏
    expect(res.count).toBe(1);
  });

  it('keep 列不参与计数', () => {
    const rows = [['手机号', 'x'], ['13812345678', '13812345678']];
    const colModes: Record<number, ColMode> = { 0: 'mask', 1: 'keep' };
    const res = maskTable(rows, colModes, OPTS);
    expect(res.count).toBe(1);
  });

  it('replace 列对任意非空单元格整格 tokenize（不同原始值 → 不同伪值）', () => {
    const rows = [
      ['仓库系统别'],
      ['WH01'],
      ['WH02'],
      ['WH01'], // 相同原始值应得到相同伪值
    ];
    const colModes: Record<number, ColMode> = { 0: 'replace' };
    const res = maskTable(rows, colModes, { ...OPTS, mode: 'replace' });
    expect(res.rows[0]).toEqual(['仓库系统别']);
    expect(res.rows[1][0]).not.toBe('WH01');
    expect(res.rows[2][0]).not.toBe('WH02');
    expect(res.rows[1][0]).toBe(res.rows[3][0]); // 相同输入 → 相同输出
    expect(res.rows[1][0]).not.toBe(res.rows[2][0]); // 不同输入 → 不同输出
    expect(res.count).toBe(3); // 3 个非空单元格各计 1 处
  });

  it('replace 列对命中规则的单元格也整格 tokenize（不再局部替换）', () => {
    const rows = [
      ['姓名'],
      ['张三'],
      ['李四'],
    ];
    const colModes: Record<number, ColMode> = { 0: 'replace' };
    const res = maskTable(rows, colModes, { ...OPTS, mode: 'replace' });
    expect(res.rows[1][0]).not.toBe('张三');
    expect(res.rows[2][0]).not.toBe('李四');
  });

  it('full 整列打码：保持长度替换为 *，按非空单元格计 1 处，表头原样', () => {
    const rows = [
      ['仓库名称', '厂名'],
      ['华东中心仓', '一厂'],
      ['', '二厂'],
    ];
    const colModes: Record<number, ColMode> = { 0: 'full', 1: 'full' };
    const res = maskTable(rows, colModes, OPTS);
    expect(res.rows[0]).toEqual(['仓库名称', '厂名']); // 表头不处理
    expect(res.rows[1][0]).toBe('*****'); // 华东中心仓 → 5 个汉字 → 5 个 *
    expect(res.rows[1][1]).toBe('**'); // 一厂 → 2 个 *
    expect(res.rows[2][0]).toBe(''); // 空串原样
    expect(res.rows[2][1]).toBe('**');
    expect(res.count).toBe(3); // 3 个非空单元格
  });

  it('headerRowIndex 指向非首行时，该行原样保留且其上方行参与脱敏', () => {
    const rows = [
      ['Report Title'],
      ['手机号', '姓名'],
      ['13812345678', '张三'],
    ];
    const colModes: Record<number, ColMode> = { 0: 'mask', 1: 'replace' };
    const res = maskTable(rows, colModes, OPTS, 1);
    expect(res.rows[1]).toEqual(['手机号', '姓名']); // 指定表头行原样
    expect(res.rows[2][0]).toBe('***********'); // mask 列整格打码
    expect(res.rows[2][1]).not.toBe('张三'); // replace 列整格 tokenize
    // 大标题行（row0）作为数据行参与处理；mask 列统一整格打码
    expect(res.rows[0][0]).toBe('************');
  });
});

describe('fullMask', () => {
  it('保持长度逐码位替换为 *', () => {
    expect(fullMask('华东中心仓')).toBe('*****');
    expect(fullMask('A1')).toBe('**');
  });
  it('空串原样返回', () => {
    expect(fullMask('')).toBe('');
  });
});

describe('detectHeaderRow', () => {
  it('第一行就是列名时返回 0', () => {
    const rows = [
      ['年月', '区域代号', '区域名称'],
      ['2024-01', 'A001', '华东'],
    ];
    expect(detectHeaderRow(rows)).toBe(0);
  });

  it('第一行是大标题、第二行是列名时返回 1', () => {
    const rows = [
      ['存货明细表'],
      ['年月', '区域代号', '区域名称', '厂别', '厂名', '仓库系统别', '仓库系统别名称', '仓库代号', '仓库名称', '料品代号', '料品名称', '规格'],
      ['2024-01', 'A001', '华东', 'F1', '一厂', 'W01', '主仓', 'WH01', '中心仓', 'P001', '螺丝', 'M6'],
    ];
    expect(detectHeaderRow(rows)).toBe(1);
  });

  it('空行或不足两行时默认 0', () => {
    expect(detectHeaderRow([])).toBe(0);
    expect(detectHeaderRow([['仅一行']])).toBe(0);
  });
});
