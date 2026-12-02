// Kernel pointer/traversal validation boundary (E9/T-902).
const MAX_PROC_ITER = 4096;

class TraversalError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = 'TraversalError';
    this.info = info;
  }
}

function traversalPtrKey(ptr) {
  return ptr.hi.toString(16).padStart(8, '0') + ptr.lo.toString(16).padStart(8, '0');
}

function validateTraversalPtr(name, ptr, iter, visited) {
  if (typeof diag !== 'undefined') {
    diag.validate_pointer(name, ptr, { align: 8 });
  }

  if (ptr.eq(0)) {
    throw new TraversalError(`${name} is null`, { name, iter, reason: 'null' });
  }
  if (ptr.hi >>> 16 !== 0xffff) {
    throw new TraversalError(`${name} non-canonical kernel pointer`, {
      name, ptr: String(ptr), iter, reason: 'non-canonical',
    });
  }
  if (ptr.lo % 8 !== 0) {
    throw new TraversalError(`${name} unaligned kernel pointer`, {
      name, ptr: String(ptr), iter, reason: 'unaligned',
    });
  }

  const key = traversalPtrKey(ptr);
  if (visited.has(key)) {
    throw new TraversalError(`${name} cycle detected`, {
      name, ptr: String(ptr), iter, reason: 'cycle',
    });
  }
  visited.add(key);
}
