function name2oid(name) {
  if (typeof name !== 'string') throw new Error('Not a string !!');
  if (name.length === 0) throw new Error('Empty string !!');

  const parts = name.split('.');
  if (parts.some((part) => part.trim().length === 0)) {
    throw new Error('Invalid format !!');
  }

  const oid = new Uint32Array([0, 3]);
  const mib = new Uint32Array(parts.length);
  const mib_len = mem.alloc(8, false, 'sysctl:mib_len');
  arw.view(mib_len).setUint32(0, mib.byteLength, true);

  if (fn.sysctl.invoke(oid.buffer.data(), oid.length, mib.buffer.data(), mib_len, name, name.length) === -1) {
    mem.free(mib_len);
    throw new SyscallError('Unable to sysctl !!');
  }

  mem.free(mib_len);
  return mib;
}

function oidfmt(oid) {
  if (oid.length === 0) throw new Error('Empty oid !!');

  const oid2kind = new Uint32Array([0, 4, ...oid]);
  const out = new Uint32Array(2);
  const out_len = mem.alloc(8, false, 'sysctl:out_len');
  arw.view(out_len).setUint32(0, out.byteLength, true);

  logger.debug(oid2kind.hex());
  if (fn.sysctl.invoke(oid2kind.buffer.data(), oid2kind.length, out.buffer.data(), out_len, 0, 0) === -1) {
    mem.free(out_len);
    throw new SyscallError('Unable to sysctl !!');
  }

  mem.free(out_len);
  return { kind: out[0], fmt: String.fromCharCode(out[1]) };
}
