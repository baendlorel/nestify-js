根据src下的代码，编写readme.md和readme.zh.md

1. 开头要说明这还不是正式发布的版本，api可能会变化
2. Injecorator 是inject和decorator的合并词
3. 开头要说明这个项目是因为nestjs用旧版装饰器写的，但我希望能有新版stage3的新版装饰器来写
4. 直接开始说明api用法，分类说明，比如httpmethod一类，路由注册、配置一类，provider、service、controller、module的注册一类；
5. 最后给出使用案例
6. 同时写一个中文版，并且在标题下方给出相互的链接

---

确实有需要完成的，分别是

1. cron
2. 文件上传
3. 常用认证

但我们一步一步来,首先，现在请你用nestjs的办法来实现cron

---

现在，我以devdependency的形式安装了`@fastify/multipart`插件，这是为了极简化考虑，不强迫开发者一定要用文件上传功能。你觉得这样合适吗？
如果合适，请你帮我以类似nestjs，但是使用stage3 js装饰器来写完文件上传的支持，此模块写在src/multipart文件夹下

---

multipart牵扯的文件较多，比较复杂。你编写一个multipart.test.ts在tests文件夹里，专门测试此事，能做到吗？尽量简单一点，只要两个用例，一个测试@File，一个测试@Files，我感觉这两个应该够了吧，你先行判断，如果觉得不够，请告诉我说明情况。如果够了，你就直接动手

---

我们已经很接近完成了。现在请你制作最后一个缺失特性：JWT认证。
nestjs里有类似于JWTGuard的守卫，你可以模仿之。请在src/auth下完成。类型写在src/types下
具体怎么做我也不太懂，仰仗你了

---

好了，最关键的一步到来了。你要在example文件夹下建立一个完整的服务器，拥有文件上传\jwt等等所有特性、功能。并且有一个简易的前端页面包含index.html main.js style.css。

1. main.js中要包装一个fetch方法，免得每次都写很长的请求
2. 测试上传的文件上传到example/files文件夹中，此文件夹将加入gitignore
3. 一定要包含src文件夹下代码的所有功能和特性，要全面展示
4. css样式要极简，主要为测试所有特性的链接或按钮的列表

---

我们重新定义一下各个装饰器的功能：
1、@Body Param Query 用于提取request里的对应字段
如果Body(某个ValidatorclassDto)，那么会触发校验和转换
校验和转换逻辑：由NestifyInstance上的
nestifyValidationCompiler的值决定（目前没有，你要加）
这个值默认可以接受我们自己的nestify-js/validator的类。

2、@Body Param Query 提取出对应字段后，
传入给Controller类的method的入参将会变成
body/param/query , request , reply  3个
也因此，这三个相互互斥，但不需要做额外代码来提醒
只需要在readme中说好就行

3、@Args({ [任意key]:Validator或true })
传入给Controller类的method的入参将会变成
{ [任意key]:对应值 } , request , reply  3个
如果任意key为body、param、query，则可以只写true即可，
这三个key是保留的，用于提取request里的对应字段；
如果是任意key，则Validator必须提供，用于校验和转换对应字段的值。
当然，Validator如果不规范，返回undefined是使用人的问题，无需专门写代码判定

4、@Args、@Body、@Param、@Query都以
Pipe的方式进行统一处理。
