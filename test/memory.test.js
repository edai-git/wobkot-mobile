// Unit test extracted core memory lifecycle contract (T-901/E8 regression).
const fs = require('fs');
const vm = require('vm');

const sandbox = {
  ArrayBuffer,
  Uint8Array,
  logger: { debug: () => {} },
};
sandbox.ArrayBuffer.prototype.data = function () { return {}; };
sandbox.ArrayBuffer.from = (addr, len) => new ArrayBuffer(len < 0 ? 0 : len);
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(__dirname + '/../src/core/memory.js', 'utf8') +
    '; this.createMemoryManager = createMemoryManager;',
  sandbox,
);

const manager = sandbox.createMemoryManager();
let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`PASS - ${name}`);
    passed++;
  } catch (e) {
    console.error(`FAIL - ${name}: ${e.message}`);
    failed++;
  }
}
function assert(value, message) {
  if (!value) throw new Error(message || 'assertion failed');
}

test('alloc exposes lifecycle handle', () => {
  const addr = manager.alloc(8, false, 'unit');
  assert(addr.buffer.byteLength === 8);
  assert(addr.addr === addr);
  assert(addr.len === 8);
  assert(addr.tag === 'unit');
  manager.assertAlive(addr);
  manager.free(addr);
});

test('free is effective and idempotent', () => {
  const addr = manager.alloc(4);
  assert(manager.free(addr) === true);
  assert(manager.free(addr) === false);
  let threw = false;
  try { manager.assertAlive(addr); } catch (_) { threw = true; }
  assert(threw);
});

test('summary reports outstanding allocations', () => {
  const addr = manager.alloc(16);
  assert(manager.summary().open === 1);
  manager.free(addr);
  assert(manager.summary().open === 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
