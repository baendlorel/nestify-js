const nm = (cx: DecoratorContext) => String(cx.name);

/**
 * A custom validation decorator.
 * @param fn if returns `false`，it will consider as failure. Or you can throw at your will and returns nothing.
 */
export function Validate(fn: (value: unknown) => any) {
  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    return (v: unknown) => {
      if (fn(v) === false) {
        throw new Error(`${nm(cx)} validation failed`);
      }
      return v;
    };
  };
}

export function Max(n: number) {
  if (typeof n !== 'number') {
    throw new Error('Max decorator requires a number');
  }

  return function (_: undefined, cx: ClassFieldDecoratorContext) {
    return (v: unknown) => {
      if (typeof v !== 'number' || v > n) {
        throw new Error(`${nm(cx)} must be a number less than or equal to ${n}`);
      }
      return v;
    };
  };
}
