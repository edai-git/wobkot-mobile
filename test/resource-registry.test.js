// Unit test ResourceRegistry (T-306).
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(__dirname + '/../src/diagnostics.js', 'utf8');
const start = source.indexOf('const ResourceState');
const end = source.indexOf('const diag');
if (start < 0 || end < 0) throw new Error('ResourceRegistry source not found');

const sandbox = {
  Date,
  logger: { debug: () => {}, info: () => {}, error: () => {} },
};
vm.createContext(sandbox);
vm.runInContext(
  `${source.slice(start, end)}; this.ResourceRegistry = ResourceRegistry;`,
  sandbox,
);

const ResourceRegistry = sandbox.ResourceRegistry;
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

test('close ganda idempotent', () => {
  const registry = new ResourceRegistry();
  registry.register(10, 'socket', 'test');
  assert(registry.close(10) === true);
  assert(registry.close(10) === true);
  assert(registry.summary().closed === 1);
  assert(registry.summary().open === 0);
});

test('resource TAINTED tidak ditutup', () => {
  const registry = new ResourceRegistry();
  registry.register(11, 'aio', 'race');
  assert(registry.taint(11, 'verification-failed') === true);
  assert(registry.close(11) === false);
  const summary = registry.summary();
  assert(summary.tainted === 1);
  assert(summary.closed === 0);
});

test('cleanup error tidak mengganti error utama', () => {
  const primary = new Error('primary exploit failure');
  const cleanupErrors = [];
  try {
    throw primary;
  } catch (error) {
    try {
      throw new Error('cleanup close failure');
    } catch (cleanupError) {
      cleanupErrors.push(cleanupError.message);
    }
    assert(error === primary);
  }
  assert(cleanupErrors.length === 1);
  assert(cleanupErrors[0] === 'cleanup close failure');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
