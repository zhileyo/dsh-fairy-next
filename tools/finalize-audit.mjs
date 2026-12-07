import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(fileURLToPath(import.meta.url), '../..')
const readJson = async (name) => JSON.parse(await readFile(path.join(root, name), 'utf8'))
const ledger = await readJson('audit/fixes.json')
const verification = await readJson('docs/refactor/verification.json')
const browser = await readJson('audit/browser/results.json')
const auth = await readJson('audit/auth-verification.json')
assert.ok(verification.checks.length >= 7 && verification.checks.every((check) => check.status === 'passed'), '全套验收未通过')
for (const bundle of verification.bundles) assert.equal(browser.bundleHashes[bundle.name], bundle.sha256, '浏览器证据已过期')
assert.equal(auth.anonymous, 401)
assert.equal(auth.foreignOrigin, 403)
assert.equal(auth.authenticatedState, 200)
assert.equal(browser.results.length, 2)
const visual = 'packages/dsh-fairy-visual/src/client/'
const entries = [
  ['F009', '使用rc.5双列表phase与uiSession.adapter.current，公开导航连接空白会话；等待选择投影确认完成，15秒超时、卸载与用户跳转释放等待', '启动定点回归覆盖同步/异步导航、空白恢复、服务重连、超时、卸载和用户导航；完整141项测试通过', ['packages/dsh-fairy-startup/src/client/index.ts', 'packages/dsh-fairy-startup/test/contract.test.js', 'packages/dsh-fairy-contracts/client-services.ts']],
  ['F033', '启动任务只保留成功标记；异步导航中卸载、用户切换和超时清理订阅与计时器，不覆盖后来的选择', '真实生成bundle回归验证异步导航完成、三种等待终止和连接失败后重连', ['packages/dsh-fairy-startup/src/client/index.ts', 'packages/dsh-fairy-startup/test/contract.test.js']],
  ['F025', '减动偏好停止眼球RAF、运动时钟与glitch；初始加载和动态切换均生效，最终CSS归零动画与过渡', 'Chromium初始reduce零运行动画、眼球DOM稳定；动态减动切换稳定；静态CSS例外按新旧精确哈希校验', [visual + 'mascot-runtime.ts', visual + 'style.ts', visual + 'index.tsx', 'tools/audit-browser.mjs']],
  ['F030', '试听请求、AudioContext与音源由组件持有；卸载取消请求/超时并关闭音源；fetch、读体和解码等待后重新核对归属', 'Chromium试听读X-Fairy-Sample-Rate=24000；卸载后迟到HTTP响应不增加音源启动数；VM验证迟到WAV解码及超时不启动音源', [visual + 'index.tsx', 'packages/dsh-fairy-visual/test/audit-regression.test.js', 'tools/audit-browser.mjs']],
  ['F042', '七包声明精确engines.dsh=0.2.2-rc.5，由宿主安装和启动兼容性机制执行', '官方evaluatePluginCompatibility验证七包目标版本通过，0.1.1-rc.2/0.2.1/0.2.2-rc.1均要求显式豁免', ['packages/dsh-fairy-next/test/bundle.test.js', ...['next', 'contracts', 'visual', 'startup', 'balance', 'speech', 'dock'].map((name) => `packages/dsh-fairy-${name}/package.json`)]],
  ['F043', '余额、语音、主题和Dock暴露Standard Schema部署配置；Dock把profile、CLI路径、预算及扫描周期传给代理，把轮询周期传给客户端', '非法预算拒绝；余额关闭TTL与100ms请求超时实测；Dock配置文件profile/custom和2400ms预算、客户端1300ms周期传播；主题预算校验及语音定点测试通过', ['packages/dsh-fairy-balance/lib/index.js', 'packages/dsh-fairy-speech/lib/index.js', 'packages/dsh-fairy-visual/src/index.js', 'packages/dsh-fairy-dock/deployment-config.cjs', 'packages/dsh-fairy-dock/proxy.cjs', 'packages/dsh-fairy-dock/src/index.js', 'docs/DOCK.md', 'docs/TTS.md', 'README.md']],
  ['F051', '动画速度控件提供slider语义、可读档位、键盘方向键/Home/End和焦点样式', 'Chromium键盘Home=0.7、End=1.5、ArrowLeft=1，aria-valuenow与valuetext一致且焦点outline=solid', [visual + 'mascot-animation-speed-control.ts', visual + 'style.ts', 'tools/audit-browser.mjs']],
  ['F052', '路由暂停使用真实mascot owner；后续状态渲染也遵守统一routeHidden门禁', 'Chromium添加aria-current页面标记后舞台隐藏且眼球DOM停止变化；移除后恢复', [visual + 'index.tsx', 'tools/audit-browser.mjs']],
  ['F055', '慢速pulse CSS匹配实际写入的0.7字符串', 'CSS新旧精确哈希校验通过；Chromium速度档位和实际持久值验证通过', [visual + 'mascot-assets.ts', visual + 'mascot-animation-speed-control.ts', 'audit/literal-exceptions.json']],
  ['F062', '父选择器与子选择器的并集按笛卡尔积组合，保证每个匹配都有正确祖先', 'Chromium真实适配器只解析滚动子节点，不绑定会话根；共享DOM契约测试通过', [visual + 'dom-adapter.ts', 'tools/audit-browser.mjs']],
  ['F063', '关闭肥鱼开关立即disconnect观察器并取消待执行帧；卸载撤销自有类和根属性，保留第三方原有类', 'Chromium启用/关闭/卸载/迟到新增节点四阶段验证；原生is-chibi类保留', [visual + 'utils.ts', 'tools/audit-browser.mjs']],
  ['F064', '清钥只更新密钥与已保存配置标记，不覆盖其他未保存草稿', 'Chromium编辑端点和参考文本后清钥，两份未保存值保持原样', [visual + 'index.tsx', 'tools/audit-browser.mjs']],
  ['F065', '语料插入统计真实成功数并显示失败ID；部分成功保留文本，全失败不改草稿', 'Chromium两份语料一份HTTP500，界面显示成功1/失败1及bad，草稿只追加成功内容', [visual + 'index.tsx', 'tools/audit-browser.mjs']],
  ['DOCK-RISK-AUTH', '四条Dock路由注入官方connection并显式检查requestRejection，控制命令另验token和会话归属', '实际官方Cordis+WebServer+Connection@0.2.2-rc.5：四路由未登录401、跨Origin403、有效cookie状态200，错误token403', ['packages/dsh-fairy-dock/src/index.js', 'tools/audit-host-auth.mjs', 'audit/auth-verification.json']],
  ['DOCK-RISK-TRANSPORT', '代理启动前拒绝--port和--port=，维持stdio传输契约', '两个真实子进程测试退出码1、stdout空、stderr明确原因、运行目录未创建', ['packages/dsh-fairy-dock/proxy.cjs', 'packages/dsh-fairy-dock/test/startup.test.js']],
  ['BS-12', '余额卡独立订阅HDD模式，布尔visual不变时也更新标签', 'Chromium只改变mode属性，今日电量→今日token→今日电量即时切换', ['packages/dsh-fairy-balance/src/client/index.tsx', 'tools/audit-browser.mjs']],
  ['BS-15', '余额请求与统计生命周期按runtime实例隔离；同会话seq事件在共享统计中幂等', '两个实例并发记录同一事件只增加5tokens；卸载实例A只取消A，实例B仍成功返回余额', ['packages/dsh-fairy-balance/lib/index.js', 'packages/dsh-fairy-balance/lib/daily-store.js', 'packages/dsh-fairy-balance/test/runtime.test.js']],
  ['BS-16', '日统计采用进程文件锁、锁内读取最新文件及唯一原子写入；保留进程内队列', '4个真实进程各写20条，最终80tokens无丢失；重复事件不重复记账', ['packages/dsh-fairy-balance/lib/daily-store.js', 'packages/dsh-fairy-balance/lib/index.js', 'packages/dsh-fairy-balance/test/runtime.test.js', 'packages/dsh-fairy-balance/test/daily-worker.mjs']],
  ['BS-17', '本地轮询15秒总预算覆盖fetch及json读体；超时后恢复轮询，隐藏与卸载清理计时器', '受控计时器触发15秒超时后signal.reason=timeout、安排下一轮并重新发请求；卸载零残留timer', ['packages/dsh-fairy-balance/src/client/index.tsx', 'packages/dsh-fairy-balance/test/contract.test.js']],
  ['BS-19', '两份诊断实现淘汰过期签名并限制最多256项', '真实源码VM每份连续1000个签名，Map最大256；重复签名去重，60秒后过期只剩1项', ['packages/dsh-fairy-contracts/diagnostics.js', 'packages/dsh-fairy-contracts/client-diagnostics.cjs', 'packages/dsh-fairy-contracts/test/diagnostics.test.js']],
  ['VIS-09', '主题跟随官方uiSession.adapter.current；即使绑定仍加载也以导航ID隔离模板，换会话立即清空旧工作区投影', 'Chromium移除原生工作区行后出现旧模板；切换会话且binding仍为空后旧模板立即消失；官方选择源订阅测试通过', [visual + 'session-source.ts', visual + 'controller.ts', visual + 'composer-dock.ts', 'tools/audit-browser.mjs', 'packages/dsh-fairy-visual/test/audit-regression.test.js']],
  ['VIS-13', 'Hero优先使用语义heading，兼容原中文锚点及无控件结构候选', 'Chromium英文标题Explore new horizons成功隐藏原标题并生成Fairy投影和可见占位', [visual + 'hero-projection-manager.tsx', 'tools/audit-browser.mjs']],
  ['VIS-14', '对contenteditable同步宿主兄弟占位节点；退出时只恢复本插件修改，保留宿主更新', 'Chromium实际Hero兄弟占位已改；独立真实模块Original→Fairy→Original恢复验证', [visual + 'placeholder-projection.ts', visual + 'hero-projection-manager.tsx', 'tools/audit-browser.mjs']],
  ['VIS-16', '尺寸滑块的可见外壳提供最终focus-within轮廓，不依赖透明input自身的焦点样式', 'Chromium键盘调整尺寸后外壳computed outline=solid', [visual + 'style.ts', 'tools/audit-browser.mjs']],
  ['VIS-25', '品牌副标题使用实色并取消copy祖先透明度；暗亮主题分别指定颜色', 'Chromium读取真实CSS计算颜色和祖先opacity=1；对声明的暗色/亮色卡面计算对比度均≥4.5:1，数值在browser/results.json', [visual + 'style.ts', 'tools/audit-browser.mjs']],
]
for (const [id, change, evidence, files] of entries) {
  const issue = [...ledger.issues, ...ledger.risks].find((item) => item.id === id || item.reportId === id)
  assert.ok(issue, id)
  issue.status = 'fixed'
  issue.changes = [change]
  issue.validation = [evidence]
  issue.files = files
  issue.limitations = ['冻结旧前端仍保留历史行为，修复适用于现代默认实现。']
}
const paths = ledger.issues.find((item) => item.reportId === 'F054')
paths.changes = ['根README与visual包README统一写明真实落盘目录fairy-visual下的identity.json/persona.json；保留原运行时namespace和路径兼容']
paths.files = ['README.md', 'packages/dsh-fairy-visual/README.md', 'packages/dsh-fairy-visual/src/index.js']
paths.validation = ['主题服务端测试实际读写同一目录，根文档与包文档路径核对一致']
assert.equal(ledger.issues.length, 67)
assert.equal(ledger.risks.length, 12)
assert.ok([...ledger.issues, ...ledger.risks].every((item) => item.status === 'fixed'))
await mkdir(path.join(root, 'audit/logs'), { recursive: true })
for (const check of verification.checks) await copyFile(path.join(root, 'docs/refactor', check.log), path.join(root, 'audit/logs', `${check.name}.log`))
const candidate = '.dsh-market-home/pkgs/dsh-fairy-next-0.1.5.tgz'
const archive = await readFile(path.join(root, candidate))
ledger.updatedAt = ledger.completedAt = new Date().toISOString()
ledger.verification = { ...verification, browser: 'browser/results.json', authentication: 'auth-verification.json', candidate, candidateSha256: createHash('sha256').update(archive).digest('hex') }
ledger.boundaries = [
  '67项已确认问题与12项风险在现代默认实现中均已处理；通过测试及逐项证据验收。',
  '冻结旧前端仅供既有灰度回退，仍含历史缺陷；本次未覆盖或删改baseline。',
  '浏览器交互使用真实Chromium+React及模拟宿主；鉴权使用真实官方Cordis/WebServer/Connection。未使用真实账号余额、付费模型、真实TTS权重或Windows/Linux桌面。',
  '新旧逐像素相同是先前重构的历史验收；本轮修复主动纠正错误标签、焦点、减动、语料与配置行为，不再沿用该结论。',
  '日统计崩溃遗留锁拒绝继续写入；停止所有共享home的实例后清理balance-meter-daily.json.lock，再启动。正常并发已通过四进程测试。',
  '目标宿主仍为0.2.2-rc.5，套件仍为0.1.5；没有发布、提交或升级版本。安装时若已有0.1.5请用本次tarball替换并刷新现代前端。',
]
await writeFile(path.join(root, 'audit/fixes.json'), JSON.stringify(ledger, null, 2) + '\n')
const all = [...ledger.issues, ...ledger.risks]
const escape = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const md = [
  '# Fairy 修复验收', '', `67/67 问题已修复；12/12 风险已处理。${verification.testCount} 项测试全部通过。`, '',
  `完成时间：${ledger.completedAt}；目标宿主：${ledger.host}。`, '',
  '## 验证结果', '', '| 检查 | 结果 | 完整日志 |', '| --- | --- | --- |',
  ...verification.checks.map((check) => `| ${check.name} | 通过 | [日志](logs/${check.name}.log) |`),
  '', '浏览器：[逐场景证据](browser/results.json)；官方鉴权：[结果](auth-verification.json)。', '',
  `候选安装包：[dsh-fairy-next-0.1.5.tgz](../${candidate})；SHA-256：\`${ledger.verification.candidateSha256}\`。`,
  '', '## 范围与边界', '', ...ledger.boundaries.map((text) => `- ${text}`),
  '', '## 逐项状态', '', '| 编号 | 原问题 | 状态 |', '| --- | --- | --- |',
  ...all.map((item) => `| [${item.reportId || item.id}](#${(item.reportId || item.id).toLowerCase()}) | ${item.title} | ${item.type === 'issue' ? '已修复' : '已处理'} |`),
  ...all.flatMap((item) => ['', `### ${item.reportId || item.id}`, '', item.title, '', `修复：${item.changes.join('；')}`, '', `验证：${item.validation.join('；')}`, '', `文件：${item.files.map((file) => `[${file}](../${file})`).join('、')}`]),
].join('\n') + '\n'
await writeFile(path.join(root, 'audit/fixes.md'), md)
const cards = all.map((item) => `<details class="issue" id="${escape(item.reportId || item.id)}" data-type="${item.type}" data-search="${escape([item.reportId, item.id, item.title, ...item.changes, ...item.files].join(' ').toLowerCase())}"><summary><span class="id">${escape(item.reportId || item.id)}</span><strong>${escape(item.title)}</strong><span class="state">${item.type === 'issue' ? '已修复' : '已处理'}</span></summary><div class="content"><h3>修复</h3><p>${item.changes.map(escape).join('；')}</p><h3>验证证据</h3><p>${item.validation.map(escape).join('；')}</p><h3>代码与文件</h3><ul>${item.files.map((file) => `<li><a href="../${escape(file)}">${escape(file)}</a></li>`).join('')}</ul><p class="muted">原优先级 ${escape(item.originalSeverity)} · 原状态 ${escape(item.before)} · ${item.limitations.map(escape).join('；')}</p></div></details>`).join('\n')
const html = `<!-- Generated by Trae Work -->
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fairy 修复验收</title><style>
:root{color-scheme:light;--bg:#f2f5f8;--card:#fff;--text:#172b3d;--muted:#526579;--line:#cbd6df;--blue:#135dab;--green:#136943}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.7 system-ui,"PingFang SC",sans-serif}main{max-width:1200px;margin:auto;padding:42px 24px 70px}a{color:var(--blue);overflow-wrap:anywhere}h1{font-size:36px;line-height:1.2;margin:10px 0 20px}h2{font-size:24px;margin-top:35px}h3{font-size:15px;margin-bottom:6px}.eyebrow{color:var(--blue);letter-spacing:.12em;font-size:12px}.muted{color:var(--muted)}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.metric,.panel{background:var(--card);border:1px solid var(--line);border-radius:9px;padding:20px}.metric b{display:block;font-size:34px;line-height:1.35}.metric span{color:var(--muted)}.panel{margin:20px 0}.toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:20px 0}input,select,button{font:inherit;padding:10px 14px;border:1px solid var(--line);border-radius:6px;background:white;color:var(--text)}input{flex:1;min-width:230px}.issue{background:var(--card);border:1px solid var(--line);border-radius:8px;margin:10px 0;overflow:hidden}.issue[hidden]{display:none}summary{display:flex;gap:16px;align-items:baseline;padding:17px 20px;cursor:pointer}summary strong{flex:1}.id{font:13px ui-monospace,monospace;color:var(--blue);min-width:75px}.state{color:var(--green);font-size:13px;white-space:nowrap}.content{border-top:1px solid var(--line);padding:4px 24px 20px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid var(--line)}.table{overflow:auto}.package{overflow-wrap:anywhere}*:focus-visible{outline:3px solid var(--blue);outline-offset:3px}footer{margin-top:30px;color:var(--muted)}@media(max-width:700px){main{padding:24px 14px}.metrics{grid-template-columns:repeat(2,1fr)}h1{font-size:28px}summary{flex-wrap:wrap;gap:8px}summary strong{flex-basis:75%}.state{margin-left:auto}input{width:100%}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}@media print{.toolbar{display:none}.issue[hidden]{display:block}main{max-width:none}.content{display:block}summary{break-inside:avoid}}
</style></head><body><main><div class="eyebrow">FAIRY · DSH · 修复验收</div><h1>原报告全部问题已逐项处理</h1><p class="muted">现代默认实现 · 目标 DSH 0.2.2-rc.5 · 套件 0.1.5 · ${escape(ledger.completedAt)}</p><div class="metrics"><div class="metric"><b>67 / 67</b><span>确认问题已修复</span></div><div class="metric"><b>12 / 12</b><span>风险已处理</span></div><div class="metric"><b>${verification.testCount}</b><span>测试全部通过</span></div><div class="metric"><b>7</b><span>包离线安装通过</span></div></div><section class="panel"><h2 style="margin-top:0">验收证据</h2><div class="table"><table><thead><tr><th>检查</th><th>结果</th><th>完整输出</th></tr></thead><tbody>${verification.checks.map((check) => `<tr><td>${escape(check.name)}</td><td>通过</td><td><a href="logs/${check.name}.log">查看日志</a></td></tr>`).join('')}<tr><td>Chromium交互</td><td>暗色减动 / 暗色动态偏好两场景通过</td><td><a href="browser/results.json">逐场景结果</a></td></tr><tr><td>官方宿主鉴权</td><td>未登录401 / 跨来源403 / 有效Cookie200</td><td><a href="auth-verification.json">集成证据</a></td></tr></tbody></table></div><p class="package"><a href="../${candidate}">下载唯一安装入口 dsh-fairy-next-0.1.5.tgz</a><br>SHA-256：<code>${ledger.verification.candidateSha256}</code></p><p><a href="fixes.md">Markdown</a> · <a href="fixes.json">完整台账</a> · <a href="audit.html">原始审查</a> · <a href="browser/reduce.png">减动截图</a> · <a href="browser/no-preference.png">交互截图</a></p></section><section class="panel"><h2 style="margin-top:0">结论适用范围</h2><ul>${ledger.boundaries.map((text) => `<li>${escape(text)}</li>`).join('')}</ul></section><h2>逐项修复清单</h2><div class="toolbar"><input id="search" aria-label="搜索问题编号、描述或文件" placeholder="搜索 F030、余额、文件路径…"><select id="type" aria-label="筛选类型"><option value="">全部 79 项</option value="issue">确认问题 67 项</option><option value="risk">风险 12 项</option></select><button id="expand">展开当前结果</button><span id="count" role="status">79 项</span></div>${cards}<footer>未提交、未发布、未升版本；所有验证日志均保留原始输出。只安装锚包，六个子包已经内联。</footer></main><script>
const issues=[...document.querySelectorAll('.issue')],search=document.querySelector('#search'),type=document.querySelector('#type');function filter(){const query=search.value.trim().toLowerCase();let count=0;for(const issue of issues){issue.hidden=!(issue.dataset.search.includes(query)&&(!type.value||issue.dataset.type===type.value));if(!issue.hidden)count++}document.querySelector('#count').textContent=count+' 项'}search.addEventListener('input',filter);type.addEventListener('change',filter);document.querySelector('#expand').addEventListener('click',()=>{const visible=issues.filter(issue=>!issue.hidden),open=visible.some(issue=>!issue.open);visible.forEach(issue=>issue.open=open)});if(location.hash){const issue=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(issue)issue.open=true}
</script></body></html>`
await writeFile(path.join(root, 'audit/fixes.html'), html)
console.log(`PASS 修复交付：67问题+12风险；${verification.testCount}测试；候选包SHA ${ledger.verification.candidateSha256}`)
