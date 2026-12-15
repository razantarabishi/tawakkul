interface PendingResponse {
  readonly controller: AbortController;
  promise: Promise<unknown>;
  readers: number;
  settled: boolean;
}

/** Bounded, short-lived responses; callers keep independent cancellation. */
export class ResponseCache {
  private readonly values = new Map<string, { value: unknown; expires: number }>();
  private readonly pending = new Map<string, PendingResponse>();
  private generation = 0;
  constructor(
    private readonly capacity = 64,
    private readonly lifetime = 120_000,
  ) {}

  clear(): void {
    this.generation++;
    this.values.clear();
    // Existing readers may finish, but their results cannot repopulate the cache.
    this.pending.clear();
  }

  read(
    key: string,
    loader: (signal: AbortSignal) => Promise<unknown>,
    signal: AbortSignal,
  ): Promise<unknown> {
    signal.throwIfAborted();
    const cached = this.values.get(key);
    if (cached && cached.expires > Date.now()) {
      this.values.delete(key);
      this.values.set(key, cached);
      return Promise.resolve(cached.value);
    }
    this.values.delete(key);
    let request = this.pending.get(key);
    if (!request) {
      const generation = this.generation;
      const next: PendingResponse = {
        controller: new AbortController(),
        promise: Promise.resolve(undefined),
        readers: 0,
        settled: false,
      };
      next.promise = Promise.resolve()
        .then(() => loader(next.controller.signal))
        .then((value) => {
          if (
            !next.controller.signal.aborted &&
            generation === this.generation &&
            value !== null &&
            value !== undefined &&
            this.lifetime > 0
          ) {
            while (this.values.size >= this.capacity) {
              const oldest = this.values.keys().next().value;
              if (oldest === undefined) break;
              this.values.delete(oldest);
            }
            this.values.set(key, { value, expires: Date.now() + this.lifetime });
          }
          return value;
        })
        .finally(() => {
          next.settled = true;
          if (this.pending.get(key) === next) this.pending.delete(key);
        });
      request = next;
      this.pending.set(key, request);
    }
    return this.join(request, key, signal);
  }

  private join(request: PendingResponse, key: string, signal: AbortSignal): Promise<unknown> {
    request.readers++;
    return new Promise((resolve, reject) => {
      let finished = false;
      const finish = () => {
        if (finished) return false;
        finished = true;
        signal.removeEventListener('abort', aborted);
        request.readers--;
        if (!request.readers && !request.settled) {
          if (this.pending.get(key) === request) this.pending.delete(key);
          request.controller.abort();
        }
        return true;
      };
      const aborted = () => {
        if (finish()) reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      };
      signal.addEventListener('abort', aborted, { once: true });
      request.promise.then(
        (value) => {
          if (finish()) resolve(value);
        },
        (error: unknown) => {
          if (finish()) reject(error);
        },
      );
      if (signal.aborted) aborted();
    });
  }
}
