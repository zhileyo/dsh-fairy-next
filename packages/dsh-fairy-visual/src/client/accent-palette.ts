// 仅提取已有的强调色；金属侧栏、蓝黑底色、眼徽与多色光晕保留原有材质。
export function withAccentTokens(css: string) {
  return css
    .replace(/#(?:62d4ff|38bdf8|61d7ff|8cddff|227ea6|17608a|0f78b8)\b/gi,
      (color) => `var(--dsh-fairy-accent,${color})`)
    .replace(/#1688ce\b/gi, 'var(--dsh-fairy-accent-fill,#1688ce)')
    .replace(/#2aa9e8\b/gi, 'var(--dsh-fairy-accent-hover,#2aa9e8)')
    .replace(/rgba\((126,220,255|100,210,255|97,215,255|56,189,248|34,126,166|32,111,149|32,91,122),/g,
      (_color, rgb) => `rgba(var(--dsh-fairy-accent-rgb,${rgb}),`);
}

const palettes = [
  { id: 'mist-silver', dark: '#bdc7d5', darkRgb: '189,199,213', darkHover: '#d0d8e2', light: '#526377', lightRgb: '82,99,119', lightHover: '#435366' },
  { id: 'soft-lilac', dark: '#b8b3e6', darkRgb: '184,179,230', darkHover: '#cac6ef', light: '#5f5593', lightRgb: '95,85,147', lightHover: '#51467f' },
];

export const ACCENT_PALETTE_CSS = palettes.map((palette) => {
  const scope = `html[data-dsh-fairy-visual][data-dsh-fairy-accent="${palette.id}"]`;
  return `
${scope} body{
--dsh-fairy-accent:${palette.dark};
--dsh-fairy-accent-rgb:${palette.darkRgb};
/* 宿主夜间主按钮用深色前景，日间用白色前景，填充色须随之反转。 */
--dsh-fairy-accent-fill:${palette.dark};
--dsh-fairy-accent-hover:${palette.darkHover};
--dsw-alias-brand-primary:var(--dsh-fairy-accent)!important;
--dsw-alias-brand-text:var(--dsh-fairy-accent)!important;
--dsw-alias-link:var(--dsh-fairy-accent)!important;
--dsw-alias-border-selected:var(--dsh-fairy-accent)!important;
--dsw-alias-button-primary-fill:var(--dsh-fairy-accent-fill)!important;
--dsw-alias-button-primary-hover:var(--dsh-fairy-accent-hover)!important;
}
${scope}[data-dsh-fairy-theme="light"] body{
--dsh-fairy-accent:${palette.light};
--dsh-fairy-accent-rgb:${palette.lightRgb};
--dsh-fairy-accent-fill:${palette.light};
--dsh-fairy-accent-hover:${palette.lightHover};
}
`;
}).join('\n') + `
/* 当前宿主用语义标记标识设置浮层，底色与主页面共用 base，避免依赖构建类名。 */
html[data-dsh-fairy-visual][data-dsh-fairy-theme] [role="dialog"][data-shortcut-modal="settings"]{
background:var(--dsw-alias-bg-base)!important;
}
html[data-dsh-fairy-visual] .dsh-fairy-settings-tabs{
background:var(--dsw-alias-bg-base);
}
`;
