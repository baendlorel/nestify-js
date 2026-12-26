import { getClassMetadata } from './metadata.js';

/**
 * Field validators run inside field initializers, which only see the declared initial value.
 * While `construct` runs, they read the input value from this frame instead.
 */
let frame: { metadata: object | undefined; values: Record<PropertyKey, unknown> } | undefined;

/** Instantiate `cls`, validating `values` instead of the declared initial values. */
export function construct<T>(cls: new (...args: any[]) => T, values: Record<PropertyKey, unknown>): T {
  const previous = frame;
  frame = { metadata: getClassMetadata(cls), values };
  try {
    return new cls();
  } finally {
    frame = previous;
  }
}

export function readInjected(metadata: object, name: PropertyKey, fallback: unknown): unknown {
  // A parent field decorator holds the parent metadata, which is on the prototype chain of the child's.
  const matches =
    frame && (frame.metadata === metadata || Object.prototype.isPrototypeOf.call(metadata, frame.metadata ?? {}));
  return matches && Object.hasOwn(frame!.values, name) ? frame!.values[name] : fallback;
}
