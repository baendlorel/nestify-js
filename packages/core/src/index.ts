// router decorators
export { Delete, Get, Patch, Post, Put, HttpMethod } from './decorators/router/http-methods.js';
export { BodyLimit } from './decorators/router/body-limit.js';
export { Description } from './decorators/router/description.js';
export { Controller } from './decorators/router/controller.js';
export { Args } from './decorators/router/args.js';
export type { ArgSource, ArgsSpec, ArgsOf } from './decorators/router/args.js';

export { Inject } from './decorators/inject.js';
export { Injectable } from './decorators/injectable.js';
export { Module, toModule } from './decorators/module.js';
export {
  createDecorator,
  getClassMetadata,
  getMethodMetadata,
  setClassMetadata,
  setMethodMetadata,
} from './decorators/custom.js';

import { sym } from '@nestify-js/shared';

/**
 * ## Use it with caution!
 *
 * Symbol for storing metadata on classes and methods.
 *
 * It's actually `Symbol.metadata` when setting `target:"ESNext"` in tsconfig.json.
 * @see https://github.com/tc39/proposal-decorator-metadata
 */
export const SymbolMetadata = sym.metadata;

// middlewares
export { NestifyInterceptorNextHandler } from './decorators/middlewares/interceptor.js';
export { Guard, NestifyGuard } from './decorators/middlewares/guard.js';
export { Interceptor, NestifyInterceptor } from './decorators/middlewares/interceptor.js';
export { Pipe, NestifyPipe } from './decorators/middlewares/pipe.js';
export { Filter, NestifyFilter } from './decorators/middlewares/filter.js';

export { UseGuards } from './decorators/middlewares/guard.js';
export { UseInterceptors } from './decorators/middlewares/interceptor.js';
export { UsePipes } from './decorators/middlewares/pipe.js';
export { UseFilters } from './decorators/middlewares/filter.js';
export type {
  NestifyFilterLike,
  NestifyGuardLike,
  NestifyInterceptorLike,
  NestifyPipeLike,
  PipeSchema,
  PipeFullSchema,
  PipeOptions,
} from './types/middleware.js';

export type { NestifyOptions, RouteDescription } from '@core/types/index.js';
export type { NestifyValidationCompiler } from '@core/types/validation.js';
export { defaultValidationCompiler } from '@core/validation/index.js';

export type { FastifyRequest as NestifyRequest, FastifyReply as NestifyReply } from 'fastify';

export type { NestifyInstance } from '@core/types/instance.js';

// export common exceptions for use
export * from './exceptions/index.js';
export { ExecutionContext } from './common/execution-context.js';

// creator
export { apply, nestify } from './register/index.js';
export type { NestifyBootOptions, NestifyPluginRegistration } from './register/nestify.js';

// multipart/file upload support (requires @fastify/multipart peer dependency)
export { File, Files, PipeFile, UploadedFile } from './multipart/index.js';
export type { MultipartFile, FileUploadOptions, FileUploadMeta } from './types/multipart.js';

// request argument decorators (unwrap sugar for @Args)
export { Body, Params, Query } from './decorators/pipes.js';

// Cron jobs
export { Cron, CronExpressions } from './schedule/cron.js';

// Rate limiting
export { Throttle, ThrottleGuard } from './decorators/router/throttle.js';
export type { ThrottleOptions, ThrottleInput } from './decorators/router/throttle.js';
