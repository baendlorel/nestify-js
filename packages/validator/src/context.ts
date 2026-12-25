/**
 * Internal bridge between the transformer and the field validation decorators.
 *
 * `plainToInstance` computes every field value (including `@Type` / `@Transform`
 * results) before constructing the class. While the constructor runs, decorator
 * field initializers read those values from this stack instead of the declared
 * initial value, so validation always sees the input value.
 */
interface TransformFrame {
  metadata: object;
  values: Map<PropertyKey, unknown>;
}

const frames: TransformFrame[] = [];

/**
 * Checks whether `ancestor` is the same object as `descendant` or appears in its prototype chain.
 * Class metadata inherits from its parent class metadata, so a parent field decorator
 * runs with the parent metadata object while the frame carries the child metadata object.
 */
function isMetadataAncestor(ancestor: object, descendant: object): boolean {
  let current: object | null = descendant;
  while (current) {
    if (current === ancestor) {
      return true;
    }
    current = Object.getPrototypeOf(current) as object | null;
  }
  return false;
}

export function withTransformFrame<T>(metadata: object, values: Map<PropertyKey, unknown>, run: () => T): T {
  frames.push({ metadata, values });
  try {
    return run();
  } finally {
    frames.pop();
  }
}

export function readInjectedValue(metadata: object, name: PropertyKey, fallback: unknown): unknown {
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i];
    if (isMetadataAncestor(metadata, frame.metadata)) {
      return frame.values.has(name) ? frame.values.get(name) : fallback;
    }
  }
  return fallback;
}
