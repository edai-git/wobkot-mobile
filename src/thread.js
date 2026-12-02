// Compatibility wrapper for legacy callers.
// New code must use src/runtime/thread.js directly.
function loadLegacyThreadRuntime() {
  if (typeof load_script !== 'function') {
    return Promise.reject(new Error('load_script is unavailable for legacy Thread wrapper'));
  }
  return load_script('src/runtime/thread.js');
}
