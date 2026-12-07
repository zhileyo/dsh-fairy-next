import clientModule0 from './geometry-lifecycle';
const { claimGeometryLifecycle } = clientModule0;

function claimPowerModeGeometry(owner) {
  return claimGeometryLifecycle(owner, 'power-mode-geometry');
}

export default { claimPowerModeGeometry };
