import clientModule0 from './geometry-lifecycle';
const { claimGeometryLifecycle } = clientModule0;

function claimBrandSidebarGeometry(owner) {
  return claimGeometryLifecycle(owner, 'brand-sidebar-geometry');
}

export default { claimBrandSidebarGeometry };
