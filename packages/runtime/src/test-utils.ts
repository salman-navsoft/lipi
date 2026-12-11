/**
 * Helpers for this package's tests. Excluded from the package build.
 * @internal
 */
import { createOwner, disposeOwner, runWithOwner, type Owner } from '@lipi-js/reactivity/internal';

/** Renders `render()` into a fresh container inside a root owner. */
export function mount(render: () => Node): {
  container: HTMLElement;
  owner: Owner;
  dispose(): void;
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const owner = createOwner(null);
  container.appendChild(runWithOwner(owner, render));
  return {
    container,
    owner,
    dispose() {
      disposeOwner(owner);
      container.remove();
    },
  };
}

/** Counts DOM mutations (records) made while `fn` runs. */
export function countMutations(
  target: Node,
  fn: () => void,
): { added: number; removed: number; records: number } {
  const observer = new MutationObserver(() => undefined);
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  fn();
  const records = observer.takeRecords();
  observer.disconnect();
  let added = 0;
  let removed = 0;
  for (const r of records) {
    added += r.addedNodes.length;
    removed += r.removedNodes.length;
  }
  return { added, removed, records: records.length };
}

/** Visible text of an element, with whitespace collapsed. */
export function text(node: Node): string {
  return (node.textContent ?? '').replace(/\s+/g, ' ').trim();
}
