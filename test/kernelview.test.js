// Unit test mock KernelView (T-107).
// Dijalankan di host (Node) tanpa perangkat. Stub semua dependensi browser/JS engine,
// lalu eval kernel.js dan tingkatkan perilaku broken flag + validasi byte count.

const fs = require('fs');

// ---------- Stub BInt ----------
class BInt {
  constructor(v) { this.v = BigInt(v === undefined ? 0 : v); }
  eq(o) { return this.v === BigInt(o === undefined ? 0 : o); }
  neq(o) { return !this.eq(o); }
  add(o) { return new BInt(this.v + BigInt(o === undefined ? 0 : o)); }
  sub(o) { return new BInt(this.v - BigInt(o === undefined ? 0 : o)); }
  and(o) { return new BInt(this.v & BigInt(o === undefined ? 0 : o)); }
  toString() { return '0x' + this.v.toString(16); }
}
globalThis.BInt = BInt;

// ---------- Stub NativeFunction ----------
function NativeFunction() {
  return { invoke: () => 0 };
}
globalThis.NativeFunction = NativeFunction;

// ---------- Stub syscall surface ----------
let writeImpl = () => new BInt(0x4000);
let readImpl = () => new BInt(0x4000);
const fn = {
  write: { invoke: (...a) => writeImpl(...a) },
  read: { invoke: (...a) => readImpl(...a) },
  fcntl: { invoke: () => 0 },
  close: { invoke: () => 0 },
  socket: { invoke: () => 3 },
  socketpair: { invoke: () => 0 },
};
globalThis.fn = fn;

const mem = { alloc: () => ({ addr: new BInt(0x2000), data: () => new ArrayBuffer(0x1000) }), free: () => {} };
globalThis.mem = mem;

const arw = { view: () => ({ getInt32: () => 0, setInt32: () => {}, getBInt: () => new BInt(0), setBInt: () => {} }) };
globalThis.arw = arw;

globalThis.PAGE_SIZE = 0x4000;
globalThis.F_SETFL = 4;
globalThis.O_NONBLOCK = 4;

globalThis.webkit_base = new BInt(0);
globalThis.impl = { wk_pthread_create: 0 };

// ---------- Stub Struct ----------
function Struct(name, fields) {
  this.sizeof = 0x4000;
  const target = {};
  this.new = () => new Proxy(target, {
    get: (t, k) => k === 'addr' ? new BInt(0x4000) : (k in t ? t[k] : new BInt(0)),
    set: (t, k, v) => { t[k] = v; return true; },
  });
}
globalThis.Struct = Struct;

class SyscallError extends Error {}
globalThis.SyscallError = SyscallError;

globalThis.logger = { info: () => {}, debug: () => {}, error: () => {} };

const pipebuf = {
  sizeof: 0x4000,
  new: () => ({ addr: new BInt(0x1000), size: 0, buffer: null, cnt: 0 }),
};
globalThis.pipebuf = pipebuf;

// ---------- Load kernel.js ----------
const src = fs.readFileSync(__dirname + '/../src/kernel.js', 'utf8');
// Pastikan class KernelView tersedia di globalThis setelah eval.
eval(src.replace('class KernelView extends DataView {', 'globalThis.KernelView = class KernelView extends DataView {'));

// Kemudian ikonkan kembali fn.write/fn.read.invoke ke writeImpl/readImpl
// (kernel.js menimpa keduanya dengan NativeFunction stub yang mengembalikan angka).
fn.write.invoke = (...a) => writeImpl(...a);
fn.read.invoke = (...a) => readImpl(...a);

// ---------- Assert helpers ----------
let pass = 0, fail = 0;
function assert(cond, msg) {
  if (cond) { pass++; console.log('PASS -', msg); }
  else { fail++; console.error('FAIL -', msg); process.exitCode = 1; }
}

function makeKV() {
  return new KernelView([3, 4], [5, 6]);
}

// T-103: constructor sets broken=false
{
  const kv = makeKV();
  assert(kv.broken === false, 'constructor: broken === false');
}

// T-101/T-102: flush success keeps broken false
{
  const kv = makeKV();
  try { kv.flush(); assert(kv.broken === false, 'flush success: broken stays false'); }
  catch (e) { assert(false, 'flush success should not throw: ' + e.message); }
}

// T-101: flush write returns -1 -> throw + broken=true
{
  const kv = makeKV();
  writeImpl = () => new BInt(-1);
  let threw = false;
  try { kv.flush(); } catch (e) { threw = true; }
  assert(threw && kv.broken === true, 'flush write -1: throw + broken=true');
  writeImpl = () => new BInt(0x4000);
}

// T-101: flush read returns -1 -> throw + broken=true
{
  const kv = makeKV();
  readImpl = () => new BInt(-1);
  let threw = false;
  try { kv.flush(); } catch (e) { threw = true; }
  assert(threw && kv.broken === true, 'flush read -1: throw + broken=true');
  readImpl = () => new BInt(0x4000);
}

// T-102: flush short write -> throw + broken=true
{
  const kv = makeKV();
  writeImpl = () => new BInt(100);
  let threw = false;
  try { kv.flush(); } catch (e) { threw = true; }
  assert(threw && kv.broken === true, 'flush short write: throw + broken=true');
  writeImpl = () => new BInt(0x4000);
}

// T-103: after broken, subsequent ops throw
{
  const kv = makeKV();
  writeImpl = () => new BInt(-1);
  try { kv.flush(); } catch (e) {} // break it
  writeImpl = () => new BInt(0x4000);
  let threw = false;
  try { kv.kread(new BInt(0), new BInt(0), 8); } catch (e) { threw = true; }
  assert(threw, 'after broken: kread throws');
  threw = false;
  try { kv.kwrite(new BInt(0), new BInt(0), 8); } catch (e) { threw = true; }
  assert(threw, 'after broken: kwrite throws');
  threw = false;
  try { kv.getBInt(0); } catch (e) { threw = true; }
  assert(threw, 'after broken: getBInt throws');
  threw = false;
  try { kv.setBInt(0, new BInt(1)); } catch (e) { threw = true; }
  assert(threw, 'after broken: setBInt throws');
}

// T-102: kread read returns wrong byte count -> throw + broken=true
{
  const kv = makeKV();
  readImpl = () => new BInt(4); // expected 8
  let threw = false;
  try { kv.kread(new BInt(0x9000), new BInt(0x5000), 8); } catch (e) { threw = true; }
  assert(threw && kv.broken === true, 'kread short read: throw + broken=true');
  readImpl = () => new BInt(0x4000);
}

// T-102: kwrite write returns wrong byte count -> throw + broken=true
{
  const kv = makeKV();
  writeImpl = () => new BInt(4); // expected 8
  let threw = false;
  try { kv.kwrite(new BInt(0x9000), new BInt(0x5000), 8); } catch (e) { threw = true; }
  assert(threw && kv.broken === true, 'kwrite short write: throw + broken=true');
  writeImpl = () => new BInt(0x4000);
}

// T-104: pipe_count out of range throws RangeError
{
  const kv = makeKV();
  let threw = false;
  try { kv.pipe_count = 0x100000000; } catch (e) { threw = e instanceof RangeError; }
  assert(threw, 'pipe_count > 0xffffffff throws RangeError');
  threw = false;
  try { kv.pipe_count = -1; } catch (e) { threw = e instanceof RangeError; }
  assert(threw, 'pipe_count < 0 throws RangeError');
  // valid value accepted
  kv.pipe_count = 0x1000;
  assert(kv.pipe_count === 0x1000, 'pipe_count valid value accepted');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
