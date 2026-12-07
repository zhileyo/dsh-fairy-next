'use strict';
const defaults = {
  controlTimeoutMs: 10_000, internalTimeoutMs: 12_000, commandRescanMs: 5_000,
  pollIntervalMs: 800, profile: 'web', playwrightCommand: '', browserExecutable: '',
};
const Config = {
  '~standard': {
    version: 1, vendor: 'dsh-fairy-dock',
    validate(input) {
      const value = { ...defaults, ...(input ?? {}) };
      const issues = [];
      if (input != null && (typeof input !== 'object' || Array.isArray(input))) issues.push({ message: '配置必须是对象' });
      for (const [field, min, max] of [['controlTimeoutMs', 100, 120_000], ['internalTimeoutMs', 100, 120_000], ['commandRescanMs', 100, 60_000], ['pollIntervalMs', 100, 60_000]]) {
        if (!Number.isInteger(value[field]) || value[field] < min || value[field] > max) issues.push({ message: `${field} 超出范围`, path: [field] });
      }
      if (typeof value.profile !== 'string' || !/^[\w-]+$/.test(value.profile)) issues.push({ message: 'profile 必须是合法 profile 名称' });
      for (const field of ['playwrightCommand', 'browserExecutable']) {
        if (typeof value[field] !== 'string' || /[\r\n\0]/.test(value[field])) issues.push({ message: `${field} 必须是单个可执行文件路径` });
      }
      return issues.length ? { issues } : { value };
    },
  },
};
module.exports = { Config, defaults };
