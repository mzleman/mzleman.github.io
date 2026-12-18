---
title: "进程对象 process"
label: "process"
description: "参数、环境变量与退出信号"
order: 2
---

`process` 提供当前 Node.js 进程的配置、输入输出和运行状态，也能监听操作系统发来的信号。可以直接用全局的 `process`，也可以从 `node:process` 导入同一个对象。

## `process.env`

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

## `process.argv`

用来读取命令行参数。用 `node script.mjs ...` 启动时，数组前两项分别是 Node.js 可执行文件和入口脚本的路径。应用参数从第三项开始，每项都是字符串。

当调用者需要指定这次运行的任务时，可以用命令行参数，例如这次处理哪个文件、输出什么格式。一条命令可以同时用两种方式。比如 `LOG_LEVEL=debug node report.mjs orders.csv --format json`，程序从 `process.env.LOG_LEVEL` 读取日志级别，从 `process.argv.slice(2)` 读取 `['orders.csv', '--format', 'json']`。如果同一配置同时支持两种来源，由应用明确优先级，例如「命令行参数 → 环境变量 → 默认值」。

```js
// args.mjs
const [nodePath, scriptPath, ...args] = process.argv
console.log({ nodePath, scriptPath, args })
```

运行 `node args.mjs orders.csv --format json`，`args` 是 `['orders.csv', '--format', 'json']`。要把它们解析成选项和值，可以用下面 `node:util` 小节中的 `parseArgs()`。

## `process.cwd()`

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

## `process.stdin`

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

## `process.stdout`

标准输出流，常用来输出命令的结果。`write()` 直接写入内容，需要换行时自行加上 `\n`。

```js
// stdout.mjs
const result = { orders: 3 }
process.stdout.write(JSON.stringify(result) + '\n')
```

运行 `node stdout.mjs > result.json`，文件会收到 `{"orders":3}`。

## `process.stderr`

标准错误流，常用来输出错误和诊断信息。可以通过 `2>` 单独重定向。

```js
// stderr.mjs
process.stderr.write('警告：使用了默认配置\n')
```

运行 `node stderr.mjs 2> diagnostics.log`，警告会写入 `diagnostics.log`。

## `process.exitCode`

设置进程自然退出时的状态码。通常用 `0` 表示成功，非零表示失败。下面的示例设置退出码后，已经安排好的定时器仍会执行。

```js
// exit-code.mjs
setTimeout(() => {
  console.log('已完成收尾')
}, 100)

process.exitCode = 1
```

运行 `node exit-code.mjs`，终端会输出「已完成收尾」。在 shell 里紧接着运行 `echo $?`，结果是 `1`。

## `process.exit()`

立即结束当前进程。待执行的异步任务和待写出的内容可能被中断。

```js
// exit-now.mjs
setTimeout(() => {
  console.log('已完成收尾')
}, 100)

process.exit(1)
```

运行 `node exit-now.mjs` 后，紧接着运行 `echo $?`，结果是 `1`。定时器来不及执行。

## `process.pid`

返回当前进程的 PID。服务启动时把它记入日志，排查时可以用它定位对应的系统进程。

```js
// pid.mjs
console.log(JSON.stringify({ event: 'startup', pid: process.pid }))
```

运行 `node pid.mjs`，会输出带有 PID 的一条 JSON 日志。

## `process.version`

返回当前 Node.js 版本，字符串带有 `v` 前缀。可以在启动日志里打印它，用来核对开发和部署环境实际运行的版本。

```js
// version.mjs
console.log('Node.js 版本', process.version)
```

运行 `node version.mjs`，会在终端看到当前版本。

## `process.uptime()`

返回当前进程已运行的秒数，可以用于状态日志或健康检查。

```js
// uptime.mjs
setTimeout(() => {
  console.log('已运行秒数', process.uptime().toFixed(2))
}, 1000)
```

运行 `node uptime.mjs`，大约一秒后会打印进程的运行时间。

## `process.memoryUsage()`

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

## `process.on()`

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
