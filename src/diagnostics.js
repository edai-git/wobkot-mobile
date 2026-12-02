//#region Diagnostics
// Phase 0 instrumentation: checkpoint logging, run correlation, address
// validation and fd lifecycle tracking. This module must not change exploit
// behavior in `normal` mode.

const ResourceState = { OPEN: 'OPEN', CLOSED: 'CLOSED', TAINTED: 'TAINTED' };

// ResourceRegistry melacak siklus hidup resource (fd, pipe, alokasi, worker,
// dll.) dengan status OPEN/CLOSED/TAINTED dan tag pemilik. Tidak menambah
// global state baru di luar `diag`.
class ResourceRegistry {
  constructor() {
    this.resources = new Map();
  }

  register(id, tag = 'resource', owner = 'unknown') {
    if (this.resources.has(id)) {
      const existing = this.resources.get(id);
      logger.debug(`[reg] ${id} sudah terdaftar (${existing.tag}, ${existing.state})`);
      return existing;
    }

    const rec = { id, tag, owner, state: ResourceState.OPEN, opened_at: Date.now() };
    this.resources.set(id, rec);
    logger.debug(`[reg] open ${id} (${tag}, owner=${owner})`);
    return rec;
  }

  close(id) {
    const rec = this.resources.get(id);
    if (!rec) {
      logger.debug(`[reg] close ${id} (belum terdaftar)`);
      return false;
    }

    if (rec.state === ResourceState.CLOSED) {
      logger.debug(`[reg] close ${id} (sudah ${rec.state})`);
      return true; // idempotent
    }

    if (rec.state === ResourceState.TAINTED) {
      logger.debug(`[reg] close ${id} dilewati (TAINTED, owner=${rec.owner})`);
      return false;
    }

    rec.state = ResourceState.CLOSED;
    rec.closed_at = Date.now();
    logger.debug(`[reg] close ${id} (${rec.tag}) -> CLOSED`);
    return true;
  }

  taint(id, reason = 'tainted') {
    const rec = this.resources.get(id);
    if (!rec) {
      logger.debug(`[reg] taint ${id} (belum terdaftar)`);
      return false;
    }

    if (rec.state === ResourceState.CLOSED) {
      logger.debug(`[reg] taint ${id} (sudah CLOSED)`);
      return false;
    }

    rec.state = ResourceState.TAINTED;
    rec.taint_reason = reason;
    rec.tainted_at = Date.now();
    logger.debug(`[reg] taint ${id} (${rec.tag}) -> TAINTED: ${reason}`);
    return true;
  }

  isOpen(id) {
    const rec = this.resources.get(id);
    return rec ? rec.state === ResourceState.OPEN : false;
  }

  summary() {
    let open = 0;
    let closed = 0;
    let tainted = 0;
    const taintedList = [];

    for (const [id, rec] of this.resources) {
      if (rec.state === ResourceState.CLOSED) closed++;
      else if (rec.state === ResourceState.TAINTED) {
        tainted++;
        taintedList.push(`${id}:${rec.tag}`);
      } else {
        open++;
      }
    }

    logger.info(
      `[reg] summary run=${typeof diag !== 'undefined' ? diag.run_id : '-'} ` +
        `open=${open} closed=${closed} tainted=${tainted}`,
    );

    if (taintedList.length > 0) {
      logger.debug(`[reg] tainted: ${taintedList.join(', ')}`);
    }

    return { open, closed, tainted };
  }
}

const diag = {
  run_id: '',
  mode: 'normal',
  stage: 'INIT',
  stages: [],
  strict: false,
  started_at: 0,
  registry: new ResourceRegistry(),
  build: 'unknown',
  build_commit: 'unknown',
  worker_name: '',
  method: 'unknown',
  run_seq: 0,

  init() {
    const params = this._params();

    const mode = (params.mode || 'normal').toLowerCase();
    this.mode = ['normal', 'diagnostic', 'safe'].includes(mode) ? mode : 'normal';
    this.strict = this.mode === 'safe';

    this.run_id = params.run_id || this._make_run_id();
    this.worker_name = params.name || '';
    this.method = params.method || 'unknown';
    this.run_seq = this._next_run_seq();
    this.started_at = Date.now();
    this.stage = 'INIT';
  },

  _next_run_seq() {
    try {
      const key = 'wobkot.run_seq';
      const n = Number(sessionStorage.getItem(key) || 0) + 1;
      sessionStorage.setItem(key, String(n));
      return n;
    } catch (e) {
      return 1;
    }
  },

  _params() {
    const out = {};
    const search = typeof location !== 'undefined' && location.search ? location.search : '';
    const hash = typeof location !== 'undefined' && location.hash ? location.hash.replace(/^#/, '') : '';
    const raw = search || hash;

    if (typeof URLSearchParams !== 'undefined') {
      const params = new URLSearchParams(raw);
      for (const [key, value] of params) {
        out[key] = value;
      }
      return out;
    }

    for (const part of raw.replace(/^\?/, '').split('&')) {
      if (!part) continue;
      const [key, value = ''] = part.split('=');
      out[decodeURIComponent(key)] = decodeURIComponent(value);
    }

    return out;
  },

  _make_run_id() {
    const now = new Date();
    const pad = (value, width = 2) => String(value).padStart(width, '0');
    const stamp =
      `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
      `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const rand = Math.floor(Math.random() * 0xffffff)
      .toString(16)
      .padStart(6, '0');

    return `${stamp}-${rand}`;
  },

  worker_url(name) {
    // Use URL fragment (#) instead of query string (?) so HTML5 AppCache matches
    // the exact cached 'src/runtime/worker.js' entry when running offline.
    return `src/runtime/worker.js#mode=${encodeURIComponent(this.mode)}&run_id=${encodeURIComponent(
      this.run_id,
    )}&name=${encodeURIComponent(name)}`;
  },

  async load_build() {
    try {
      const res = await fetch('build.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      this.build = data.id || 'unknown';
      this.build_commit = data.commit || 'unknown';
    } catch (e) {
      this.build = 'unknown';
      this.build_commit = 'unknown';
      logger.debug(`[diag] build stamp unavailable: ${e.message}`);
    }

    return this.build;
  },

  fingerprint(where) {
    let firmware = '?';
    let console = '?';

    try {
      if (typeof version !== 'undefined' && version.major !== undefined) {
        firmware = String(version);
        console = version.console;
      }
    } catch (e) {
      firmware = `invalid:${e.message}`;
    }

    const worker = this.worker_name ? ` name=${this.worker_name}` : '';
    const agent = typeof navigator !== 'undefined' ? navigator.userAgent : 'n/a';

    logger.info(
      `[diag] run=${this.run_id} mode=${this.mode} where=${where}${worker}`,
    );
    logger.info(
      `[diag] console=${console} firmware=${firmware} build=${this.build} commit=${this.build_commit}`,
    );
    logger.info(`[diag] method=${this.method} run_seq=${this.run_seq} agent=${agent}`);
  },

  checkpoint(stage, detail = '') {
    if (!stage) return;

    this.stage = stage;
    this.stages.push({ stage, detail, elapsed: Date.now() - this.started_at });

    const suffix = detail ? ` — ${detail}` : '';
    logger.info(`[stage] ${stage}${suffix} run=${this.run_id}`);
  },

  // Safe mode intentionally reduces the number of aggressive retries. Normal
  // and diagnostic modes keep the original exploit timing.
  attempts(limit) {
    return this.strict ? Math.min(limit, 0x20) : limit;
  },

  track_fd(fd, tag = 'fd') {
    if (!Number.isFinite(fd) || fd < 0) return;

    this.registry.register(fd, tag, 'fd');
  },

  on_close(fd, ret) {
    if (!Number.isFinite(fd) || fd < 0) return;

    const rec = this.registry.resources.get(fd);
    if (!rec) {
      logger.debug(`[fd] close ${fd} (untracked) -> ${ret}`);
      return;
    }

    if (ret === -1) {
      logger.debug(`[fd] close ${fd} (${rec.tag}) -> close-failed`);
      return;
    }

    this.registry.close(fd);
  },

  safeClose(fd, tag = 'fd') {
    if (!Number.isFinite(fd) || fd < 0) return false;

    const rec = this.registry.resources.get(fd);
    if (!rec) {
      // Resource belum terdaftar; tetap coba catat sebagai OPEN lalu tutup.
      this.registry.register(fd, tag, 'safeClose');
    }

    return this.registry.close(fd);
  },

  taint(id, reason = 'tainted') {
    return this.registry.taint(id, reason);
  },

  summary() {
    let open = 0;
    let closed = 0;
    let failed = 0;
    let tainted = 0;
    const taintedList = [];

    for (const [id, rec] of this.registry.resources) {
      if (rec.state === 'CLOSED') closed++;
      else if (rec.state === 'TAINTED') {
        tainted++;
        taintedList.push(`${id}:${rec.tag}`);
      } else {
        open++;
      }
    }

    logger.info(
      `[fd] summary run=${this.run_id} open=${open} closed=${closed} ` +
        `tainted=${tainted}`,
    );

    if (open > 0) {
      logger.debug(`[fd] still open: ${[...this.registry.resources]
        .filter(([, r]) => r.state === 'OPEN')
        .map(([i, r]) => `${i}:${r.tag}`)
        .join(', ')}`);
    }

    if (taintedList.length > 0) {
      logger.debug(`[fd] tainted: ${taintedList.join(', ')}`);
    }

    return { open, closed, failed, tainted };
  },

  is_bint(value) {
    return typeof BInt !== 'undefined' && value instanceof BInt;
  },

  is_kernel_pointer(value) {
    return this.is_bint(value) && !value.eq(0) && value.hi >>> 16 === 0xffff;
  },

  validate_pointer(name, value, opts = {}) {
    const { allow_zero = false, align = 0, strict = this.strict, quiet = false } = opts;

    let ok = true;
    let reason = '';
    let shown = 'undefined';

    if (value === undefined || value === null) {
      ok = false;
      reason = 'undefined';
      shown = String(value);
    } else if (!this.is_bint(value)) {
      ok = false;
      reason = `not a BInt (${typeof value})`;
      shown = String(value);
    } else {
      shown = String(value);

      if (value.eq(0)) {
        if (!allow_zero) {
          ok = false;
          reason = 'null';
        }
      } else if (value.hi >>> 16 !== 0xffff) {
        ok = false;
        reason = 'non-canonical kernel address';
      } else if (align > 0 && value.lo % align !== 0) {
        ok = false;
        reason = `not aligned to 0x${align.toString(16)}`;
      }
    }

    if (!ok) {
      const msg = `[addr] ${name}=${shown} invalid: ${reason}`;
      logger.error(msg);
      if (strict) {
        throw new Error(msg);
      }
    } else if (!quiet) {
      logger.debug(`[addr] ${name}=${shown} ok`);
    }

    return ok;
  },

  validate_kernel_base(name, value) {
    return this.validate_pointer(name, value, { align: 0x1000 });
  },

  log_kv(kv) {
    if (!kv) {
      logger.error('[addr] kv missing');
      return false;
    }

    const fds = [...kv.master_pipe, ...kv.victim_pipe];
    let ok = true;

    for (let i = 0; i < fds.length; i++) {
      if (!Number.isFinite(fds[i]) || fds[i] < 0) ok = false;
    }

    ok = this.validate_pointer('kv.pipe_buf', kv.pipe_buf && kv.pipe_buf.addr) && ok;
    logger.info(`[addr] kv master=${kv.master_pipe} victim=${kv.victim_pipe} ok=${ok}`);

    return ok;
  },

  race(info) {
    const attempt = (info.attempt ?? 0) + 1;
    const total = info.total ?? '?';
    const outs = info.outs === undefined ? '?' : `0x${(info.outs >>> 0).toString(16)}`;
    const reason = info.reason ? ` reason=${info.reason}` : '';
    const req = info.req_id !== undefined ? ` req_id=${info.req_id}` : '';
    const gen = info.gen !== undefined ? ` gen=${info.gen}` : '';
    const phase = info.phase ? ` phase=${info.phase}` : '';
    const del = info.delete_called !== undefined ? ` delete=${info.delete_called}` : '';

    logger.debug(
      `[race] attempt=${attempt}/${total}${gen}${req} outs0=${outs} tcp_state=${info.tcp_state}` +
        ` won=${info.won} verified=${info.verified}${phase}${del}${reason}`,
    );
  },
};

diag.init();
//#endregion
