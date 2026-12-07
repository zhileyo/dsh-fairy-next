import { readFile, writeFile } from 'node:fs/promises';

const [ids, description, validation, ...files] = process.argv.slice(2);
if (!ids || !description || !validation || !files.length) {
  throw new Error('用法：node tools/record-fix.mjs ID,ID 修复说明 验证说明 文件...');
}
const target = new URL('../audit/fixes.json', import.meta.url);
const ledger = JSON.parse(await readFile(target, 'utf8'));
for (const id of ids.split(',')) {
  const issue = [...ledger.issues, ...ledger.risks].find((entry) => entry.id === id || entry.reportId === id);
  if (!issue) throw new Error(`未知问题：${id}`);
  Object.assign(issue, {
    status: 'fixed',
    files,
    changes: [description],
    validation: [validation],
    limitations: ['现代实现已修复；冻结的旧前端灰度回退保留历史行为，不作为本轮修复验收对象。'],
  });
}
ledger.updatedAt = new Date().toISOString();
await writeFile(target, `${JSON.stringify(ledger, null, 2)}\n`);
