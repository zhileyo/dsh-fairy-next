import clientModule0 from './lifecycle';
const { createLifecycleScope, claimSingleton } = clientModule0;

// Lifecycle: HDD overlay scrollbars
// Owner: document and target scroll node
// Contract: lifecycle-ownership.json#owners[subsystem=HDD overlay scrollbars]

function claimScrollbarLifecycle(documentRef) {
  return claimSingleton(documentRef, 'scrollbars', createLifecycleScope('scrollbars'));
}

export default { claimScrollbarLifecycle };
