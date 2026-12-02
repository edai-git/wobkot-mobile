function createMemoryManager() {
  return {
    allocs: new Set(),
    alloc(len, pair = false, tag = 'anonymous') {
      const ab = new ArrayBuffer(len);
      const handle = { buffer: ab, addr: undefined, len, tag, alive: true };
      handle.addr = ab.data();
      ab.__mem_handle = handle;
      handle.addr.__mem_handle = handle;
      handle.addr.buffer = ab;
      handle.addr.addr = handle.addr;
      handle.addr.len = len;
      handle.addr.tag = tag;
      this.allocs.add(ab);
      return pair ? [ab, handle.addr] : handle.addr;
    },
    _handle(value) {
      if (value && value.__mem_handle) return value.__mem_handle;
      if (value && value.buffer && value.addr && value.alive !== undefined) return value;
      if (value instanceof ArrayBuffer) return value.__mem_handle;
      return undefined;
    },
    assertAlive(value) {
      const handle = this._handle(value);
      if (!handle || !handle.alive || !this.allocs.has(handle.buffer)) {
        throw new Error('Memory handle is not alive');
      }
      return handle;
    },
    free(value) {
      const handle = this._handle(value);
      if (!handle || !handle.alive) return false;
      handle.alive = false;
      return this.allocs.delete(handle.buffer);
    },
    free_all() {
      for (const ab of this.allocs) {
        if (ab.__mem_handle) ab.__mem_handle.alive = false;
      }
      this.allocs.clear();
    },
    summary() {
      const open = [...this.allocs].map((ab) => {
        const handle = ab.__mem_handle;
        return `${handle ? handle.tag : 'unknown'}:${handle ? handle.len : '?'}`;
      });
      if (open.length > 0 && typeof logger !== 'undefined') {
        logger.debug(`[mem] outstanding=${open.length} ${open.join(', ')}`);
      }
      return { open: open.length };
    },
    copy(dst, src, len) {
      const src_u8 = new Uint8Array(ArrayBuffer.from(src, len));
      const dst_u8 = new Uint8Array(ArrayBuffer.from(dst, len));
      dst_u8.set(src_u8);
    },
    bset(addr, len, value = 0) {
      const u8 = new Uint8Array(ArrayBuffer.from(addr, len));
      u8.fill(value);
    },
    strlen(addr, max = 0x7fff) {
      const u8 = new Uint8Array(ArrayBuffer.from(addr, max));
      const len = u8.indexOf(0);
      if (len === -1) throw new Error('not null-terminated string !!');
      return len;
    },
  };
}
