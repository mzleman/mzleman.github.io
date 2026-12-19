---
title: Node.js Express 5
description: 用商品接口演示 Express 的基本路由、子路由、JSON 解析、404 和错误处理。
date: 2026-12-17
tags:
  - nodejs
  - express
draft: false
showTitle: false
---

## hello word

安装 `npm install express@5`，将下面的代码保存为 `app.mjs`，运行 `node app.mjs`。

```js
import express from 'express';

const app = express();
const products = [{ id: '1', name: '键盘' }];

app.use(express.json());

app.get('/product', (req, res) => {
  res.json(products);
});

app.get('/product/:id', (req, res, next) => {
  const product = products.find((item) => item.id === req.params.id);
  if (!product) return next();
  res.json(product);
});

const api = express.Router();

api.get('/', (req, res) => {
  res.send('Hello API');
});

app.use('/api', api);

// 404 中间件
app.use((req, res) => {
  res.status(404).json({ error: '未找到资源' });
});

// 错误处理中间件
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: '请求处理失败' });
});

app.listen(3000);
```

## 中间件

### 概念

按 Express 官方的定义，**中间件是一类函数，在请求与响应过程中可以访问请求对象 `req`、响应对象 `res` 和 `next` 函数**。中间件可以执行任意逻辑、修改请求或响应对象、结束响应，或调用 `next()` 把控制权交给下一个匹配的中间件。[Express 官方中间件指南](https://expressjs.com/en/guide/writing-middleware/)

上一节里，`express.json()` 返回的函数和 `app.get('/product', ...)` 里的回调都是**广义的中间件（middleware）**。开发时，我们通常按职责把前者叫作 middleware，把后者叫作 handler。

![广义中间件包括普通请求处理函数、错误处理函数和参数预处理函数。普通请求处理函数按职责又可分为狭义中间件和路由处理函数。](./assets/middleware.svg)

三种签名都有 `req, res, next`。错误处理中间件在这三个参数**之前**接收错误 `err`，参数预处理中间件在它们**之后**接收参数值 `value` 和参数名 `name`。

Express 5 不会把中间件的普通返回值传给下一个函数。即使 `async` 函数成功返回，请求也不会自动继续。要继续正常处理请求，需要调用 `next()`。如果返回的 Promise 被拒绝，Express 5 会把错误交给错误处理流程。

下面三个 TypeScript 定义共用从 `express` 导入的 `Request`、`Response` 和 `NextFunction`。为方便对照，省略了请求和响应的泛型参数。[Express 5 核心类型定义](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/types/express-serve-static-core/index.d.ts)

### RequestHandler

```ts
interface RequestHandler {
  (req: Request, res: Response, next: NextFunction): unknown;
}
```

普通请求处理函数（`RequestHandler`）有两种常见分工。

- **狭义中间件（middleware）** 处理多个接口共用的逻辑。例如 `express.json()` 解析 JSON 请求体，把结果放到 `req.body`，然后调用 `next()` 继续处理请求。
- **路由处理函数（route handler）** 负责具体接口的业务。例如 `GET /product/:id` 根据 `req.params.id` 查找商品，找到后用 `res.json(product)` 返回结果。

这两种函数都可以发送响应，也都可以调用 `next()`。例如鉴权中间件可以直接返回 `401`，商品详情 handler 找不到商品时也可以调用 `next()`，交给后面的 404 中间件。

### ErrorRequestHandler

```ts
type ErrorRequestHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction,
) => unknown;
```

**错误处理中间件（error handler）** 的签名是 `(err, req, res, next)`，四个形参都要保留。对照上一节的两个例子，就能看出 `next()` 和 `next(err)` 的区别。

- 请求 `GET /product/99` 时，商品不存在，handler 调用 `next()`，最后由普通的 404 中间件响应。
- 请求头为 `Content-Type: application/json` 且请求体是无效 JSON 时，`express.json()` 调用 `next(err)`。Express 跳过普通路由和 404 中间件，由错误处理中间件返回 `400`。

返回 404 状态码本身不会触发错误处理。[Express 中间件指南](https://expressjs.com/en/guide/using-middleware/) · [404 处理说明](https://expressjs.com/en/starter/faq/#how-do-i-handle-404-responses)

### RequestParamHandler

```ts
type RequestParamHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
  value: any,
  name: string,
) => any;
```

**参数预处理中间件（param handler）** 在路由匹配后、路由处理函数执行前处理指定的路径参数。例如，可以用 `router.param('productId', validateId)` 统一校验商品 ID。

如果多个接口都需要根据 `productId` 查询商品，可以把查询提取到参数回调里。以第一节的商品详情路由为例，改写后由参数回调查找商品，路由处理函数直接读取结果。

```js
app.param('productId', (req, res, next, value) => {
  const product = products.find((item) => item.id === value);
  if (!product) return res.sendStatus(404);

  res.locals.product = product;
  next();
});

app.get('/product/:productId', (req, res) => {
  res.json(res.locals.product);
});
```

这里用 `res.locals.product` 传递数据，用 `next()` 传递控制权。只写 `return product` 会让请求一直等待。

### 默认 404 中间件

顶层 Router 遍历完所有匹配的中间件和路由后，如果没有待处理的错误，响应头也还没发出，Express 就会返回 **404 Not Found**。没有路由匹配，或者匹配到的处理函数都调用了 `next()`，都可能走到这里。

例如，去掉第一节自定义的 404 中间件后，请求 `GET /product/99?debug=1` 仍然会匹配商品详情路由。找不到商品时，handler 调用 `next()`，最终收到一个 HTML 页面，正文显示 `Cannot GET /product/99`。这里使用原始请求路径，省略查询字符串。

默认 404 走的是正常调度流程，会跳过四个形参的错误处理中间件。如果某个中间件既不响应也不调用 `next()`，调度会停在原处，客户端也就等不到默认 404。[Express 的 404 处理说明](https://expressjs.com/en/starter/faq/#how-do-i-handle-404-responses)

## 注册中间件

`app` 和 `router` 都提供下面四组 API。前三组按路径或 HTTP 方法注册处理函数，`param()` 按路由参数名注册预处理函数。

| 应用 | 路由器 | 适用场景 |
| --- | --- | --- |
| `app.use()` | `router.use()` | 为一组路径挂载通用中间件或子路由 |
| `app.METHOD()`、`app.all()` | `router.METHOD()`、`router.all()` | 为指定路径的某个或所有 HTTP 方法注册处理函数 |
| `app.route()` | `router.route()` | 在同一个 Route 上按方法组织处理函数 |
| `app.param()` | `router.param()` | 在进入路由处理函数前预处理命名参数 |

下面用 `target` 代表 `app` 或 `router`，`mw` 代表中间件函数。各行调用签名分别展示一种写法。

### use()

```js
target.use(mw1, mw2, mw3);
target.use(path, mw1, mw2, mw3);
target.use([path1, path2], mw1, mw2);
```

省略路径时默认为 `/`，匹配当前应用或路由器内的所有请求。指定路径时按路径前缀匹配，传入数组时匹配其中任意一个即可。`use()` 不限制 HTTP 方法。

```js
app.use(express.json());
app.use(['/product', '/order'], auth, logger);
app.use('/api', api);
```

这里 `/product` 和 `/product/1` 都能匹配 `/product`，而 `/products` 不能。子路由 `api` 也可以像普通中间件一样传给 `use()`。

### METHOD() 和 all()

`METHOD` 代表小写的 HTTP 方法名，例如 `get`、`post`、`put`、`delete`。`all()` 匹配所有 HTTP 方法。两者都需要指定路由路径。

```js
target.get(path, ...mwList);
target.get(pathList, ...mwList);
target.all(path, ...mwList);
target.all(pathList, ...mwList);
```

`pathList` 是路径数组，匹配其中任意一条即可。和 `use()` 的前缀匹配不同，`get('/product', ...)` 不会匹配 `GET /product/1`。

`mwList` 中可以混用函数和任意层级嵌套的函数数组。Express 在注册时按从左到右的顺序展开数组。下面三种写法等价。

```js
app.get('/product', auth, validate, listProducts);
app.get('/product', [auth, validate], listProducts);
app.get('/product', [auth, [[validate], listProducts]]);
```

路径数组和中间件数组也可以同时使用。第一个数组表示匹配哪个路径，后面的数组表示依次执行哪些函数。

```js
router.get(['/product', '/products'], [auth, [validate]], listProducts);
```

`use()`、`all()` 和下面 Route 对象上的方法也支持这种嵌套写法。[Router 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js) · [Route 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/route.js)

### route()

`app.route(path)` 和 `router.route(path)` 返回一个 Route 对象。路径只传一次，再调用这个对象的 `all()`、`get()`、`post()` 等方法注册中间件。

```js
target.route('/product')
  .all(auth)
  .get(listProducts)
  .post(validate, createProduct);
```

假设 `auth` 和 `validate` 都调用了 `next()`，那么两种请求在这个 Route 内的执行顺序如下。

- `GET /product` → `auth` → `listProducts`
- `POST /product` → `auth` → `validate` → `createProduct`

### param()

`param()` 的第一个参数是**路由参数名**。例如路径 `/product/:id` 对应的参数名是 `'id'`，省略冒号。

```js
app.param(name, callback);
app.param([name1, name2], callback);
router.param(name, callback);
```

**`app.param()` 接受单个字符串或字符串数组，`router.param()` 只接受单个字符串。** `app.param()` 收到数组后会遍历每个名字，分别注册同一个回调。[Express 应用源码](https://github.com/expressjs/express/blob/v5.1.0/lib/application.js#L304-L316) · [Router 参数检查](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L110-L117)

```js
app.param(['productId', 'orderId'], validateId);

// 等价于
app.param('productId', validateId);
app.param('orderId', validateId);
```

在 `router` 上需要分别注册。回调的第四个参数是匹配到的值，第五个参数是参数名。

```js
function validateId(req, res, next, value, name) {
  if (!/^\d+$/.test(value)) {
    return res.status(400).json({ error: `${name} 必须是数字` });
  }
  next();
}

router.param('productId', validateId);
router.param('orderId', validateId);
router.get('/product/:productId', getProduct);
router.get('/order/:orderId', getOrder);
```

请求 `GET /product/42` 时，路由匹配成功后先执行 `validateId`，此时 `value` 是 `'42'`，`name` 是 `'productId'`。校验通过并调用 `next()` 后，才会执行 `getProduct`。参数回调只在注册它的路由器内生效，子路由器不会继承父级的参数回调。[Express Application API](https://expressjs.com/en/5x/api/application/#app.param) · [Express Router API](https://expressjs.com/en/5x/api/router/#router.param)

**为什么 `validateId` 声明了五个形参，也不会被当作 error handler？**

Router 处理错误时，只有 `Layer.handleError()` 会按 `fn.length === 4` 筛选错误处理函数。这里要求恰好为 4，五个普通形参的函数不符合条件。[Layer 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js#L100-L115)

即使省略 `name`，让 `validateId.length` 变成 4，它依然是参数预处理函数。`param()` 把回调按参数名单独保存，`processParams()` 取出回调后直接传入五个实参，调用前不会检查 `fn.length`。[processParams 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L579-L630)

```js
fn(req, res, paramCallback, paramVal, key);
```

这里的 `paramCallback` 就是 `validateId` 收到的 `next`。即使只声明四个形参，第一个参数仍是 `req`，第四个仍是参数值 `'42'`。调用 `next(err)` 可以把错误传给后续的错误处理中间件。

## 中间件的调度机制

### 调度中的核心对象

#### Application

`express()` 返回的 `app` 是一个可调用的函数对象。启动服务后，Node.js 收到 HTTP 请求就会调用 `app(req, res)`，应用入口再把请求交给 `app.handle()`。

`app.handle()` 设置 `req` 和 `res` 的原型、初始化 `res.locals`，然后调用 `app.router.handle(req, res, done)`。顶层应用没有收到外部回调时，会用 `finalhandler` 创建 `done`，处理最后仍未响应的请求或未处理的错误。[应用入口](https://github.com/expressjs/express/blob/v5.1.0/lib/express.js#L36) · [app.handle 源码](https://github.com/expressjs/express/blob/v5.1.0/lib/application.js#L143-L167)

应用把路由注册和调度交给按需创建的默认 Router。默认 Router 把外层 Layer 保存在 `app.router.stack` 中。

#### Router

默认 Router 和 `express.Router()` 创建的子 Router 都有自己的 `stack` 数组。`router.handle()` 按注册顺序遍历其中的 Layer，匹配请求路径。遇到路由入口时，还会检查对应的 Route 是否支持当前 HTTP 方法。[Router.handle 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L148-L289)

Router 本身也可以像中间件一样调用。源码中的入口函数只有一行调度逻辑。

```js
function router(req, res, next) {
  router.handle(req, res, next);
}
```

每次进入 `router.handle()`，都会创建一个新的 `idx` 和 `next` 闭包。挂载子 Router 时，父 Router 用自己的 `idx` 记住挂载点之后的位置，子 Router 从自己的 `stack[0]` 开始查找。[Router 调度源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L148-L205)

#### Route

每个 Route 都有自己的 `route.stack`。`app.get('/product', handler1, handler2)` 可以拆成两步理解。

```js
const route = app.route('/product');
route.get(handler1, handler2);
```

第一步创建 Route，并向 `app.router.stack` 添加一个入口 Layer。第二步向 `route.stack` 添加两个 Layer，它们的 `method` 都是 `'get'`。如果再调用一次 `app.get()`，即使路径相同，也会创建新的 Route 和入口 Layer。[Router.route 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L405-L430) · [Route 注册方法](https://github.com/pillarjs/router/blob/v2.2.0/lib/route.js#L207-L232)

Route 的调度方法叫 `dispatch()`。入口 Layer 的 `handle` 是一个包装函数，它通过闭包引用的 `route` 和 `layer.route` 指向同一个对象。

```js
function handle(req, res, next) {
  route.dispatch(req, res, next);
}
```

进入 `route.dispatch()` 时，Router 已经匹配好路径。Route 只需按 HTTP 方法筛选内部的 Layer。这个例子中先执行 `handler1`，它调用 `next()` 后才会执行 `handler2`。[Route.dispatch 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/route.js#L94-L156)

#### Layer

Layer 是 `router.stack` 和 `route.stack` 中的每一项。它把一个函数和匹配、调用这个函数所需的信息放在一起。

| 字段或方法 | 作用 |
| --- | --- |
| `layer.handle` | 保存要调用的函数，例如 `api`、路由入口包装函数、`handler1` 或 `handler2` |
| `layer.route` | Router 中的路由入口用它指向 Route 实例，`use()` 创建的 Layer 上该值为 `undefined` |
| `layer.method` | Route 内部用它限定 HTTP 方法，`all()` 注册的处理函数不限定方法 |
| `layer.match(path)` | 匹配路径，成功时把匹配结果写入 `layer.path` 和 `layer.params` |
| `layer.handleRequest()` | 正常流程中调用普通处理函数，跳过 `handle.length > 3` 的函数 |
| `layer.handleError()` | 错误流程中调用 `handle.length === 4` 的函数，否则继续传递错误 |

读源码时，注意区分三处同名的 `handle`。`app.handle()` 准备应用环境，`router.handle()` 遍历 Router 的栈，`layer.handle` 保存当前要调用的函数。要从 Layer 找到下一层栈，挂载子 Router 时看 `layer.handle.stack`，进入 Route 时看 `layer.route.stack`。[Layer 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js)

### 中间件注册后的数据结构

每个例子都从一个新的 Express 5.1.0 应用开始，使用 router 2.2.0。图中展示的是**注册完成、尚未收到请求**时的对象结构。

每个 Router 的紫色区域是 `router.params`，按参数名保存预处理函数。下方的 `router.stack` 按注册顺序保存 Layer。Layer 右上角标注的是注册路径，`layer.path` 和 `layer.params` 则在请求匹配成功后才记录实际匹配的路径和参数值。[Layer 的初始化与匹配](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js)

#### app.use(path, handler)

```js
const app = express();
app.use('/product', handler);
```

这里的 `handler` 是普通中间件。

![app.router.stack 包含一个 Layer，handle 直接指向 handler，route 为 undefined。](./assets/stack-use.svg)

`app.use()` 把 `handler` 包装成一个 Layer，放到默认 Router 的 `app.router.stack[0]`。这个 Layer 的 `handle` 直接指向 `handler`，`route` 为 `undefined`。请求路径匹配 `/product` 前缀时，Router 就能通过这个 Layer 调用 `handler`。[Router.use 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L360-L387)

#### app.get(path, handler1, handler2)

```js
const app = express();
app.get('/product', handler1, handler2);
```

![app.router.stack 有一个路由入口。对应的 route.stack 有两个 GET Layer，分别保存 handler1 和 handler2。](./assets/stack-get.svg)

一次 `app.get()` 创建 **1 个入口 Layer 和 2 个处理函数 Layer**，分布在两个数组里。

- `app.router.stack[0]` 负责匹配路径。它的 `route` 指向新建的 Route，`handle` 是调用 `route.dispatch()` 的包装函数。
- `route.stack[0]` 和 `route.stack[1]` 分别保存 `handler1` 和 `handler2`，两个 Layer 的 `method` 都是 `'get'`。

请求 `GET /product` 时，`handler1` 调用 `next()`，Route 就会继续执行 `handler2`。

#### app.route(path).get(handler1).post(handler)

```js
const app = express();
app.route('/product').get(handler1).post(handler);
```

![app.router.stack 有一个路由入口。共享的 route.stack 中第一个 Layer 处理 GET，第二个处理 POST。](./assets/stack-route.svg)

`app.route('/product')` 创建一个入口 Layer 并返回 Route 对象。链式调用的 `get()` 和 `post()` 都向这个 Route 的 `stack` 添加 Layer。

这次两个 Layer 的 `method` 不同。请求 `GET /product` 时只执行 `handler1`。即使它调用 `next()`，Route 也会跳过只处理 POST 的 `handler`，把控制权交还给默认 Router。

如果把同一路径的两个方法分开注册，**`app.router.stack` 就有 2 个入口 Layer**，每个入口各自指向一个只含 1 个 Layer 的 Route。

```js
const app = express();
app.get('/product', handler1);
app.post('/product', handler);
```

#### app.use(path, router)

```js
const app = express();
const router = express.Router();

router.get('/product', handler);
app.use('/api', router);
```

![父应用的挂载 Layer 直接保存子 Router。router.stack 中的入口指向 Route，route.stack 中的 GET Layer 保存 handler。](./assets/stack-router.svg)

挂载子 Router 时，父应用只新增 **1 个 Layer**。它的 `route` 为 `undefined`，`handle` 直接指向 `router` 函数对象。因此，`app.router.stack[0].handle.stack` 和 `router.stack` 是同一个数组。

请求 `GET /api/product` 时，父 Router 匹配并暂时移除 `/api` 前缀，然后调用 `router(req, res, next)`。子 Router 用 `/product` 匹配路由，进入 `route.dispatch()` 执行 `handler`。如果 `handler` 调用 `next()`，示例中的 Route 和子 Router 会依次耗尽，父 Router 恢复路径，从挂载点的下一个 Layer 继续查找。[Router 入口](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L50-L72) · [挂载路径处理](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L180-L205)

#### app.use(path, subApp)

```js
const app = express();
const subApp = express();

subApp.get('/product', handler);
app.use('/api', subApp);
```

![父应用的挂载 Layer 保存 mounted_app 包装函数。它调用 subApp.handle，再由 subApp.router 调度商品路由。](./assets/stack-sub-app.svg)

父应用同样只新增 **1 个 Layer**。这次 `layer.handle` 保存的是包装函数 `mounted_app`。它通过闭包引用 `subApp`，所以要查看子应用的路由栈，需访问 `subApp.router.stack`。

包装函数负责在父子应用之间切换请求环境。下面保留了源码中的调用顺序，把子应用变量名写成了 `subApp`。

```js
function mounted_app(req, res, next) {
  const parent = req.app;

  subApp.handle(req, res, (err) => {
    Object.setPrototypeOf(req, parent.request);
    Object.setPrototypeOf(res, parent.response);
    next(err);
  });
}
```

同样请求 `GET /api/product`，上一个例子中 `handler` 读到的 `req.app` 是父应用。这里 `subApp.handle()` 会先切换 `req` 和 `res` 的原型，再启动子应用的默认 Router，所以 `handler` 读到的是 `subApp`。当子应用通过回调交还控制权时，`mounted_app` 先恢复父应用的原型，再调用父 Router 的 `next(err)`。[应用入口与挂载源码](https://github.com/expressjs/express/blob/v5.1.0/lib/application.js#L143-L227)

#### app.use(errorHandler)

```js
const app = express();

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  res.status(500).json({ error: '服务器内部错误' });
}

app.use(errorHandler);
```

![app.router.stack 中的淡红色 Layer 挂载在根路径，handle 指向 errorHandler。](./assets/stack-error.svg)

省略挂载路径时默认使用 `/`。和第一个例子一样，`app.use()` 把函数直接存到 `layer.handle`，`layer.route` 为 `undefined`。普通中间件和错误处理中间件共用 `app.router.stack`。

图中用淡红色标出错误处理 Layer。Express 在调用时检查 `layer.handle.length`。

- **正常流程**中，`layer.handleRequest()` 发现函数有 4 个形参，调用 `next()` 跳过它。
- **错误流程**中，如果前面的中间件调用了 `next(err)`，`layer.handleError()` 确认形参数量恰好为 4，执行 `errorHandler(err, req, res, next)`。

示例只展示错误处理中间件本身的注册结构。要让它接住业务路由传出的错误，需要把 `app.use(errorHandler)` 写在这些路由之后。[Layer 调度源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js#L100-L158)

#### app.param(name, handler)

先注册商品详情路由，再按 `id → version → id` 的顺序注册三个参数回调。请求 `GET /api/v1/product/42` 时，最先执行的却是第二个注册的 `validateVersion`。

```js
const app = express();
const products = [{ id: '42', title: '键盘' }];

app.route('/api/:version/product/:id').get(getProduct);
app.param('id', validateId);
app.param('version', validateVersion);
app.param('id', loadProduct);

function validateId(req, res, next, value) {
  console.log('validateId');
  if (!/^\d+$/.test(value)) return res.sendStatus(400);
  next();
}

function validateVersion(req, res, next, value) {
  console.log('validateVersion');
  if (!['v1', 'v2'].includes(value)) return res.sendStatus(404);
  next();
}

function loadProduct(req, res, next, value) {
  console.log('loadProduct');
  const product = products.find((item) => item.id === value);
  if (!product) return res.sendStatus(404);
  res.locals.product = product;
  next();
}

function getProduct(req, res) {
  console.log('getProduct');
  res.json(res.locals.product);
}
```

![Router 按参数名分别保存 id 和 version 的回调。请求 GET /api/v1/product/42 时依次执行 validateVersion、validateId、loadProduct 和 getProduct。](./assets/stack-param.svg)

**注册时，Router 按参数名保存回调。** 第一次和第三次注册的函数依次进入 `app.router.params.id`，第二次注册的函数进入 `app.router.params.version`。`app.router.stack` 和 `route.stack` 仍然各有一个 Layer。[参数回调的注册源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L110-L125)

**请求时，不同参数按它们在路径中出现的顺序处理，同一参数的回调按注册顺序执行。** 匹配成功后，入口 Layer 的 `keys` 为 `['version', 'id']`。`processParams()` 先处理 `version` 的值 `'v1'`，再处理 `id` 的值 `'42'`。所有参数回调都调用 `next()` 后，Router 才通过入口 Layer 调用 `route.dispatch()`，执行最早注册的 `getProduct`。[Router 调度源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L273-L288) · [processParams 源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L550-L630)

请求 `GET /api/v1/product/42` 时，控制台依次输出以下内容。

```text
validateVersion
validateId
loadProduct
getProduct
```

如果请求 `GET /api/v3/product/abc`，版本和商品 ID 都无效。由于先校验版本，`validateVersion` 直接返回 `404`，连最先注册的 `validateId` 都不会执行。

### 通过 next 调度

每次进入 `router.handle()` 或 `route.dispatch()`，都会创建一个下标 `idx` 和一个 `next` 闭包。当前栈里的处理函数共用这个 `next`。调度器在调用处理函数之前就已经执行了 `stack[idx++]`，所以再次调用 `next()` 时，会从下一个位置开始查找。

进入子栈时，上层把自己的 `next` 作为回调传给下层。子栈耗尽时，`done(err)` 把控制权交还上层，上层从刚才的入口之后继续。[Router 调度源码](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L148-L229) · [Route 调度源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/route.js#L94-L156)

#### 四种 next 调用

| 调用 | 语义 |
| --- | --- |
| `next()` | 从当前栈的下一个位置继续正常调度，跳过错误处理函数。在错误处理中间件里调用它，也会恢复正常调度。 |
| `next("route")` | 跳过当前 Route 剩余的处理函数，回到所属 Router 继续匹配。后面注册的同路径、同方法的 Route 仍有机会执行。 |
| `next("router")` | 退出当前 Router。若在 Route 内调用，会连同当前 Route 一起退出。父 Router 从挂载点之后继续正常调度。 |
| `next(err)` | 在当前栈中向后查找匹配的错误处理函数，栈耗尽后向上层传递错误。只要错误仍在传播，就会跳过后续的 Route、子 Router 和子应用入口。 |

**直接调用 `next(value)` 时，Express 先识别两个特殊字符串，再按值的真假决定是否传递错误。**

- 传入任意假值（falsy）都和 `next()` 一样继续正常调度，包括 `undefined`、`null`、`false`、`0`、`-0`、`0n`、`NaN` 和 `""`。
- `"route"` 和 `"router"` 是两个区分大小写的控制值。直接在 `use()` 注册的中间件里调用 `next("route")` 时，没有正在执行的 Route 可跳过，效果与 `next()` 相同。
- 其余真值（truthy）都会进入错误流程，包括 `true`、`1`、`"Route"` 和普通对象。`next(new Error("route"))` 传入的是一个错误对象，也会进入错误流程。

#### 用一个例子说明

同一个 `/user/:userId` 接口挂在两个版本下。v1 用独立的 Route 处理 GET 和 PATCH，v2 把 GET、POST 和错误处理函数放在一个 Route 里，又单独注册了一条 GET 路由。

```js
const app = express();
const router1 = express.Router();
const router2 = express.Router();

app.use(mw1);
app.use(mw2);
app.use('/api', mw3);

router1.param('userId', paramHandler1);
router1.get('/user/:userId', handler1, handler2);
router1.patch('/user/:userId', handler3, handler4, errorHandler1);
router1.use(errorHandler2);

const route = router2.route('/user/:userId')
  .get(handler5)
  .post(handler6)
  .all(errorHandler3);
router2.get('/user/:userId', handler7, errorHandler4);

app.use('/api/v1', router1);
app.use('/api/v2', router2);

app.use(customFallback);
app.use(errorHandler5);
```

图中按注册顺序列出 3 个 Router 和 4 个 Route 的栈，共 22 个 Layer。紫色区域保存参数回调，淡红色 Layer 保存错误处理函数。沿实线向右进入子栈，沿虚线向左返回上层。点击图片可以放大。

![app.router.stack 有 7 个 Layer。下标 3 挂载 router1，包含 GET、PATCH 两个 Route 和 errorHandler2。下标 4 挂载 router2，包含共享的 GET 和 POST Route 以及另一条 GET Route。顶层栈耗尽后由 finalhandler 处理默认 404 或未处理的错误。](./assets/next-dispatch.svg)

图中的 `appNext`、`v1Next` 和 `v2Next` 分别表示默认 Router、`router1` 和 `router2` 在本次请求中创建的 `next` 闭包。

用 `GET /api/v2/user/42` 走一遍。假设 `mw1`、`mw2`、`mw3` 都调用 `next()`，请求会从 `app.router.stack[4]` 进入 `router2`，再从 `router2.stack[0]` 进入第一个 Route。接下来，`handler5` 的选择决定了谁会执行。

| `handler5` 的操作 | 接下来执行的函数 | 查找过程 |
| --- | --- | --- |
| `next()` | `handler7` | 跳过 POST 的 `handler6` 和错误处理函数 `errorHandler3`，返回 `router2`，进入第二个 GET Route |
| `next("route")` | `handler7` | 直接结束当前 Route，返回 `router2`，从 `stack[1]` 继续 |
| `next("router")` | `customFallback` | 退出 `router2`，跳过第二个 GET Route，回到 `app.router.stack[5]` |
| `next(err)` | `errorHandler3` | 跳过 POST 的 `handler6`，命中当前 Route 内通过 `.all()` 注册的四形参函数 |

如果 `errorHandler3` 继续调用 `next(err)`，`router2` 会跳过整个第二条 GET 路由，里面的 `errorHandler4` 也就没有机会执行。错误回到默认 Router 后，会跳过 `customFallback`，进入 `errorHandler5`。[Router 对待处理错误的判断](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L225-L247)

同样请求 `GET /api/v2/user/42`，如果 `mw3` 就调用了 `next(err)`，即使路径匹配 `/api/v2`，也会跳过 `router2`，直接执行 `errorHandler5`。子 Router 的入口函数只有三个形参，`layer.handleError()` 会调用 `next(err)` 继续向后查找。只有已经进入 `router2`，其中的错误处理函数才有机会接到错误。[Router 入口](https://github.com/pillarjs/router/blob/v2.2.0/index.js#L56-L58) · [Layer.handleError 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js#L100-L106)

再看 `PATCH /api/v1/user/42`。路由匹配后先执行 `paramHandler1`。假设它调用 `next()`，随后 `handler3` 调用 `next(err)`，各级错误处理函数都继续传递错误，就能走完从 Route 到应用的错误处理路径。

```text
mw1 → mw2 → mw3 → paramHandler1 → handler3
    → errorHandler1 → errorHandler2 → errorHandler5 → finalhandler(err)
```

**默认 404 和默认错误响应由同一个 `finalhandler` 回调处理。** 顶层 `app.handle()` 创建这个回调并传给默认 Router。假设此时响应头尚未发送，默认 Router 耗尽后有两种结果。

- `customFallback` 调用 `next()`，正常流程跳过 `errorHandler5`，最终调用 `done()`，返回默认 404。
- `errorHandler5` 调用 `next(err)`，最终调用 `done(err)`，优先采用错误上的有效状态码，其次采用响应已有的 4xx 或 5xx 状态码，否则返回 500。

如果 `customFallback` 或 `errorHandler5` 已经发送响应并停止调用 `next`，调度就停在那里。[Application.handle 源码](https://github.com/expressjs/express/blob/v5.1.0/lib/application.js#L143-L167) · [finalhandler 源码](https://github.com/pillarjs/finalhandler/blob/v2.1.0/index.js#L66-L129)

## 错误处理

### 错误传递

上一节的 `handler3` 主动调用了 `next(err)`。如果它直接抛出一个 `Error`，或者返回一个以该错误为拒绝原因的 Promise，**Express 5 会在调用 handler 的外层替它调用 `next(err)`**。在这个 PATCH 请求中，接到错误的仍然是当前 Route 里的 `errorHandler1`。

普通 handler 由 `Layer.prototype.handleRequest()` 调用。下面摘出 router 2.2.0 的核心代码，省略了对非原生 Promise 的弃用提示。[Layer.handleRequest 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js#L135-L159)

```js
Layer.prototype.handleRequest = function handleRequest(req, res, next) {
  const fn = this.handle;

  if (fn.length > 3) return next();

  try {
    const ret = fn(req, res, next);

    if (isPromise(ret)) {
      ret.then(null, function (error) {
        next(error || new Error('Rejected promise'));
      });
    }
  } catch (err) {
    next(err);
  }
};
```

这里的 `next` 就是当前调度器传给 Layer 的闭包。对 `handler3` 来说，它来自 `route.dispatch()`，所以无论错误从哪条路径传入，都会从当前 Route 的下一个 Layer 继续查找。

- **同步抛出异常**。普通函数执行 `throw err` 时，`fn(req, res, next)` 的调用立即中断，外层 `catch` 捕获异常并调用 `next(err)`。
- **返回的 Promise 被拒绝**。调用 `fn` 已经拿到了返回值 `ret`。Layer 通过 `ret.then(null, onRejected)` 注册拒绝回调，在 Promise 被拒绝时调用 `next(error)`。如果拒绝原因是假值，例如 `Promise.reject()`，Layer 会补一个 `Error('Rejected promise')`，确保进入错误流程。

这也解释了 `throw undefined` 和 `Promise.reject()` 的区别。普通函数同步抛出 `undefined` 时，`catch` 会原样调用 `next(undefined)`，继续正常调度。只有 Promise 的拒绝回调会为假值补上错误对象。

下面三种 `handler3` 写法可以分别代入上一节的例子。第一种走 `catch`，后两种走 Promise 的拒绝回调。

```js
// 普通函数同步抛出异常
function handler3(req, res) {
  throw new Error('更新用户失败');
}
```

```js
// 普通函数返回被拒绝的 Promise
function handler3(req, res) {
  return Promise.reject(new Error('更新用户失败'));
}
```

```js
// async 函数中的 throw 会让它返回的 Promise 被拒绝
async function handler3(req, res) {
  throw new Error('更新用户失败');
}
```

`async` 函数里的 `await` 如果遇到未在函数内捕获的拒绝，也会让外层 Promise 被拒绝。反过来，`then` 的第一个参数是 `null`，所以 Promise 成功兑现时，Express 不会自动调用 `next()`。

**Layer 只能观察到当前调用抛出的异常和返回的 Promise。** 如果 handler 启动了异步任务，却既没有 `return` 也没有 `await` 它的 Promise，Layer 就无法为它注册拒绝回调。对于 `setTimeout` 等稍后执行的回调，需要在回调里捕获异常并调用 `next(err)`。[Express 错误处理指南](https://expressjs.com/en/guide/error-handling/)

错误处理中间件本身也可能失败。`Layer.prototype.handleError()` 用同样的方式包住 `fn(error, req, res, next)`。如果 `errorHandler1` 抛出新错误或返回被拒绝的 Promise，Layer 会把新错误传给 `next`，由后面的 `errorHandler2` 接收。[Layer.handleError 源码](https://github.com/pillarjs/router/blob/v2.2.0/lib/layer.js#L100-L124)

### Error-first callback 中的错误处理

以读取商品列表为例，`fs.readFile()` 把读取错误放在回调的第一个参数 `err` 里。**`err` 为空只说明文件读取成功，接下来解析 JSON 仍然可能抛出异常。**

```js
import { readFile } from 'node:fs';

app.get('/products', (req, res, next) => {
  readFile('./products.json', 'utf8', (err, data) => {
    if (err) return next(err);

    try {
      const products = JSON.parse(data);
      res.json(products);
    } catch (error) {
      next(error);
    }
  });
});
```

- **读取失败**时，例如文件不存在，`return next(err)` 把错误交给 Express，并立即退出回调，避免继续解析 `data`。
- **读取成功**时，如果文件内容不是合法的 JSON，`JSON.parse(data)` 会同步抛出 `SyntaxError`。这时路由 handler 早已返回，Layer 调用它时的 `try...catch` 已经结束。因此要在回调内部用 `try...catch` 包住可能抛错的代码，再调用 `next(error)`。

**如果同一个 API 提供 Promise 版本，优先配合 `async/await` 使用。** 上面的路由可以改写成下面这样。

```js
import { readFile } from 'node:fs/promises';

app.get('/products', async (req, res) => {
  const data = await readFile('./products.json', 'utf8');
  const products = JSON.parse(data);
  res.json(products);
});
```

读取失败时，`await` 会抛出读取错误。解析失败时，`JSON.parse()` 会抛出语法错误。两种错误都会让 **路由 handler 返回的 Promise** 被拒绝，Express 5 会自动调用 `next(error)`。如果只给第一种写法里的 `readFile` 回调加上 `async`，Express 仍然拿不到那个回调返回的 Promise。[Express 错误处理指南](https://expressjs.com/en/guide/error-handling/) · [Node.js 文件系统 API](https://nodejs.org/api/fs.html)

### 默认 Error Handler

如果错误一直传到顶层 Router 的末尾，Express 就会执行默认错误处理。它和默认 404 共用 `app.handle()` 创建的 `finalhandler` 回调。正常结束时调用 `done()`，带着未处理的错误结束时调用 `done(err)`。这也解释了为什么在 `app.router.stack` 里找不到这两个默认处理逻辑对应的 Layer。[Application.handle 源码](https://github.com/expressjs/express/blob/v5.1.0/lib/application.js#L143-L167)

响应头尚未发出时，默认 Error Handler 按以下规则生成响应。

- **状态码**依次检查 `err.status`、`err.statusCode` 和 `res.statusCode`，采用第一个有效的 4xx 或 5xx 状态码。都不符合时返回 `500`。
- **响应头**在采用错误对象提供的状态码时，Express 也会应用 `err.headers` 里的响应头。
- **响应体**默认是 HTML。开发环境下通常包含 `err.stack`。生产环境（`NODE_ENV=production`）下只显示状态码对应的标准消息，例如 `Internal Server Error`。

例如，`next(new Error('数据库连接失败'))` 在未设置错误状态码时会返回 `500`。开发环境下，客户端能看到错误消息和调用栈。生产环境下，客户端看到的是 `Internal Server Error`，服务端仍会记录错误。

如果响应头已经发出，默认 Error Handler 会关闭连接。[Express 默认错误处理指南](https://expressjs.com/en/guide/error-handling/#the-default-error-handler) · [finalhandler 源码](https://github.com/pillarjs/finalhandler/blob/v2.1.0/index.js#L66-L129)

### 自定义 Error Handler

自定义 Error Handler 是应用注册的四形参中间件 `(err, req, res, next)`。有些只记录日志，再调用 `next(err)` 继续传递错误。有些负责结束响应，例如把业务错误转换成统一的 JSON 响应。

**凡是负责发送错误响应的 Error Handler，都应先检查 `res.headersSent`。如果响应头已经发出，就立即 `return next(err)`，让错误继续传到默认 Error Handler。**

```js
app.use(function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  res.status(500).json({ error: '服务器内部错误' });
});
```

`res.headersSent` 为 `true` 时，状态码和响应头已经发出，响应体可能还在传输。假设下载接口已经发出 `200 OK` 和第一段文件内容，随后读取文件失败。此时客户端已经收到了 `200`，再调用 `res.status(500).json(...)` 也无法改写它。尝试重新设置响应头还可能抛出 `ERR_HTTP_HEADERS_SENT`。直接把错误文本追加到响应体里，则会把它混入文件内容。[Node.js 的 response.headersSent](https://nodejs.org/api/http.html#responseheaderssent)

`return next(err)` 在这里做了两件事。

- `next(err)` 把原始错误交给下一个匹配的错误处理中间件。如果后面还有负责发送响应的 Error Handler，它也要做同样的检查。错误最终传到 `finalhandler` 时，它会关闭连接，让客户端能识别出传输中断。
- `return` 结束当前函数，防止它在 `next(err)` 返回后继续执行下面的 `res.status(500).json(...)`。如果只写 `return`，错误就会停在当前函数，未完成的响应可能一直挂起。

### 客户端提前断开连接

假设 Express 已经收完请求体，正在等上游服务返回结果，这时客户端关闭了连接。**要取消本次请求的异步任务，优先用 `req.signal`。要判断响应有没有写完，监听 `res` 的 `'close'` 事件并检查 `res.writableFinished`。**

`req.signal` 来自 Node.js 的 `http.IncomingMessage`，能否使用取决于 Node.js 版本。Node.js 24.16.0 和 26.1.0 分别在各自版本线引入了它。从 24.20.0 和 26.7.0 起，正常完成的消息不会再触发取消。需要兼容缺少这个属性的版本，或避开早期版本的行为差异时，可以自己监听 `res`。[Node.js 24 的 message.signal](https://nodejs.org/docs/latest-v24.x/api/http.html#messagesignal) · [Node.js 26 的 message.signal](https://nodejs.org/docs/latest-v26.x/api/http.html#messagesignal)

#### 用 req.signal 取消任务

下面用一个可取消的定时器模拟耗时操作。请求正常完成时，两秒后返回结果。如果连接提前断开，Node.js 会中止信号，定时器随即停止等待。

```js
import { setTimeout as delay } from 'node:timers/promises';

app.post('/report', express.json(), async (req, res) => {
  const signal = req.signal;

  try {
    await delay(2000, undefined, { signal });
    res.json({ status: 'ready' });
  } catch (err) {
    if (signal.aborted && err.name === 'AbortError') return;
    throw err;
  }
});
```

这里直接 `return`，因为连接已经断开，客户端收不到错误响应。其他异常继续抛出，由 Express 5 转给错误处理中间件。实际调用上游服务时，可以把同一个信号传给 `fetch(url, { signal })`。只有接收并响应这个信号的任务才会停止。

#### 监听 res 的 close 事件

如果运行环境需要自行管理取消信号，可以为每次请求创建一个 `AbortController`，把上例的 `const signal = req.signal` 换成 `const signal = responseSignal(res)`。

```js
function responseSignal(res) {
  const controller = new AbortController();

  function onClose() {
    if (!res.writableFinished) controller.abort();
  }

  if (res.destroyed) onClose();
  else res.once('close', onClose);

  return controller.signal;
}
```

为什么要同时看事件和状态？

- `req` 的 `'close'` 可能只表示请求流已正常结束。例如 `express.json()` 已经读完请求体，服务端仍在生成响应。此时取消任务会误伤正常请求。
- `res` 的 `'close'` 在正常完成和连接提前断开时都可能触发。只有 `res.writableFinished === false` 时，才说明响应在写完前就中断了。仅凭这个事件无法确定是哪一端关闭了连接。
- `res.headersSent` 只表示响应头已发出，`res.writableEnded` 只表示已经调用 `res.end()`。`res.writableFinished` 表示数据已全部交给底层系统，客户端是否完整收到还需要客户端确认。

如果还要区分请求体传到一半就断开、请求已收完但响应中断这两种情况，可以再检查 `req.complete`。[Node.js HTTP 笔记里的连接中断示例](/blog/nodejs-apis/modules/http#处理-tcp-连接中断) · [ServerResponse 事件](https://nodejs.org/api/http.html#class-httpserverresponse)

## 常用 API 总结

### app

`express()` 创建应用。除了注册中间件和路由，`app` 还负责应用配置、模板渲染和启动服务。[Application API](https://expressjs.com/en/5x/api/application/)

| API | 用法 |
| --- | --- |
| `app.set(name, value)`、`app.get(name)` | 写入和读取配置。例如 `app.set('view engine', 'ejs')`、`app.get('env')`。 |
| `app.enable(name)`、`app.disable(name)` | 将布尔配置设为 `true` 或 `false`，用 `app.enabled(name)`、`app.disabled(name)` 查询。 |
| `app.locals` | 应用级共享数据，可在模板中读取，例如站点名称。 |
| `app.use([path], ...handlers)` | 挂载中间件、子 Router 或子应用。 |
| `app.METHOD(path, ...handlers)`、`app.all(path, ...handlers)` | 按 HTTP 方法注册路由，`all()` 匹配所有方法。 |
| `app.route(path)`、`app.param(name, fn)` | 创建 Route，或为指定的路径参数注册预处理函数。 |
| `app.render(view, locals, callback)` | 把模板渲染成 HTML 字符串，通过回调取得结果。 |
| `app.listen(port, callback)` | 启动监听，返回 Node.js 的 `http.Server`，可保存下来用于停机。 |

`app.get()` 有两种用途，区别在于调用时有没有传入处理函数。

```js
app.get('env');                    // 读取配置
app.get('/product', listProducts); // 注册 GET 路由
```

### req

`req` 是 Express 扩展后的 Node.js `IncomingMessage`。在子 Router 里读 URL 时，要区分客户端请求的原始地址、已经匹配的挂载路径和当前 Router 看到的地址。[Request API](https://expressjs.com/en/5x/api/request/)

例如，`app.use('/api/v1', router)` 挂载了一个子 Router。请求 `GET /api/v1/user/42?detail=1` 进入 `router.get('/user/:userId', handler)` 后，`handler` 读到的值如下。

| 属性 | 示例值 | 含义 |
| --- | --- | --- |
| `req.method` | `'GET'` | HTTP 方法 |
| `req.originalUrl` | `'/api/v1/user/42?detail=1'` | 原始请求路径和查询字符串 |
| `req.baseUrl` | `'/api/v1'` | 当前 Router 已匹配的挂载路径 |
| `req.url` | `'/user/42?detail=1'` | 移除挂载前缀后的地址，保留查询字符串 |
| `req.path` | `'/user/42'` | 当前地址的路径部分 |
| `req.route.path` | `'/user/:userId'` | 当前匹配的路由模式 |
| `req.params.userId` | `'42'` | 从路径中提取的参数值 |
| `req.query.detail` | `'1'` | 解析查询字符串得到的值 |

| 其他常用 API | 用法 |
| --- | --- |
| `req.body` | 读取请求体。先注册 `express.json()` 或 `express.urlencoded()` 等解析中间件。Express 5 中未解析时可能是 `undefined`。 |
| `req.get(name)` | 读取请求头，名称不区分大小写，例如 `req.get('Content-Type')`。 |
| `req.is(type)` | 检查请求体的媒体类型，例如 `req.is('application/json')`。 |
| `req.accepts(types)` | 根据 `Accept` 从候选响应类型中选择客户端接受的类型，例如 `req.accepts(['html', 'json'])`。 |
| `req.ip`、`req.hostname`、`req.protocol` | 读取客户端 IP、主机名和协议。使用反向代理时，取值受 `trust proxy` 配置影响。 |
| `req.app` | 当前处理请求的 Application。进入子应用后会指向子应用。 |

### res

`res` 扩展了 Node.js 的 `ServerResponse`。写响应时先设置状态码和响应头，再选择发送响应体的方法。[Response API](https://expressjs.com/en/5x/api/response/)

| API | 用法 |
| --- | --- |
| `res.status(code)` | 设置状态码，返回 `res`，可以继续链式调用。 |
| `res.set(name, value)`、`res.append(name, value)` | 设置或追加响应头，用 `res.get(name)` 读取。 |
| `res.type(type)`、`res.location(url)` | 分别设置 `Content-Type` 和 `Location`。 |
| `res.cookie(name, value, options)`、`res.clearCookie(name, options)` | 通过 `Set-Cookie` 写入或清除 Cookie。 |
| `res.locals` | 保存本次请求的数据，可供后续中间件和模板读取。 |
| `res.headersSent`、`res.writableEnded` | 分别表示响应头是否已经发出、是否已经调用 `end()`。 |
| `res.send(body)`、`res.json(value)` | 发送响应并结束。返回 JSON 时用 `json()` 明确表达意图。 |
| `res.sendStatus(code)`、`res.end()` | 前者设置状态码并发送对应的状态文本，后者可直接结束响应。 |
| `res.redirect([status,] url)` | 发送重定向响应，默认状态码为 `302`。 |
| `res.render(view, locals)` | 渲染模板并发送 HTML。传入回调时，由调用方发送渲染结果。 |
| `res.sendFile(path)`、`res.download(path, filename)` | 发送文件。后者还会设置附件下载相关的响应头。 |

例如，创建商品后返回新资源的位置和内容。只调用 `status()` 和 `location()` 时，请求还在等待响应。

```js
res.status(201).location('/product/42').json({ id: '42', title: '键盘' });
```

### router

`express.Router()` 创建可挂载的路由器。它有独立的中间件栈和参数回调表，复用 `app` 的路由注册语法。[Router API](https://expressjs.com/en/5x/api/router/)

| API | 用法 |
| --- | --- |
| `router.use([path], ...handlers)` | 注册当前 Router 的通用中间件，或继续挂载子 Router。 |
| `router.METHOD(path, ...handlers)`、`router.all(path, ...handlers)` | 注册相对于挂载点的路由。 |
| `router.route(path)` | 返回 Route 对象，链式注册同一路径的不同方法。 |
| `router.param(name, fn)` | 注册当前 Router 的参数回调，每次传一个参数名。 |
| `express.Router({ mergeParams: true })` | 保留父级路径参数。父子参数同名时使用子级的值。 |
| `express.Router({ caseSensitive: true, strict: true })` | 分别启用路径大小写敏感和路由末尾斜杠的严格匹配。 |

如果把 `:version` 提到挂载路径上，子 Router 需要开启 `mergeParams` 才能从 `req.params` 读到它。

```js
const users = express.Router({ mergeParams: true });
app.use('/api/:version', users);

users.get('/user/:userId', (req, res) => {
  const { version, userId } = req.params;
  res.json({ version, userId });
});
```

请求 `GET /api/v2/user/42` 会返回 `{"version":"v2","userId":"42"}`。这里合并的是参数值。要预处理挂载路径里的 `version`，应把回调注册到声明该参数的父级，即 `app.param('version', validateVersion)`。

## 常用三方库

下面的路由和中间件示例沿用第一节的 `app`。按需安装用到的包，把日志、响应头和压缩中间件注册在业务路由前面，把新增路由放在 404 和错误处理中间件前面。

文中的 npm 下载量取自 2026-12-12 至 2026-12-18 的七天统计，包含直接安装、间接依赖和 CI 下载。[npm 下载量 API](https://api.npmjs.org/downloads/point/2026-12-12:2026-12-18/redis,ioredis,zod,express-validator,ejs,pug,mysql2,mongodb,pg,debug,morgan)

```bash
npm install ejs compression debug morgan helmet @godaddy/terminus
```

### 请求参数校验

`express.json()` 把 JSON 解析成 `req.body`。接口仍要校验字段的类型、范围和必填规则。可以用 Zod 的 schema 校验 `req.body`、`req.params` 和 `req.query`，也可以用 `express-validator` 把字段规则直接注册为路由中间件。[Zod 基础用法](https://zod.dev/basics) · [express-validator 入门](https://express-validator.github.io/docs/guides/getting-started/)

| npm 包 | 七天下载量 | 在商品预览接口中的调用 |
| --- | ---: | --- |
| `zod` | 528,175,157 | 定义 `z.object(...)`，调用 `safeParse(req.body)` 获取 `data` 或 `error`。 |
| `express-validator` | 2,228,008 | 用 `body(...)` 注册字段规则，调用 `validationResult(req)` 取错误，再用 `matchedData(req)` 取通过校验的数据。 |

#### Zod

安装 `npm install zod`。在 `express.json()` 之后添加 `POST /product/preview`，返回校验和转换后的商品数据。`safeParse()` 通过 `success` 区分成功和失败，业务逻辑读取成功分支的 `data`。[Zod 基础用法](https://zod.dev/basics)

```js
import { z } from 'zod';

const productInput = z.object({
  name: z.string().trim().min(1).max(100),
  priceInCents: z.number().int().nonnegative(),
});

app.post('/product/preview', (req, res) => {
  const result = productInput.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({
      error: '商品参数无效',
      details: result.error.issues.map(({ path, message }) => ({ path, message })),
    });
  }

  res.json(result.data);
});
```

```bash
curl -i http://localhost:3000/product/preview \
  -H 'Content-Type: application/json' \
  -d '{"name":" 键盘 ","priceInCents":9900}'
```

这个请求返回 `200` 和 `{"name":"键盘","priceInCents":9900}`。把 `9900` 改成 JSON 字符串 `"9900"`，接口返回 `400`。查询参数和路径参数里的数字通常以字符串传入，需要按接口约定显式转换。

#### express-validator

安装 `npm install express-validator`。用下面的中间件版替换上面的商品预览路由，可以复用同一条 `curl` 命令。校验查询字符串和路径参数时，分别用 `query()` 和 `param()` 选取字段。[matchedData 文档](https://express-validator.github.io/docs/api/matched-data/)

```js
import { body, matchedData, validationResult } from 'express-validator';

app.post(
  '/product/preview',
  body('name').isString().bail().trim().custom((value) => value.length >= 1 && value.length <= 100),
  body('priceInCents').custom((value) => Number.isSafeInteger(value) && value >= 0),
  (req, res) => {
    if (!validationResult(req).isEmpty()) {
      return res.status(400).json({ error: '商品参数无效' });
    }

    res.json(matchedData(req));
  },
);
```

### 数据库驱动（Driver）

下面的示例可以各自保存为 `.mjs` 文件，用 `node` 运行，查询结束后关闭连接。接入 Express 时，在路由外创建并复用客户端或连接池，在服务停机时关闭。

| 数据库 | npm 包 | 七天下载量 | 基本查询 |
| --- | --- | ---: | --- |
| Redis | `redis`（node-redis） | 24,660,529 | `client.get(key)` |
| Redis | `ioredis` | 47,704,453 | `client.get(key)` |
| MySQL | `mysql2` | 28,743,267 | `connection.query(sql)` 返回 `[rows, fields]` |
| MongoDB | `mongodb` | 22,747,473 | `collection.findOne(filter)` 返回文档或 `null` |
| PostgreSQL | `pg` | 116,962,501 | `client.query(sql)` 返回包含 `rows` 的结果对象 |

#### Redis · node-redis 与 ioredis

这七天里，`ioredis` 的 npm 下载量约为 `redis` 的 1.93 倍。Redis 官方对新项目推荐 node-redis，并继续支持 `ioredis`。两者的 `get(key)` 都会在键不存在时返回 `null`，连接和关闭的调用不同。[node-redis 文档](https://redis.io/docs/latest/develop/clients/nodejs/) · [ioredis 文档](https://redis.io/docs/latest/develop/clients/ioredis/)

| npm 包 | 连接 | 读取键 | 关闭 |
| --- | --- | --- | --- |
| `redis` | `createClient({ url })` 后 `await client.connect()` | `await client.get(key)` | `await client.close()` |
| `ioredis` | `new Redis(url)` 会自动连接 | `await client.get(key)` | `client.disconnect()` |

安装 `npm install redis` 后，可用 node-redis 读取同一个商品名称键。两个脚本都可以连接本地 Redis，也可以通过 `REDIS_URL` 指定地址。

```js
import { createClient } from 'redis';

const client = createClient({ url: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379' });
client.on('error', (err) => console.error('Redis 连接错误', err));
await client.connect();

try {
  console.log(await client.get('product:1:name'));
} finally {
  await client.close();
}
```

安装 `npm install ioredis` 后，用下面的脚本执行相同的查询。

```js
import { Redis } from 'ioredis';

const client = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
client.on('error', (err) => console.error('Redis 连接错误', err));

try {
  console.log(await client.get('product:1:name'));
} finally {
  client.disconnect();
}
```

#### MySQL · mysql2

安装 `npm install mysql2`，把 MySQL 连接字符串设为 `MYSQL_URL`，格式为 `mysql://USER:PASSWORD@HOST:3306`。`mysql2/promise` 提供 Promise API。下面的查询返回 `{ id: 1 }`，无需预先建表。[MySQL2 快速入门](https://sidorares.github.io/node-mysql2/docs)

```js
import mysql from 'mysql2/promise';

const connection = await mysql.createConnection(process.env.MYSQL_URL);

try {
  const [rows] = await connection.query('SELECT 1 AS id');
  console.log(rows[0]);
} finally {
  await connection.end();
}
```

#### MongoDB · mongodb

安装官方驱动 `npm install mongodb`，启动本地 MongoDB 或设置 `MONGODB_URL`。下面用 `findOne()` 从 `shop` 数据库的 `products` 集合查询 `id` 为 `1` 的文档，查不到时返回 `null`。[MongoDB Node.js 驱动入门](https://www.mongodb.com/docs/drivers/node/current/get-started/)

```js
import { MongoClient } from 'mongodb';

const client = new MongoClient(process.env.MONGODB_URL ?? 'mongodb://127.0.0.1:27017');

try {
  await client.connect();
  const products = client.db('shop').collection('products');
  console.log(await products.findOne({ id: 1 }));
} finally {
  await client.close();
}
```

#### PostgreSQL · pg

安装 `npm install pg`，把 PostgreSQL 连接字符串设为 `DATABASE_URL`，格式为 `postgresql://USER:PASSWORD@HOST:5432/DBNAME`。下面使用 `Client` 建立单个连接，查询返回 `{ id: 1 }`，无需预先建表。[node-postgres 连接指南](https://node-postgres.com/features/connecting)

```js
import { Client } from 'pg';

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();

try {
  const { rows } = await client.query('SELECT 1 AS id');
  console.log(rows[0]);
} finally {
  await client.end();
}
```

### 模板引擎

Express 通过 `res.render()` 调用模板引擎。EJS 在 HTML 里嵌入 JavaScript 表达式，Pug 用缩进表示标签层级。两个版本共用下面的商品详情路由，选择一种引擎配置 `view engine` 即可。[Express 模板引擎指南](https://expressjs.com/en/guide/using-template-engines/) · [EJS](https://ejs.co/) · [Pug 与 Express](https://pugjs.org/api/express.html)

| npm 包 | 七天下载量 | Express 配置 | 模板文件 |
| --- | ---: | --- | --- |
| `ejs` | 68,216,937 | `app.set('view engine', 'ejs')` | `views/product.ejs` |
| `pug` | 6,080,951 | `app.set('view engine', 'pug')` | `views/product.pug` |

```js
app.locals.siteName = '商品目录';

app.get('/product/42', (req, res) => {
  res.render('product', { title: '键盘' });
});
```

`siteName` 来自 `app.locals`，`title` 来自这次 `res.render()` 调用。安装 `npm install ejs` 后，在 `views/product.ejs` 里用 `<%= ... %>` 输出经过 HTML 转义的值。

```html
<title><%= siteName %></title>
<h1><%= title %></h1>
```

安装 `npm install pug` 后，在 `views/product.pug` 里用 `=` 输出同样的值，Pug 也会做 HTML 转义。

```pug
title= siteName
h1= title
```

### 响应压缩

`compression` 在写出响应时，结合客户端的 `Accept-Encoding`、响应的 `Content-Type` 和响应体大小决定是否压缩。把它注册在需要压缩的路由之前。[compression 文档](https://expressjs.com/en/resources/middleware/compression/)

```js
import compression from 'compression';

app.use(compression({ threshold: '1kb' }));
```

默认阈值是 1 KB。发送响应头时如果还不知道响应体大小，中间件会假定它达到了阈值。若响应头含有 `Cache-Control: no-transform`，中间件会跳过压缩。

### 调试与访问日志

排查一次请求走过哪些 Router 和 Layer，可以在启动进程时开启 Express 和 router 包的调试日志。Express 5.1 的路由日志有独立的命名空间。[Express 调试指南](https://expressjs.com/en/guide/debugging/)

```bash
DEBUG='express:*,router,router:*' node app.mjs
```

业务代码可以用 `debug` 定义自己的命名空间。要记录请求方法、URL、状态码和响应时间，可以用 `morgan`。下面把访问日志注册在路由之前，让它也能记录后续的 404 和错误响应。[debug](https://github.com/debug-js/debug) · [morgan 文档](https://expressjs.com/en/resources/middleware/morgan/)

| npm 包 | 七天下载量 | 调用方式 |
| --- | ---: | --- |
| `debug` | 1,040,742,492 | `debug('notes:user')` 创建日志函数，业务代码按需调用。 |
| `morgan` | 19,883,471 | `app.use(morgan('tiny'))` 注册 HTTP 访问日志中间件。 |

```js
import debug from 'debug';
import morgan from 'morgan';

const log = debug('notes:user');
app.use(morgan('tiny'));

app.get('/user/:id', (req, res) => {
  log('查询用户 id=%s', req.params.id);
  res.json({ id: req.params.id });
});
```

用 `DEBUG='notes:user,router,router:*' node app.mjs` 可以同时看到业务日志和路由调度日志。`morgan` 的访问日志独立输出。

### 响应头

`helmet` 集中设置安全相关的响应头。默认配置包括 `Content-Security-Policy`、`Strict-Transport-Security` 和 `X-Content-Type-Options`，还会移除 Express 的 `X-Powered-By` 响应头。[Helmet 文档](https://helmetjs.github.io/)

```js
import helmet from 'helmet';

app.use(helmet());
```

例如，模板页面加载的脚本来自外部域名时，需要核对 `Content-Security-Policy` 中的 `script-src` 是否允许该来源。可以用 `curl -I http://localhost:3000/product/42` 检查实际返回的响应头。

### 优雅停机

部署新版本时，进程收到 `SIGTERM`。如果立刻关闭数据库连接池，仍在处理的请求可能在下一次查询时失败。通常先停止接受新连接，等待正在处理的请求结束，最后释放数据库等资源。[Express 优雅停机指南](https://expressjs.com/en/advanced/healthcheck-graceful-shutdown/)

`@godaddy/terminus` 直接管理 Node.js 的 HTTP Server。下面的 `pool` 代表提供异步 `end()` 方法的数据库连接池。用这个函数启动服务时，只调用一次 `listen()`。

```js
import { createServer } from 'node:http';
import { createTerminus } from '@godaddy/terminus';

function startServer(app, pool) {
  const server = createServer(app);

  createTerminus(server, {
    signals: ['SIGTERM', 'SIGINT'],
    timeout: 10_000,
    onSignal: () => pool.end(),
  });

  return server.listen(3000);
}
```

收到信号后，Terminus 先停止 HTTP 服务，最多给现有连接 10 秒钟完成请求，超时后强制关闭剩余连接。然后调用 `onSignal()`，等待 `pool.end()` 返回的 Promise 完成。这里的 `timeout` 限制的是等待 HTTP 连接结束的时间。[Terminus 停机流程](https://github.com/godaddy/terminus/blob/main/lib/terminus.js#L120-L154)
