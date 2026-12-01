// CX7-S4: one place that decides when a browser run may start.
// A job is created first; it starts only when the job service says it is "running".
// Queued jobs start later, in creation order, when a running job settles or is cancelled.
// Provider-neutral: `start(job)` is supplied by the caller (JavaScript worker today, Python frame next).
export class RunDispatcher {
  #jobs;
  #pending = new Map();
  constructor(jobs) {
    if (!jobs || typeof jobs.create !== 'function' || typeof jobs.transition !== 'function' || typeof jobs.list !== 'function' || typeof jobs.cancel !== 'function') {
      throw new Error('RunDispatcher needs a job service with create, transition, list and cancel.');
    }
    this.#jobs = jobs;
  }
  get pendingCount() { return this.#pending.size; }
  async submit({ owner, origin = 'user', kind = 'javascript', start }) {
    if (typeof start !== 'function') throw new Error('submit needs a start function.');
    const job = await this.#jobs.create({ owner, origin, kind });
    if (job.state === 'running') {
      try { await start(job); }
      catch (error) { await this.settle(job.id, 'failed', String(error?.message ?? error)); throw error; }
    } else {
      this.#pending.set(job.id, start);
    }
    return job;
  }
  async settle(jobId, state, reason = null) {
    const row = (await this.#jobs.list()).find((item) => item.id === jobId);
    if (row && ['completed', 'failed', 'cancelled', 'interrupted'].includes(row.state)) return row; // already settled, never settle twice
    const next = await this.#jobs.transition(jobId, state, reason);
    await this.dispatchPromoted();
    return next;
  }
  async cancel(jobId, options = {}) {
    this.#pending.delete(jobId);
    const next = await this.#jobs.cancel(jobId, options);
    await this.dispatchPromoted();
    return next;
  }
  async dispatchPromoted() {
    // Re-read the job list after every start, because a failed start frees a slot and promotes the next queued job.
    for (let guard = 0; guard < 1000; guard++) {
      const row = (await this.#jobs.list()).find((item) => item.state === 'running' && this.#pending.has(item.id));
      if (!row) return;
      const start = this.#pending.get(row.id);
      this.#pending.delete(row.id);
      try { await start(row); }
      catch (error) { await this.#jobs.transition(row.id, 'failed', String(error?.message ?? error)); }
    }
  }
  forget(jobId) { this.#pending.delete(jobId); }
}
