import type { FastifyInstance } from 'fastify';
import type { Collection } from '@core/register/collection.js';
import type { Injector } from '@core/register/lazy-injector.js';
import type { NestifyValidationCompiler } from './validation.js';

export interface NestifyInstance extends FastifyInstance {
  /**
   * @internal
   */
  injector: Injector;

  /**
   * @internal
   */
  collection: Collection;

  /**
   * Only return a generic `Internal Server Error` for unhandled exceptions.
   * - Mirrors `NestifyOptions.onlyInternalServerError`
   * @internal
   */
  onlyInternalServerError: boolean;

  /**
   * Compiler used to convert + validate argument values from DTO classes.
   * - Defaults to `defaultValidationCompiler` (supports `@nestify-js/validator`)
   * - Set per instance so multiple apps never share a compiler
   */
  nestifyValidationCompiler: NestifyValidationCompiler;

  /**
   * Start all registered cron jobs
   * This function is called after all modules are initialized and the application is ready
   * @internal
   */
  launchCronJobs(): void;

  /**
   * Start a specific cron job by its UID.
   */
  startCronJob(uid: string): void;

  /**
   * Stop a specific cron job by its UID.
   */
  stopCronJob(uid: string): void;

  /**
   * Readonly list of all registered cron jobs with their current states.
   */
  getCronJobStates(): Array<{
    uid?: string;
    expression: string;
    nextTime: number;
    running: boolean;
  }>;
}
