# packages/core 检查：问题与优化点

范围：`packages/core/src` 全部源码 + 现有测试。基线：155 项测试全过，`src` 的 `tsc` 无报错。
标记：**【已复现】** = 临时测试验证过；**【读码】** = 代码直接确认。
`draft/problems.txt` 已记录的事项不重复列出。

---

## P0 —— 真实缺陷

### 1. 子类装饰会污染父类/兄弟类的元数据【已复现】
位置：`register/meta.ts:27`（`metaSet`）、`asserts/application.ts`（`expectNotDecorated`）

`context.metadata` 原型继承父类，`ReflectDeep.set` 会写进父类共享的 `sym.root`。`@Injectable() class Child extends Base { @Inject(B) b }` 后，`Base` 也有了 `b` 和 provider 标记；同基类的第二个子类直接报 `already decorated`；已装饰的 controller 不能被继承。

**建议：** 写入前保证 `context.metadata` 拥有自己的 `sym.root`（浅拷贝父级，数组做 concat）；`expectNotDecorated` 只检查自有属性。

### 2. `openApi` 选项是空壳【已复现】
位置：`register/route/open-api.ts:23`

handler 为空，请求返回 200 + 空 body，`format` 没被使用。

**建议：** 接 `@fastify/swagger`（`app.swagger()`，在 `ready` 之后取）；没实现之前启动期直接抛错，别返回空 200。

### 3. 路由 schema 只取第一个 pipe 的，其余丢失【读码】
位置：`register/meta.ts:283`、`register/route/controller.ts:123-127`

`@Body(a) @Query(b)` 只有一个进 swagger；controller 级 `@UsePipes({schema})` 被忽略。

**建议：** 合并 controller 级 + handler 级所有 pipe 的 schema（按 body/params/querystring/response 字段），再叠加 `@Description`。

### 4. 校验错误不带字段名【已复现】
位置：`pipes/basic-transformer.ts:96-109`

返回的是 `must be integer`，看不出哪个字段。

**建议：** message 拼上 `instancePath`（如 `body/age must be integer`），可附带结构化 `errors` 数组。

### 5. 文件上传的客户端错误返回 500【读码】
位置：`multipart/pipes/file.pipe.ts:42, 70, 74`

「没传文件」「字段名不对」抛的是 `NestifyError`，被当成未知异常返回 500。另外导出名 `File` 与 Node 全局 `File` 重名。

**建议：** 改抛 `BadRequestException`；`File` 提供别名（如 `UploadFile`）。

### 6. 菱形模块依赖重复遍历，启动指数变慢【已复现】
位置：`register/module.ts:31-69`

`visit` 没有「已访问」集合，18 层菱形依赖启动约 550ms，每层翻倍。

**建议：** 用 `moduleClass + 生效前缀` 做去重键（保留 problems #20 的多前缀注册行为）。

### 7. `@Throttle` 内存上限无效、文档有误【读码】
位置：`decorators/router/throttle.ts:36, 123, 177`

窗口内的客户端超过 1000 个时 Map 仍无限增长；key 用 `String(field)` 可能碰撞；JSDoc 示例的 `{ default: {...} }` 与真实签名不符；代理后 `request.ip` 是代理 IP。

**建议：** 超限时淘汰最旧项；key 改嵌套 Map；修正示例；文档提示配置 `trustProxy`。

---

## P1 —— 性能

实测（`app.inject` 微基准）：原生 fastify ≈ 15µs，Nestify 裸路由 ≈ 12µs（无额外开销），`@Query` ≈ 14µs，`@Throttle` ≈ 21µs。主链路已经很轻，以下是可再压缩的点。

### 1. 请求期反射元数据
位置：`throttle.ts:89`、`file.pipe.ts:205`

每请求都做 `ReflectDeep.get` 深路径查找，是 `@Throttle` 多出约 8µs 的主因。

**建议：** 路由注册期解析一次，用闭包或 `WeakMap` 缓存。

### 2. 校验器首个请求才编译，每请求多层缓存查找
位置：`pipes/basic-transformer.ts:29-89`

schema 写错要到第一个请求才 500；每请求 4 层 WeakMap + 字符串拼接。默认 Ajv 也不跟随 fastify 的 `ajv` 选项。

**建议：** `registerController` 里直接编译 validator 并闭包传入；透传 `fastify.ajv` 配置。

### 3. 中间件重复执行、空链仍走完全部 `await`
位置：`register/meta.ts:218-278`、`register/route/handler.ts:23-47`

同一 guard（如类 + 方法都加 `@Throttle`）会重复执行，靠 `handled` WeakSet 打补丁；没有 guard/interceptor/pipe 时仍会 await 空链并创建对象。

**建议：** `concatArr` 按 token 去重；注册期按各链是否为空生成精简 handler；hook 和 `origin` 在注册期预绑定。

### 4. 启动期开销
位置：`register/meta.ts:147`、`register/provider.ts:34`

`getAccessibleProviderTokens` 每个 provider/controller 都重算一遍数组并 `includes`；`ph.match` 无条件 `inspect(opts)`。

**建议：** 每个模块只算一次并存 `Set`；`inspect` 改为失败时才调用。

### 5. 其它小项
- `JwtService.setUserToRequest` 动态给 request 加 symbol 属性，且 JSDoc 写 `request.user` 与实现不符。**建议：** `decorateRequest('user', null)` 预声明并统一文档。
- `PipeIp/PipeRaw` 无需 async + schema 查找。**建议：** 直接返回 `[req.ip, reply]`。
- `PipeFile` 总是 `toBuffer()` 整个读入内存，`limits` 默认无上限。**建议：** 增加流式模式，文档强调设置 `limits.fileSize`。

---

## P2 —— 设计 / 易用性

1. **没有生命周期钩子，factory 又禁止异步**（`lazy-injector.ts:121`）：异步资源（连数据库）无处安放。
   **建议：** `apply` 改 async，加 `onModuleInit` / `onModuleDestroy`，并允许 async factory。
2. **Cron 在 `apply()` 末尾立刻启动**（`register/index.ts:47`），早于 listen/ready。
   **建议：** 挂到 `onReady`，并在 `apply` 里显式初始化 cron 方法。
3. **Cron `uid` 重复不报错**，`console.warn` 绕过 logger。
   **建议：** 注册期校验唯一，改用 `app.log.warn`。
4. **库里直接 `console.log`**（`register/index.ts:44`、`route/controller.ts:132`）。
   **建议：** 改 `app.log.debug`，或加 `logRoutes` 选项。
5. **路径正则过窄**（`common/utils.ts:6`）：不支持 `.`、`*`、`:id(\\d+)`、可选参数。
   **建议：** 写明限制，或放宽并交给 find-my-way 校验。
6. **缺 `@Head / @Options / @All`**。
   **建议：** 补快捷装饰器。
7. **`DynamicModule` 只有 `isGlobal`**，没有 `forRoot` 带 providers；`jwt` 是进程级单例。
   **建议：** `DynamicModule` 增加 `providers/imports/exports`，JWT 改为可注入的模块配置。
8. **`exports` 不能 re-export 导入的模块或 provider**（`expect-module.ts:446`）。
   **建议：** 允许导出已导入模块的导出项。
9. **拦截器无法短路**（命中缓存直接返回）。
   **建议：** 允许 `intercept` 返回短路标记。
10. **JWT 细节**（`auth/jwt.guard.ts`、`jwt.ts`）：
    - secret 未配置时所有请求被吞成 401。**建议：** 启动期校验，或至少 `log.error` 并返回 500。
    - `Bearer` 大小写敏感、`split(' ')` 不容多空格。**建议：** 用忽略大小写的正则解析。
    - `notBefore` 传 `'1h'` 会变 `NaN`。**建议：** 只接受数字。
    - `decode()` 不校验 payload；`static {}` 空块残留。**建议：** 校验为对象；删除残留。
11. **多个 pipe 叠加时 handler 只拿到最后一个 pipe 的值**。
    **建议：** README 集中说明，或提供多参数装饰器。
12. **`apply()` 会修改调用者传入的 `opts`**（`register/index.ts:22`）。
    **建议：** 先浅拷贝再 normalize。

---

## P3 —— 代码清理

- 未使用代码：`Injector.checkMissedDependency` / `checkCircularDependency`、`isInjectedClassGetter`、`Collection.clear()`、`register/index.ts` 里注释掉的 `clear` 调用。**建议：** 直接删除。
- `expectInjectArg` 在 `msg` 缺省时报错以 `undefined Should be…` 开头（`asserts/application.ts:47`）。**建议：** 给 `msg` 默认值。
- `metaSetModule` 的过期 TODO（`meta.ts:141`）。**建议：** 删除。
- `src/test.ts` 是测试专用导出，放在 `src` 里像公开 API。**建议：** 移到 `tests/`。
- `multipart/decorators.ts` JSDoc 里的 `'@'Post` 转义写法在 IDE 里显示异常。**建议：** 放进代码块直接写 `@Post`。
- `lint` 脚本无法运行（oxlint 配置不被支持）。**建议：** 修好配置，让这类问题可被机器检查。

---

## 建议的处理顺序

1. P0-1 元数据继承污染（影响正确性，先补测试再修）
2. P0-2/3/4 openApi、schema 合并、校验错误信息（对外可见，成本小）
3. P1-1 + P1-2 注册期预编译（validator、throttle/file 元数据）
4. P0-6 + P1-4 启动期优化（模块去重、token 集合化、`inspect` 惰性）
5. P2-1 生命周期钩子 / 异步 factory（最大功能缺口，需先定 API）
