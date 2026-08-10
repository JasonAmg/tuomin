// src/engine/dataRisk.test.ts
import { describe, it, expect } from 'vitest';
import { classifyText, type RiskState } from './dataRisk';
import type { MaskSpanDetail } from './types';

/** 构造一个带 risk 的命中片段（用于规则命中场景） */
function span(risk: MaskSpanDetail['risk'], label = '规则命中', ruleId = 'gen.demo'): MaskSpanDetail {
  return { start: 0, end: 4, type: 'custom', ruleId, label, value: 'demo', length: 4, risk };
}

describe('classifyText 关键词判定', () => {
  it('纯文本命中红灯关键词 → red', () => {
    const r = classifyText('这是我们的产品配方，请勿外传');
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('产品配方');
  });

  it('多个红灯关键词全部收集', () => {
    const r = classifyText('客户名单与财务报表均已泄露');
    expect(r.level).toBe('red');
    expect(r.red.hits).toEqual(expect.arrayContaining(['客户名单', '财务报表']));
  });

  it('纯文本命中黄灯关键词 → yellow', () => {
    const r = classifyText('本周销售报表和内部汇报已完成');
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toContain('销售报表');
  });

  it('无命中 → green', () => {
    const r = classifyText('今天天气不错，我们一起去散步');
    expect(r.level).toBe('green');
    expect(r.red.hits).toHaveLength(0);
    expect(r.yellow.hits).toHaveLength(0);
  });

  it('绿灯关键词命中 → green 且记录命中', () => {
    const r = classifyText('这是一篇公开新闻与行业报告');
    expect(r.level).toBe('green');
    expect(r.green.hits).toEqual(expect.arrayContaining(['公开新闻', '行业报告']));
  });

  it('红灯优先于黄灯/绿灯（同时命中时取最高）', () => {
    const r = classifyText('公开新闻里提到了我们的战略规划');
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('战略规划');
  });
});

describe('classifyText 规则命中提升等级', () => {
  it('绿灯文本 + 红灯规则 span → red', () => {
    const r = classifyText('今天天气不错 公开新闻', [span('red', '身份证号', 'gen.idcard')]);
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('身份证号');
  });

  it('绿灯文本 + 黄灯规则 span → yellow', () => {
    const r = classifyText('今天天气不错 公开新闻', [span('yellow', '手机号', 'gen.phone')]);
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toContain('手机号');
  });

  it('黄灯关键词 + 红灯规则 span → red（规则提升等级）', () => {
    const r = classifyText('本周销售报表已完成', [span('red', '涉密文件', 'gen.secret')]);
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('涉密文件');
  });

  it('span.risk 缺省时回退到 rules 反查（idcard 默认 yellow）', () => {
    const spans: MaskSpanDetail[] = [{ start: 0, end: 18, type: 'custom', ruleId: 'gen.idcard', label: '身份证号', value: '11010119900307601X', length: 18 }];
    // 未激活内置库时手动构造风险规则
    const rules = [{ id: 'gen.idcard', risk: 'yellow' as const }] as any;
    const r = classifyText('', spans, rules);
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toContain('身份证号');
  });

  it('空文本与空 span → green 空状态', () => {
    const r = classifyText('');
    expect(r.level).toBe('green');
    expect(r.red.hits).toEqual([]);
    expect(r.yellow.hits).toEqual([]);
    expect(r.green.hits).toEqual([]);
    expect(r.message).toBeTruthy();
  });
});

describe('RiskState 形状', () => {
  it('始终包含 level/red/yellow/green/message', () => {
    const r: RiskState = classifyText('产品配方');
    expect(r).toHaveProperty('level');
    expect(r).toHaveProperty('red.hits');
    expect(r).toHaveProperty('yellow.hits');
    expect(r).toHaveProperty('green.hits');
    expect(typeof r.message).toBe('string');
  });
});

describe('classifyText 直接模式识别（不传 spans）', () => {
  const FULL =
    '客户张三 手机13812345678 身份证11010119900307681X 邮箱alice@example.com ' +
    '银行卡6222021234567890123 地址北京市海淀区中关村大街1号';

  it('用户报告文本（含手机/身份证/邮箱/银行卡/地址/姓名）→ red', () => {
    const r = classifyText(FULL);
    expect(r.level).toBe('red');
    expect(r.message).toBe('检测到红灯数据，不得以任何形式输入公网AI');
    // 关键个人敏感字段应被实际数据模式捕获（身份证/银行卡为红灯，手机/邮箱为黄灯）
    expect(r.red.hits).toEqual(expect.arrayContaining(['11010119900307681X']));
    expect(r.red.hits).toEqual(expect.arrayContaining(['6222021234567890123']));
    expect(r.yellow.hits).toEqual(expect.arrayContaining(['13812345678']));
    expect(r.yellow.hits).toEqual(expect.arrayContaining(['alice@example.com']));
  });

  it('仅手机号 → yellow', () => {
    const r = classifyText('他的联系方式是13812345678，请回拨');
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toContain('13812345678');
  });

  it('仅身份证号 → red', () => {
    const r = classifyText('证件号11010119900307681X已核验');
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('11010119900307681X');
  });

  it('仅银行卡号 → red', () => {
    const r = classifyText('请汇入6222021234567890123这个账户');
    expect(r.level).toBe('red');
    expect(r.red.hits).toContain('6222021234567890123');
  });

  it('仅邮箱 → yellow', () => {
    const r = classifyText('回复我 bob@corp.com 即可');
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toContain('bob@corp.com');
  });

  it('仅地址 → yellow', () => {
    const r = classifyText('发货到上海市浦东新区世纪大道100号');
    expect(r.level).toBe('yellow');
  });

  it('良性文本「超市」不误判为地址红灯', () => {
    const r = classifyText('张三去超市买东西');
    expect(r.level).not.toBe('red');
  });

  it('良性文本「订单号」不误判为地址红灯', () => {
    const r = classifyText('订单号202401010012，请查收');
    expect(r.level).not.toBe('red');
  });

  it('良性文本「知道/思路/道理/报道」不误判为地址红灯', () => {
    expect(classifyText('我知道这件事的来龙去脉').level).not.toBe('red');
    expect(classifyText('他的解题思路很清晰').level).not.toBe('red');
    expect(classifyText('这是一个正确的道理').level).not.toBe('red');
    expect(classifyText('新闻报道了此事').level).not.toBe('red');
  });

  it('带门牌号的真实地址仍判黄（路/道/弄 + 号）', () => {
    expect(classifyText('发货到上海市浦东新区世纪大道100号').level).toBe('yellow');
    expect(classifyText('中关村大街1号请注意查收').level).toBe('yellow');
  });

  it('楼栋/单元/室需前接数字，普通房间词不误判', () => {
    expect(classifyText('请到5栋2单元1201室签收').level).toBe('yellow');
    expect(classifyText('他在教室上课').level).not.toBe('yellow');
    expect(classifyText('会议室已预订').level).not.toBe('yellow');
  });

  it('仅含上下文明示的姓名 → yellow（姓名属于可脱敏的黄灯）', () => {
    const r = classifyText('项目经理诸葛亮');
    expect(r.level).toBe('yellow');
    expect(r.yellow.hits).toEqual(expect.arrayContaining(['经理诸葛亮']));
  });

  it('正常公开文本仍返回 green（不过度误伤）', () => {
    const r = classifyText('今天天气晴朗，我们去公园散步，看到湖里有很多鸭子，孩子们玩得很开心');
    expect(r.level).toBe('green');
    expect(r.red.hits).toHaveLength(0);
    expect(r.yellow.hits).toHaveLength(0);
  });

  it('出现「手机」二字但无真实号码不误判为红', () => {
    const r = classifyText('这部手机外观挺好看的');
    expect(r.level).not.toBe('red');
  });
});
