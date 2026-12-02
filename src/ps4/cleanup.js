// PS4 lifecycle cleanup boundary (E9/T-903).
function cleanup() {
  logger.info('Environment cleanup started...');
  if (typeof diag !== 'undefined') diag.checkpoint('CLEANUP', 'lapse cleanup start');

  const cleanupErrors = [];
  function closeFdSafely(fd, tag = 'fd') {
    if (!Number.isFinite(fd) || fd === 0) return;
    if (typeof diag !== 'undefined' && !diag.safeClose(fd, tag)) return;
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
  if (spray_ids.some((v) => v !== 0)) {
    try { process_aio(AIO_OP_POLL | AIO_OP_DELETE, spray_ids); }
    catch (e) { cleanupErrors.push(e.message); }
    spray_ids.fill(0);
  }
  if (block_ids.some((v) => v !== 0)) {
    try { process_aio(AIO_OP_WAIT | AIO_OP_DELETE, block_ids); }
    catch (e) { cleanupErrors.push(e.message); }
  }

  for (const fd of ipv6_socks) closeFdSafely(fd, 'ipv6_socks');
  for (const fd of spray_socks) closeFdSafely(fd, 'spray_socks');
  for (const fd of pktopts_twins) closeFdSafely(fd, 'pktopts_twins');
  for (const fd of rthdr_twins) closeFdSafely(fd, 'rthdr_twins');
  free_karw_pipe();
  stop_race_worker();

  for (const handle of [
    reqs1 && reqs1.addr,
    spray_rthdr0_addr,
    leak_rthdr0_addr,
  ]) {
    if (!handle) continue;
    try { mem.free(handle); } catch (e) { cleanupErrors.push(e.message); }
  }

  if (typeof diag !== 'undefined') {
    diag.summary();
    diag.checkpoint('CLEANUP', 'lapse cleanup done');
  }
  if (cleanupErrors.length > 0) {
    logger.error(`[cleanup] ${cleanupErrors.length} error(s): ${cleanupErrors.join('; ')}`);
  }
  logger.info('Environment cleanup completed !!');
}
