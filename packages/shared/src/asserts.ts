import type { AnyFunction, Constructor, SSKey } from './types/primitive.js';
import { _isArray } from './native.js';

export function _isObject<T extends object>(o: unknown): o is T {
  return typeof o === 'object' && o !== null;
}

export function _isKey(o: unknown): o is SSKey {
  return typeof o === 'string' || typeof o === 'symbol';
}

export const _isPrimitive = (o: unknown) => o === null || (typeof o !== 'object' && typeof o !== 'function');

/**
 * Whether the value is `null` or `undefined`.
 */
export const _isNil = (value: unknown): value is null | undefined => value === undefined || value === null;

/**
 * A non-null, non-array object.
 */
export const _isRecord = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === 'object' && value !== null && !_isArray(value);

/**
 * Only criterion: newable
 */
export function _isConstructable(o: any): o is Constructor {
  if (typeof o !== 'function') {
    return false;
  }

  try {
    const temp = new Proxy(o, { construct: () => ({}) });
    new temp();
    return true;
  } catch {
    return false;
  }
}

export function _isFunction(o: any): o is AnyFunction {
  return typeof o === 'function';
}

export function _orFunction(o: any): o is AnyFunction | undefined {
  return typeof o === 'function' || o === undefined;
}

export function _isPathNode(p: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(p);
}
