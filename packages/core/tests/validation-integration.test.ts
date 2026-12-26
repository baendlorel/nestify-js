import fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import {
  apply,
  Args,
  Body,
  Params,
  Query,
  Controller,
  ExecutionContext,
  Filter,
  Get,
  Guard,
  Interceptor,
  Module,
  NestifyFilter,
  NestifyGuard,
  NestifyInterceptor,
  NestifyInterceptorNextHandler,
  Post,
  UseFilters,
  UseGuards,
  UsePipes,
  Pipe,
  NestifyPipe,
  type NestifyInstance,
  type PipeFullSchema,
} from '@core/index.js';
import { IsString, IsInt, Min, IsOptional, Type, ValidationError } from '@nestify-js/validator';
import { BadRequestException } from '@core/exceptions/index.js';

function createApp() {
  return fastify() as unknown as NestifyInstance;
}

class NameDto {
  @IsString()
  name!: string;
}

class IdDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id!: number;
}

describe('@Args integration', () => {
  it('validates body via DTO and returns 400 on failure', async () => {
    @Controller()
    class Ctrl {
      @Post()
      @Args({ body: NameDto })
      handle({ body }: { body: NameDto }) {
        return body;
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      expect((await app.inject({ method: 'POST', url: '/', payload: {} })).statusCode).toBe(400);
      const ok = await app.inject({ method: 'POST', url: '/', payload: { name: 'alice' } });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({ name: 'alice' });
    } finally {
      await app.close();
    }
  });

  it('passes raw request parts with true', async () => {
    @Controller()
    class Ctrl {
      @Post()
      @Args({ body: true, query: true })
      handle({ body, query }: any) {
        return { body, query };
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      const res = await app.inject({ method: 'POST', url: '/?a=1', payload: { b: 2 } });
      expect(res.json()).toEqual({ body: { b: 2 }, query: { a: '1' } });
    } finally {
      await app.close();
    }
  });

  it('supports sync and async function extractors', async () => {
    @Controller()
    class Ctrl {
      @Get()
      @Args({
        token: (req) => req.headers['x-token'],
        delayed: async () => {
          return 42;
        },
      })
      handle({ token, delayed }: any) {
        return { token, delayed };
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      const res = await app.inject({ method: 'GET', url: '/', headers: { 'x-token': 'abc' } });
      expect(res.json()).toEqual({ token: 'abc', delayed: 42 });
    } finally {
      await app.close();
    }
  });

  it('@Body unwraps: handler receives value directly', async () => {
    @Controller()
    class Ctrl {
      @Post()
      @Body(NameDto)
      handle(body: NameDto) {
        return body;
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      const res = await app.inject({ method: 'POST', url: '/', payload: { name: 'bob' } });
      expect(res.json()).toEqual({ name: 'bob' });
    } finally {
      await app.close();
    }
  });

  it('@Params with DTO coerces string params', async () => {
    @Controller()
    class Ctrl {
      @Get(':id')
      @Params(IdDto)
      handle(params: IdDto) {
        return params;
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      expect((await app.inject('/42')).json()).toEqual({ id: 42 });
      expect((await app.inject('/invalid')).statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('no decorator: handler receives (request, reply)', async () => {
    @Controller()
    class Ctrl {
      @Get()
      handle(req: any, reply: any) {
        return { hasReq: !!req, hasReply: !!reply };
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      expect((await app.inject('/')).json()).toEqual({ hasReq: true, hasReply: true });
    } finally {
      await app.close();
    }
  });

  it('guards and interceptors run before args resolution', async () => {
    const events: string[] = [];
    @Guard()
    class G extends NestifyGuard {
      canActivate() {
        events.push('guard');
        return true;
      }
    }
    @Interceptor()
    class I extends NestifyInterceptor {
      intercept(_ctx: ExecutionContext, next: NestifyInterceptorNextHandler) {
        events.push('interceptor');
        return next;
      }
    }
    @Controller()
    @UseGuards(G)
    class Ctrl {
      @Post()
      @Args({ body: NameDto })
      handle({ body }: any) {
        events.push('handler');
        return body;
      }
    }
    @Module({ controllers: [Ctrl], providers: [G] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App, useGlobalInterceptors: [I] });
    try {
      await app.inject({ method: 'POST', url: '/', payload: { name: 'x' } });
      expect(events).toEqual(['guard', 'interceptor', 'handler']);
    } finally {
      await app.close();
    }
  });

  it('validation error enters filter chain', async () => {
    const filter = vi.fn();
    @Filter(BadRequestException)
    class F extends NestifyFilter {
      catch(ctx: ExecutionContext) {
        filter();
        ctx.switchToHttp().getReply().status(422).send('filtered');
      }
    }
    @Controller()
    @UseFilters(F)
    class Ctrl {
      @Post()
      @Args({ body: NameDto })
      handle() {
        return 'unreachable';
      }
    }
    @Module({ controllers: [Ctrl], providers: [F] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      const res = await app.inject({ method: 'POST', url: '/', payload: {} });
      expect(res.statusCode).toBe(422);
      expect(filter).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });

  it('guard denial prevents args resolution', async () => {
    const extractor = vi.fn(() => 'should not run');
    @Guard()
    class Deny extends NestifyGuard {
      canActivate() {
        return false;
      }
    }
    @Controller()
    @UseGuards(Deny)
    class Ctrl {
      @Get()
      @Args({ custom: extractor })
      handle() {
        return 'unreachable';
      }
    }
    @Module({ controllers: [Ctrl], providers: [Deny] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      expect((await app.inject('/')).statusCode).toBe(403);
      expect(extractor).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('custom pipes still run alongside @Args (side effects)', async () => {
    const pipeFn = vi.fn();
    @Pipe()
    class SideEffect extends NestifyPipe {
      transform(_ctx: ExecutionContext, input: any[], _schema?: PipeFullSchema) {
        pipeFn();
        return input;
      }
    }
    @Controller()
    @UsePipes(SideEffect)
    class Ctrl {
      @Post()
      @Args({ body: true })
      handle({ body }: any) {
        return body;
      }
    }
    @Module({ controllers: [Ctrl], providers: [SideEffect] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      const res = await app.inject({ method: 'POST', url: '/', payload: { x: 1 } });
      expect(res.json()).toEqual({ x: 1 });
      expect(pipeFn).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });

  it('@IsOptional(fn) applies dynamic default in @Args path', async () => {
    class DefaultDto {
      @IsOptional(() => 'fallback')
      @IsString()
      value!: string;
    }
    @Controller()
    class Ctrl {
      @Post()
      @Args({ body: DefaultDto })
      handle({ body }: any) {
        return body;
      }
    }
    @Module({ controllers: [Ctrl] })
    class App {}
    const app = createApp();
    await apply(app, { rootModule: App });
    try {
      expect((await app.inject({ method: 'POST', url: '/', payload: {} })).json()).toEqual({ value: 'fallback' });
      expect((await app.inject({ method: 'POST', url: '/', payload: { value: 'given' } })).json()).toEqual({
        value: 'given',
      });
    } finally {
      await app.close();
    }
  });
});
