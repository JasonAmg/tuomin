// src/rules/builtin/index.ts
// 静态导入四个内置库 JSON（Vite resolveJsonModule），供 libraryManager 使用。
// 内置库随包发布、只读；升级时被新包覆盖，无用户数据丢失风险。
import general from './general.json';
import finance from './finance.json';
import it from './it.json';
import hr from './hr.json';
import type { RuleLibrary } from '../../engine/types';

export const BUILTIN_LIBRARIES: RuleLibrary[] = [general, finance, it, hr] as RuleLibrary[];
