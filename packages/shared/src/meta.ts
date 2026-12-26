import type { Constructor, SSKey } from './types/primitive.js';
import { _get, _has, _set } from './native.js';
import { _isNil, _isPrimitive } from './asserts.js';
import { sym } from './sym.js';

/**
 * Metadata is stored at: `class[sym.metadata][sym.root][...keys]`
 *
 * ! Methods here should be used **AFTER** validation of parameters
 */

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
 * Set metadata of the class being decorated.
 * - Subclass metadata inherits from the parent's, so every object along the path is copied
 *   before writing, which leaves the parent class untouched.
 */
export function _metaSetCx<T = unknown>(context: DecoratorContext, keys: SSKey[], value: T): boolean {
  let node: any = context.metadata;
  let key: SSKey = sym.root;
  for (const next of keys) {
    node = node[key] = { ...node[key] };
    key = next;
  }
  return _set(node, key, value);
}

/**
 * Get metadata of a decorated class, inherited metadata included.
 */
export function _metaGet<T = unknown>(cls: Constructor, keys: SSKey[]): T | undefined {
  if (_isNil(cls)) {
    return undefined;
  }
  return deepGet(cls, [sym.metadata, sym.root, ...keys]);
}

/**
 * Same as `metaGet`, for use in decorators where the class does not exist yet.
 */
export function _metaGetCx<T = unknown>(context: DecoratorContext, keys: SSKey[]): T | undefined {
  return deepGet(context.metadata, [sym.root, ...keys]);
}
