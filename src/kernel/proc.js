function pfind(pid) {
  if (allproc === undefined) {
    throw new TraversalError('allproc not initialized', { reason: 'missing-allproc' });
  }
  if (typeof diag !== 'undefined') {
    diag.validate_pointer('allproc', allproc, { align: 8 });
  }

  const visited = new Set();
  let p = kview(allproc).getBInt(0, true);
  for (let iter = 0; iter < MAX_PROC_ITER && p.neq(0); iter++) {
    validateTraversalPtr('p', p, iter, visited);
    if (kview(p).getInt32(k_proc_pid, true) === pid) return p;
    p = kview(p).getBInt(0, true);
  }
  if (p.neq(0)) {
    throw new TraversalError('pfind iteration limit exceeded', {
      pid, iter: MAX_PROC_ITER, reason: 'limit',
    });
  }
  throw new TraversalError(`process not found: ${pid}`, { pid, reason: 'not-found' });
}

function find_all_proc() {
  if (allproc !== undefined) return;
  logger.info('Finding allproc...');
  const tmp_pipe = make_pipe();

  try {
    const pid = fn.getpid.invoke();
    const pid_addr = mem.alloc(4, false, 'proc:pid');
    arw.view(pid_addr).setInt32(0, pid, true);
    if (fn.ioctl.invoke(tmp_pipe[0], FIOSETOWN, pid_addr) === -1) {
      throw new SyscallError(`Unable to ioctl fd ${tmp_pipe[0]} !!`);
    }
    mem.free(pid_addr);

    const fp = fget(tmp_pipe[0]);
    const f_data = kview(fp).getBInt(0, true);
    const pipe_sigio = kview(f_data).getBInt(k_pipe_sigio, true);
    let p = kview(pipe_sigio).getBInt(0, true);
    const mask = new BInt('0xffffffff00000000');
    const visited = new Set();
    let found = false;

    for (let iter = 0; iter < MAX_PROC_ITER && p.neq(0); iter++) {
      validateTraversalPtr('allproc-candidate', p, iter, visited);
      if (p.and(mask).eq(mask)) {
        allproc = p;
        found = true;
        break;
      }
      p = kview(p).getBInt(8, true);
    }
    if (!found) {
      throw new TraversalError('find_all_proc traversal failed', {
        reason: p.neq(0) ? 'limit' : 'not-found', iter: MAX_PROC_ITER,
      });
    }
    logger.info(`allproc: ${allproc}`);
    if (typeof diag !== 'undefined') diag.validate_pointer('allproc', allproc);
  } finally {
    for (const fd of tmp_pipe) {
      if (fd === 0) continue;
      if (typeof diag !== 'undefined' && !diag.safeClose(fd, 'tmp_pipe')) continue;
      if (fn.close.invoke(fd) === -1) logger.debug(`[fd] close ${fd} (tmp_pipe) -> -1`);
    }
  }
}
