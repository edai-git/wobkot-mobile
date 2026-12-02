class ExploitContext {
  constructor() {
    this.reset();
  }

  reset() {
    this.run_id = typeof diag !== 'undefined' ? diag.run_id : '';
    this.dirty = false;
    this.workers = new Set();
    this.transfers = new Set();
    this.errors = [];
  }

  registerWorker(worker) {
    this.workers.add(worker);
    return worker;
  }

  unregisterWorker(worker) {
    this.workers.delete(worker);
  }

  registerTransfer(value) {
    this.transfers.add(value);
    return value;
  }

  markDirty(error) {
    this.dirty = true;
    if (error) this.errors.push(error.message || String(error));
  }

  status() {
    return {
      run_id: this.run_id,
      dirty: this.dirty,
      workers: this.workers.size,
      transfers: this.transfers.size,
      errors: [...this.errors],
    };
  }
}

const exploitContext = new ExploitContext();
