import { isSignal, type Signal } from '@lipi-js/core';

/** Signal fields of an instance (inputs, models, signals, computeds): name → signal. */
export function signalFields(instance: object): [string, Signal<unknown>][] {
  return Object.entries(instance).filter((entry): entry is [string, Signal<unknown>] =>
    isSignal(entry[1]),
  );
}
