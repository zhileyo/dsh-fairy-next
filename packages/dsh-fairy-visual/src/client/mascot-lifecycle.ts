import clientModule0 from './lifecycle';
const { createLifecycleScope, claimSingleton } = clientModule0;

// Lifecycle: Fairy mascot runtime
// Owner: stage node
// Contract: lifecycle-ownership.json#owners[subsystem=Fairy mascot runtime]

function claimMascotLifecycle(stageNode) {
  return claimSingleton(stageNode, 'mascot-runtime', createLifecycleScope('mascot-runtime'));
}

export default { claimMascotLifecycle };
