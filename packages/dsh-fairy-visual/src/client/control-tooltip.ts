import React from 'react';
import { createRoot } from 'react-dom/client';
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';

// 与语音条复用宿主 Tooltip 的浮层、延时和定位，避免提示受控制区裁剪。
export function mountControlTooltip(host: HTMLElement, control: HTMLElement) {
  const container = document.createElement('span');
  container.style.display = 'contents';
  host.appendChild(container);
  const root = createRoot(container);
  const attachControl = (anchor: HTMLSpanElement | null) => {
    if (anchor && control.parentElement !== anchor) anchor.appendChild(control);
  };
  let previousLabel = '';
  return {
    update(label: string) {
      if (label === previousLabel) return;
      previousLabel = label;
      root.render(React.createElement(Tooltip, {
        portal: true,
        label: React.createElement('span', { 'data-dsh-fairy-control-tooltip': 'true' }, label),
      },
        React.createElement('span', {
          ref: attachControl,
          'data-dsh-fairy-tooltip-anchor': 'true',
          style: { display: 'block', width: '100%', height: '100%', pointerEvents: 'auto' },
        })));
    },
    dispose() {
      root.unmount();
      container.remove();
    },
  };
}
