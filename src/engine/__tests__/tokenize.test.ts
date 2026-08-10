// src/engine/__tests__/tokenize.test.ts
import { describe, expect, it } from 'vitest';
import { detokenize, tokenize } from '../tokenize';

describe('tokenize', () => {
  const KEY = 'my-secret-key';

  it('相同输入 + 相同密钥得到相同输出', () => {
    expect(tokenize('13812345678', KEY)).toBe(tokenize('13812345678', KEY));
  });

  it('不同密钥得到不同输出', () => {
    expect(tokenize('13812345678', KEY)).not.toBe(tokenize('13812345678', 'other-key'));
  });

  it('detokenize 能还原 tokenize 结果（数字）', () => {
    const original = '13812345678';
    const t = tokenize(original, KEY);
    expect(t).not.toBe(original);
    expect(detokenize(t, KEY)).toBe(original);
  });

  it('detokenize 能还原混合内容（手机号 + 中文 + 英文）', () => {
    const original = '客户张三 phone:13812345678 email:alice@example.com';
    const t = tokenize(original, KEY);
    expect(t).not.toBe(original);
    expect(detokenize(t, KEY)).toBe(original);
  });

  it('保留非字母数字字符位置与内容', () => {
    const original = '2024-08-06 14:30:00';
    const t = tokenize(original, KEY);
    expect(t.replace(/[0-9A-Za-z\u4e00-\u9fff]/g, 'x')).toBe(original.replace(/[0-9A-Za-z\u4e00-\u9fff]/g, 'x'));
    expect(detokenize(t, KEY)).toBe(original);
  });

  it('空密钥直接透传', () => {
    expect(tokenize('abc123', '')).toBe('abc123');
    expect(detokenize('abc123', '')).toBe('abc123');
  });
});
