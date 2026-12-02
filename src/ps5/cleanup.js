// PS5 cleanup boundary (E9/T-904).
function cleanup() {
  logger.info('Environment cleanup started...');

  if (typeof diag !== 'undefined') {
    diag.checkpoint('CLEANUP', 'relapse cleanup start');
  }

  const cleanupErrors = [];

  function closeFdSafely(fd, tag = 'fd') {
    if (!Number.isFinite(fd) || fd === 0) return;

    if (typeof diag !== 'undefined' && !diag.safeClose(fd, tag)) {
      return;
    }

    try {
      if (fn.close.invoke(fd) === -1) {
        cleanupErrors.push(`Unable to close fd ${fd} (${tag})`);
        logger.debug(`[fd] close ${fd} (${tag}) -> -1`);
      }
    } catch (e) {
      cleanupErrors.push(e.message);
    }
  }

  for (const fd of block_ss) closeFdSafely(fd, 'block_ss');

  if (block_ids.some((v) => v !== 0)) {
    timeout[0] = 0;
    wait_mode = AIO_WAIT_AND;
    try {
      process_aio(AIO_OP_WAIT | AIO_OP_DELETE, block_ids);
    } catch (e) {
      cleanupErrors.push(e.message);
    }
  }

  if (uaf_ids.some((v) => v !== 0)) {
    const ids = new Uint32Array(uaf_ids);
    try {
      process_aio(AIO_OP_CANCEL | AIO_OP_POLL | AIO_OP_DELETE, ids);
    } catch (e) {
      cleanupErrors.push(e.message);
    }
    uaf_ids.fill(0);
  }

  free_karw_pipe();

  if (reqs1 !== undefined) {
    try {
      mem.free(reqs1.addr);
    } catch (e) {
      cleanupErrors.push(e.message);
    }
  }

  if (msg !== undefined) {
    try {
      mem.free(msg.addr);
    } catch (e) {
      cleanupErrors.push(e.message);
    }
  }

  if (typeof diag !== 'undefined') {
    diag.summary();
    diag.checkpoint('CLEANUP', 'relapse cleanup done');
  }

  if (cleanupErrors.length > 0) {
    logger.error(
      `[cleanup] ${cleanupErrors.length} error(s): ${cleanupErrors.join('; ')}`,
    );
  }

  logger.info('Environment cleanup completed !!');
}

