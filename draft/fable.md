# Nestify 1.0.0 发布前全面扫描

范围：`packages/core/src`、`packages/nestify/src`、`packages/swagger/src`、`packages/shared/src`、测试与发布脚本。
结论基于代码静态审查 + 本地运行 `vitest`（当前 30 个测试文件中有 9 个加载失败 / 3 个用例失败，见 P0-2）。
严重程度按「1.0 发布前是否必须处理」排序，不替代正式安全审计。

---

## P0：发布阻塞项

### 1. `openApi` 启动选项是未完成的空壳，且 Swagger 包与主包脱节
- `packages/core/src/register/nestify.ts:32,98-100`
- `packages/core/src/register/route/open-api.ts:19-25`

`nestify(AppModule, { openApi: [{ path, format }] })` 目前只会注册一个**什么都不做的空路由** `handler: async () => {}`：没有注册 `@fastify/swagger`，没有返回文档，`format: 'json' | 'yaml'` 完全未使用。这个选项出现在公开的 `NestifyBootOptions` 类型里，属于「声明了但不可用」的 API。
处理建议（二选一）：
- 实现它：在 `nestify()` 中注册 `@fastify/swagger`（及可选 UI），把 `openApi` 变成文档路由开关并把 `format` 映射到 `swagger()` 的 JSON/YAML 输出；
- 或者 1.0 前从公开类型与 README 中移除，避免固化错误 API。
顺带：`nestify-js` 的注释写着 "Re-exports core and swagger"，实际只 re-export 了 core（`packages/nestify/src/index.ts`）；`@nestify-js/swagger` 版本 0.2.1 与 core/nestify 0.7.2 不一致，README 也没有任何 `setupSwagger` 文档。Swagger 在 1.0 的定位需要明确。

### 2. 测试基线不是绿的
本地运行 `npx vitest run`：`Test Files 9 failed | 21 passed`，`Tests 3 failed | 156 passed`。
- `tests/*.test.ts`（根目录 6 个文件）全部加载失败：`Cannot find package 'fastify' imported from tests/...` —— 根 `package.json` 没有把 `fastify` 放进 devDependencies，根测试目录实际不可运行。
- `packages/nestify/tests/*` 失败：路由全部 404；`afterEach` 里访问 `app.injector` 报 `Cannot read properties of undefined`；另外 `@UsePipes` 相关报错来自 `packages/core/src/decorators/middlewares/pipe.ts:39`（`expectMiddleware([], target, context)` 里 `expectInjectArg` 对空 token？实际是装饰器执行期抛错，需排查）。
- 1.0 前应保证 `pnpm test` 全绿，并把根测试目录与各包测试统一到一套可运行的配置；目前 `tests/` 与 `packages/*/tests/` 像是两代测试并存，建议合并/删旧。

### 3. 文件上传的客户端错误被当成 500
`packages/core/src/multipart/pipes/file.pipe.ts:42,70,74,97`
- 非 multipart 请求、未上传文件、字段名不匹配、插件抛出的其他错误，全部抛的是 `NestifyError`。
- 默认过滤器把非 `HttpException` 视为 500（且默认会回显 `error.message`）。
应改为：缺少文件 / 字段不匹配 / 非 multipart → `BadRequestException`(400)；其余已知插件错误映射为 400；未知错误才 500。目前 `FST_*` 已正确映射 413/400，唯独这几条遗漏。

### 4. 生产环境仍然向 stdout 打日志，绕过 Fastify logger
- `packages/core/src/register/route/controller.ts:132`：`console.log('Registered - ...')` 每个路由一条
- `packages/core/src/register/index.ts:44`：`console.log('Modules are all registered')`
- `packages/core/src/schedule/cron.ts:87,96`：`console.warn(...)`

1.0 应移除这些输出或改为可配置的 `app.log.debug`；否则用户无法通过 `logger: false` 静音，且日志不结构化。另：`startCronJob/stopCronJob` 找不到 uid 时静默忽略，建议返回 boolean 或抛错/打日志。

### 5. 发布脚本无法发布 1.0.0
`scripts/publish.ts:24`：`maxVer.duplicate().bumpPatch()` 写死了 patch 版本号。要发 `1.0.0` 必须增加 `--major` / `--minor` 或显式版本参数。同时注意 monorepo 版本必须同步：core/nestify 0.7.2、swagger 0.2.1、root 0.2.0；swagger 目前甚至不在同步发布逻辑中（需确认 `getPackageInfo` 的分组）。

---

## P1：高优先级正确性 / 安全问题

### 6. ✅ JWT 的 `notBefore` 把「秒」和「时间戳」混为一谈
`packages/core/src/auth/jwt.ts:144-150`、`packages/core/src/types/auth.ts:39-41`
- 类型注释写 "seconds or timestamp"，实现却是 `now + Number(opts.notBefore)`，传时间戳会被翻倍。
- 用真值判断，`notBefore: 0` 被忽略；非法值（如 `"abc"`）变成 `NaN` 静默写入 payload；`expiresIn` 做了严格校验，`notBefore` 没有。
- `notBefore` 是相对时间还是绝对时间应统一（建议与 `expiresIn` 一致只接受秒，或单独提供 `nbf` 绝对时间）。

### 7. ✅ JWT 无过期时间也放行，且 `verify` 抛出的不是 HTTP 异常
`packages/core/src/auth/jwt.ts:198-291`
- 默认 `sign` 不设置 `exp`，`verify` 对没有 `exp` 的 token 直接通过；1.0 建议提供 `requireExpiration` 选项（或默认开启），并文档化。
- 格式错误 / header 非法 / 签名错误 / payload 非法时抛的是普通 `Error`。`JwtGuard` 会包装成 401，但直接调用 `jwt.verify()` 或自定义 Guard 时会被默认过滤器当作 500，且默认会泄露原始 message。建议统一抛 `UnauthorizedException`。
- 验证时未校验 `typ`；`aud`/`iss` 仅在传入 verifyOptions 时检查，`signOptions.audience` 不会自动成为验证要求（可接受，但需文档说明）。

### 8. ✅ 全局单例 `jwt` 与多实例设计冲突
`packages/core/src/auth/jwt.ts:314`、`packages/core/src/auth/jwt.guard.ts:33-94`
- `jwt` 是模块级可变单例，`jwt.configure()` 会影响同一进程内所有 app 和所有测试；与框架主打的「多实例完全隔离」不一致。
- `JwtGuard(customJwt)` 动态生成的 Guard 类不会自动注册进 app 的 injector；在 `@UseGuards(JwtGuard(customJwt))` 中使用时，必须手动把它加入某模块 providers 或 `registerGlobalMiddlewares`，否则运行期报 `Cannot find class for token`，且报错不容易理解。建议自动注册或文档明确说明。
- `extractTokenFromHeader`（`jwt.guard.ts:74-84`）：`authorization.split(' ')` 对多个连续空格、大小写 `bearer` 不健壮；`Bearer` 前后有空格会算出空 token。建议用正则 `/^Bearer\s+(\S+)$/i` 并检查数组型 header。

### 9. ✅ 限流内存无界增长（可被用作内存 DoS）
`packages/core/src/decorators/router/throttle.ts:36,123-126,155-161`
`MAX_TRACKED_CLIENTS = 1000` 只在**新建窗口**时检查，且 `purgeExpired` 只删除已过期窗口。攻击者用大量不同 IP 在 ttl 内持续请求时，Map 会无限增长（1000 只是上限检查的触发点，不是硬上限）。
建议：命中上限时直接淘汰最早/过期条目（LRU 或按 resetAt 排序），并声明仅单进程有效；多实例部署需要外部存储（可留作扩展点）。

### 10. `expectModule` 在校验失败后留下缓存
`packages/core/src/register/expect-module.ts:134-139`
`moduleCache.add(target)` 发生在所有断言之前。第一次 `apply()` 抛错后，该模块永久留在 cache 中；后续修正条件（或测试中期望重新报错）会被跳过。应把 `add` 放到全部检查通过之后，或失败时删除。`controllerCache` / `injectableCache` 同理（它们在通过后才 add，问题较小）。

### 11. 拦截器返回非 NextHandler 时产生难懂的 TypeError
`packages/core/src/register/route/handler.ts:29-30,42`、`packages/core/src/register/route/middlewares/interceptor.ts:32-34`
如果自定义拦截器 `intercept()` 忘记 `return next`，`interceptorHandlers` 里会出现 `undefined`，`runReverseInterceptors` 访问 `inh[i].runOutcome` 直接 TypeError。建议在创建时校验每个返回值是 `NestifyInterceptorNextHandler` 并抛出明确错误。

### 12. 自定义 Filter 自身抛错 / `reply.sent` 后的行为未兜底
`packages/core/src/register/route/handler.ts:47,55`、`packages/core/src/register/route/middlewares/filter.ts`
- `filter()` 的 custom catch 若抛错，会直接冒泡到 Fastify（返回 Fastify 默认 500，绕过框架日志格式）；建议在 `createFilter` 中包裹并记录。
- 默认过滤器在 `reply.sent` 时只跳过；如果 custom filter 已发送响应后抛错，同样会冒泡。
- 默认 `onlyInternalServerError = false` 会回显未知异常的 `message`。1.0 若追求安全默认值可考虑默认 `true`，至少在 README 显著提示。

### 13. 模块前缀未校验路径合法性
`packages/core/src/register/meta.ts:138-160`、`packages/core/src/register/route/controller.ts:28-39`
`@Controller` 的 prefix 走 `splitPath` 严格校验，但 `@Module({ prefix })` 原样保存，只在 `concatRoute` 里按 `/` 拆分。含非法字符（如 `{}`、`*`、空格）的模块前缀会直接传给 Fastify，产生不可预期路由或运行期报错。建议在 `metaSetModule`/`expectModule` 统一用 `splitPath` 校验（并支持数组或明确只支持字符串）。

### 14. 同一方法上叠加多个路由装饰器会静默覆盖
`packages/core/src/register/meta.ts:62-69`
`@Get('/a') @Post('/b')` 共享 `sym.route.root[field][sym.route.base]`，后应用的装饰器覆盖前者，只注册一个路由且无提示。建议要么在存在时抛错，要么支持一个方法多路由（数组化）。

### 15. 工厂 provider 的依赖同样会静默拿到 `undefined`，且无人校验
`packages/core/src/register/lazy-injector.ts:116-128`
`problems.txt` 里确认了「factory 按声明顺序取值、缺失静默 undefined」是设计决定，用于支持循环依赖。但：
- `checkMissedDependency`（`lazy-injector.ts:216-226`）与 `checkCircularDependency`（`228-244`）是死代码，从未被调用；
- 工厂的 `inject` 依赖如果 token 根本未注册，也不会在 `expectAccessible` 之外被检测（`expectAccessible` 只检查模块可见性，不检查是否真的创建）；
- 1.0 前至少要：在 `apply()` 末尾对 factory 的 `inject` token 做一次存在性检查（或在声明顺序允许延迟时，像 `useExisting` 一样登记后解析），并把该行为写入 README；`inject` 类型也应支持 `() => Class` 惰性引用，与 `@Inject` 保持一致。

---

## P2：中低优先级缺陷与健壮性

16. **校验器对布尔 schema / null schema 静默跳过**
    `packages/core/src/pipes/basic-transformer.ts:119-137`：`getNeededSchema` 用 `_isObject` 判断，JSON Schema 的布尔形式（`true`/`false`）和 `null` 会被当作「无 schema」跳过校验。Ajv 支持布尔 schema，应原样透传。
17. **校验器缓存按 schema 对象身份**：`basic-transformer.ts:77-87`，同一个 schema 对象被修改后缓存不失效。一般可接受，文档提示即可。
18. **校验错误信息没有字段路径**：`basic-transformer.ts:96-110` 只拼接 `e.message`，前端的字段级错误处理困难；建议返回 `{ path, message }` 结构或保留 Ajv 原始 errors。
19. **`@Body`/`@Query`/`@Params` 的 `mergeSchema` 允许 `other` 覆盖主 schema**：`packages/core/src/decorators/pipes.ts:491-505`，`_assign(o, other)` 在最后，`other.body` 会覆盖第一个参数；可接受但需注意与类型说明「第一个参数为主」的一致性。
20. **Cron uid 不校验唯一性**：`packages/core/src/schedule/cron.ts:155-160`。两个任务使用同一 uid 时，`startCronJob/stopCronJob` 只命中第一个；应在绑定/启动时检测重复 uid 并报错。另建议增加 `timezone`、`runOnInit` 选项，以及 `stopCronJob` 返回是否找到。
21. **Cron 会为 `useValue` 注入的对象绑定任务**：`lazy-injector.ts:206-213` 遍历所有 `instanceMap` 值并按原型构造器查 `@Cron` 元数据。如果 `useValue` 传入的是某个带 `@Cron` 类的实例（未作为 provider 注册），也会被意外调度。建议只对实际通过类 provider 创建的实例绑定，或文档说明。
22. **`useExisting` 指向 `APP_LOGGER` 时可能失败**：`lazy-injector.ts:182` 先 `resolvePendingAliases()` 再写入 `APP_LOGGER`；若别名目标为 `APP_LOGGER` 会报 "Cannot find existing provider"。把 `APP_LOGGER` 的注册提前到 alias 解析之前即可。
23. **`Injector.apply` 的注入赋值未校验目标实例存在**：`lazy-injector.ts:194` 用 `expect(map.has(provide), ...)`，但 `provide` 恒在 map 中；真正要防的是 `instance` 为 `undefined`（例如 `useValue` 明确为 `undefined` 时）会抛 TypeError。可接受，但 `undefined` 作为合法 value 与「缺失」无法区分。
24. **`expectRecord` 用 `Object.entries` 忽略 Symbol 键**：`packages/core/src/asserts/expect.ts:1388`。`@Inject` 支持 symbol 字段名（`metaSetInject` 以 `context.name` 为键），但 `expectProvider` 的校验会跳过 symbol 注入项。改用 `Reflect.ownKeys`（与 `expect-module.ts` 已做的修复保持一致）。
25. **`useValue` + `expectProviderOptions` 判定顺序**：`packages/core/src/asserts/whether.ts:1259-1274`，对象 provider 若同时带 `useClass` 和 `inject` 等，按首次命中判断；问题不大，但建议明确互斥并校验多余键。
26. **`isInjectArg` 会立刻执行 `() => Class`**：`whether.ts:1238` 在校验阶段调用用户函数，若函数抛错或引用尚未初始化的类，会在装饰器阶段炸出原始错误。可接受，但错误信息应包装。
27. **`_isConstructable` 每次通过 Proxy 试构造**：`packages/shared/src/asserts.ts:19-31`。在大量模块/路由注册时开销不低；且会掩盖类构造器本身的副作用（Proxy 的 `construct` 会直接返回 `{}`，不真正执行类体，所以安全，但每次校验都创建 Proxy）。可在 1.0 做一次性能基准后决定是否换为 `Function.prototype.toString` 判断。
28. **Fastify 侧的 404 / 框架外错误不经过 Nestify Filter**：只有进入路由 handler 的错误才走过滤器，未知路径 404、Fastify 自身 400 等由 Fastify 默认处理。若用户期望统一错误格式，需要文档说明或提供 `setErrorHandler` 注册。
29. **`createNamedClass` 使用 `new Function`**：`packages/core/src/common/utils.ts:803-805`。`toModule` 动态生成类，在 CSP 严格环境 / 某些打包器下可能受限；可考虑 `class extends` 动态命名或直接复用。低风险。
30. **`apply()` 两次调用未防护**：`packages/core/src/register/module.ts:22-27` 每次新建 injector/collection 并覆盖 `app.injector`，旧路由/钩子仍留在 app 上；建议显式检测并报错。
31. **未使用的代码 / 死接口**：`checkMissedDependency`、`checkCircularDependency`、`injector.clear()`、`collection.clear()`（`register/index.ts:9-12` 被注释掉）、`metaSetHandlerArgs`、`isInjectedClassGetter`、`Collection.globalModules` 清理、`RouteConfig[sym.route.args]`。1.0 前清理，减少维护负担。
32. **测试辅助导出**：`packages/core/src/test.ts` 导出内部注册器，但 package.json 的 `exports` 只有 `.`，`test.ts` 实际打不进包；要么提供 `@nestify-js/core/test` 子路径导出，要么删除。
33. **版本与依赖**：`packages/core/package.json` 中 `@fastify/multipart` 是 devDependency（只做类型引用），但 `uploaded-file.ts` 直接 `import type ... from '@fastify/multipart'`，生成的 d.ts 可能引用该包导致用户类型解析失败；建议把类型依赖放进 `peerDependenciesMeta`/`peerDependencies`（optional）并在 `nestify-js` 中统一版本（目前 nestify 是 `^9.3.0`，core 是 `^10.0.0`）。`fastify` 在 core 是 dependency，在 nestify 也是 dependency，注意避免多份实例。

---

## P3：值得在 1.0 前补齐的能力（功能建议）

按对「NestJS 替代品」心智模型的重要性排序：

1. **应用生命周期钩子**（最重要）：目前缺少 `onModuleInit` / `onApplicationBootstrap` / `beforeApplicationShutdown` / `onModuleDestroy` / `onApplicationShutdown`。用户只能自己把初始化塞进 factory 或 controller。建议在 `Injector.apply()` 后、`listen` 前调用 init 类钩子，并在 `app.close()` 的 `onClose` 中反向调用销毁钩子（注意异步、错误隔离、多实例隔离）。
2. **✅ JWT 配置纳入 app 级**：提供 `JwtModule` / `useGlobalJwt(config)` 或允许 `jwt` 实例通过 DI 注入，避免全局单例串味；同时支持在 guard 装饰器上直接传 verify options。
3. **请求装饰器族**：现在只有 `@Body/@Query/@Params/@Ip/@Raw`，缺少 `@Headers()`、`@Req()`、`@Res()`（原始 reply，含 passthrough 语义）、`@Cookies()`、`@Header('x', 'y')`、`@HttpCode(201)`、`@Redirect(url, status)`。这些是 NestJS 迁移的高频需求。
4. **全局路由前缀 / API 版本**：`nestify(..., { globalPrefix: 'api', versioning: ... })`，避免用户给每个 Controller 手写前缀；模块前缀可一起规范化。
5. **泛化错误格式与校验错误**：统一 `{ statusCode, error, message, path?, errors?: [{ path, message }] }`，并把默认 404/框架级错误也接入；文档说明 `onlyInternalServerError` 推荐值。
6. **限流可扩展存储**：`ThrottleGuard` 支持传 store（内存 / Redis），至少暴露接口并修复内存淘汰。
7. **上传的流式 / 落盘模式**：当前强制全部读入内存（`file.pipe.ts:55,79` 调用 `toBuffer()`），即使 handler 只想流式转发也会占满内存。建议提供可选的 `{ storage: 'stream' | 'buffer' }`（stream 模式下大小限制由流校验或 `toBuffer` 按需触发），并合并全局与路由级 `limits`（现在 `partOptions` 传入装饰器 `limits` 会覆盖插件全局 limits）。
8. **✅ JWT 算法 / 密钥能力**：HS256 之外的需求可后续；至少支持 `expiresIn` 默认值与 `requireExpiration`、`clockTolerance` 等 verifyOptions 的全局默认与 signing payload 保留字段保护。
9. **✅ JWT Guard 更细的控制**：`@Public()` / `@SkipAuth()` 配合全局 guard、`@UseGuards(JwtGuard)` 的无参形式（目前 `tests/auth.test.ts` 使用无参 `JwtGuard`，但导出的是函数，需要确认文档/类型一致性——见下）。
10. **Cookies / 会话 / CORS / helmet 的一站式文档**：不必内建，但 README 应给出 `plugins` 示例（CORS、helmet、cookie、static、rate-limit），降低上手成本。
11. **测试支持**：提供 `createTestApp(AppModule)`（不 listen、自动 close、可重置全局 jwt）或文档示例；目前测试里需要手工处理全局模块缓存与单例 jwt。
12. **OpenAPI 完整链路**：`@Description` 已写入 schema，但没有 `@fastify/swagger` 的默认注册、`setupSwagger` 未文档化、`@Description` 不支持 `operationId` / `deprecated` / `security` / `responses` 元数据。补齐后 OpenAPI 才能成为卖点。
13. **SSE / 流式响应**：`reply.raw` 可通过 `@Res()` 实现，但可提供 `@Sse()` 简化。
14. **配置模块 / 环境变量校验**（可选）：`@nestjs/config` 的轻量替代，或者至少在 README 推荐 factory provider 模式。

---

## 快速核对清单（1.0 前）

- [ ] 处理 `openApi`：实现或删除；补齐 `@nestify-js/swagger` 文档与版本同步
- [ ] 修复测试基线（根 tests 依赖、packages/nestify 用例）
- [ ] multipart 客户端错误改为 400/413
- [ ] 移除 / 改造 `console.log`、`console.warn`
- [ ] 发布脚本支持 major/minor（1.0.0）
- [x] JWT：`notBefore` 校验与语义、无 exp 策略、统一 401 异常、每 app 配置（已删除内置 JWT 模块）
- [ ] Throttle 内存上限真正生效
- [ ] 修复 `expectModule` 失败缓存、拦截器返回值校验、模块 prefix 校验、重复路由装饰器
- [ ] 工厂依赖缺失检查（或明确文档化 + `inject` 支持惰性引用）
- [ ] 清理死代码与未导出入口
- [ ] 生命周期钩子（若 1.0 承诺 NestJS 兼容性，建议列为首个 1.x 特性）

---

### 补充：本次验证的具体命令与结果

- `npx vitest run --reporter=dot`
  - `Test Files 9 failed | 21 passed (30)`
  - `Tests 3 failed | 156 passed (159)`
  - 根 `tests/`：6 个文件因缺少 `fastify` 依赖无法加载
  - `packages/nestify/tests/`：`apply.test.ts` 3 个用例 404；`auto-middleware.test.ts`、`global-options.test.ts` 在装饰器定义阶段抛错
- 其余 core 测试（含 jwt、multipart、throttle、cron、interceptor、filter、validation、multi-instance、module-isolation 等）通过。
