/** contenteditable 的可见占位由宿主兄弟节点绘制，必须与属性一起恢复。 */
export function createPlaceholderProjection() {
  let node: Element | null = null
  let original = ''
  let applied = ''
  const restore = () => {
    if (node && node.textContent === applied) node.textContent = original
    node = null
  }
  return {
    set(editor: Element, text: string) {
      const next = editor.matches('textarea,input') ? null
        : editor.parentElement?.querySelector('[data-composer-placeholder]') ?? null
      if (next !== node) { restore(); node = next; original = node?.textContent ?? '' }
      if (node) {
        if (node.textContent !== applied && node.textContent !== original) original = node.textContent ?? ''
        applied = text
        if (node.textContent !== text) node.textContent = text
      }
    },
    restore,
  }
}
