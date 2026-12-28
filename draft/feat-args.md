# feat/Args 重构计划

## 一、需求重述（来自 draft/vibing.md 最后四条）

1. `@Body` / `@Params` / `@Query` 用于提取 request 对应字段；
   传 `@Body(ValidatorClass)` 时触发校验+转换，逻辑由 **`NestifyInstance.nestifyValidationCompiler`** 决定（目前不存在，要新增）。
   默认 compiler 接受 `@nestify-js/validator` 的类（`plainToInstance`）。
2. `@Body` / `@Params` / `@Query` 的 handler 签名变成
   `(body | params | query, request, reply)` 三个参数。
   三者互斥，**不做代码报错**，只在 README 写明。
3. `@Args({ [任意key]: Validator | true })` 的 handler 签名变成
   `({ [任意key]: 值 }, request, reply)` 三个参数。
   key 为 `body` / `params` / `query` 时可只写 `true`（保留 key，直接取 request 对应字段）；
   其他 key 必须提供 Validator。若 Validator 不规范返回 `undefined` 由使用者负责，**不做专门判定**。
4. `@Args`、`@Body`、`@Params`、`@Query` 全部以 **Pipe** 方式统一处理。

承接上一轮讨论达成的共识：
- pipe 契约改为 `(executionContext, 上一个 args) => 下一个 args`，初始 args 为 `{}`（每请求新建的草稿对象）。
- 所有 handler 默认签名统一为 `handler(args = {}, request, reply)`（这是用户此前明确提出的设定）。
- `@Body` / `@Params` / `@Query` 是"取单个字段并 unwrap"的糖，handler 第一参直接是值，但仍为 3 参 `(value, request, reply)`。
- 校验错误必须留在 handler 内抛 `BadRequestException`，继续走 filter/interceptor 链（不要挪到 Fastify `validatorCompiler`，当前 `controller.ts:103` 的 `validatorCompiler: () => () => true` 保持关闭）。
- zod 不接入框架，留给用户自己写 pipe（本次不实现 zod 适配）。

---

## 二、现状（必须知道的代码事实）

### 装饰器与元数据
- `packages/core/src/decorators/router/args.ts`
  - `ArgSource = true | DTO class | (req, reply) => any`（目前仍支持自定义提取器函数）。
  - `argsDecorator(spec, unwrap)` 在装饰期校验：
    - `source === true || typeof source === 'function'`；
    - `true` 或 class 只能用于保留 key `body/params/query`；
    - class 必须带 `sym.validator` 元数据（硬依赖 `@nestify-js/validator`）。
  - `metaSetArgs(context, { spec, unwrap })` 存 `ArgsMeta`。
- `packages/core/src/decorators/pipes.ts`
  - `Body/Params/Query` 通过 `unwrapArg(key)` 生成，最终调 `argsDecorator({ [key]: source }, key)`。
- `packages/core/src/types/index.ts`：`ArgsMeta { spec: ArgsSpec; unwrap?: ReservedArgKey }`。
- `packages/core/src/register/meta.ts`：
  - `metaSetArgs` 写到 `[sym.route.root, context.name, sym.route.args]`（后写覆盖前写）。
  - `metaSetUsePipes` / `metaGetUsePipes`：pipe 列表按 globalPipes + controller + handler 拼接；
    `metaPush` 为追加；装饰器自下而上执行，所以越靠近 handler 的 `@UsePipes` 越先跑。
    `metaGetFirstMethodPipe` 取第一个带 schema 的 pipe 用于路由 schema。

### 路由注册与 handler
- `packages/core/src/register/route/controller.ts`
  - `resolveArgs = argsMeta && compileArgs(argsMeta)`；
  - `hasUpload = !!metaGet(controller, [sym.file, field])`（上次清理时改成读元数据）；
  - `schema` 从 `firstMethodPipe.schema` + `description` 拼；
  - `createHandler(..., resolveArgs, hasUpload)`。
- `packages/core/src/register/route/args.ts`
  - 硬编码 `import { plainToInstance, ValidationError } from '@nestify-js/validator'`；
  - `compileSource`：`true` 取 `req[part]`，非 class 直接当 extractor，class 则 `plainToInstance` 并 catch `ValidationError` 转 `BadRequestException('${key}: ${e.message}')`；
  - `compileArgs` 每请求累积对象，最后 `unwrap ? result[unwrap] : result`。
- `packages/core/src/register/route/handler.ts`
  - 顺序：guard → interceptor → `pipe(context, [], {})` → resolveArgs → `method(...callArgs)`；
  - `usePipeOutput = !resolveArgs || hasUpload`：有 `@Args` 时 pipe 输出被忽略，除非有上传；
  - `resolveArgs` 存在时 `callArgs = [args, ...(pipeArgs ?? []), request, reply]`；否则 `pipeArgs ?? [request, reply]`。
- `packages/core/src/register/route/middlewares/pipe.ts`
  - `createPipe(app, pipeOpts)` 用 `serial-task` 串行执行各 pipe 的 `transform`，
    `resultWrapper` 把 `[cx, lastReturn, schemas[i]]` 传给下一个 pipe；
    初始 input 由 handler 传 `[]`。
- `packages/core/src/types/middleware.ts`
  - `NestifyPipeLike.transform(context: ExecutionContext, input: any[], schema: PipeFullSchema): OrPromise<any[]>`
  - `PipeOptions { schema?: PipeFullSchema; pipe: SSKey | Constructor<NestifyPipeLike> }`
  - `PipeSchema = unknown`（所以 schema 放 DTO 类也合法）。
- `packages/core/src/decorators/middlewares/pipe.ts`
  - `NestifyPipe` 基类 transform 同样是 `any[]`。
- `packages/core/src/register/route/middlewares/pipe.ts` 只从 injector 按 token 拿实例（`getMiddlewareHooks`），pipe 没有 app 引用。

### 实例选项与校验
- `packages/core/src/types/instance.ts`：`NestifyInstance` 目前有 `injector`, `collection`, `onlyInternalServerError`, cron 相关方法。
- `packages/core/src/types/injection.ts`：`NestifyOptions` 含 `rootModule`, `allowCrossModuleCircularReference`, `onlyInternalServerError`, `registerGlobalMiddlewares`, `useGlobalFilters/Pipes/Interceptors/Guards`。
- `packages/core/src/register/index.ts`：`normalize(opts)` 填默认值（`??=`）。
- `packages/core/src/register/module.ts:27`：`app.onlyInternalServerError = opts.onlyInternalServerError;`
- `packages/core/src/register/nestify.ts`：`NestifyBootOptions extends Partial<Omit<NestifyOptions,'rootModule'>>`，可直接加 boot 选项。
- 注意历史 bug：校验 compiler 曾经是模块级共享导致多实例串台（见 `draft/problems.txt` 第 3 条），**必须存在实例上，不能模块全局单例**。

### 文件上传（会受影响）
- `packages/core/src/multipart/decorators.ts`：`@File` / `@Files` 写 `metaSet(context, [sym.file, context.name], uploadMeta)` 并 `UsePipes({ pipe: PipeFile })`。
- `packages/core/src/multipart/pipes/file.pipe.ts`：`PipeFile.transform(context, input?: any[]): Promise<any[]>`，
  读 `sym.file` 元数据，读 multipart，返回 `[uploadedFile]` 或 `[files]`（数组）。
- 现有测试期望：
  - `@File()` 单独：handler `(file, req, reply)`（实际只声明 file）；
  - `@Params(IdDto) @File()`：`(params, file, req, reply)`；
  - `@Args({ params: IdDto }) @Files()`：`({ params }, files, req, reply)`。
  这两条在"统一 args 对象 + 三参 handler"模型下需要重新约定（见第五节开放问题）。

### 需要同步改的测试 / 示例 / 文档
- 测试：`packages/core/tests/decorators.test.ts`、`validation-integration.test.ts`、`middleware-stacking.test.ts`、`multipart-integration.test.ts`、`route-metadata.test.ts`（有 @Body 用法）。
- 示例：`example/backend/controllers/user.controller.ts`、`upload.controller.ts`、`pipes/parse-int.pipe.ts`、`pipes/validation.pipe.ts`、`app.module.ts`（providers）。
- 文档：`README.md`、`README.zh.md` 的 Handler arguments / args / pipes / file upload 章节。
- 跑测试方式：仓库根目录 `pnpm vitest run packages/core`（在 `packages/core` 下直接跑无法解析 `@core` 别名）。
- 类型检查：`cd packages/core && pnpm check`；当前有一个预先存在的无关错误 `scripts/replace.ts(29,19): Property 'version' does not exist`，忽略即可。
- `pnpm oxlint` 当前因仓库 oxlint 配置损坏无法运行（预先存在）。

---

## 三、目标架构

### 1. 统一 pipe 契约
```ts
// types/middleware.ts / NestifyPipe
transform(context: ExecutionContext, input: any, schema?: PipeFullSchema): OrPromise<any>;
```
- `input` 是"当前 args"（初始 `{}`），返回值作为下一个 pipe 的 `input`，最后一个 pipe 的返回值成为 handler 第一参（未 unwrap 时）。
- `NestifyPipe` 默认 `transform(_ctx, input) { return input; }`。
- handler 执行时固定传初始 `{}` 给 pipe 链。
- 所有旧 `any[]` pipe 迁移：`PipeFile`、示例 `ParseIntPipe`、`ValidationPipe`、测试里的 `SideEffect`/`PipeCloser`/`PipeUpper`。

### 2. 参数装饰器 = 内置 args pipe
推荐实现（低复杂度、避免装饰器往 UsePipes 塞重复项）：
- 装饰器只写元数据：
  - `@Args(spec)` → `ArgsMeta { spec }`
  - `@Body(source = true)` → `ArgsMeta { spec: { body: source }, unwrap: 'body' }`
  - `@Params` / `@Query` 同理。
  - 多个装饰器作用同一方法：后应用（源码更靠上）覆盖前一个的 `ArgsMeta`（保持现状，天然实现互斥）。
- 注册期（`registerController`）若存在 `sym.route.args`，构造一个**内置 args pipe 实例**（或闭包任务），挂到 pipe 链中，读取 `ArgsMeta` + `app.nestifyValidationCompiler`。
  - 这样装饰器不需要 `UsePipes`，不会出现重复 args pipe；
  - 可把 `args` 元数据/compiler 直接闭包进去，无需通过 `ExecutionContext` 反查 app。
  - 需要在 `createPipe` / `createHandler` 支持"额外内置 pipe 任务"（例如给 `createPipe` 增加参数接收现成的 `NestifyPipeLike` 或 task 函数，与 injector 解析出的用户 pipe 一起串行）。
- 执行顺序（建议，待确认）：内置 args 提取 pipe 先跑（产出完整 args），再跑用户 pipes（可变换/校验 args），再按 metadata unwrap 后调用 handler。
  理由：NestJS 语义是参数提取后由 pipe 变换；用户 pipe 能拿到 `@Args` 结果。
  若想保留"用户 pipe 先跑、只是副作用"的旧顺序也可反过来，但要在 README 定死。
- handler 调度（`createHandler`）：
  ```ts
  let args = await pipe(context, {}, {});
  const first = argsMeta?.unwrap ? args[argsMeta.unwrap] : args;
  await method(first, request, reply);
  ```
  无任何参数装饰器时：`args` 为 `{}`（或用户 pipe 的结果），handler 收到 `(args, request, reply)`（按用户此前"所有 handler 三个参数"的设定；要确认是否保留旧的 `(request, reply)`，见开放问题）。
- `compileArgs`（`register/route/args.ts`）逻辑被搬进 args pipe 内，可改造成 `resolveArgs(meta, compiler, context, args)`；不再由 handler 单独调 `resolveArgs`。
- `handler.ts` 里的 `resolveArgs` / `hasUpload` / `pipeArgs` / `usePipeOutput` / spread 数组等分支全部删除。
- `controller.ts` 里的 `hasUpload`（读 `sym.file`）也可以删除（文件 pipe 直接合并进 args 后无需特判）。

### 3. `nestifyValidationCompiler`
- 类型（建议放 `types/validation.ts` 或 `types/index.ts`，并从 `core/src/index.ts` 导出）：
  ```ts
  /**
   * 返回一个对单个 request 字段值做「校验 + 转换」的函数；失败时抛错。
   * 默认实现：接受 @nestify-js/validator 装饰过的类，内部 plainToInstance。
   */
  export type NestifyValidationCompiler = (validator: unknown) => (value: unknown) => unknown;
  ```
  如果希望自定义 compiler 拿到更多上下文（key/httpPart），可扩成 `(schema, meta?)`，先保持最简单形态。
- 实例字段：`NestifyInstance.nestifyValidationCompiler: NestifyValidationCompiler`。
- boot 选项：`NestifyOptions` / `NestifyBootOptions` 加可选 `nestifyValidationCompiler?: NestifyValidationCompiler`。
- 初始化：`normalize` 或 `registerModule` 里赋值（类似 `onlyInternalServerError`），**每次 apply 按实例设置**，不共享全局：
  ```ts
  app.nestifyValidationCompiler = opts.nestifyValidationCompiler ?? defaultValidationCompiler;
  ```
- 默认实现（新文件，例如 `packages/core/src/validation/compiler.ts` 或 `register/route/validation-compiler.ts`）：
  ```ts
  import { plainToInstance } from '@nestify-js/validator';
  export const defaultValidationCompiler: NestifyValidationCompiler = (cls) => (value) =>
    plainToInstance(cls as any, value);
  ```
- 错误映射放在 args pipe 内：
  - 若 compiler 抛出的错误本身就是 `HttpException`（含 `BadRequestException`）直接抛；
  - 其他错误（默认 `ValidationError` 或自定义错误）统一包成 `BadRequestException('${key}: ${message}')`；
  - 保证仍走 handler 内 try/catch → filter/interceptor。
  - 这是设计取舍，若要保留原始错误类需在 README 说明。
- 因为 compiler 可替换，移除装饰期 `_metaGetByClass(source, [sym.validator])` 检查（外部 Validator 没有这个 symbol）。可能也要放宽 `@Args` spec 的其他装饰期检查（见下）。
- `@Args` 的 `true` 与 DTO class 判定可以继续用 `isClass`；`compileSource` 改为在注册期调用 `app.nestifyValidationCompiler(source)` 拿编译好的转换函数。

### 4. 装饰期校验的取舍
用户要求"Validator 不规范返回 undefined 是使用人的问题，无需专门写代码判定"。建议：
- 保留最基本检查：`@Args` 只能用于方法、spec 是对象（避免明显误用）。
- 移除：DTO 必须有 validator 元数据；`true`/class 只能用于保留 key 的判定（或保留保留 key 限制但去掉 validator 元数据检查——待确认）。
- 允许的 source 形态待确认：
  - 现状 `ArgSource = true | DTO class | extractor (req, reply) => value`。
  - 需求 3 说任意 key "Validator 必须提供"，但未明确任意 key 的值从哪来。
  - **建议保留 extractor 函数**（这是目前任意 key 唯一取值方式，`validation-integration.test.ts` 与 `decorators.test.ts` 都测了）；把"Validator"理解为 DTO class 或 extractor function 均可。
  - 另一种理解：任意 key 也从 `request[key]` 取值并由 DTO class 校验/转换（如 `@Args({ token: TokenDto })` 读 `req.token`），不现实；request 只有 body/params/query/headers 等。需和用户确认后再写实现。

---

## 四、分步实施清单（建议顺序）

### Step 0：基线
1. `pnpm vitest run packages/core` 确认 103 个测试全绿。
2. 记录旧行为：无参数装饰器 `(request, reply)`、@Body unwrap 等。

### Step 1：pipe 契约迁移（地基）
1. `packages/core/src/types/middleware.ts`：`NestifyPipeLike.transform` input 改 `any`、schema 可选（或保持必填但调用处可传 `{}`）；更新注释为 args 流水线。
2. `packages/core/src/decorators/middlewares/pipe.ts`：`NestifyPipe` 基类同步。
3. `packages/core/src/register/route/middlewares/pipe.ts`：确认 serial-task 的 `resultWrapper` 适配任意值；初始 input 由 handler 传 `{}`。若需要支持内置 pipe 任务，加参数（如 `extraTasks?: Array<(ctx, input) => any>`）。
4. `packages/core/src/multipart/pipes/file.pipe.ts`：改造成 args 流水线（**建议**：`transform(context, args = {})` 返回 `{ ...args, file }` 或 `{ ...args, files }`，键名待定），删除数组返回；保留大小限制/错误映射逻辑。`multipart/decorators.ts` 仍写 `sym.file` + `UsePipes({ pipe: PipeFile })`（或改为内置注册，与下面统一）。
5. 更新 `example/backend/pipes/parse-int.pipe.ts`、`validation.pipe.ts` 到新契约（或删除示例里旧风格 pipe，按新 args 语义重写）。

### Step 2：实现 args pipeline
1. 新建 args pipe（建议文件 `packages/core/src/register/route/args-pipe.ts` 或直接在 `register/route/args.ts`）：
   - 输入 `ArgsMeta` + `app.nestifyValidationCompiler`（或编译期 compiler 函数）；
   - 每个 spec 项：`true` → 取对应 `request[part]`；DTO class → 调 compiler；其他 → 按保留/提取器处理；
   - 写入并返回 args；
   - 校验失败错误映射为 `BadRequestException`。
2. `register/route/args.ts`：`compileArgs` 可改为 `createArgsPipe(app, meta)` 或编译 source → resolver 供 pipe 调用；移除硬编码 validator import 到默认 compiler 文件。
3. `register/route/controller.ts`：若 `argsMeta` 存在，把内置 args pipe 编入 pipe 链（顺序见开放问题）；移除 `resolveArgs` / `hasUpload` 传参。
4. `register/route/handler.ts`：统一 `pipe(context, {}, {})` → 按 `argsMeta.unwrap` 取第一参 → `method(first, request, reply)`；删除 `resolveArgs`/`hasUpload`/`pipeArgs` 分支；注意 `argsMeta` 不可用时（未配 args 装饰器）的默认行为。
5. `register/meta.ts`：保留 `metaSetArgs` / 读法；如改了元数据 key 记得更新 `ArgsMeta` 类型及测试。
6. `decorators/router/args.ts` / `decorators/pipes.ts`：保持或简化装饰期校验；确保 `unwrap` 仅限保留 key（或按确认结果）。

### Step 3：`nestifyValidationCompiler`
1. 新增类型 + 默认实现文件。
2. `types/instance.ts`、`types/injection.ts`、`register/nestify.ts`(BootOptions 继承 NestifyOptions 自动可用)、`register/index.ts` normalize、`register/module.ts` 赋值。
3. `core/src/index.ts` 导出类型与默认 compiler（可选）。
4. 测试新增：默认 DTO 校验通过/失败 400 走 filter；自定义 compiler（如直接 `(v) => v` 或自定义抛错）生效；多实例隔离（两个 app 使用不同 compiler 不串台）。

### Step 4：更新 handler 签名 & 全部测试/示例
- `validation-integration.test.ts`：改自定义 pipe 签名；按新签名更新用例；补测试：
  - `@Body(Dto)` → `(body, req, reply)`；
  - `@Args({ body: Dto, query: true })` → `(args, req, reply)`；
  - 自定义 compiler；
  - 校验错误进 filter；
  - 用户 pipe 在 args pipeline 中的顺序/可见性（按最终约定写断言）。
- `middleware-stacking.test.ts`：pipe 签名改 `(ctx, input: any = {})`，期望顺序随新顺序调整。
- `multipart-integration.test.ts`：按新 args/pipe 模型更新 handler 签名与断言；验证 @File 和 @Args 组合的新语义。
- `decorators.test.ts`：删除/调整关于"DTO 必须有 validator 装饰器"等已放宽的断言；保留元数据断言。
- `route-metadata.test.ts` 检查 @Body 通用法。
- `example/`：`user.controller.ts`（@Body() handler 改为 `(body, req, reply)`，注意 `create`/`update`）、`upload.controller.ts`（@File/@Files 新签名）、pipe 实现、app.module.ts。

### Step 5：文档
- `README.md` / `README.zh.md`：
  - handler 参数约定：默认 `(args, request, reply)`；@Body/@Params/@Query → `(value, request, reply)`；三者互斥（**只在此说明，不报错**）；
  - @Args 规则 + Validator 要求 + 返回 undefined 是使用者责任；
  - `nestifyValidationCompiler` 配置示例（默认接受 `@nestify-js/validator` 类；可替换）；
  - pipe 新契约 `(context, args) => args` 与执行顺序；
  - 文件上传的新用法（若改了）；
  - 更新示例代码块与互斥说明。

### Step 6：验证
- `pnpm vitest run packages/core` 全绿（以及根目录其它测试若受影响）。
- `cd packages/core && pnpm check`（忽略已知 `scripts/replace.ts` 无关错误）。
- 检查是否还有 `any[]` pipe 残留：`grep -rn "transform(" packages example --include="*.ts"`。
- 检查是否还有旧参数签名用法：`grep -rn "@Args\|@Body\|@Params\|@Query" example README*.md`。

---

## 五、开放问题（新会话开始先向用户确认，或按推荐默认执行）

1. **无参数装饰器的 handler 签名**：
   - 推荐统一为 `(args = {}, request, reply)`（用户此前明确提过"所有 handler 都这样"）；
   - 但这会破坏现有测试 `no decorator: handler receives (request, reply)` 和示例 `user.controller.ts` 里的 `findAll(req)` / `delete(req)` 等。需确认是否接受全面 breaking（同时更新所有示例/文档）。
2. **`@Args` 任意 key 的 Validator 是什么形态**：
   - 保留现有限定 `(req, reply) => value` 提取器吗？还是只允许 DTO class？任意 key 值来源如何确定？推荐保留提取器，并在 README 明确"Validator = DTO 类（校验转换 request 字段）或提取函数"。
3. **`@File` / `@Files` 在新模型下的位置**：
   - 推荐：PipeFile 变成 args pipe 的一部分，把上传结果写入 `args.file` / `args.files`（或按 fieldName？），handler 统一 `(args, req, reply)`；`@Args` + `@File` 自然合并（替代旧的特判）。
   - 另一选择：保持 `@File` 单独 handler 第一参为 file（unwrap 语义），但和 `@Args/@Params` 组合时需要新约定。需确认。
4. **多个参数装饰器同时出现**：`@Body`/`@Params`/`@Query` 互斥只文档说明，后应用（源码更上）的覆盖前面的；`@Args` 与它们混用同样后者覆盖前者？还是合并 keys？当前 `metaSetArgs` 覆盖，建议保持覆盖并写入 README。
5. **内置 args pipe 与用户 pipes 的顺序**：推荐内置提取先跑 → 用户 pipe → handler；若用户希望 pipe 先改 request 再提取则相反。需要定死并写测试。
6. **装饰期检查放宽程度**：移除 `sym.validator` 检查是确定的；是否还保留 `true`/DTO 只能用于保留 key 的检查？用户说"无需专门写代码判定"主要指 Validator 返回值 undefined，但整体可简化。推荐只保留方法/spec 对象的基础断言。
7. **自定义 compiler 错误处理**：compiler 抛错统一包成 `BadRequestException`（推荐，简单）；还是识别 `ValidationError` / `HttpException` 分别处理？需在类型注释写明契约"失败抛错"。
8. **自定义 pipe 旧契约兼容性**：是否要兼容旧 `any[]` 返回？推荐不兼容（直接 breaking，改测试/示例），避免双语义复杂化。

---

## 六、涉及文件清单（速查）

核心改动：
- `packages/core/src/types/middleware.ts`（pipe 契约）
- `packages/core/src/decorators/middlewares/pipe.ts`（NestifyPipe 签名）
- `packages/core/src/types/instance.ts`（instance 字段）
- `packages/core/src/types/injection.ts`（NestifyOptions 选项）
- `packages/core/src/types/index.ts`（ArgsMeta / 可能 validation 类型）
- `packages/core/src/register/index.ts`（normalize 默认值）
- `packages/core/src/register/module.ts`（赋实例字段）
- `packages/core/src/register/nestify.ts`（BootOptions 通过 Partial Omit 自动继承）
- `packages/core/src/register/route/args.ts`（编译/解析改造 + 默认 compiler）
- `packages/core/src/register/route/args-pipe.ts`（可能新建）
- `packages/core/src/register/route/controller.ts`（去掉 resolveArgs/hasUpload 传参，接 args pipe）
- `packages/core/src/register/route/handler.ts`（统一 pipe → unwrap → method）
- `packages/core/src/register/route/middlewares/pipe.ts`（支持内置任务/初始值）
- `packages/core/src/decorators/router/args.ts`（放宽校验/类型）
- `packages/core/src/decorators/pipes.ts`（保持 unwrap 糖）
- `packages/core/src/multipart/pipes/file.pipe.ts`（新契约 + 写 args）
- `packages/core/src/multipart/decorators.ts`（如需要调整注册方式）
- `packages/core/src/validation/compiler.ts`（可能新建，default compiler）
- `packages/core/src/index.ts`（导出新类型/默认 compiler）

测试/示例/文档：
- `packages/core/tests/decorators.test.ts`
- `packages/core/tests/validation-integration.test.ts`
- `packages/core/tests/middleware-stacking.test.ts`
- `packages/core/tests/multipart-integration.test.ts`
- `packages/core/tests/route-metadata.test.ts`
- `example/backend/controllers/user.controller.ts`
- `example/backend/controllers/upload.controller.ts`
- `example/backend/pipes/parse-int.pipe.ts`
- `example/backend/pipes/validation.pipe.ts`
- `example/backend/app.module.ts`
- `README.md` / `README.zh.md`

---

## 七、验收标准

- [ ] `@Body()` / `@Body(Dto)`、`@Params()` / `@Params(Dto)`、`@Query()` / `@Query(Dto)` handler 收到 `(value, request, reply)`；DTO 走 `NestifyInstance.nestifyValidationCompiler`，默认用 `@nestify-js/validator` 的 `plainToInstance`。
- [ ] `@Args({ body: true, query: true, custom: extractor/Validator })` handler 收到 `(argsObj, request, reply)`。
- [ ] `@Args` / `@Body` / `@Params` / `@Query` 均通过 pipe 链执行，handler 不再有独立 resolveArgs 分支；`hasUpload`/`pipeArgs` 特判消失。
- [ ] `app.nestifyValidationCompiler` 可在 `nestify(Module, { nestifyValidationCompiler })` 或实例上配置；多实例互不影响。
- [ ] 所有 core 测试通过、示例可运行（必要时手工 `app.inject` 验证）、README 同步（含互斥说明）。
