/**
 * @lipi-js/cli — the `lipi` command-line tool. The package also exports
 * `defineConfig` for `lipi.config.ts`, and `run` for running commands from
 * code.
 */
export { COMMANDS, run, VERSION, type CliIO } from './cli.js';
export { defineConfig, type Budget, type BudgetType, type LipiConfig } from './config.js';
