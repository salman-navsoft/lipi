/** Checking bundle budgets against build output. */
import { parseSize, type Budget } from './config.js';
import { formatBytes, initialFiles, type OutputFile } from './vite.js';

export interface BudgetResult {
  readonly level: 'ok' | 'warning' | 'error';
  readonly message: string;
}

function label(b: Budget): string {
  return b.type === 'bundle' ? `bundle '${b.name ?? ''}'` : b.type;
}

/** Evaluates each budget; per-file budgets (`anyScript`, `anyStyle`) give one result per file. */
export function checkBudgets(
  budgets: readonly Budget[],
  files: readonly OutputFile[],
): BudgetResult[] {
  const results: BudgetResult[] = [];
  for (const b of budgets) {
    const measure = (fs: readonly OutputFile[]): number =>
      fs.reduce((sum, f) => sum + (b.compression === 'raw' ? f.raw : f.gzip), 0);
    const groups: { what: string; size: number }[] = [];
    switch (b.type) {
      case 'initial':
        groups.push({ what: 'initial', size: measure(initialFiles(files)) });
        break;
      case 'all':
        groups.push({ what: 'all files', size: measure(files) });
        break;
      case 'bundle': {
        const matched = files.filter((f) => f.kind === 'script' && f.name === b.name);
        if (matched.length === 0) {
          results.push({
            level: 'error',
            message: `Budget for ${label(b)}: no script chunk named '${b.name ?? ''}' (chunks: ${files
              .filter((f) => f.kind === 'script')
              .map((f) => f.name)
              .join(', ')}).`,
          });
          continue;
        }
        groups.push({ what: label(b), size: measure(matched) });
        break;
      }
      case 'anyScript':
      case 'anyStyle':
        for (const f of files.filter(
          (x) => x.kind === (b.type === 'anyScript' ? 'script' : 'style'),
        ))
          groups.push({ what: f.fileName, size: measure([f]) });
        break;
    }
    const error = b.maximumError === undefined ? null : parseSize(b.maximumError, label(b));
    const warning = b.maximumWarning === undefined ? null : parseSize(b.maximumWarning, label(b));
    const unit = b.compression === 'raw' ? '' : ' gzip';
    for (const g of groups) {
      if (error !== null && g.size > error) {
        results.push({
          level: 'error',
          message: `${g.what} is ${formatBytes(g.size)}${unit}, over the error budget of ${formatBytes(error)} (${label(b)}).`,
        });
      } else if (warning !== null && g.size > warning) {
        results.push({
          level: 'warning',
          message: `${g.what} is ${formatBytes(g.size)}${unit}, over the warning budget of ${formatBytes(warning)} (${label(b)}).`,
        });
      } else {
        results.push({
          level: 'ok',
          message: `${g.what}: ${formatBytes(g.size)}${unit} (${label(b)}).`,
        });
      }
    }
  }
  return results;
}
