import { sym } from './sym.js';
import type { Constructor, SSKey } from './types/primitive.js';

/**
 * Metadata is stored at: `class[sym.metadata][sym.root][...keys]`
 *
 * ! Methods here should be used **AFTER** validation of parameters
 */

const read = (metadata: any, keys: SSKey[]) => keys.reduce((node, key) => node?.[key], metadata?.[sym.root]);

/**
 * Set metadata of the class being decorated.
 * - Subclass metadata inherits from the parent's, so every object along the path is copied
 *   before writing, which leaves the parent class untouched.
 */
export function metaSet<T = unknown>(context: DecoratorContext, keys: SSKey[], value: T): boolean {
  let node: any = context.metadata;
  let key: SSKey = sym.root;
  for (const next of keys) {
    node = node[key] = { ...node[key] };
    key = next;
  }
  return Reflect.set(node, key, value);
}

/**
 * Get metadata of a decorated class, inherited metadata included.
 */
export function metaGet<T = unknown>(cls: Constructor, keys: SSKey[]): T | undefined {
  return read((cls as any)?.[sym.metadata], keys);
}

/**
 * Same as `metaGet`, for use in decorators where the class does not exist yet.
 */
export function metaGetByContext<T = unknown>(context: DecoratorContext, keys: SSKey[]): T | undefined {
  return read(context.metadata, keys);
}
