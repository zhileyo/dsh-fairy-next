import speed from '../../packages/dsh-fairy-visual/src/client/mascot-animation-speed-control'
import { createPlaceholderProjection } from '../../packages/dsh-fairy-visual/src/client/placeholder-projection'
import adapter from '../../packages/dsh-fairy-visual/src/client/dom-adapter'
import { createDocumentModeProjection } from '../../packages/dsh-fairy-visual/src/client/utils'
import scale from '../../packages/dsh-fairy-visual/src/client/mascot-scale-control'
window.fairyAuditHelpers = { speed, scale, createPlaceholderProjection, adapter, createDocumentModeProjection }
