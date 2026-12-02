const logger = {
  verbose: true, // enable for debug logs

  init() {
    this.console = document.getElementById('console');
  },
  info(msg) {
    this.log('[+]', `${msg}`);
  },
  error(msg) {
    this.log('[-]', `${msg}`);
  },
  debug(msg) {
    if (this.verbose) this.log('[*]', `${msg}`);
  },
  log(prefix, msg) {
    if (!this.console) return;

    this.console.append(`${prefix} ${String(msg).replace(/\n/g, `\n${prefix} `)}\n`);
    this.console.scrollTop = this.console.scrollHeight;
  },
};

window.onerror = function (message, source, line, column, error) {
  let msg = message;

  if (error && error.stack) {
    msg += `\n${error.stack}`;
  } else {
    msg += `\n@${source}:${line}:${column}`;
  }

  if (typeof diag !== 'undefined') {
    logger.error(`[stage] failure at ${diag.stage} run=${diag.run_id}`);
  }

  logger.error(msg);
  return false;
};

window.onunhandledrejection = function (event) {
  const err = event.reason;

  let msg = err && err.message ? err.message : String(err);

  if (err && err.stack) {
    msg += `\n${err.stack}`;
  }

  if (typeof diag !== 'undefined') {
    logger.error(`[stage] failure at ${diag.stage} run=${diag.run_id}`);
  }

  logger.error(msg);
};

function load_script(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => {
      reject(new Error(`Failed to load script: ${src}`));
    };
    document.head.appendChild(script);
  });
}

async function load_file(src) {
  const res = await fetch(src);

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${src}`);
  }

  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function main() {
  await load_script('src/diagnostics.js');
  await load_script('src/context.js');
  exploitContext.reset();
  await diag.load_build();

  diag.checkpoint('INIT', 'boot');

  await load_script('src/misc.js');
  await load_script('src/manifest.js');
  await load_script('src/core/bint.js');
  await load_script('src/core/struct.js');
  await load_script('src/core/memory.js');
  await load_script('src/kernel/validate.js');
  await load_script('src/kernel/refs.js');
  await load_script('src/kernel/sysctl.js');
  await load_script('src/kernel/karw.js');
  await load_script('src/kernel/proc.js');

  version.init();
  diag.fingerprint('main');

  switch (version.console) {
    case 4:
      await load_script('src/platform/ps4/impl.js');
      break;
    case 5:
      await load_script('src/platform/ps5/impl.js');
      break;
    default:
      throw new Error(`Unsupported console ${version.console}`);
  }

  await load_script('src/userland.js');

  diag.checkpoint('INIT', 'userland loaded');

  await userland_main();

  diag.checkpoint('INIT', 'userland ready');

  await load_script('src/kernel.js');

  diag.checkpoint('INIT', 'kernel loaded');

  await kernel_main();
}

logger.init();
main();
