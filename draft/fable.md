# Nestify 1.0.0 发布前全面扫描

范围：`packages/core/src`、`packages/nestify/src`、`packages/swagger/src`、`packages/shared/src`、`packages/validator/src`、测试与发布脚本。
结论基于代码静态审查 + 本地运行 `vitest`（当前 29 个测试文件中 5 个加载失败 / 0 个用例失败，见 P0-2）。
严重程度按「1.0 发布前是否必须处理」排序，不替代正式安全审计。

---

## P0：发布阻塞项

### 1. `openApi` 启动选项是未完成的空壳，且 Swagger 包与主包脱节
- `packages/core/src/register/nestify.ts:32,98-100`
- `packages/core/src/register/route/open-api.ts:20-26`

`nestify(AppModule, { openApi: [{ path, format }] })` 目前只会注册一个**什么都不做的空路由** `handler: async () => {}`：没有注册 `@fastify/swagger`，没有返回文档，`format: 'json' | 'yaml'` 完全未使用。这个选项出现在公开的 `NestifyBootOptions` 类型里，属于「声明了但不可用」的 API。
处理建议（二选一）：
- 实现它：在 `nestify()` 中注册 `@fastify/swagger`（及可选 UI），把 `openApi` 变成文档路由开关并把 `format` 映射到 `swagger()` 的 JSON/YAML 输出；
- 或者 1.0 前从公开类型与 README 中移除，避免固化错误 API。
顺带：`nestify-js` 的注释写着 "Re-exports core and swagger"，实际只 re-export 了 core（`packages/nestify/src/index.ts`）；`@nestify-js/swagger` 版本 0.2.1 与 core 0.8.0 / nestify 0.7.2 不一致，README 也没有任何 `setupSwagger` 文档（该函数已在 swagger 包中导出）。Swagger 在 1.0 的定位需要明确。

### 2. 根测试目录不可运行，测试基线不是全绿
本地运行 `npx vitest run`：`Test Files 5 failed | 24 passed (29)`，`Tests 145 passed (145)`。
- 失败的 5 个全部是根目录 `tests/*.test.ts`（apply / custom-decorator / main / module-dedupe / multipart）：`Cannot find package 'fastify' imported from tests/...` —— 根 `package.json` 没有把 `fastify` 放进 devDependencies，根测试目录实际不可运行。
- `packages/nestify/tests/*` 与其余各包测试已全部通过（原 404 / `app.injector` undefined / `@UsePipes` 装饰器报错已随改造消失）。
- 1.0 前应保证 `pnpm test` 全绿；目前 `tests/` 与 `packages/*/tests/` 仍是两代测试并存，建议合并/删旧。

### 3. 文件上传的部分客户端错误仍被当成 500
`packages/core/src/multipart/pipes/file.pipe.ts:42,70,74,97`
- `FST_*` 插件错误已正确映射 413/400（已修复），但以下仍抛 `NestifyError`，被默认过滤器当作 500：
  - 非 multipart 请求（:42）
  - 未上传文件（:70）
  - 字段名不匹配（:74）
  - 其余插件错误统一包装为 `File upload failed: ...`（:97）
应改为：缺少文件 / 字段不匹配 / 非 multipart → `BadRequestException`(400)；其余已知插件错误映射为 400；未知错误才 500。

### 4. 仍有绕过 Fastify logger 的控制台输出
- `packages/core/src/register/index.ts:46`：`console.log('Modules are all registered')`
- `packages/core/src/schedule/cron.ts:91,100`：`console.warn(...)`（uid 为 undefined 时）

路由级日志已改为 `app.log.debug`（已修复），但上述输出仍无法通过 `logger: false` 静音，且不结构化。另：`startCronJob/stopCronJob` 传入**未注册的 uid** 时静默忽略（`findJobs` 返回空数组），建议返回 boolean 或抛错/打日志。

---

## P1：高优先级正确性 / 安全问题

### 5. 限流内存仍无硬上限（可被用作内存 DoS）
`packages/core/src/decorators/router/throttle.ts:83,112-146,158-171`
原 `MAX_TRACKED_CLIENTS` 检查已移除，改为每 60 秒清扫一次**已过期**窗口（`sweep`）。但 ttl 之内攻击者用大量不同 IP 持续请求时，Map 仍会无限增长——清扫只删过期条目，没有容量上限或淘汰策略。
建议：设置硬上限并在命中时淘汰最早/过期条目（LRU 或按 resetAt 排序），并声明仅单进程有效；多实例部署需要外部存储（可留作扩展点，见 P3-5）。

### 6. `expectModule` 在校验失败后留下缓存
`packages/core/src/register/expect-module.ts:134-139`、`packages/core/src/register/index.ts:44`
`moduleCache.add(target)` 发生在所有断言之前（现为防循环导入递归的有意设计）。`clearExpectCache()` 只在 `apply()` **成功末尾**调用；第一次 `apply()` 中途抛错后，该模块永久留在 cache 中，后续修正条件后重试会跳过校验。应在失败时删除对应缓存条目（保留递归防环标记可用单独的 in-progress 集合）。`controllerCache` / `injectableCache` 在通过后才 add，问题较小。

### 7. 拦截器返回非 NextHandler 时产生难懂的 TypeError
`packages/core/src/register/route/handler.ts:36`、`packages/core/src/register/route/middlewares/interceptor.ts:32-34`
如果自定义拦截器 `intercept()` 忘记 `return next`，`interceptorHandlers` 里会出现 `undefined`，`runReverseInterceptors` 访问 `inh[i].runOutcome` 直接 TypeError。建议在创建时校验每个返回值是 `NestifyInterceptorNextHandler` 并抛出明确错误。

### 8. 自定义 Filter 自身抛错未兜底；默认回显异常 message
`packages/core/src/register/route/middlewares/filter.ts:86-93`、`packages/core/src/register/index.ts:20`
- `reply.sent` 跳过、未发送响应时回落默认过滤器等已修复；但 custom filter 的 `catch()` 若抛错，仍会直接冒泡到 Fastify（返回 Fastify 默认 500，绕过框架日志格式），建议在 `createFilter` 中包裹并记录。
- 默认 `onlyInternalServerError = false` 会回显未知异常的 `message`。1.0 若追求安全默认值可考虑默认 `true`，至少在 README 显著提示。

### 9. 模块前缀未校验路径合法性
`packages/core/src/register/meta.ts:128-151`、`packages/core/src/register/expect-module.ts:144`、`packages/core/src/register/route/controller.ts:23-33`
`@Controller` 的 prefix 走 `splitPath` 严格校验，但 `@Module({ prefix })` 原样保存（仅 `expectString`），只在 `concatRoute` 里按 `/` 拆分。含非法字符（如 `{}`、`*`、空格）的模块前缀会直接传给 Fastify，产生不可预期路由或运行期报错。建议在 `metaSetModule`/`expectModule` 统一用 `splitPath` 校验。

### 10. 同一方法上叠加多个路由装饰器会静默覆盖
`packages/core/src/register/meta.ts:51-58`
`@Get('/a') @Post('/b')` 共享 `sym.route.root[field][sym.route.base]`，后应用的装饰器覆盖前者，只注册一个路由且无提示。（中间件元数据已改为 `metaPush` 追加合并，路由仍是覆盖。）建议要么在存在时抛错，要么支持一个方法多路由（数组化）。

### 11. 工厂 provider 按声明顺序取值，缺失依赖静默拿到 `undefined`
`packages/core/src/register/lazy-injector.ts:116-128,216-244`
已改进：`expectAccessible` 现在覆盖 factory 的 `inject` token（未注册/不可见的 token 在注册期即报错）；`inject` 已支持 `() => Class` 惰性引用（`ph.getInjectToken`）。
仍存在的问题：
- factory 在**创建时**按 `instanceMap.get` 取依赖，依赖若声明在同级数组靠后位置，仍静默拿到 `undefined`（`useExisting` 已有 pendingAliases 延迟解析，factory 没有）；
- `checkMissedDependency`（:216）与 `checkCircularDependency`（:228）仍是死代码，从未被调用（循环模块检测已由 `registerModule` 的 moduleStack 承担）。
1.0 前至少要：让 factory 依赖像 `useExisting` 一样登记后解析，或在 `apply()` 末尾做一次存在性检查，并把该行为写入 README。

---

## P2：中低优先级缺陷与健壮性

12. **Cron 会为 `useValue` 注入的对象绑定任务**：`lazy-injector.ts:206-213` 遍历所有 `instanceMap` 值并按原型构造器查 `@Cron` 元数据。如果 `useValue` 传入的是某个带 `@Cron` 类的实例（未作为 provider 注册），也会被意外调度。建议只对实际通过类 provider 创建的实例绑定，或文档说明。
13. **`useExisting` 指向 `APP_LOGGER` 时可能失败**：`lazy-injector.ts:182-187` 先 `resolvePendingAliases()` 再写入默认 `APP_LOGGER`；若别名目标为 `APP_LOGGER` 且未显式 provide，会报 "Cannot find existing provider"。把 `APP_LOGGER` 的注册提前到 alias 解析之前即可。
14. **`Injector.apply` 的注入赋值未校验目标实例存在**：`lazy-injector.ts:194-202` 用 `expect(map.has(provide), ...)`，但 `provide` 恒在 map 中；真正要防的是 `instance` 为 `undefined`（例如 `useValue` 明确为 `undefined` 时）会抛 TypeError。可接受，但 `undefined` 作为合法 value 与「缺失」无法区分。
15. **`expectRecord` 用 `Object.entries` 忽略 Symbol 键**：`packages/core/src/asserts/expect.ts:103-112`（`_entries = Object.entries`）。`@Inject` 支持 symbol 字段名，`expectProvider` 经 `expectRecord` 的校验会跳过 symbol 注入项。改用 `Reflect.ownKeys`（`getClassDependencyTokens` 已做同样修复，可保持一致）。
16. **`isProviderOptions` 判定按首次命中**：`packages/core/src/asserts/whether.ts:92-124`，对象 provider 若同时带 `useClass` 和 `useValue` 等，按首次命中判断；问题不大，但建议明确互斥并校验多余键。
17. **`isInjectArg` 会立刻执行 `() => Class`**：`whether.ts:85` 在校验阶段调用用户函数，若函数抛错或引用尚未初始化的类，会在装饰器阶段炸出原始错误。可接受，但错误信息应包装。
18. **`_isConstructable` 每次通过 Proxy 试构造**：`packages/shared/src/asserts.ts:27-38`。在大量模块/路由注册时开销不低；Proxy 的 `construct` 直接返回 `{}` 不执行类体，安全但每次校验都创建 Proxy。可在 1.0 做一次性能基准后决定是否换为 `Function.prototype.toString` 判断。
19. **Fastify 侧的 404 / 框架外错误不经过 Nestify Filter**：全代码无 `setErrorHandler`/`setNotFoundHandler`；只有进入路由 handler 的错误才走过滤器，未知路径 404、Fastify 自身 400 等由 Fastify 默认处理。若用户期望统一错误格式，需要文档说明或提供注册入口。
20. **`createNamedClass` 使用 `new Function`**：`packages/core/src/common/utils.ts:39-41`。`toModule` 动态生成类，在 CSP 严格环境 / 某些打包器下可能受限；可考虑 `class extends` 动态命名或直接复用。低风险。
21. **`apply()` 两次调用未防护**：`packages/core/src/register/module.ts:25-26` 每次新建 injector/collection 并覆盖 `app.injector`，旧路由/钩子仍留在 app 上；建议显式检测并报错。
22. **未使用的代码 / 死接口**：`checkMissedDependency`、`checkCircularDependency`（lazy-injector.ts）、`isInjectedClassGetter`（whether.ts:22）、`collection.clear()`（register/index.ts:13 调用被注释）、`injector.clear()`（仅旧根测试使用）。1.0 前清理，减少维护负担。（原清单中的 `metaSetHandlerArgs` 已不存在，`sym.route.args` 已被 `@Args` 链路正常使用。）
23. **测试辅助导出**：`packages/core/src/test.ts` 导出内部注册器，但 package.json 的 `exports` 只有 `.`，`test.ts` 实际打不进包；要么提供 `@nestify-js/core/test` 子路径导出，要么删除。
24. **multipart 类型依赖与版本**：nestify 已把 `@fastify/multipart` 列为 optional peerDependencies（已改进），但 core 生成的 `dist/index.d.mts` 仍 `import ... from '@fastify/multipart'`，而 core 只把它放在 devDependencies（`^10.0.0`），未声明 peer——只安装 core 的用户类型解析会失败；且 nestify peer 是 `^9.3.0`，与 core 的 `^10.0.0` 不一致。`fastify` 在 core 与 nestify 都是 dependency，注意避免多份实例。

---

## P3：值得在 1.0 前补齐的能力（功能建议）

按对「NestJS 替代品」心智模型的重要性排序：

1. **应用生命周期钩子**（最重要）：目前缺少 `onModuleInit` / `onApplicationBootstrap` / `beforeApplicationShutdown` / `onModuleDestroy` / `onApplicationShutdown`。用户只能自己把初始化塞进 factory 或 controller。建议在 `Injector.apply()` 后、`listen` 前调用 init 类钩子，并在 `app.close()` 的 `onClose` 中反向调用销毁钩子（注意异步、错误隔离、多实例隔离）。
2. **请求装饰器族**：现在只有 `@Args/@Body/@Query/@Params`（原 `@Ip/@Raw` 已随改造移除），缺少 `@Headers()`、`@Req()`、`@Res()`（原始 reply，含 passthrough 语义）、`@Cookies()`、`@Header('x', 'y')`、`@HttpCode(201)`、`@Redirect(url, status)`。`@Args` 现已支持自定义 source `(req, reply) => any`，用户可自行构造等价物，但内置高频装饰器仍是 NestJS 迁移的刚需。
3. **全局路由前缀 / API 版本**：`nestify(..., { globalPrefix: 'api', versioning: ... })`，避免用户给每个 Controller 手写前缀；模块前缀可一起规范化（见 P1-9）。
4. **泛化错误格式与校验错误**：默认过滤器已统一为 `{ statusCode, error, message }`，但 404/框架级错误仍走 Fastify 默认（见 P2-19）；`ValidationError` 已携带 `field`，但 args pipe 将其拍平为单条 message，建议提供结构化 `errors?: [{ path, message }]`；文档说明 `onlyInternalServerError` 推荐值。
5. **限流可扩展存储**：`ThrottleGuard` 支持传 store（内存 / Redis），至少暴露接口并修复内存淘汰（见 P1-5）。
6. **上传的流式 / 落盘模式**：当前强制全部读入内存（`file.pipe.ts:55,79` 调用 `toBuffer()`），即使 handler 只想流式转发也会占满内存。建议提供可选的 `{ storage: 'stream' | 'buffer' }`，并合并全局与路由级 `limits`（现在 `partOptions` 传入装饰器 `limits` 会覆盖插件全局 limits）。
7. **Cookies / 会话 / CORS / helmet 的一站式文档**：README 已给出 `plugins` 用法与 multipart/static 示例，可再补 CORS、helmet、cookie、rate-limit 的具体配方，降低上手成本。
8. **测试支持**：提供 `createTestApp(AppModule)`（不 listen、自动 close）或文档示例；目前测试里需要手工处理全局模块缓存（`clearExpectCache`）。
9. **OpenAPI 完整链路**：`@Description` 已写入 schema，但仅支持 `summary` / `description` / `tags`，没有 `operationId` / `deprecated` / `security` / `responses` 元数据；`@fastify/swagger` 无默认注册、`setupSwagger` 未文档化（见 P0-1）。补齐后 OpenAPI 才能成为卖点。
10. **SSE / 流式响应**：`reply.raw` 可通过自定义 `@Args` source 实现，但可提供 `@Sse()` 简化。
11. **配置模块 / 环境变量校验**（可选）：`@nestjs/config` 的轻量替代，或者至少在 README 推荐 factory provider 模式。

---

## 快速核对清单（1.0 前）

- [ ] 处理 `openApi`：实现或删除；补齐 `@nestify-js/swagger` 文档与版本同步
- [ ] 修复根测试目录（补 `fastify` devDependency 或合并/删除旧测试），保证全绿
- [ ] multipart 剩余客户端错误改为 400（非 multipart / 缺文件 / 字段不匹配）
- [ ] 移除 / 改造 `register/index.ts` 与 `cron.ts` 的 console 输出；未知 uid 不再静默
- [ ] Throttle 内存硬上限真正生效
- [ ] 修复 `expectModule` 失败缓存、拦截器返回值校验、模块 prefix 校验、重复路由装饰器
- [ ] 工厂依赖延迟解析或缺失检查（惰性引用已支持），并文档化
- [ ] 清理死代码与未导出入口
- [ ] 生命周期钩子（若 1.0 承诺 NestJS 兼容性，建议列为首个 1.x 特性）

---

### 补充：本次验证的具体命令与结果

- `npx vitest run --reporter=dot`
  - `Test Files 5 failed | 24 passed (29)`
  - `Tests 145 passed (145)`
  - 失败的 5 个均为根 `tests/`：apply / custom-decorator / main / module-dedupe / multipart，原因均为缺少 `fastify` 依赖无法加载
  - 其余各包测试（含 nestify apply/auto-middleware/global-options、multipart、throttle、cron、interceptor、filter、validation、multi-instance、module-isolation 等）全部通过

### 本次清理记录（已删除的原条目）

- 原 P0-5（发布脚本不支持 1.0.0）：已确认正式发布走手动流程，脚本不支持属预期，关闭。
- 原 P1-6/7/8（JWT notBefore / 无 exp / 全局单例）与 P3-2/8/9（JWT 配置、算法、Guard 控制）：内置 JWT 模块已整体删除，相关问题不复存在。
- 原 P2-16/17/18/19（Ajv 布尔 schema / schema 身份缓存 / 无字段路径 / mergeSchema 覆盖）：`basic-transformer.ts` 已删除，校验改由 `@nestify-js/validator` 装饰器体系承担；`ValidationError` 已带 `field`，结构化错误输出的建议并入 P3-4。
- 原 P2-20（Cron uid 不校验唯一性）：`bindCronJob` 已对跨方法/跨类重复 uid 抛错，修复完成。
- 原 P2-31 死代码清单中的 `metaSetHandlerArgs`、`RouteConfig[sym.route.args]`：前者已不存在，后者已被 `@Args` 正常使用，从清单移除。