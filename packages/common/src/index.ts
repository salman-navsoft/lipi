/**
 * @lipi-js/common — built-in directives and pipes. Import them into a
 * component: `imports: [NgIf, NgFor, DatePipe]`, or all at once with
 * `COMMON_DIRECTIVES` / `COMMON_PIPES` in code that does not need
 * compile-time metadata.
 */
export {
  NgClass,
  NgFor,
  NgIf,
  NgStyle,
  NgSwitch,
  NgSwitchCase,
  NgSwitchDefault,
  NgTemplateOutlet,
  type NgForContext,
  type NgForTrackByFunction,
  type NgIfContext,
} from './directives.js';
export {
  CurrencyPipe,
  DatePipe,
  DecimalPipe,
  JsonPipe,
  KeyValuePipe,
  LOCALE_ID,
  LowerCasePipe,
  PercentPipe,
  SlicePipe,
  TitleCasePipe,
  UpperCasePipe,
  type KeyValue,
} from './pipes.js';

/** Version of this package. All @lipi-js/* packages are versioned in lockstep. */
export const VERSION = '0.1.0';
