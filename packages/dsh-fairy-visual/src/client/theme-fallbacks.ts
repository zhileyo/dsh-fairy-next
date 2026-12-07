/** 沿用当前宿主色板补齐 Fairy 未覆盖的组件 token，避免宿主主题与皮肤主题交叉时混色。 */
export function injectThemeFallbacks() {
  if (typeof document === 'undefined' || !document.styleSheets || typeof CSSStyleRule === 'undefined') return () => {};
  const light = new Map<string, string>();
  const dark = new Map<string, string>();
  for (const sheet of [...document.styleSheets]) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of [...rules]) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const palette = rule.selectorText === 'body' ? light
        : rule.selectorText === 'body[data-ds-dark-theme]' ? dark : null;
      if (!palette) continue;
      for (const name of [...rule.style]) {
        if (/^--dsw-(static|alias|specific)-/.test(name)) palette.set(name, rule.style.getPropertyValue(name));
      }
    }
  }
  if (!light.size || !dark.size) return () => {};
  const node = document.createElement('style');
  node.setAttribute('data-dsh-fairy-theme-fallbacks', '');
  // 原有 Fairy 的 !important 皮肤仍优先；这里仅给遗漏项提供同主题的官方值。
  node.textContent = ['light', 'dark'].map((mode) => {
    const values = mode === 'light' ? light : new Map([...light, ...dark]);
    return `html[data-dsh-fairy-visual][data-dsh-fairy-theme="${mode}"] body{${[...values].map(([name, value]) => `${name}:${value};`).join('')}}`;
  }).join('\n');
  document.head.appendChild(node);
  return () => node.remove();
}
