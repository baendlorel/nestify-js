# packages/core 检查：问题与优化点

范围：`packages/core/src` 全部源码（约 5.3k 行）+ 现有测试。
基线：`vitest run packages/core/tests` 20 文件 / 155 项全过；`tsc --noEmit` 对 `src` 无报错（`tests/` 里 4 处 `Cannot find module '@nestify-js/core'` 是因为没先 build，与源码无关）。
标记说明：**【已复现】** = 用临时测试验证过（已删除）；**【读码】** = 由代码直接确认。
已在 `draft/problems.txt`、`draft/cdx.md` 记录过的事项（含 #32 provider 应用级共享、#4 全局状态、#7 cron 小清理）不重复列出。

---

## P0 —— 真实缺陷

### 1. 子类装饰会污染父类（及兄弟类）的元数据【已复现】

位置：`register/meta.ts:27`（`metaSet`）、`asserts/application.ts`（`expectNotDecorated`）

`context.metadata` 通过原型继承父类的 metadata，`ReflectDeep.set(context.metadata, [sym.root, ...])` 会沿原型链写入**父类共享的 `sym.root` 对象**，而不是子类自己的。复现：

```ts
class Base { @Inject(A) a!: A }
@Injectable() class Child extends Base { @Inject(B) b!: B }
metaGetInject(Base)   // ['a', 'b']   ← Base 被写入了 b
metaGetProvider(Base) // { isProvider: true } ← Base 被标成了 provider
metaGetInject(Base) === metaGetInject(Child) // true
```

后果：
- 同一个基类的第二个子类 `@Injectable()` 直接抛 `'Other' is already decorated`；
- 即使不抛错，兄弟类会互相拿到对方的 `@Inject` 字段、路由、守卫等；
- `@Controller` 子类继承已装饰的 controller 同样抛 `already decorated`（NestJS 允许继承）。

建议：`metaSet` / `metaPush` 写入前确保 `context.metadata` **自有** `sym.root`（不存在则 `Object.create(parentRoot)` 或浅拷贝父级 root，数组类元数据如 guards/pipes 做 concat 而非原地改）；`expectNotDecorated` 改为只检查自有属性。补继承相关测试。

### 2. `openApi` 选项是空壳【已复现】

位置：`register/route/open-api.ts:23`

`nestify(M, { openApi: [{ path: '/openapi.json', format: 'json' }] })` 会注册路由，但 handler 是 `async (request, reply) => {}`，请求返回 `200` + 空 body；`format` 也没被使用。对使用者是静默失效。
建议：要么实现（接 `@fastify/swagger` 的 `app.swagger()`，`yaml` 用 `app.swagger({ yaml: true })`；未安装依赖时启动期报错），要么暂时在启动期抛 `not implemented`，不要返回空 200。`packages/swagger` 已存在，需先对齐职责。另外 `registerOpenApi` 在 `apply()` 之前执行，此时路由还没注册，swagger 需在 `ready` 后再取文档。

### 3. 路由 schema 只取「第一个 pipe」的 schema，其余丢失【读码】

位置：`register/meta.ts:283`（`metaGetFirstMethodPipe`）、`register/route/controller.ts:123-127`

`@Body(bodySchema) @Query(querySchema)` 时，只有一个 pipe 的 schema 会写进 Fastify 路由 `schema`；另一个的请求 schema 不会出现在 swagger 里（校验本身仍然生效，只是文档缺失）。`@Body(_, ok)` 的 `response` 也只在被选中时才带上。controller 级 `@UsePipes({schema})` 完全被忽略。
建议：把 handler 级 + controller 级所有 pipe 的 `schema` 按 `body/params/querystring/headers/response` 字段合并（同字段冲突时报错或后者优先），再叠加 `@Description`。

### 4. 校验错误信息缺少字段定位【已复现】

位置：`pipes/basic-transformer.ts:96-98`、`109`

实际输出：`{"message":"must be integer"}`、`{"message":"must have required property 'name'"}`。没有 `instancePath`，调用方无法知道是哪个字段错了；且 Ajv 默认 `allErrors:false` 只报第一条。
建议：message 拼成 `${instancePath || part} ${message}`（`body/age must be integer`），同时在响应里附带结构化 `errors: [{path, message, keyword}]`（不破坏现有 `message` 字段）。

### 5. 文件上传的客户端错误返回 500【读码】

位置：`multipart/pipes/file.pipe.ts:42, 70, 74, 97`

「没有上传文件」「字段名不匹配」都抛 `NestifyError`，会被默认 filter 当未知异常处理 → 500（并在 `onlyInternalServerError=false` 时暴露内部 message）。这两种都是客户端错误，应抛 `BadRequestException`；「Request is not multipart」若是客户端发了非 multipart 请求应为 400/415，只有「插件未注册」才是 500（可在启动期检查 `app.hasDecorator('multipartErrors')`/`request.isMultipart` 而不是每请求判断）。
另外 `File` 这个导出名会与全局 `File`（Node 20+）重名，容易在使用方被自动导入错误选中，可考虑别名（如 `UploadFile`）并保留旧名。

### 6. 模块图重复遍历，菱形依赖指数级放大【已复现】

位置：`register/module.ts:31-69`

`visit` 只用 `moduleStack` 防环，没有「已访问」集合。每个共享模块沿每条导入路径都被完整重走（含 `expectAccessible`、`createInstance` 去重判断、`registerController` 去重）。实测 18 层 2-分叉菱形依赖：启动 ≈ 550ms，每多一层翻倍。
注意不能简单按 `moduleClass` 去重，因为同一模块在不同前缀下要各注册一次 controller（见 problems #20）。建议去重键用 `moduleClass + 生效前缀`（providers 部分只处理一次，controllers 按前缀处理）。

### 7. `Throttle` 的内存上限形同虚设、文档错误【读码】

位置：`decorators/router/throttle.ts:36, 123, 177`

- `MAX_TRACKED_CLIENTS` 只在 `windows.size > 1000` 且**插入新 key 时**才清理「已过期」项；若 1000+ 客户端都在窗口内，Map 仍无限增长（注释声称限制了增长）。应在超限时淘汰最旧项，或定时清理。
- key 为 `${String(field)}:${ip}`，symbol 方法名与同名字符串方法会碰撞。
- JSDoc 示例 `@Throttle({ default: { limit, ttl } })` 与实际签名 `{ limit, ttl }` 不符。
- `request.ip` 在反向代理后是代理 IP，除非用户配置了 fastify `trustProxy`；文档应提示，否则所有用户共享一个桶。
- 同一 guard 因 class + method 同时装饰被加入两次，靠 `handled: WeakSet<request>` 防重复计数，属于补丁式处理；应在 `metaGetUseGuards` 合并时按 token 去重（见 P1-3）。

---

## P1 —— 性能优化

实测（`app.inject` 单进程微基准，30k 次，仅作相对参考）：原生 fastify 路由 ≈ 15µs，Nestify 裸路由 ≈ 12µs（无可见开销），`@Query` ≈ 14µs，`@Throttle` ≈ 21µs。说明主链路本身已经很轻，下面是仍可压缩的点。

### 1. 请求路径上的元数据反射（每请求 `ReflectDeep.get`）

- `ThrottleGuard.canActivate`（throttle.ts:89）每次请求都 `getMethodMetadata + getClassMetadata`（深路径遍历）；`PipeFile.transform`（file.pipe.ts:205）每次请求 `metaGet(sourceClass,[sym.file])`。
- 建议：路由注册期解析一次，缓存到 `WeakMap<handler, options>` 或闭包；或让 `createGuard/createPipe` 支持「注册期预编译」钩子，请求期只读缓存。`@Throttle` 是最明显的 +8µs 来源。

### 2. 校验器在首个请求时才编译，且每请求做多层 WeakMap 查找

位置：`pipes/basic-transformer.ts:29-89`

- 每个请求：`req.server.validatorCompiler`、`req.routeOptions`（Fastify 5 里该 getter 可能每次构造对象，需 profile 确认）、4 层 WeakMap/Map、一次 `` `${req.method}:${part}` `` 字符串拼接。
- schema 有误时在**第一个请求**才 500，而不是启动失败；首个请求还背负编译延迟。
- 建议：在 `registerController` 里拿到 `url/method/schema` 后就编译 validator，放进以 `PipeOptions` 为 key 的 `WeakMap` 或直接传给 pipe 的闭包；请求期只做 `validator(data)`。顺带可删除 4 层缓存结构，并让 schema 错误启动期暴露。
- `defaultCompilers` 里 `customOptions: {}` 不跟随 Fastify 的 `ajv` 选项（自定义 keyword/format、`customOptions`、plugins 都不生效）；可在 `nestify()` 把 `fastify.ajv` 透传。

### 3. 中间件列表去重 + 空链快速路径

位置：`register/meta.ts:218-278`、`register/route/handler.ts:23-47`

- `concatArr(global, controller, handler)` 不去重；`@Throttle` 在类和方法上同时使用、或全局+局部引用同一 guard 会重复执行。按 token 去重（保留首次出现顺序）。
- `createHandler` 对每个请求固定走 `guard → interceptor → pipe → method → runReverseInterceptors` 全部 `await`，即使某条链为空。注册期已知长度，可生成专用 handler：无 guard 时跳过、无 interceptor 时不创建 `NestifyInterceptorNextHandler`、无 pipe 时直接 `[request, reply]`。每个 `await` 在 async handler 里是一次微任务切换。
- `getMiddlewareHooks`（lazy-injector.ts:55）每个 hook 外包一层 `(...args) => handler.apply(instance, args)`；可在注册期 `handler.bind(instance)`。
- `origin = (...args) => instance[field](...args)`（controller.ts:123）每请求一次 rest/spread，可预绑定（保留 `name` 即可）。

### 3b. 启动期复杂度

- `m.getAccessibleProviderTokens(app)`（meta.ts:147）**每个 provider、每个 controller 各调用一次**，每次重新 `map/flat/spread` 出新数组，`expectAccessible` 再用 `Array.includes` 查找：O(模块内元素数 × 可访问 token 数)。应每个模块算一次并存 `Set`。
- `ph.match`（provider.ts:34）每次调用都无条件 `inspect(opts)` 仅为拼错误信息；`inspect` 很慢，且几乎只在失败时用。改成惰性（失败分支里再算）。

### 4. 其它小项

- `JwtService.setUserToRequest` 用 `_set(request, sym.user, …)` 给 Fastify request 动态加 symbol 属性，会改变 request 隐藏类。Fastify 推荐 `app.decorateRequest('user', null)` 预声明（另外 `JwtGuard` 的 JSDoc 示例写的是 `request.user`，而实现存的是 `request[sym.user]`，示例与实现不一致）。
- `basicTransformer` 的 `transformer` getter 每次访问都新建一个箭头函数（basic-transformer.ts:159），虽然只在模块加载时用一次，但没必要；`PipeIp/PipeRaw` 实际不需要走 async + schema 查找，可直接 `[req.ip, reply]`。
- 上传（`PipeFile`）总是 `toBuffer()` 把整个文件读进内存（file.pipe.ts:235, 259）。大文件会占满内存，且 `limits` 默认无上限。应支持「流式」模式（`stream: true` 返回 `file.file`），并在文档里强调必须设置 `limits.fileSize`。

---

## P2 —— 设计 / 易用性

1. **没有生命周期钩子**：只有同步构造 + 字段注入，没有 `onModuleInit / onApplicationBootstrap / onModuleDestroy`。异步初始化（连接数据库）只能放 `useFactory`，但 factory 又禁止异步（lazy-injector.ts:121）。结果是「异步资源」没有任何官方位置。建议：`apply` 改为 async，增加 `onModuleInit`（注入完成后、listen 前，可 await）与 `onModuleDestroy`（挂 Fastify `onClose`），并允许 async factory（按依赖拓扑 await）。
2. **Cron 启动时机**：`apply()` 末尾立刻 `app.launchCronJobs()`（register/index.ts:47），早于 `listen`/`ready`，测试里 `apply` 后即触发。更合理的是挂到 `onReady`。同时 `app.launchCronJobs` 是否存在依赖「至少有一个实例触发过 `initMethods`」（`APP_LOGGER` 恰好保证了），属于隐式耦合，建议在 `apply` 里显式 init。
3. **Cron `uid` 重复**不报错（problems #35 已记录），建议注册期校验；`console.warn` 应改 `app.log.warn`。
4. **库里的 `console.log`**：`register/index.ts:44`（`Modules are all registered`）、`route/controller.ts:132`（每条路由打印 `Registered - …`）。在测试、CLI、日志采集中都是噪音，且绕过用户的 `logger` 配置。改为 `app.log.info/debug`，或加 `logRoutes` 选项。
5. **路径语法过窄**：`PATH_REGEX`（common/utils.ts:6）只允许 `[a-zA-Z0-9_-]` 与 `:param`。不支持 `.`（如 `/file.json`、`v1.0`）、`*` 通配、`:id(\\d+)`、可选参数、中文路径等 Fastify/find-my-way 本来支持的写法。若是有意限制，应在文档写明；否则放宽到由 find-my-way 自己校验。
6. **缺少 `@Head / @Options / @All`**：只导出 `Get/Post/Put/Patch/Delete/HttpMethod`。`HttpMethod('HEAD')('/x')` 的写法啰嗦。补齐常用方法的快捷装饰器。
7. **`DynamicModule` 只有 `isGlobal`**：没有 `forRoot()` 那种带 `providers/imports/exports` 的动态模块，配置类模块（`JwtModule.forRoot({secret})`）只能走全局单例 `jwt.configure()`。`jwt` 是进程级单例（auth/jwt.ts:314），多应用实例共享密钥，与「每个 app 独立注入器」的方向不一致。
8. **`exports` 只能导出自己的 providers**（expect-module.ts:446）：不能 re-export 导入的模块或其 provider（NestJS 支持），中转型 `SharedModule` 做不了。
9. **拦截器无法短路**：`intercept()` 只能返回 `next`（见 `NestifyInterceptorNextHandler`），做不到「命中缓存直接返回、不调用 handler」。可让 `intercept` 允许返回 `{ shortCircuit: value }` 之类的标记。
10. **JWT**：
    - `jwt` 未配置 secret 时，所有请求被 `JwtGuard` 吞成 `401 Invalid or expired token`（jwt.guard.ts:49-55，`verify` 抛 `[Nestify] Secret is not set` 被统一转 401）。配置错误被伪装成客户端错误，应在 guard 实例化/启动期校验并抛 500，或至少 `log.error`。
    - `Bearer` 前缀大小写敏感且 `split(' ')` 对多空格敏感（RFC 7235 scheme 不区分大小写）。
    - `sign` 里 `notBefore` 允许字符串，却用 `Number(str)`，`'1h'` 会得到 `NaN` → 序列化成 `null`，之后 `verify` 报 `Invalid 'nbf' claim`。要么只接受数字，要么实现时间字符串解析。
    - `decode()` 不校验 payload 是对象；`static {}` 空块（jwt.guard.ts:40）是残留。
11. **多个 pipe 的返回值语义**：最终传给 handler 的是「最后一个 pipe 的返回」。`@Body() @Params()` 叠加时 handler 只能拿到其中一个的数据，另一个只做校验。文档里只在每个装饰器的 JSDoc 里提到，建议在 README 的 pipe 章节集中说明，或提供 `@Args` 风格的多参数装饰器。
12. **`apply()` 修改调用者传入的 `opts`**（register/index.ts:22 `Object(opts)` 不是拷贝）：直接 `apply(app, opts)` 后，`opts.registerGlobalMiddlewares` 已被前置了内置中间件。应浅拷贝。
13. **默认 `ajv` 编译器与 Fastify 实例的 `ajv` 选项不同步**，见 P1-2。

---

## P3 —— 代码清理

- 未被引用的代码：`Injector.checkMissedDependency` / `checkCircularDependency`（lazy-injector.ts:216, 228）、`isInjectedClassGetter`（asserts/whether.ts:22）、`register/index.ts:6-8` 注释掉的 `clear` 调用；`Injector.getProvide` 只是 `ph.getToken` 的转发。
- `expectInjectArg(target, msg?)` 在 `msg` 缺省时报错文本以 `undefined Should be an InjectArg…` 开头（asserts/application.ts:47）。
- `metaSetModule` 里 `// TODO 这里metasetmodule需要有app实例…` 已与 `getAccessibleProviderTokens(app)` 的实现脱节，可删。
- `Collection.clear()` 从未被调用；与 `register/index.ts` 里注释掉的调用一起，说明「clear 语义」尚未落地（应用级实例后其实可以删）。
- `src/test.ts` 是「测试用导出」（`moduleMeta`、`Injector`、`common/utils`、`route/handler`），不是 `index.ts` 的一部分，也不会被 tsdown 打包（入口仅 `index.ts`）；放在 `src` 容易让人误以为是公开 API，可移到 `tests/` 辅助目录。
- 文档 JSDoc 里的 `'@'Post` 转义写法（multipart/decorators.ts）会在 IDE 里显示成带引号的怪异字符，可用 `{@literal}`/代码块或直接 `@Post`（TSDoc 里放在 ``` 代码块内即可）。
- `lint` 脚本无法运行（`oxlint` 配置里 `oxlint-plugin-typescript/recommended` 不被支持，cdx.md #12 已记录），导致上面这类问题没有机器可检。

---

## 建议的处理顺序

1. P0-1（元数据继承污染）——影响正确性，改动集中在 `metaSet`/`metaPush`，先补测试再修。
2. P0-2/3/4（openApi、schema 合并、校验错误信息）——对外可见行为，成本小。
3. P1-2 + P1-1（启动期编译 validator、注册期缓存 throttle/file 元数据）——同一套「注册期预编译」机制可复用。
4. P0-6 + P1-3b（模块遍历去重、可访问 token 集合化、`inspect` 惰性）——启动期，规模大的项目收益明显。
5. P2-1（生命周期钩子/异步 factory）——最大的功能缺口，需要先定 API。
