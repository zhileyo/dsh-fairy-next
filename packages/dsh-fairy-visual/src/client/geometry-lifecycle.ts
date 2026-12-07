import clientModule0 from './lifecycle';
const { createLifecycleScope, claimSingleton } = clientModule0;

// Lifecycle: sidebar board geometry
// Owner: document
// Contract: lifecycle-ownership.json#owners[subsystem=sidebar board geometry]

function claimGeometryLifecycle(owner, name) {
  return claimSingleton(owner, name, createLifecycleScope(name));
}

export default { claimGeometryLifecycle };
