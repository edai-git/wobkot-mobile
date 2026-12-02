// Unit test firmware manifest resolver (T-707).
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(__dirname + '/../src/manifest.js', 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(
  source + '; this.resolve_firmware_manifest = resolve_firmware_manifest; this.validate_manifest_offsets = validate_manifest_offsets;',
  sandbox,
);

const resolve = sandbox.resolve_firmware_manifest;
const validate = sandbox.validate_manifest_offsets;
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

test('firmware tepat memilih manifest', () => {
  const result = resolve({ 9: { 0: { value: '9.00' } } }, { major: 9, minor: 0 });
  assert(result.value === '9.00');
});

test('inherit eksplisit memilih source yang dinyatakan', () => {
  const result = resolve(
    { 9: { 0: { value: '9.00' }, inherit: { 1: 0 } } },
    { major: 9, minor: 1 },
  );
  assert(result.value === '9.00');
});

test('minor hilang tanpa inherit ditolak', () => {
  let threw = false;
  try {
    resolve({ 9: { 0: { value: '9.00' } } }, { major: 9, minor: 1 });
  } catch (e) {
    threw = /has no manifest/.test(e.message);
  }
  assert(threw, 'missing manifest was accepted');
});

test('major firmware hilang ditolak', () => {
  let threw = false;
  try {
    resolve({ 9: { 0: {} } }, { major: 10, minor: 0 });
  } catch (e) {
    threw = /Unsupported firmware/.test(e.message);
  }
  assert(threw, 'unsupported firmware was accepted');
});

test('offset null/undefined ditolak sebelum tahap', () => {
  let threw = false;
  try {
    validate('KARW', { good: 1, missing: null }, ['good', 'missing']);
  } catch (e) {
    threw = /offset belum tersedia/.test(e.message);
  }
  assert(threw, 'missing offset was accepted');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
