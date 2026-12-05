---
title: Node.js 学习笔记
description: Node.js 的由来、维护发布、异步 I/O，以及运行时架构。
date: 2026-11-11
tags:
  - nodejs
  - javascript
draft: false
---

## Node.js 简介

### 前世今生

Node.js 在 2009 年由 Ryan Dahl 发布。他想做一台能同时撑住很多连接的服务器，但当时常见的做法是一个连接占一个线程，线程又经常堵在磁盘和网络读写上。浏览器里的 JavaScript 已经是另一套模型：点一个按钮，回调稍后执行，页面不用停下来等。他把这套事件驱动搬到服务器上，并选用 Chrome 刚开源的 V8 来执行 JavaScript。语言本身还没有文件和网络接口，正好可以从头设计成非阻塞的。

项目做出名之后，云服务公司 Joyent 雇下 Ryan Dahl，出钱维护 Node.js，商标和发布也归 Joyent 管。2012 年 Ryan Dahl 离开，项目交给写了 npm 的 Isaac Schlueter，人仍然是 Joyent 的员工。

到了 2014 年，社区觉得 Joyent 把版本抓得太紧：发版慢，V8 升不上去，外面的贡献者进不了决策。一部分核心开发者分出 io.js，改由技术委员会公开决定，并跟上更新的 V8。两边并行了大约半年。2015 年 Joyent 和 io.js 谈妥，把商标和项目交给新成立的 Node.js 基金会（挂在 Linux 基金会下面），io.js 并回 Node.js，合并后的第一个版本是 4.0。2019 年 Node.js 基金会又和 JS 基金会合并，成为今天的 OpenJS 基金会。

### 维护与更新

改 Node.js 本身，途径是往 [nodejs/node](https://github.com/nodejs/node) 提一个 pull request。谁都可以提。协作者（Collaborator）负责审查和合并。技术指导委员会（TSC）拥有最终决定权，但只在意见谈不拢时介入，不会逐个补丁过会。

一个改动能合进去，要满足这几条：

- 至少两名协作者批准，作者自己不算。pull request 开了超过 7 天、又没有人反对时，一名协作者批准也可以。
- 不能有协作者明确反对。有人反对，这个改动就不能合。讨论或修改之后，反对可以撤回。
- 谈不拢时，给议题加上 `tsc-agenda`，放到 TSC 的会上。TSC 可以投票通过这个改动，即使还有人反对。

合进去之后进哪一条发布线，看它是否破坏现有行为。不兼容的改动只进下一条大版本。兼容的新功能进 Current，再由发布团队挑选、确认稳定之后，可以进 Active LTS。缺陷修复和安全更新会回移到还在维护的版本。

发布节奏从 Node.js 27 起改了。每年 10 月从 `main` 拉出下一条线，先发半年 Alpha，给库的作者和 CI 试用，不给生产环境用，这半年里允许不兼容的改动。次年 4 月发出第一个正式大版本，进入 Current，维持半年，只收兼容的改动。再下一个 10 月进入 LTS，之后 30 个月都处在 Active LTS，不再单设 Maintenance 阶段。从第一次 Current 算起，一条线大约维护 3 年。

26 以及更早的版本仍走旧节奏：大版本每半年一个。4 月的偶数版本才会进 LTS，先 Active 12 个月，再 Maintenance 18 个月。10 月的奇数版本不进 LTS。眼下的 Active LTS 是 26，生产环境用这一条。

JavaScript 语言本身的提案不走上面这套，那是 TC39 的阶段流程。这里说的是 Node.js 运行时和它的 API。发布日程记在 [nodejs/release](https://github.com/nodejs/release#release-schedule)。

### 异步 I/O

服务端要同时撑住很多连接，时间大多花在等待上：等数据库、等别的服务、等客户端把下一段数据发来。线程如果堵在这次等待里，就不能去处理别的连接。

Java 服务端最常见的做法，是一个请求分到一条线程。Servlet 和 Spring MVC 就是这样：连接可以由少量线程用 NIO 接住，请求真正开始处理时，会拿到线程池里的一条工作线程。代码走到 JDBC 或一次 HTTP 调用，这条线程就停在那里，直到对方回复。它停着的时候，不能去处理别的请求。同时在等的请求有一万个，就得有足够的线程接住。每条线程还带着自己的栈，在常见的 64 位虚拟机上大约 1MB，线程一多，内存和切换都跟着上去。

Node.js 的 JavaScript 只有主线程。网络读写不在这条线程上睡觉。核心模块通过 libuv 告诉操作系统：数据到了再通知我。主线程回去执行别的、已经就绪的回调。一万个连接都在等，占住主线程的只有那些此刻真正有事要做的回调。

![一万个连接都在等待时，Java 每个请求占住一条工作线程，Node.js 只在数据到达时用主线程执行回调](./assets/async-io.svg)

代价也在这条主线程上。回调如果去做很重的计算，事件循环就转不动，别的连接都要等它算完。所以 Node.js 适合大量连接、大部分时间在等 I/O，不适合用主线程做长时间的计算。

Java 后来也有别的做法。Netty 同样是事件循环。Java 21 的虚拟线程则换了一个方向：代码还可以按阻塞来写，等待时会让出底层的系统线程，于是不必再为每个正在等的请求准备一条操作系统线程。两边要解决的是同一件事，写法不一样。

### 整体架构

写出来的 JavaScript 不会直接碰到操作系统。这些代码跑在 V8 里；要碰文件和网络时，才经 C++ 绑定进到 libuv 和其他原生库。

![Node.js 运行时：V8 里跑着你的代码和核心模块，下面是 C++ 绑定，再下面是 libuv 与其他原生库，最底下是操作系统](./assets/nodejs-architecture.svg)

1. **V8**。Chrome 的 JavaScript 引擎。你的代码，以及 `fs`、`http`、`path` 这些核心模块，都在 V8 里执行。它把源码编译成机器码，并管理内存和垃圾回收。JavaScript 只在主线程上执行。
2. **C++ 绑定**。核心模块里需要系统能力的部分，通过这层去调下面的原生库。
3. **libuv 和其他 C/C++ 库**。libuv 跨平台，负责事件循环和异步 I/O。网络连接大多直接走操作系统的非阻塞接口；文件、部分 DNS 这类做不到真正非阻塞的操作，则放进 libuv 自己的线程池。旁边还有 OpenSSL（加密和 TLS）、llhttp（解析 HTTP）、c-ares（异步 DNS）和 zlib（压缩）。

一次 `readFile` 会走完这几层：JavaScript 调用核心模块，核心模块经绑定进入 libuv，libuv 在线程池里读完磁盘，事件循环再把结果交回 V8 里的回调。

## Node.js Event Loop

链接：[Node.js Event Loop🔗](/blog/nodejs-event-loop)

## Node.js 模块化

链接：[Node.js 模块化🔗](/blog/nodejs-modules)

## APIs

### 全局对象 `globalThis`

`globalThis` 是 JavaScript 访问当前环境的全局对象的标准写法，CommonJS 和 ES Module 都可以直接使用。Node.js 以前用 `global` 来访问同一个对象，所以在 Node.js 中 `global === globalThis`。官方文档把 `global` 标记为旧版 API，新代码用 `globalThis`。

JavaScript 内置和 Node.js 提供的**全局类、构造函数、函数和对象**，都可以通过 `globalThis` 访问。这里的「全局」描述的是暴露方式，属性值可以是类（如 `Buffer`）、构造函数（如 `Array`）、普通函数（如 `setTimeout`），也可以是对象（如 `process` 和 `console`）。

- `Array` 是 JavaScript 标准提供的数组构造函数，例如 `Array.isArray([])` 可以判断一个值是不是数组。
- `Buffer` 是 Node.js 提供的二进制数据类，例如 `Buffer.from('hello', 'utf8')` 可以把字符串转换成字节。也可以从 `node:buffer` 显式导入。
- `setTimeout` 是运行环境提供的定时器函数。Node.js 和浏览器都提供这个函数。

```js
console.log(Array === globalThis.Array) // true
console.log(Buffer === globalThis.Buffer) // true
console.log(setTimeout === globalThis.setTimeout) // true
```

一个名字可以直接使用，也可能是因为它由模块作用域提供。比如 CommonJS 的 `require`、`module` 和 `__dirname` 来自模块包装函数的参数，在普通模块文件中都没有对应的 `globalThis` 属性。如果当前作用域声明了与全局属性同名的变量，直接写这个名字会优先找到局部绑定，仍可通过 `globalThis` 访问全局属性。

```js
{
  const Array = '局部变量'
  console.log(Array) // '局部变量'
  console.log(globalThis.Array.isArray([])) // true
}
```

模块顶层有自己的作用域。无论是 CommonJS 还是 ESM，顶层声明的 `var`、`let`、`const` 和 `function` 都留在当前模块内。显式给 `globalThis` 添加属性后，同一全局环境中的其他模块也能访问它。

```js
// 保存为 .cjs 或 .mjs 文件运行
const localName = 'module'
console.log(global === globalThis) // true
console.log(Object.hasOwn(globalThis, 'localName')) // false

globalThis.demoName = 'global'
console.log(global.demoName) // 'global'
delete globalThis.demoName
```

参考 [Node.js 全局对象文档](https://nodejs.org/api/globals.html#global)和 [ECMAScript 的 `globalThis` 定义](https://tc39.es/ecma262/multipage/global-object.html#sec-globalthis)。

### 进程对象 `process`

`process` 提供当前 Node.js 进程的配置、输入输出和运行状态，也能监听操作系统发来的信号。可以直接用全局的 `process`，也可以从 `node:process` 导入同一个对象。

#### `process.env`

用来读取部署配置。环境变量读出来是字符串，缺失时是 `undefined`。端口要转成数字并校验。布尔开关可以比较字符串，因为 `Boolean('false')` 也是 `true`。`NODE_ENV` 是应用和库常用的约定，由启动环境或应用设置。

当配置随运行环境变化时，可以用环境变量。比如同一个服务在本地监听 `3000`，部署时由平台指定 `PORT`，应用代码在两处都读取 `process.env.PORT`。本地可以在启动命令前写 `PORT=3000`，部署时可以在平台的环境变量配置里设置。

```js
// env.mjs
const port = Number(process.env.PORT ?? '3000')
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT 必须是 1 到 65535 之间的整数')
}

const mode = process.env.NODE_ENV ?? 'development'
const debug = process.env.DEBUG === 'true'
console.log({ mode, port, debug })
```

在 macOS 或 Linux 上运行 `NODE_ENV=production PORT=8080 DEBUG=false node env.mjs`，会输出 `{ mode: 'production', port: 8080, debug: false }`。

#### `process.argv`

用来读取命令行参数。用 `node script.mjs ...` 启动时，数组前两项分别是 Node.js 可执行文件和入口脚本的路径。应用参数从第三项开始，每项都是字符串。

当调用者需要指定这次运行的任务时，可以用命令行参数，例如这次处理哪个文件、输出什么格式。一条命令可以同时用两种方式。比如 `LOG_LEVEL=debug node report.mjs orders.csv --format json`，程序从 `process.env.LOG_LEVEL` 读取日志级别，从 `process.argv.slice(2)` 读取 `['orders.csv', '--format', 'json']`。如果同一配置同时支持两种来源，由应用明确优先级，例如「命令行参数 → 环境变量 → 默认值」。

```js
// args.mjs
const [nodePath, scriptPath, ...args] = process.argv
console.log({ nodePath, scriptPath, args })
```

运行 `node args.mjs orders.csv --format json`，`args` 是 `['orders.csv', '--format', 'json']`。要把它们解析成选项和值，可以用下面 `node:util` 小节中的 `parseArgs()`。

#### `process.cwd()`

返回当前工作目录。从不同目录启动同一个脚本时，`cwd()` 可能不同。相对路径通常按工作目录解析。随脚本一起分发的文件，可以从脚本位置查找。ESM 用 `import.meta.url`，CommonJS 用 `__dirname`。

```js
// paths.mjs
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

console.log('工作目录', process.cwd())
console.log('输入文件', resolve(process.cwd(), 'data/orders.csv'))
console.log('脚本旁的模板', fileURLToPath(new URL('./template.txt', import.meta.url)))
```

把脚本放在 `demo/` 里，从上一级运行 `node demo/paths.mjs`。输入文件路径会指向当前目录的 `data/orders.csv`，模板路径则指向 `demo/template.txt`。

#### `process.stdin`

标准输入流，可以读取用户输入或上一个命令通过管道传来的内容。`setEncoding('utf8')` 让读取到的数据块是字符串。

```js
// stdin.mjs
process.stdin.setEncoding('utf8')

let input = ''
for await (const chunk of process.stdin) {
  input += chunk
}

console.log(input.trim().toUpperCase())
```

运行 `printf 'hello\n' | node stdin.mjs`，终端会输出 `HELLO`。

#### `process.stdout`

标准输出流，常用来输出命令的结果。`write()` 直接写入内容，需要换行时自行加上 `\n`。

```js
// stdout.mjs
const result = { orders: 3 }
process.stdout.write(JSON.stringify(result) + '\n')
```

运行 `node stdout.mjs > result.json`，文件会收到 `{"orders":3}`。

#### `process.stderr`

标准错误流，常用来输出错误和诊断信息。可以通过 `2>` 单独重定向。

```js
// stderr.mjs
process.stderr.write('警告：使用了默认配置\n')
```

运行 `node stderr.mjs 2> diagnostics.log`，警告会写入 `diagnostics.log`。

#### `process.exitCode`

设置进程自然退出时的状态码。通常用 `0` 表示成功，非零表示失败。下面的示例设置退出码后，已经安排好的定时器仍会执行。

```js
// exit-code.mjs
setTimeout(() => {
  console.log('已完成收尾')
}, 100)

process.exitCode = 1
```

运行 `node exit-code.mjs`，终端会输出「已完成收尾」。在 shell 里紧接着运行 `echo $?`，结果是 `1`。

#### `process.exit()`

立即结束当前进程。待执行的异步任务和待写出的内容可能被中断。

```js
// exit-now.mjs
setTimeout(() => {
  console.log('已完成收尾')
}, 100)

process.exit(1)
```

运行 `node exit-now.mjs` 后，紧接着运行 `echo $?`，结果是 `1`。定时器来不及执行。

#### `process.pid`

返回当前进程的 PID。服务启动时把它记入日志，排查时可以用它定位对应的系统进程。

```js
// pid.mjs
console.log(JSON.stringify({ event: 'startup', pid: process.pid }))
```

运行 `node pid.mjs`，会输出带有 PID 的一条 JSON 日志。

#### `process.version`

返回当前 Node.js 版本，字符串带有 `v` 前缀。可以在启动日志里打印它，用来核对开发和部署环境实际运行的版本。

```js
// version.mjs
console.log('Node.js 版本', process.version)
```

运行 `node version.mjs`，会在终端看到当前版本。

#### `process.uptime()`

返回当前进程已运行的秒数，可以用于状态日志或健康检查。

```js
// uptime.mjs
setTimeout(() => {
  console.log('已运行秒数', process.uptime().toFixed(2))
}, 1000)
```

运行 `node uptime.mjs`，大约一秒后会打印进程的运行时间。

#### `process.memoryUsage()`

返回以字节为单位的内存快照。常看的有 `rss`（整个进程的驻留内存）和 `heapUsed`（V8 堆已使用的内存）。

```js
// memory.mjs
const { rss, heapUsed } = process.memoryUsage()
const bytesPerMiB = 1024 ** 2

console.log({
  rssMiB: (rss / bytesPerMiB).toFixed(1),
  heapUsedMiB: (heapUsed / bytesPerMiB).toFixed(1),
})
```

运行 `node memory.mjs`，会看到以 MiB 为单位的两项内存数据。

#### `process.on()`

用来监听进程事件。部署环境通常发 `SIGTERM` 请求服务停止，终端里的 `Ctrl+C` 通常触发 `SIGINT`。在 Linux 和 macOS 上，注册这两个信号的监听器后，应用要负责结束进程仍在做的工作。HTTP 服务通常先停止接收新连接，等正在处理的请求结束，再关闭数据库连接等资源。

下面的 HTTP 示例使用系统分配的本地端口。收到退出信号后，`server.close()` 停止接收新连接，等待正在处理的请求结束。服务还持有其他资源时，也需要在关闭流程里释放它们。

```js
// server.mjs
import { createServer } from 'node:http'

const server = createServer((req, res) => res.end('ok\n'))
server.listen(0, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}`)
  console.log(`PID: ${process.pid}`)
})

let closing = false
function shutdown() {
  if (closing) return
  closing = true

  server.close((error) => {
    if (error) {
      console.error(error)
      process.exitCode = 1
    } else {
      console.log('HTTP 服务已关闭')
    }
  })
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
```

运行 `node server.mjs`，可以先访问终端打印的地址，再按 `Ctrl+C`。也可以在另一个终端用 `kill -TERM` 加上示例打印的 PID。两种方式都会输出「HTTP 服务已关闭」。

参考 [Node.js `process` 文档](https://nodejs.org/api/process.html)、[进程信号事件](https://nodejs.org/api/process.html#signal-events)和 [HTTP `server.close()`](https://nodejs.org/api/http.html#serverclosecallback)。

### 工具模块 `node:util`

Node.js 的内置工具模块叫 `node:util`。这里先看三个常用函数。`parseArgs()` 用来解析命令行参数，`inspect()` 用来格式化调试输出，`promisify()` 用来接入使用回调的 API。

#### `parseArgs()`

`parseArgs()` 默认读取脚本名之后的命令行参数，也可以通过配置对象的 `args` 传入一个字符串数组。声明一个字符串选项后，`--arg1=xxx` 和 `--arg1 xxx` 都能解析成同一个值。

```js
// named-args.mjs
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    arg1: { type: 'string' },
    arg2: { type: 'string' },
  },
})

console.log(values.arg1, values.arg2)
```

运行 `node named-args.mjs --arg1=xxx --arg2 yyy`，会输出 `xxx yyy`。

- `type: 'string'` 表示选项需要一个字符串值。像 `--verbose` 这样只需要开关的选项，可以用 `type: 'boolean'`。
- 默认开启严格模式，传入未知选项或给字符串选项漏传值会报错。整个选项可以省略，读取到的是 `undefined`。必填选项要在解析后自行检查。

##### 开启位置参数

位置参数是按出现顺序接收的独立值，比如输入文件和输出文件。在传给 `parseArgs()` 的配置对象上设置 `allowPositionals: true`，和 `options` 放在同一层。解析结果里的 `values` 保存具名选项，`positionals` 保存位置参数。

```js
// positional-args.mjs
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    format: { type: 'string' },
  },
})

console.log(JSON.stringify({ values, positionals }, null, 2))
```

运行 `node positional-args.mjs orders.csv --format json result.json`，得到：

```json
{
  "values": { "format": "json" },
  "positionals": ["orders.csv", "result.json"]
}
```

`json` 是 `--format` 消耗的值，因此出现在 `values.format`。两个文件名按原顺序保存在 `positionals`，可以用 `const [input, output] = positionals` 取出来。默认严格模式下，省略 `allowPositionals: true` 会在遇到 `orders.csv` 时抛出 `ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL`。

##### 用重复选项传数组

给选项加上 `multiple: true`，`parseArgs()` 就会把同一个选项的多次取值按顺序收集到数组里。每一项仍是字符串，需要数字时再单独转换和校验。

```js
// array-args.mjs
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    tag: { type: 'string', multiple: true, default: [] },
  },
})

console.log(JSON.stringify(values.tag))
```

运行 `node array-args.mjs --tag=red --tag blue`，会输出 `["red","blue"]`。省略 `--tag` 时会输出默认值 `[]`。`--tag red,blue` 只传了一次选项，结果是含一个字符串的数组 `["red,blue"]`。

##### 用 JSON 字符串传对象

`parseArgs()` 的选项值类型只有 `string` 和 `boolean`。要传对象，可以先通过字符串选项接收 JSON，再调用 `JSON.parse()`。解析后还要检查类型，因为合法 JSON 也可能表示数组、数字或 `null`。

```js
// object-args.mjs
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    config: { type: 'string', default: '{}' },
  },
})

const config = JSON.parse(values.config)
if (config === null || typeof config !== 'object' || Array.isArray(config)) {
  throw new Error('--config 需要一个 JSON 对象')
}

console.log(JSON.stringify(config))
```

在 macOS 或 Linux 的常见 shell 中，运行 `node object-args.mjs --config '{"retries":3,"cache":true}'`，会输出 `{"retries":3,"cache":true}`。外层单引号让整段 JSON 作为一个参数传入。也可以用同样的方式传 JSON 数组，例如 `'[1,2,3]'`，解析后用 `Array.isArray()` 校验。

参考 [Node.js `util.parseArgs()` 文档](https://nodejs.org/api/util.html#utilparseargsconfig)。

#### `inspect()`

`inspect(value, options)` 把值格式化成适合调试阅读的字符串。`depth` 控制展开层数，默认是 `2`，设为 `null` 可以取消深度限制。`colors: true` 可以为终端输出加上颜色。

```js
// inspect.mjs
import { inspect } from 'node:util'

const config = { server: { host: 'localhost', port: 3000 } }

console.log(inspect(config, { depth: 0 }))
// { server: [Object] }

console.log(inspect(config, { depth: null }))
// { server: { host: 'localhost', port: 3000 } }
```

运行 `node inspect.mjs` 可以看到浅层和完整输出。需要把数据作为 JSON 保存或传给其他程序时，使用 `JSON.stringify()`。`inspect()` 的输出格式可能随 Node.js 版本变化。 [Node.js `util.inspect()` 文档](https://nodejs.org/api/util.html#utilinspectobject-options)

#### `promisify()`

`promisify(fn)` 接收一个回调风格的函数，并返回一个可以用 `await` 调用的新函数。原函数的最后一个参数应是 `(err, result) => {}` 形式的回调。成功时 Promise 得到 `result`，失败时 Promise 被拒绝。

```js
// promisify.mjs
import { readFile } from 'node:fs'
import { promisify } from 'node:util'

const readFileAsync = promisify(readFile)

try {
  const text = await readFileAsync(new URL('./config.json', import.meta.url), 'utf8')
  console.log(JSON.parse(text).name)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
```

在脚本同目录保存一份内容为 `{"name":"demo"}` 的 `config.json`，运行 `node promisify.mjs` 会输出 `demo`。文件缺失时，读取失败会进入 `catch`。`promisify()` 适合接入只有回调接口的旧代码或第三方库。Node.js 已经为文件读写提供了 `node:fs/promises`，新代码可以直接使用。 [Node.js `util.promisify()` 文档](https://nodejs.org/api/util.html#utilpromisifyoriginal)

### `ArrayBuffer`、`TypedArray`、`Buffer`

链接：[ArrayBuffer、TypedArray、Buffer](/blog/nodejs-buffer)

### 事件模块 `node:events`

`node:events` 提供 `EventEmitter` 类，用来注册监听器和触发事件。事件名可以是字符串或 `Symbol`。 [Node.js Events 文档](https://nodejs.org/api/events.html)

#### `EventEmitter` 实例方法

| 方法 | 作用 |
| --- | --- |
| `on(name, fn)` | 注册监听器，每次触发事件时都执行 |
| `once(name, fn)` | 注册一次性监听器，执行前自动移除 |
| `off(name, fn)` | 用同一个函数引用移除一次注册 |
| `emit(name, ...args)` | 触发事件，把参数传给监听器。有监听器时返回 `true`，普通事件没有监听器时返回 `false` |
| `listenerCount(name)` | 获取指定事件的监听器数量 |

`emit()` 同步调用监听器，默认按注册顺序执行。监听器的返回值会被忽略，`async` 监听器返回的 Promise 也不会被等待。 [同步调用监听器](https://nodejs.org/api/events.html#asynchronous-vs-synchronous)

示例可分别保存为 `.mjs` 文件运行。

```js
import { EventEmitter } from 'node:events'

const emitter = new EventEmitter()

function showProgress(completed, total) {
  console.log(`进度 ${completed}/${total}`)
}

emitter.on('progress', showProgress)
emitter.once('progress', () => console.log('收到首次进度'))

console.log('触发前')
emitter.emit('progress', 1, 3)
console.log('触发后')
emitter.emit('progress', 2, 3) // 进度 2/3

emitter.off('progress', showProgress)
console.log(emitter.emit('progress', 3, 3)) // false
```

```text
触发前
进度 1/3
收到首次进度
触发后
进度 2/3
false
```

#### `'error'` 事件

调用 `emit('error', error)` 时，有监听器就把错误对象传给监听器。没有监听器时，`emit()` 会同步抛出异常。异常未被捕获时，进程会退出。 [错误事件](https://nodejs.org/api/events.html#error-events)

```js
import { EventEmitter } from 'node:events'

const job = new EventEmitter()
const error = new Error('任务失败')

try {
  job.emit('error', error)
} catch (error) {
  console.log('捕获异常', error.message) // 捕获异常 任务失败
}

job.on('error', error => console.log('收到错误', error.message))
job.emit('error', error) // 收到错误 任务失败
```

#### `events.once()`

从 `node:events` 导入的 `once(emitter, name)` 返回一个 Promise，调用时就开始监听。**`once(job, 'done')` 的意思是：从现在开始等一次 `'done'`，如果先收到 `'error'`，就结束这次等待。** [模块的 `once()`](https://nodejs.org/api/events.html#eventsonceemitter-name-options)

- `'done'` 先到，`await` 得到 `'done'` 的参数数组。
- `'error'` 先到，Promise 以错误对象为原因被拒绝，`await` 抛出这个对象。即使另外的回调处理了错误，这次等待也已经结束。任务仍然可以继续执行，之后仍然可以发出 `'done'`。

如果直接用 `once(job, 'error')`，`'error'` 就是目标事件，`await` 得到 `[error]`。实例方法 `job.once('done', callback)` 只在下次 `'done'` 触发时调用一次 `callback`，中途的 `'error'` 由错误监听器单独处理。

如果两个事件可能连续触发，先调用两次 `once()`，再一起 `await`。先等完 `'ready'` 再注册 `'done'`，可能错过已经触发的 `'done'`。 [等待多个事件](https://nodejs.org/api/events.html#caveats-when-awaiting-multiple-events)

```js
import { EventEmitter, once } from 'node:events'

const job = new EventEmitter()
const ready = once(job, 'ready')
const done = once(job, 'done')

job.emit('ready', 'job-1')
job.emit('done', 'job-1', 3)

const [[startedId], [finishedId, count]] = await Promise.all([ready, done])
console.log('已开始', startedId) // 已开始 job-1
console.log('已完成', finishedId, count) // 已完成 job-1 3
```

##### 等待期间收到 `'error'`

```js
import { EventEmitter, once } from 'node:events'

const job = new EventEmitter()
const done = once(job, 'done')

job.emit('error', new Error('读取文件失败'))

try {
  await done
} catch (error) {
  console.log(error.message) // 读取文件失败
}
```

这里 `emit()` 正常返回，因为 `once(job, 'done')` 同时注册了 `'error'` 监听器。`catch` 捕获的是 `await done` 抛出的错误对象。

#### `events.on()`

从 `node:events` 导入的 `on(emitter, name, options)` 返回异步迭代器。调用 `on()` 时就开始监听，`for await...of` 每次取出一个事件的参数数组。`close: ['done']` 指定结束事件。收到 `'done'` 后，迭代器会读完已收到的事件，结束循环并移除自己注册的监听器。 [模块的 `on()`](https://nodejs.org/api/events.html#eventsonemitter-eventname-options)

```js
import { EventEmitter, on } from 'node:events'

const job = new EventEmitter()
const updates = on(job, 'progress', { close: ['done'] })

job.emit('progress', 1, 2)
job.emit('progress', 2, 2)
job.emit('done')

for await (const [completed, total] of updates) {
  console.log(`进度 ${completed}/${total}`) // 依次输出 进度 1/2、进度 2/2
}

console.log(job.listenerCount('progress')) // 0
```

### 路径模块 `node:path`

`node:path` 用来拼接、拆解和转换文件路径。它处理的是路径字符串，调用这些方法时不会访问文件系统，所以路径指向的文件可以不存在。 [Node.js Path 文档](https://nodejs.org/api/path.html)

#### 拼接路径和生成绝对路径

- `path.join(...parts)` 从左到右拼接路径，再处理 `.`、`..` 和重复的分隔符。第一个路径片段是相对路径时，结果通常也是相对路径。
- `path.resolve(...parts)` 返回绝对路径。按 POSIX 路径规则，从右向左找到第一个以 `/` 开头的片段后，就以它为起点，忽略它左边的片段。所有片段都是相对路径时，以 `process.cwd()` 为起点。 [Node.js `resolve()` 文档](https://nodejs.org/api/path.html#pathresolvepaths)

```js
import path from 'node:path/posix'

console.log(path.join('src', '..', 'data', 'config.json')) // data/config.json
console.log(path.join('/app', '/data', 'config.json'))   // /app/data/config.json
console.log(path.resolve('/app', '/data', 'config.json')) // /data/config.json
```

`resolve('config.json')` 以进程当前的工作目录为起点。如果配置文件就在当前 ES 模块旁边，可以用 `path.join(import.meta.dirname, 'config.json')`。 [Node.js `import.meta.dirname` 文档](https://nodejs.org/api/esm.html#importmetadirname)

#### 拆解路径

以下结果以 `/app/logs/server.log` 为例。

| API | 结果 |
| --- | --- |
| `path.dirname(file)` | `/app/logs` |
| `path.basename(file)` | `server.log` |
| `path.basename(file, '.log')` | `server` |
| `path.extname(file)` | `.log`，包含点 |
| `path.parse(file)` | `{ root: '/', dir: '/app/logs', base: 'server.log', name: 'server', ext: '.log' }` |
| `path.format(parts)` | 把 `parse()` 返回的对象重新拼成路径 |

`extname()` 只取最后一段扩展名，所以 `archive.tar.gz` 得到 `.gz`。`.env` 只有开头的点，结果是空字符串。 [Node.js `extname()` 文档](https://nodejs.org/api/path.html#pathextnamepath)

#### 相对路径和路径判断

| API | 作用 | 示例 |
| --- | --- | --- |
| `path.relative(from, to)` | 计算从 `from` 到 `to` 的相对路径 | `path.relative('/app/src', '/app/data/config.json')` → `../data/config.json` |
| `path.normalize(file)` | 处理路径中的 `.`、`..` 和重复分隔符 | `path.normalize('src//../data/./config.json')` → `data/config.json` |
| `path.isAbsolute(file)` | 判断字符串是否表示绝对路径 | `path.isAbsolute('/app/config.json')` → `true` |

#### Windows 和 POSIX 路径

默认导入的 `node:path` 使用当前系统的路径规则。上面的输出按 POSIX 规则书写，在任意系统上都可以用 `path.posix` 得到相同结果。处理 Windows 路径时可以显式使用 `path.win32`。 [Windows 与 POSIX 路径规则](https://nodejs.org/api/path.html#windows-vs-posix)

```js
import path from 'node:path'

const file = 'C:\\app\\logs\\server.log'
console.log(path.win32.basename(file)) // server.log
console.log(path.posix.basename(file)) // C:\app\logs\server.log
```

### 文件系统模块 `node:fs`

从 `node:fs/promises` 的 `readFile()`、`writeFile()`、`readdir()` 和 `stat()` 开始。练习文件缺失时的错误处理，再用 `createReadStream()` 分块读取文件。

### 逐行读取模块 `node:readline`

用 `createInterface()` 和 `for await...of` 从流中逐行读取。交互输入可以用 `node:readline/promises` 的 `question()`。 [Readline 文档](https://nodejs.org/api/readline.html)

### 流模块 `node:stream`

认识 `Readable`、`Writable`、`Duplex` 和 `Transform`。练习 `pipe()`、`pipeline()`，理解背压、错误传播和流的关闭。

### TCP 模块 `node:net`

用 `createServer()` 和 `createConnection()` 写 TCP echo 服务。观察连接建立、字节收发和 socket 关闭。

### HTTP 模块 `node:http`

用 `createServer()` 读取请求方法、地址、请求头和请求体，再用响应状态码、响应头和 `res.end()` 返回 JSON。

### URL 模块 `node:url`

用 `URL` 和 `URLSearchParams` 解析路径和查询参数。用 `fileURLToPath()`、`pathToFileURL()` 在文件 URL 和文件系统路径之间转换。

### 执行上下文模块 `node:vm`

用 `runInNewContext()` 在指定的 JavaScript 上下文中执行代码，再用 `Script` 练习编译一次、在不同上下文中运行。

### 取消异步操作 `AbortController`

认识全局的 `AbortController` 和 `AbortSignal`，用 `abort()` 发出取消信号，再用 `AbortSignal.timeout()` 给支持 `signal` 的异步操作设置超时。

### 子进程模块 `node:child_process`

用 `spawn()` 启动 CLI 并连接标准输入输出，了解 `execFile()` 和 `fork()` 的用途。练习读取输出、处理退出码和结束子进程。

### 工作线程模块 `node:worker_threads`

用 `Worker` 把 CPU 密集计算放到工作线程，通过 `postMessage()` 传递参数和结果，并处理工作线程退出。

### 多进程服务模块 `node:cluster`

用 `isPrimary` 和 `fork()` 启动多个服务进程，观察它们如何共享监听端口以及各自如何退出。

### 测试模块 `node:test`

用 `test()` 和 `node:assert/strict` 编写断言，通过 `node --test` 运行测试。先给日志过滤 CLI 补几个输入输出用例。

## 练习与示例

### 用管道串联 CLI 工具

这个 CLI 逐行读取日志，只输出包含指定关键字的行。关键字从命令行参数读取，省略时用 `ERROR`。

```js
// filter-logs.mjs
import { once } from 'node:events'
import { createInterface } from 'node:readline'

const keyword = process.argv[2] ?? 'ERROR'
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity })

for await (const line of lines) {
  if (line.includes(keyword)) {
    if (!process.stdout.write(line + '\n')) {
      await once(process.stdout, 'drain')
    }
  }
}
```

```bash
printf '%s\n' 'INFO ready' 'ERROR timeout' 'ERROR disconnected' | node filter-logs.mjs ERROR
```

输出是 `ERROR timeout` 和 `ERROR disconnected`，各占一行。

#### 标准输入和标准输出

操作系统约定了进程的三个标准通道，Node.js 把它们包装成流。文件描述符是进程用来标识打开的文件、终端或管道等资源的编号。 [Node.js 进程输入输出文档](https://nodejs.org/api/process.html#processstdin)

| 通道 | 文件描述符 | 在 CLI 中的用途 |
| --- | --- | --- |
| `process.stdin` | `0` | 读取要处理的数据 |
| `process.stdout` | `1` | 输出匹配的日志，供人查看或交给下一个命令处理 |
| `process.stderr` | `2` | 输出错误和诊断信息 |

`fs.createReadStream('app.log')` 由程序指定数据来源。`process.stdin` 则读取启动时接到标准输入的资源，可以是终端、文件或管道。过滤器只管读取和筛选，调用它的人可以用同一份脚本处理手工输入、已有日志文件或另一个命令的实时输出。

#### Shell 如何连接管道

```bash
node filter-logs.mjs ERROR < app.log | wc -l
```

1. Shell 处理 `< app.log`，把文件接到 Node.js 的 `stdin`。
2. Shell 创建管道，把写入端接到 Node.js 的 `stdout`，把读取端接到 `wc -l` 的 `stdin`。
3. 两个命令并发运行。Node.js 把匹配的行写进管道后，`wc -l` 就可以读取并计数。等到 EOF 后，`wc -l` 才打印最终计数。

也可以用 `node filter-logs.mjs ERROR < app.log > errors.log` 把结果写到文件。`>` 重定向标准输出，诊断信息仍走 `stderr`，也可以用 `2> diagnostics.log` 单独保存。

#### 管道缓冲和背压

操作系统内核管理管道缓冲，负责暂存已经写入、尚未被下游读走的字节。容量有限，下游边读，内核边腾出空间。管道满时，阻塞式写入会等待读取端腾出空间。Shell 负责连接两端，程序本身也可能另外维护读写缓冲。 [Linux 管道手册](https://man7.org/linux/man-pages/man7/pipe.7.html)

示例里的 `process.stdout.write()` 返回 `false` 时，表示这一块已经交给写入流，但继续写需要等待。程序收到 `'drain'` 后再处理下一行，避免在写入流中不断堆积待写的数据。这就是背压。 [Node.js 写入流文档](https://nodejs.org/api/stream.html#writablewritechunk-encoding-callback)

#### readline 如何从数据块拆出行

直接遍历 `process.stdin` 得到的是数据块。文件和管道都可以按任意块边界提供数据，一块可能包含多行，一行也可能横跨多个块。示例遍历的是 `createInterface()` 返回的对象。`readline` 找到换行符就交出完整的一行，把末尾还没读完的部分留到下一块再拼起来。

| 收到的数据 | 交给循环的行 | 暂存的未完成内容 |
| --- | --- | --- |
| `INFO rea` | 等待下一块 | `INFO rea` |
| `dy\nERROR time` | `INFO ready` | `ERROR time` |
| `out\nERROR disconnected` | `ERROR timeout` | `ERROR disconnected` |
| EOF | `ERROR disconnected` | 已读完 |

即使最后一行没有换行符，`readline` 也会在 EOF 时交出剩余内容。设置 `crlfDelay: Infinity` 后，即使 Windows 风格换行符 `\r\n` 的两个字符分开到达，也会将它们按同一个换行处理。 [Node.js readline 文档](https://nodejs.org/api/readline.html#event-line)

#### 输入什么时候结束

`for await...of` 会等下一行。管道的写入端还开着时，即使暂时没有新数据，脚本也会继续等。输入流收到 EOF（输入结束）后，`readline` 会关闭，循环随之结束。示例里剩余的输出写完后，事件循环没有其他待处理的工作，Node.js 就会自然退出。

- 用 `printf ... | node filter-logs.mjs ERROR` 时，`printf` 写完后退出，管道写入端关闭，脚本读完最后一行就收到 EOF。
- 用 `node filter-logs.mjs ERROR < app.log` 时，`stdin` 在读到文件末尾时收到 EOF。
- 直接运行 `node filter-logs.mjs ERROR` 时，`stdin` 接到终端，脚本会继续等输入。在 macOS 或 Linux 的终端里，可以在空行按 `Ctrl+D` 结束输入。要再试一轮，从 Shell 重新运行脚本即可。

参考 [Node.js 的 `readline` 关闭事件](https://nodejs.org/api/readline.html#event-close)。
