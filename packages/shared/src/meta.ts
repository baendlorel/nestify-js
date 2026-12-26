/**
 * Metadata is stored at: `class[sym.metadata][sym.root][...keys]`
 *
 * ! Methods here should be used **AFTER** validation of parameters
 */
import type { Constructor, SSKey } from './types/primitive.js';
import { _get, _has, _set } from './native.js';
import { _isNil, _isPrimitive } from './asserts.js';
import { sym } from './sym.js';

/**
 * Copied from `ReflectDeep.get` of `reflect-deep`.
 */
function deepGet(target: any, keys: SSKey[]): any {
  const end = keys.length - 1;
  let node = target;
  for (let i = 0; i < end; i++) {
    if (!_has(node, keys[i])) {
      return;
    }
    node = _get(node, keys[i]);
    if (_isPrimitive(node)) {
      return;
    }
  }
  return _get(node, keys[end]);
}

/**
 * Copied from `ReflectDeep.set` of `reflect-deep`.
 */
function deepSet(target: any, keys: SSKey[], value: unknown): boolean {
  const end = keys.length - 1;
  let node = target;
  for (let i = 0; i < end; i++) {
    const child = _has(node, keys[i]) ? node[keys[i]] : {};
    if (_isPrimitive(child)) {
      return false;
    }
    if (!_set(node, keys[i], child)) {
      return false;
    }
    node = child;
  }
  return _set(node, keys[end], value);
}

/**
 * Set metadata of the class being decorated, leaving the parent class untouched.
 */
export function _metaSet<T = unknown>(context: DecoratorContext, keys: SSKey[], value: T): boolean {
  return deepSet(context.metadata, [sym.root, ...keys], value);
}

/**
 * Get metadata of a decorated class, inherited metadata included.
 */
export function _metaGetByClass<T = unknown>(cls: Constructor, keys: SSKey[]): T | undefined {
  if (_isNil(cls)) {
    return undefined;
  }
  return deepGet(cls, [sym.metadata, sym.root, ...keys]);
}

/**
 * Same as `metaGet`, for use in decorators where the class does not exist yet.
 */
export function _metaGet<T = unknown>(context: DecoratorContext, keys: SSKey[]): T | undefined {
  return deepGet(context.metadata, [sym.root, ...keys]);
}
