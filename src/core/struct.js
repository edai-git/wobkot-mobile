// Registry boundary for Struct definitions. Struct itself remains in
// userland.js until the compatibility wrapper can be removed.
function createStructRegistry() {
  return new Map();
}
