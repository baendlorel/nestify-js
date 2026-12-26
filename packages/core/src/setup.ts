import type { ProviderOptions } from './types/injection.js';

import { ThrottleGuard } from './decorators/router/throttle.js';

/**
 * Built-in middlewares that are prepended to `registerGlobalMiddlewares`
 * during `apply()`.
 * - Only registered (instantiated), no global effect
 * - so they can be used via `@UseGuards(...)` directly
 */
export const BuiltinMiddlewares: ProviderOptions[] = [ThrottleGuard];
