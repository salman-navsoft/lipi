/**
 * Work the application is waiting for, which defines when it is stable.
 */
import { Injectable } from '@lipi-js/di';
import { computed, signal, untracked, type Signal } from '@lipi-js/reactivity';

/**
 * Work the application is waiting for (navigation, HTTP requests). The
 * server renders once there is none; hydration finishes then too.
 */
@Injectable({ providedIn: 'root' })
export class PendingTasks {
  private readonly count = signal(0);
  private readonly idleCallbacks = new Set<() => void>();
  /** True while any task is pending. */
  readonly hasPending: Signal<boolean> = computed(() => this.count() > 0);

  /** Adds a task; call the returned function (once) when it is done. */
  add(): () => void {
    this.count.update((n) => n + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.count.update((n) => n - 1);
      if (untracked(this.count) === 0) for (const cb of [...this.idleCallbacks]) cb();
    };
  }

  /** Runs `fn` as a task. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    const done = this.add();
    try {
      return await fn();
    } finally {
      done();
    }
  }

  /**
   * Resolves when no task is pending, checked after a macrotask (so work
   * started by promise callbacks and effects is counted).
   */
  whenStable(): Promise<void> {
    return new Promise((resolve) => {
      const check = (): void => {
        setTimeout(() => {
          if (untracked(this.count) === 0) {
            resolve();
          } else {
            const onIdle = (): void => {
              this.idleCallbacks.delete(onIdle);
              check();
            };
            this.idleCallbacks.add(onIdle);
          }
        }, 0);
      };
      check();
    });
  }
}
