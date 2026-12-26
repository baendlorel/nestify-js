import { describe, it, expect, afterEach } from 'vitest';
import fastify from 'fastify';

import {
  apply,
  Controller,
  Get,
  Module,
  Pipe,
  Guard,
  UseGuards,
  NestifyPipe,
  NestifyGuard,
} from '../src/index.js';
import type { ExecutionContext, PipeFullSchema } from '../src/index.js';

const calls: string[] = [];

@Pipe()
class PipeA extends NestifyPipe {
  transform(_context: ExecutionContext, input: any[], _schema?: PipeFullSchema) {
    calls.push('pipeA');
    return input ?? [];
  }
}
@Pipe()
class PipeB extends NestifyPipe {
  transform(_context: ExecutionContext, input: any[], _schema?: PipeFullSchema) {
    calls.push('pipeB');
    return input ?? [];
  }
}
@Guard()
class GuardA extends NestifyGuard {
  canActivate(_context: ExecutionContext) {
    calls.push('guardA');
    return true;
  }
}
@Guard()
class GuardB extends NestifyGuard {
  canActivate(_context: ExecutionContext) {
    calls.push('guardB');
    return true;
  }
}

@Controller('t')
class TController {
  @Get('x')
  x() {
    return { ok: true };
  }
}
@Controller('t2')
@UseGuards(GuardB)
class T2Controller {
  @Get('y')
  y() {
    return { ok: true };
  }
}

@Module({ controllers: [TController, T2Controller], providers: [GuardB] })
class AppModule {}

describe('useGlobalXXX boot options', () => {
  afterEach(() => {
    calls.length = 0;
  });

  it('applies globals in array order, guards before route-level ones', async () => {
    const app = fastify();
    await apply(app, {
      rootModule: AppModule,
      registerGlobalMiddlewares: [GuardB],
      useGlobalPipes: [PipeA, PipeB],
      useGlobalGuards: [GuardA],
    });

    const res = await app.inject({ method: 'GET', url: '/t/x' });
    expect(res.statusCode).toBe(200);
    expect(calls).toEqual(['guardA', 'pipeA', 'pipeB']);

    calls.length = 0;
    const res2 = await app.inject({ method: 'GET', url: '/t2/y' });
    expect(res2.statusCode).toBe(200);
    expect(calls).toEqual(['guardA', 'guardB', 'pipeA', 'pipeB']);

    await app.close();
  });
});
