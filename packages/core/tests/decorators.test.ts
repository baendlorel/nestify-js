import { describe, it, expect } from 'vitest';
import { Body, Params, Query, Args } from '@core/index.js';
import { sym } from '@nestify-js/shared';
import { IsString } from '@nestify-js/validator';
import { metaGet } from '@core/register/meta.js';
import type { ArgsMeta } from '@core/types/index.js';

function getArgsMeta(cls: any, methodName: string): ArgsMeta | undefined {
  return metaGet<ArgsMeta>(cls, [sym.route.root, methodName, sym.route.args]);
}

describe('@Args / @Body / @Params / @Query metadata', () => {
  it('@Args stores spec without unwrap', () => {
    class Ctrl {
      @Args({ body: true, query: true })
      handler() {}
    }
    const meta = getArgsMeta(Ctrl, 'handler');
    expect(meta).toEqual({ spec: { body: true, query: true } });
    expect(meta!.unwrap).toBeUndefined();
  });

  it('@Body() defaults to true and unwraps body', () => {
    class Ctrl {
      @Body()
      handler() {}
    }
    expect(getArgsMeta(Ctrl, 'handler')).toEqual({ spec: { body: true }, unwrap: 'body' });
  });

  it('@Body(true) is explicit raw', () => {
    class Ctrl {
      @Body(true)
      handler() {}
    }
    expect(getArgsMeta(Ctrl, 'handler')).toEqual({ spec: { body: true }, unwrap: 'body' });
  });

  it('@Params() defaults to true and unwraps params', () => {
    class Ctrl {
      @Params()
      handler() {}
    }
    expect(getArgsMeta(Ctrl, 'handler')).toEqual({ spec: { params: true }, unwrap: 'params' });
  });

  it('@Query() defaults to true and unwraps query', () => {
    class Ctrl {
      @Query()
      handler() {}
    }
    expect(getArgsMeta(Ctrl, 'handler')).toEqual({ spec: { query: true }, unwrap: 'query' });
  });

  it('@Body with extractor function', () => {
    const fn = (req: any) => req.body.nested;
    class Ctrl {
      @Body(fn)
      handler() {}
    }
    const meta = getArgsMeta(Ctrl, 'handler');
    expect(meta!.spec.body).toBe(fn);
    expect(meta!.unwrap).toBe('body');
  });

  it('last applied @Args overwrites earlier ones (topmost in source wins)', () => {
    class Ctrl {
      @Args({ body: true })
      @Args({ query: true })
      handler() {}
    }
    // Decorators apply bottom-up: @Args({query}) first, then @Args({body}) overwrites.
    expect(getArgsMeta(Ctrl, 'handler')).toEqual({ spec: { body: true } });
  });

  it('@Args rejects true for non-reserved keys', () => {
    expect(() => {
      class Ctrl {
        @Args({ custom: true } as any)
        handler() {}
      }
      return Ctrl;
    }).toThrow(/reserved keys/);
  });

  it('@Args rejects non-function, non-true source', () => {
    expect(() => {
      class Ctrl {
        @Args({ body: 123 } as any)
        handler() {}
      }
      return Ctrl;
    }).toThrow(/must be true, a DTO class, or a function/);
  });

  it('unwrap sugar validates its source like @Args', () => {
    expect(() => {
      class Ctrl {
        @Body(123 as any)
        handler() {}
      }
      return Ctrl;
    }).toThrow(/must be true, a DTO class, or a function/);
  });

  it('@Args rejects a DTO class on a non-reserved key', () => {
    class Dto {
      @IsString()
      name!: string;
    }
    expect(() => {
      class Ctrl {
        @Args({ custom: Dto })
        handler() {}
      }
      return Ctrl;
    }).toThrow(/reserved keys/);
  });

  it('rejects a DTO class without validator decorators', () => {
    class Dto {
      name!: string;
    }
    expect(() => {
      class Ctrl {
        @Body(Dto)
        handler() {}
      }
      return Ctrl;
    }).toThrow(/'Dto' for 'body' has no validator decorators/);
  });
});
