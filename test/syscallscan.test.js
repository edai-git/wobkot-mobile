// Unit test mock syscall scanner PS4 (T-507).
// Menguji scan_syscalls_from_buffer dari platform PS4 dengan buffer sintetis.

const fs = require('fs');
const vm = require('vm');

class BInt {
  constructor(v) {
    if (v instanceof BInt) this.v = v.v;
    else if (typeof v === 'string' && v.startsWith('0x')) this.v = BigInt(v);
    else this.v = BigInt(v === undefined ? 0 : v);
  }
  add(o) { return new BInt(this.v + (o instanceof BInt ? o.v : BigInt(o))); }
  sub(o) { return new BInt(this.v - (o instanceof BInt ? o.v : BigInt(o))); }
  lt(o) { return this.v < (o instanceof BInt ? o.v : BigInt(o)); }
  gt(o) { return this.v > (o instanceof BInt ? o.v : BigInt(o)); }
  eq(o) { return this.v === (o instanceof BInt ? o.v : BigInt(o)); }
  toString() { return '0x' + this.v.toString(16); }
}

function makeBuffer(size, patterns = []) {
  const u8 = new Uint8Array(size);
  for (const { offset, bytes } of patterns) {
    for (let i = 0; i < bytes.length; i++) u8[offset + i] = bytes[i];
  }
  return u8;
}

const PATTERN = [0x48, 0xc7, 0xc0, 0xff, 0xff, 0xff, 0xff, 0x49, 0x89, 0xca, 0x0f, 0x05];
function syscallBytes(id) {
  const b = PATTERN.slice();
  b[3] = id & 0xff;
  b[4] = (id >>> 8) & 0xff;
  b[5] = (id >>> 16) & 0xff;
  b[6] = (id >>> 24) & 0xff;
  return b;
}

// Load scanner function dari manifest platform PS4.
const src = fs.readFileSync(__dirname + '/../src/platform/ps4/impl.js', 'utf8');
const m = src.match(/function scan_syscalls_from_buffer\([\s\S]*?\n}\n\nfunction init_syscalls/);
if (!m) throw new Error('scan_syscalls_from_buffer not found');
const fnSrc = m[0].replace(/\n\nfunction init_syscalls$/, '');

const sandbox = {
  BInt,
  SYSCALL_PATTERN: PATTERN,
  SYSCALL_ID_MAX: 0x7ff,
  logger: { info: () => {}, debug: () => {}, error: () => {} },
};
vm.createContext(sandbox);
vm.runInContext(fnSrc + '; this.scan_syscalls_from_buffer = scan_syscalls_from_buffer;', sandbox);
const scan = sandbox.scan_syscalls_from_buffer;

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
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

const base = new BInt(0x1000);

test('match penuh 12 byte ditemukan', () => {
  const u8 = makeBuffer(0x100, [{ offset: 0x10, bytes: syscallBytes(3) }]);
  const { found, duplicates, invalid } = scan(u8, base);
  assert(found.size === 1, `size ${found.size}`);
  assert(found.has(3), 'id 3 missing');
  assert(String(found.get(3)) === String(base.add(0x10)), 'addr mismatch');
  assert(duplicates.length === 0 && invalid.length === 0, 'unexpected dup/invalid');
});

test('wildcard id bytes cocok', () => {
  const u8 = makeBuffer(0x100, [{ offset: 0, bytes: syscallBytes(0x1dd) }]);
  const { found } = scan(u8, base);
  assert(found.has(0x1dd), 'id 0x1dd missing');
});

test('pola terpotong di akhir buffer ditolak', () => {
  const bytes = syscallBytes(5);
  const u8 = makeBuffer(0x20, [{ offset: 0x20 - 11, bytes: bytes.slice(0, 11) }]); // missing last byte
  const { found } = scan(u8, base);
  assert(found.size === 0, `should be 0, got ${found.size}`);
});

test('byte terakhir tidak cocok ditolak', () => {
  const bytes = syscallBytes(7);
  bytes[11] = 0x06; // bukan 0x05
  const u8 = makeBuffer(0x100, [{ offset: 0, bytes }]);
  const { found } = scan(u8, base);
  assert(found.size === 0, `should be 0, got ${found.size}`);
});

test('duplikat id konflik dilaporkan', () => {
  const u8 = makeBuffer(0x200, [
    { offset: 0x10, bytes: syscallBytes(9) },
    { offset: 0x80, bytes: syscallBytes(9) },
  ]);
  const { found, duplicates } = scan(u8, base);
  assert(found.size === 1, `size ${found.size}`);
  assert(duplicates.length === 1, `dups ${duplicates.length}`);
  assert(duplicates[0].id === 9, 'dup id');
});

test('id di luar rentang ditolak', () => {
  const u8 = makeBuffer(0x100, [{ offset: 0, bytes: syscallBytes(0x800) }]);
  const { found, invalid } = scan(u8, base, { maxId: 0x7ff });
  assert(found.size === 0, 'should not accept');
  assert(invalid.length === 1, 'invalid count');
  assert(invalid[0].reason === 'id-out-of-range', invalid[0].reason);
});

test('id negatif (signed) ditolak', () => {
  const bytes = PATTERN.slice();
  bytes[3] = 0xff; bytes[4] = 0xff; bytes[5] = 0xff; bytes[6] = 0xff; // -1
  const u8 = makeBuffer(0x100, [{ offset: 0, bytes }]);
  const { found, invalid } = scan(u8, base);
  assert(found.size === 0, 'should not accept');
  assert(invalid.some((x) => x.reason === 'id-out-of-range'), 'reason');
});

test('alamat dalam rentang diterima', () => {
  const u8 = makeBuffer(0x40, [{ offset: 0x20, bytes: syscallBytes(1) }]);
  const { found, invalid } = scan(u8, base);
  assert(found.has(1), 'missing');
  assert(invalid.length === 0, 'invalid');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
