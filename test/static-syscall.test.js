// Unit test static syscall table resolver (T-505).
const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync(
  __dirname + '/../src/platform/ps4/impl.js',
  'utf8',
);
const start = source.indexOf('function resolve_static_syscalls');
const end = source.indexOf('function scan_syscalls_from_buffer');
if (start < 0 || end < 0) throw new Error('static resolver not found');

class BInt {
  constructor(value) {
    this.value = BigInt(value);
  }
  add(value) {
    return new BInt(this.value + BigInt(value));
  }
  toString() {
    return `0x${this.value.toString(16)}`;
  }
}

const sandbox = { BInt, SYSCALL_SCAN_SIZE: 0x40000, SYSCALL_ID_MAX: 0x7ff };
vm.createContext(sandbox);
vm.runInContext(
  `${source.slice(start, end)}; this.resolve_static_syscalls = resolve_static_syscalls;`,
  sandbox,
);

const resolve = sandbox.resolve_static_syscalls;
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

test('firmware table resolves relative offsets', () => {
  const result = resolve(
    { '9.00': { 1: 0x100, 5: 0x200 } },
    '9.00',
    new BInt(0x100000),
  );
  assert(result.size === 2);
  assert(String(result.get(1)) === '0x100100');
  assert(String(result.get(5)) === '0x100200');
});

test('firmware tanpa tabel menghasilkan map kosong', () => {
  assert(resolve({}, '9.00', new BInt(0x100000)).size === 0);
});

test('id dan offset invalid ditolak', () => {
  let threw = false;
  try {
    resolve({ '9.00': { 0x800: 0x100 } }, '9.00', new BInt(0x100000));
  } catch (_) {
    threw = true;
  }
  assert(threw);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
