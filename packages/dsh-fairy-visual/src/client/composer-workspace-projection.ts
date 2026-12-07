
function lastVisibleTextNode(node) {
  let textNode = null;
  const visit = (current) => {
    [...(current?.childNodes || [])].forEach((child) => {
      if (child.nodeType === 3) {
        if (child.nodeValue?.trim()) textNode = child;
        return;
      }
      visit(child);
    });
  };
  visit(node);
  return textNode;
}

// 会话页保留最后选定的模式；宿主标签晚到时只更新文字，不隐藏控件。
function syncWorkspaceProjectionMode(projection, sessionLabel) {
  const modeOwner = projection?.querySelector?.('[data-dsh-fairy-composer-mode-control="true"]') || null;
  const button = modeOwner?.querySelector?.('button') || null;
  const text = sessionLabel?.textContent?.trim() || '';
  if (!modeOwner || !button) return false;
  if (!text) return false;
  const textNode = lastVisibleTextNode(button);
  if (!textNode) return false;
  if (textNode.nodeValue !== text) textNode.nodeValue = text;
  if (button.getAttribute('aria-label') !== text) button.setAttribute('aria-label', text);
  const title = sessionLabel.getAttribute?.('title') || text;
  if (button.getAttribute('title') !== title) button.setAttribute('title', title);
  return true;
}

function stripProjectionIdentity(node) {
  if (!node) return;
  node.removeAttribute('id');
  node.querySelectorAll('[id]').forEach((child) => child.removeAttribute('id'));
  // 禁用按钮仍可被读屏读取其项目与模式名称。
  node.removeAttribute('aria-hidden');
  node.removeAttribute('inert');
}

function captureWorkspaceTemplate(workspaceRow) {
  if (!workspaceRow || workspaceRow.hasAttribute('data-dsh-fairy-composer-workspace-projection')) return null;
  const template = workspaceRow.cloneNode(true);
  stripProjectionIdentity(template);
  template.removeAttribute('data-dsh-fairy-composer-workspace');
  template.removeAttribute('data-dsh-fairy-composer-workspace-projection');
  template.querySelectorAll('[data-dsh-fairy-composer-workspace]').forEach((node) => node.removeAttribute('data-dsh-fairy-composer-workspace'));
  return template;
}

// The projection is a disabled visual clone. The official workspace row stays
// the only interactive control surface.
function ensureWorkspaceProjection(stack, workspaceRow, workspaceTemplate, existingProjection) {
  // A real official row always wins. Remove an older fallback before returning
  // so a phase switch cannot leave two visually identical control rows.
  if (workspaceRow) {
    existingProjection?.remove();
    return null;
  }
  if (!stack || !workspaceTemplate) {
    existingProjection?.remove();
    return null;
  }
  if (existingProjection?.isConnected && existingProjection.parentElement === stack) return existingProjection;
  existingProjection?.remove();
  const projection = workspaceTemplate.cloneNode(true);
  projection.setAttribute('data-dsh-fairy-composer-workspace', 'true');
  projection.setAttribute('data-dsh-fairy-composer-workspace-projection', 'true');
  stripProjectionIdentity(projection);
  projection.querySelectorAll('button').forEach((button) => {
    button.disabled = true;
    button.setAttribute('aria-disabled', 'true');
    button.tabIndex = -1;
  });
  stack.appendChild(projection);
  return projection;
}

export default { captureWorkspaceTemplate, ensureWorkspaceProjection, syncWorkspaceProjectionMode };
