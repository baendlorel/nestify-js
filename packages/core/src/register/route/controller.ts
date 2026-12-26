import type { NestifyInstance } from '@core/types/instance.js';
import { type Constructor } from '@nestify-js/shared';
import { _define, _values, sym } from '@nestify-js/shared';

import {
  metaGet,
  metaGetController,
  metaGetFirstMethodPipe,
  metaGetRoute,
  metaGetUseFilters,
  metaGetUseGuards,
  metaGetUseInterceptors,
  metaGetUsePipes,
} from '../meta.js';

// middlewares
import { createHandler } from './handler.js';
import { createGuard } from './middlewares/guard.js';
import { createFilter } from './middlewares/filter.js';
import { createPipe } from './middlewares/pipe.js';
import { createInterceptor } from './middlewares/interceptor.js';
import { compileArgs } from './args.js';

function concatRoute(...routes: string[][]): string {
  const flatRoutes = routes
    .flat()
    .map((r) => r.split('/'))
    .flat()
    .filter(Boolean);
  if (flatRoutes.length === 0) {
    return '/';
  }
  return '/' + flatRoutes.join('/');
}

const registeredControllers = new WeakMap<NestifyInstance, Map<Constructor, Set<string>>>();

export function registerController(app: NestifyInstance, controller: Constructor, modulePrefix: string[]) {
  let prefixes = registeredControllers.get(app);
  if (!prefixes) {
    prefixes = new Map();
    registeredControllers.set(app, prefixes);
  }

  let registeredPrefixes = prefixes.get(controller);
  if (!registeredPrefixes) {
    registeredPrefixes = new Set();
    prefixes.set(controller, registeredPrefixes);
  }

  const controllerPrefix = metaGetController(controller).prefix;
  const prefixKey = concatRoute(modulePrefix, controllerPrefix, []);
  if (registeredPrefixes.has(prefixKey)) {
    return;
  }
  registeredPrefixes.add(prefixKey);

  const routes = metaGetRoute(controller);
  const instance = app.injector.createInstance(controller);

  // middlewares
  const getInterceptors = metaGetUseInterceptors(app, controller);
  const getGuards = metaGetUseGuards(app, controller);
  const getFilters = metaGetUseFilters(app, controller);
  const getPipes = metaGetUsePipes(app, controller);

  _values(routes).forEach((routeConfig) => {
    const { field, method, route } = routeConfig[sym.route.base];
    const url = concatRoute(modulePrefix, controllerPrefix, route);

    // Get the original method from the instance
    const origin = (...args: any[]) => instance[field](...args);
    _define(origin, 'name', { value: field, configurable: true });

    const interceptor = createInterceptor(app, getInterceptors(field));
    const guard = createGuard(app, getGuards(field));
    const filter = createFilter(app, getFilters(field));
    const pipes = getPipes(field);
    const pipe = createPipe(app, pipes);

    // Compile @Args once at registration time.
    const argsMeta = routeConfig[sym.route.args];
    const resolveArgs = argsMeta && compileArgs(argsMeta);
    // @File / @Files declare this metadata — the same condition PipeFile itself activates on.
    const hasUpload = !!metaGet(controller, [sym.file, field]);

    const firstMethodPipe = metaGetFirstMethodPipe(controller, field);
    const firstMethodPipeSchema = firstMethodPipe?.schema;
    const description = routeConfig[sym.route.description];
    const schema = firstMethodPipeSchema || description ? { ...firstMethodPipeSchema, ...description } : undefined;

    const handler = createHandler(controller, origin, { interceptor, guard, filter, pipe }, resolveArgs, hasUpload);

    app.log.debug(`Register - ${url} (${method.toUpperCase()})`);

    const bodyLimit = routeConfig[sym.route.bodyLimit];
    app.route({
      schema,
      method,
      url,
      handler,
      ...(bodyLimit === undefined ? {} : { bodyLimit }),
      validatorCompiler: () => () => true,
    });
  });
}
