function make_karw_pipe() {
  [master_pipe[0], master_pipe[1]] = make_pipe('karw:master');
  [victim_pipe[0], victim_pipe[1]] = make_pipe('karw:victim');
  logger.debug(`master_pipe: ${master_pipe}`);
  logger.debug(`victim_pipe: ${victim_pipe}`);
}

function free_karw_pipe() {
  if (kv !== undefined) return;

  for (const [fds, tag] of [[master_pipe, 'karw:master'], [victim_pipe, 'karw:victim']]) {
    for (const fd of fds) {
      if (!Number.isFinite(fd) || fd === 0) continue;
      if (typeof diag !== 'undefined' && !diag.safeClose(fd, tag)) continue;
      if (fn.close.invoke(fd) === -1) {
        logger.debug(`[fd] close ${fd} (${tag}) -> -1`);
      }
    }
  }
}

function inc_karw_pipe_refcnt() {
  fhold(fget(master_pipe[0]));
  fhold(fget(master_pipe[1]));
  fhold(fget(victim_pipe[0]));
  fhold(fget(victim_pipe[1]));
}
