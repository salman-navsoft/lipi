/** The shape of results/results.json (raw samples; all statistics are derived from it). */

export interface BundleSize {
  /** Number of JavaScript files in the production build. */
  readonly files: number;
  /** Bytes, uncompressed. */
  readonly raw: number;
  /** Bytes, gzip level 9. */
  readonly gzip: number;
  /** Bytes, brotli quality 11. */
  readonly brotli: number;
}

export interface MemorySamples {
  /** JS heap bytes after load (after a forced GC). */
  readonly ready: number[];
  /** After creating 1,000 rows. */
  readonly run1k: number[];
  /** After 5 more create/clear cycles, ending empty. */
  readonly cycles: number[];
}

export interface Failure {
  readonly framework: string;
  readonly operation: string;
  readonly message: string;
}

export interface Results {
  readonly schema: 1;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly command: string;
  readonly settings: {
    readonly runs: number;
    readonly warmups: number;
    readonly cpuThrottling: number;
    readonly seed: number;
    readonly headless: boolean;
    readonly viewport: string;
  };
  readonly environment: {
    readonly os: string;
    readonly cpu: string;
    readonly cpuCount: number;
    readonly memoryGiB: number;
    readonly node: string;
    readonly chrome: string;
    /** 1-minute load average when the run started and when it finished. */
    readonly loadAverage: readonly [start: number, end: number];
  };
  readonly frameworks: readonly { id: string; name: string; version: string }[];
  readonly operations: readonly { id: string; label: string; description: string }[];
  /** Milliseconds per operation and framework. */
  readonly samples: Record<string, Record<string, { total: number[]; script: number[] }>>;
  readonly memory: Record<string, MemorySamples>;
  /** First contentful paint, milliseconds. */
  readonly startup: Record<string, number[]>;
  readonly bundle: Record<string, BundleSize>;
  readonly failures: readonly Failure[];
}
