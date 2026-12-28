# Nestify

[![npm version](
https://img.shields.io/npm/v/nestify-js.svg)](https://www.npmjs.com/package/nestify-js) [![npm downloads](http://img.shields.io/npm/dm/nestify-js.svg)](https://npmcharts.com/compare/nestify-js,token-types?start=1200&interval=30)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT) [![Codacy Badge](https://api.codacy.com/project/badge/Grade/59dd6795e61949fb97066ca52e6097ef)](https://www.codacy.com/app/Borewit/nestify-js?utm_source=github.com&utm_medium=referral&utm_content=Borewit/nestify-js&utm_campaign=Badge_Grade)

[中文版本 README.zh.md](./README.zh.md)

> ⚠️ **Warning**: This is not an official release version. APIs may change in the future.

**Nestify** is a NestJS-like dependency injection framework for Fastify, built on the Stage 3 decorator specification instead of the legacy experimental decorators used by NestJS.

## Installation

```bash
pnpm add nestify-js
```

> Note: it is recommended to set `"strictPropertyInitialization": false` in your tsconfig.json to avoid linting issues with property injection.

## Quick Start

Requests are validated with DTO classes, whose decorators come from `@nestify-js/validator` (`pnpm add @nestify-js/validator`).

```typescript
import {
  Module, Controller, Injectable, Inject,
  Get, Post, Body, Params,
  nestify,
} from 'nestify-js';
import { IsInt, IsString, Type } from '@nestify-js/validator';

class IdDto {
  @Type(() => Number) // path params are strings
  @IsInt()
  id!: number;
}

class CreateUserDto {
  @IsString()
  name!: string;
}

@Injectable()
class UserService {
  private users = [{ id: 1, name: 'Alice' }];

  getUsers() {
    return this.users;
  }

  createUser(body: { name: string }) {
    const user = { id: Date.now(), ...body };
    this.users.push(user);
    return user;
  }
}

@Controller('/api/users')
class UserController {
  @Inject(UserService)
  userService: UserService;

  @Get('/')
  getUsers() {
    return this.userService.getUsers();
  }

  @Get('/:id')
  @Params(IdDto)
  getUser(params: IdDto) {
    return this.userService.getUsers().find((u) => u.id === params.id);
  }

  @Post('/')
  @Body(CreateUserDto)
  createUser(body: CreateUserDto) {
    return this.userService.createUser(body);
  }
}

@Module({
  providers: [UserService],
  controllers: [UserController],
})
class AppModule {}

await nestify(AppModule, {
  logger: true,
  listen: true, // uses the `PORT` / `HOST` env vars, defaults to 3000 / 0.0.0.0
});
```

## Routes

### HTTP Method Decorators

`@Get`, `@Post`, `@Put`, `@Patch`, `@Delete` define routes on controller methods; `HttpMethod(method)` covers the rest:

```typescript
import { Controller, Get, Post, HttpMethod } from 'nestify-js';

@Controller('/api') // route prefix, optional
class UserController {
  @Get('/users')
  getUsers() {
    return { users: [] };
  }

  @Post('/users')
  createUser() {
    return { message: 'User created' };
  }

  @(HttpMethod('OPTIONS')('/users'))
  optionsUsers() {
    return { methods: ['GET', 'POST'] };
  }
}
```

### Handler Arguments

Handlers always receive `(args, request, reply)`: the first argument is the route's args object (produced by the pipe chain), followed by the Fastify request and reply. With `@Args`, `args` contains one key per entry in the spec:

```typescript
const createArgs = {
  params: IdDto,
  body: CreateUserDto,
  query: true,
  token: (request) => request.headers['x-token'],
} satisfies ArgsSpec;

@Controller('/teams')
class TeamController {
  @Post('/:id/users')
  @Args(createArgs)
  createUser({ params, body, query, token }: ArgsOf<typeof createArgs>) {
    return { teamId: params.id, name: body.name, query, token };
  }
}
```

| Source                      | Value                                                         | Allowed keys              |
| --------------------------- | ------------------------------------------------------------- | ------------------------- |
| `true`                      | the raw request part                                          | `body`, `params`, `query` |
| DTO class                   | converted and validated instance; a failure responds with 400 | `body`, `params`, `query` |
| `(request, reply) => value` | whatever the function returns (may be async)                  | any                       |

DTO conversion is delegated to the instance's `nestifyValidationCompiler` (default uses `@nestify-js/validator`'s compiled validator: converts and validates the plain object in place without creating a DTO instance). Configure it globally via `nestify(AppModule, { nestifyValidationCompiler })` or set `app.nestifyValidationCompiler`; invalid specs are rejected when the class is defined.

`@Body`, `@Params` and `@Query` are shortcuts for a single key that pass the value itself: `(value, request, reply)`. Their source defaults to `true`. These three decorators are mutually exclusive; only one may be used per method (the topmost wins).

```typescript
@Get('/')
@Query()
getUsers(query: unknown) {
  return { query };
}
```

Use one of these decorators per method; if there are several, the topmost wins.

### Route Schema

Everything about a route comes from decorators and pipes; there is no way to pass raw Fastify route
options.

- DTO classes validate requests but add nothing to the route schema.
- `@UsePipes({ pipe, schema })` forwards the schema of the first method-level pipe carrying one to the
  Fastify route, for Swagger and response serialization. Fastify does not validate requests against it;
  the pipe receives it as its third argument.
- `@BodyLimit(bytes)` sets the request body size limit of **one route**(defaults to the server `bodyLimit`).
- `@Description({ summary, description, tags })` adds OpenAPI information to the route schema.

```typescript
@Controller('/files')
class FileController {
  @Post('/upload')
  @BodyLimit(10 * 1024 * 1024)                     // ← this route accepts 10MB
  @Description({ summary: 'Upload a file', tags: ['files'] })
  @Body(UploadDto)                                 // ← validation
  uploadFile(body: UploadDto) {
    return { uploaded: true };
  }
}
```

## Dependency Injection

```typescript
@Injectable() // marks a class as injectable
class UserService {}

@Module({
  imports: [DatabaseModule],          // other modules
  providers: [UserService],           // services of this module
  controllers: [UserController],      // controllers of this module
  exports: [UserService],             // providers visible to importing modules
})
class UserModule {}

@Injectable()
class UserController {
  @Inject(UserService)       // inject by class
  userService: UserService;

  @Inject('DATABASE_URL')    // or by string/symbol token
  databaseUrl: string;
}
```

Modules can import other modules and use their exported providers. Circular dependencies are allowed inside one module; set `allowCrossModuleCircularReference: true` in the boot options to allow them across modules. Providers are singletons **per app instance** — see [Multiple Instances](#multiple-instances).

## Middleware

There are four kinds of middleware: **Guards**, **Interceptors**, **Pipes** and **Filters**. Custom middleware classes must extend `NestifyGuard` / `NestifyInterceptor` / `NestifyPipe` / `NestifyFilter` and be registered in some module's `providers` (or via `useGlobalXXX`, see below). They are `Injectable`, so `@Inject` works inside them.

Execution order of a single request:

```
Request → Guard → Interceptor(enter) → Pipe → Controller method → Interceptor(leave) → Response
            └──────────────────── Unhandled exception → Filter ────────────────────┘
```

Middlewares can be applied with `@UseGuards` / `@UseInterceptors` / `@UsePipes` / `@UseFilters` on a **controller class** (all routes) or on a **method** (that route only). Same-kind middlewares run in order: global → controller → method.

All middlewares receive an `ExecutionContext`:

```typescript
const http = context.switchToHttp();
http.getRequest<FastifyRequest>(); // fastify request object
http.getReply<FastifyReply>();     // fastify reply object
context.getClass();                // current controller class
context.getHandler();              // current handler method
```

### Guards

Returning `false` or throwing from `canActivate` aborts the request:

```typescript
@Guard()
class AuthGuard extends NestifyGuard {
  @Inject(AuthService)
  authService: AuthService;

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    return request.headers.authorization === 'Bearer valid-token';
    // or throw new UnauthorizedException() for a specific error
  }
}

@Module({ controllers: [AdminController], providers: [AuthGuard] }) // must be registered
class AdminModule {}

@Controller('/admin')
@UseGuards(AuthGuard)               // controller level
class AdminController {
  @Get('/dashboard')
  getDashboard() {
    return { data: 'sensitive' };
  }

  @Get('/stats')
  @UseGuards(AnotherGuard)          // method level, runs after controller-level guards
  getStats() {
    return { data: 'stats' };
  }
}
```

### Interceptors

An interceptor receives `(context, next)` and must return `next`. Map the response or handle errors with its chainable `.map()` / `.catch()`:

```typescript
@Interceptor()
class LoggingInterceptor extends NestifyInterceptor {
  intercept(context: ExecutionContext, next: NestifyInterceptorNextHandler) {
    const start = Date.now();

    return next
      .map((result: any) => {
        // runs on the way out: method → controller → global
        return { data: result, elapsed: Date.now() - start };
      })
      .catch((error: unknown) => {
        // recover by returning a value, or rethrow to continue the failure
        throw error;
      });
  }
}

@Controller('/api')
@UseInterceptors(LoggingInterceptor)
class ApiController {
  @Get('/data')
  getData() {
    return { value: 'example' };
  }
}
```

- Interceptors enter in registration order (global → controller → method); their `.map()` callbacks run in reverse order.
- Each `.map()` receives the current result and its return value is passed to the next outer interceptor, finally used as the response.

### Pipes

Pipes validate and transform the route's args object. They run after guards and entering interceptors, and their errors are passed to Nestify filters. The initial input is a fresh `{}` object per request; each pipe's return value becomes the next pipe's `input`, and the last pipe's return value becomes the handler's first argument (`args`). Fastify's own route validation is disabled: a pipe given a `schema` is responsible for checking it.

```typescript
@Pipe()
class TrimPipe extends NestifyPipe {
  async transform(context: ExecutionContext, args: any = {}, schema?: PipeFullSchema) {
    // each pipe receives and returns the args object
    return { ...args, body: args.body };
  }
}

@Controller('/users')
@UsePipes(TrimPipe) // also works without a schema (transformation only)
class UserController {
  @Post('/')
  @UsePipes(TrimPipe)
  createUser(args: any) {
    // ...
  }
}
```

`@Args` / `@Body` / `@Params` / `@Query` are implemented as a built-in pipe that runs first in the chain. User pipes then receive the extracted args object and may transform it further:

```typescript
@Pipe()
class ClientIpPipe extends NestifyPipe {
  transform(context: ExecutionContext, args: any = {}) {
    return { ...args, ip: context.switchToHttp().getRequest().ip };
  }
}

@Controller('/users')
class UserController {
  @Get('/ip')
  @UsePipes(ClientIpPipe) // must be registered in a module's `providers`
  getIp(args: { ip: string }) {
    return { ip: args.ip };
  }
}
```

### Filters

Filters handle exceptions thrown by routes. Specify the exception classes to catch in the decorator (omit to catch all):

Filters run in global → controller → method order. Nonmatching filters are skipped; once a filter sends a reply, later filters do not run. If none sends a reply, the default filter handles the exception.

```typescript
@Filter(HttpException)
class HttpExceptionFilter extends NestifyFilter {
  catch(context: ExecutionContext, exception: HttpException) {
    const response = context.switchToHttp().getReply();
    response.status(exception.status).send({
      error: exception.message,
      timestamp: new Date().toISOString(),
    });
  }
}

@Controller('/api')
@UseFilters(HttpExceptionFilter)
class ApiController {
  @Get('/error')
  throwError() {
    throw new HttpException('Something went wrong', 400);
  }
}
```

### Global Middleware

Apply middleware globally with the boot options — classes listed there are instantiated and applied automatically, no `providers` registration needed:

```typescript
await nestify(AppModule, {
  useGlobalGuards: [AuthGuard],
  useGlobalInterceptors: [LoggingInterceptor],
  useGlobalPipes: [ValidationPipe],
  useGlobalFilters: [HttpExceptionFilter],
});
```

Alternatively, register the `APP_GUARD` / `APP_INTERCEPTOR` / `APP_PIPE` / `APP_FILTER` tokens as providers; each of these tokens can only be registered once per app:

```typescript
@Module({
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
class AppModule {}
```

## File uploads

`@File` and `@Files` buffer uploaded files before invoking the handler to detect size-limit violations; an oversized file receives a 413 response. The exposed `file` stream reads from the buffered content, so account for the configured limits when sizing memory.

`@File` puts the upload at `args.file` and `@Files` puts the list at `args.files`; combine them with `@Args` to extract request fields in the same args object:

```typescript
@Post('/:id/avatar')
@Args({ params: IdDto })
@File()
uploadAvatar({ params, file }: { params: IdDto; file: MultipartFile }, request: FastifyRequest, reply: FastifyReply) {
  return { id: params.id, filename: file.filename };
}
```

## Cron Jobs

Decorate methods of an `@Injectable` provider with `@Cron(expression, uid?)`. Jobs are bound during bootstrap and **start automatically** once all modules are registered:

```typescript
import { Cron, CronExpressions } from 'nestify-js';

@Injectable()
class ScheduledTasks {
  @Cron(CronExpressions.EVERY_30_SECONDS)
  tick() {
    // ...
  }

  @Cron('0 0 * * *', 'daily-report') // uid is optional, needed for start/stop
  dailyReport() {
    // ...
  }
}

@Module({ providers: [ScheduledTasks] })
class AppModule {}
```

Errors thrown (or promises rejected) by a job are logged through the app logger; the schedule continues. Long intervals beyond Node's `setTimeout` cap (~24.8 days) are handled automatically, and all jobs are cleared on `app.close()`.

Control jobs through the app instance:

```typescript
app.getCronJobStates();    // [{ uid, expression, nextTime, running }]
app.stopCronJob('daily-report');
app.startCronJob('daily-report');
app.launchCronJobs();      // (re)start every non-running job; idempotent
```

## Multiple Instances

Every `nestify()` / `apply()` call creates a fully isolated application: its own injector, provider singletons, global middleware collections and cron jobs. The same module tree can therefore be mounted on several apps at once, e.g. for testing or multi-tenant setups:

```typescript
const [first, second] = await Promise.all([
  nestify(AppModule),
  nestify(AppModule),
]);

// each app has its own injector, collection and provider singletons
first.injector !== second.injector;
first.injector.get(UserService) !== second.injector.get(UserService);

await first.inject({ method: 'GET', url: '/api/users' }); // served by `first`'s instances
await first.close();
await second.close();
```

## Custom Decorators and Metadata

`createDecorator(key)` creates a Stage 3 class/method decorator that stores custom metadata:

```typescript
const Roles = createDecorator<string[]>('roles');

@Roles(['admin'])
@Controller('/admin')
class AdminController {
  @Get('/audit')
  @Roles(['auditor'])
  getAuditLog() {
    // ...
  }
}

@Guard()
class RolesGuard extends NestifyGuard {
  canActivate(context: ExecutionContext) {
    const controller = context.getClass();
    const handler = context.getHandler();
    const roles =
      getMethodMetadata<string[]>(controller, handler.name, 'roles') ??
      getClassMetadata<string[]>(controller, 'roles');

    const currentRole = 'admin'; // read this from the authenticated request or a service
    return !roles?.length || roles.includes(currentRole);
  }
}
```

Available helpers:

- `createDecorator<T>(key)` — creates a decorator usable on classes and methods.
- `getClassMetadata<T>(controller, key)` / `getMethodMetadata<T>(controller, methodName, key)` — read metadata.
- `setClassMetadata(context, key, value)` / `setMethodMetadata(context, key, value)` — write metadata from a custom Stage 3 decorator implementation.
- `SymbolMetadata` — the low-level Stage 3 metadata symbol for advanced use; prefer the helpers above.

### Do not extend decorated classes

For simplicity, metadata does not handle a subclass overriding its parent: decorators in a subclass write into objects shared with the parent class, so the parent changes too. Do not extend decorated classes (controllers, providers, modules, DTOs). Extending the undecorated middleware base classes such as `NestifyGuard` is fine.

## Application Bootstrap

### `nestify(rootModule, options?)` (recommended)

Creates the fastify instance, registers fastify plugins, applies all modules and (optionally) starts listening — all in one call. Returns the underlying fastify instance.

```typescript
const app = await nestify(AppModule, {
  logger: { level: 'info' },

  // fastify plugins registered before modules are applied
  plugins: [
    [multipart, { limits: { fileSize: 10 * 1024 * 1024 } }],
    [staticFiles, { root: './public', prefix: '/' }],
  ],

  listen: true, // or listen: { port: 8080, host: 'localhost' }
});
```

| Option                              | Type                                       | Description                                                                                                                |
| ----------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `logger`                            | `FastifyServerOptions['logger']`           | Shortcut for `fastify.logger`                                                                                              |
| `fastify`                           | `FastifyServerOptions`                     | Options passed to the fastify factory (`fastify(options)`); `routerOptions.ignoreTrailingSlash` is always forced to `true` |
| `plugins`                           | `readonly [plugin, options?][]`            | Fastify plugins registered before modules are applied                                                                      |
| `listen`                            | `boolean \| Partial<FastifyListenOptions>` | Start listening after all modules are registered; `true` uses `PORT` / `HOST` env vars (falling back to 3000 / 0.0.0.0)    |
| `allowCrossModuleCircularReference` | `boolean`                                  | Must be `true` to allow **cross-module** circular dependencies (same-module ones are always allowed). `@default false`     |
| `registerGlobalMiddlewares`         | `ProviderOptions[]`                        | Middlewares to instantiate without applying globally (the built-in `ThrottleGuard` is prepended automatically)             |
| `useGlobalGuards`                   | `ProviderOptions[]`                        | Applied globally, in array order: global → controller → method                                                             |
| `useGlobalInterceptors`             | `ProviderOptions[]`                        | Applied globally, in array order: global → controller → method → controller → global                                       |
| `useGlobalPipes`                    | `ProviderOptions[]`                        | Applied globally, in array order: global → controller → method                                                             |
| `nestifyValidationCompiler`         | `NestifyValidationCompiler`                | Converts and validates DTO argument sources; defaults to `defaultValidationCompiler` (`@nestify-js/validator`)             |
| `useGlobalFilters`                  | `ProviderOptions[]`                        | Applied globally as the bottom filters                                                                                     |

### `apply(app, options)`

If you need more control over the fastify instance (custom plugins, hooks, decorators...), create it yourself and use the lower-level `apply()`:

```typescript
import fastify from 'fastify';
import { apply, type NestifyInstance } from 'nestify-js';

// `apply()` requires a `NestifyInstance`, because it installs the cron methods
// on it while registering modules
const app = fastify({ logger: true }) as NestifyInstance;

await apply(app, { rootModule: AppModule });

app.getCronJobStates(); // available after apply(); cron jobs have started
await app.listen({ port: 3000 });
```

## Features

- ✅ Modern Stage 3 decorators
- ✅ Dependency injection with circular dependency support
- ✅ HTTP method decorators (GET, POST, PUT, PATCH, DELETE, ...)
- ✅ Route parameters, query, and body validation
- ✅ Guards, interceptors, pipes and exception filters
- ✅ Global middleware via boot options or `APP_*` tokens
- ✅ Module system with imports/exports
- ✅ Built-in cron scheduler with runtime control
- ✅ Fully isolated multiple app instances
- ✅ OpenAPI/Swagger schema support and built-in HTTP exceptions
- ✅ File upload (`@fastify/multipart`) built in

## License

MIT
