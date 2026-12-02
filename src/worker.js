// Compatibility wrapper for legacy callers.
// New code must use src/runtime/worker.js directly.
if (typeof importScripts === 'function') {
  importScripts('runtime/worker.js');
}
