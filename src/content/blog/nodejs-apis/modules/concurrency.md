---
title: "Node.js 并发模型"
label: "并发"
description: "子进程、工作线程与多进程服务的用法和选型"
order: 15
---

## 为什么需要这三个并发模块

默认情况下，Node.js 在一个主线程上执行 JavaScript，由事件循环调度待执行的回调。这种模型很适合以 I/O 为主的任务，例如读取文件、查询数据库和处理 HTTP 请求。Node.js 通过操作系统的异步 I/O 机制或后台线程池处理 I/O，主线程在等待结果期间可以继续处理其他任务。

单线程执行 JavaScript 有两个局限。

- **CPU 密集型任务会阻塞事件循环。** 调整图片尺寸、计算哈希或解析大量数据时，如果计算一直占用主线程，其他已经就绪的回调和请求也得等它结束。
- **一个 JavaScript 主线程无法同时利用多个 CPU 核心。** 即使机器有多个核心，主线程在同一时刻也只能在一个核心上执行 JavaScript。服务要在多个核心上同时执行 JavaScript，就需要额外的线程或进程。

为应对这些局限，Node.js 提供了三个内置模块 `node:child_process`、`node:worker_threads` 和 `node:cluster`。它们都能把工作交给主线程之外的执行单元，适用场景各有侧重。[Node.js 官方并发模型指南](https://nodejs.org/learn/concurrency/comparing-nodejs-concurrency-models)

## 三种并发模块对比

| 模块 | 运行方式 | 内存 | 通信方式 | 适用场景 |
| --- | --- | --- | --- | --- |
| `child_process` | 独立进程 | 隔离 | stdio 或 IPC（`fork()`） | 运行外部程序 |
| `worker_threads` | 同一进程中的独立线程 | 可共享 | `postMessage()` | CPU 密集型 JavaScript 任务 |
| `cluster` | 多个进程 | 隔离 | IPC | 让服务利用多个 CPU 核心 |

## 什么时候用哪个

- **运行外部程序或其他语言的脚本** → 用 `child_process.spawn()` 或 `child_process.execFile()`。`spawn()` 适合流式读写，`execFile()` 适合直接运行可执行文件并收集输出。
- **在独立进程中运行另一个 Node.js 脚本，并通过消息传递结构化数据** → 用 `child_process.fork()`。
- **哈希计算、图像处理或大规模计算等 JavaScript 任务堵住了事件循环** → 用 `worker_threads` 把计算移出主线程。
- **希望网络服务使用多个 CPU 核心来处理更多流量** → 用 `cluster`，也可以在部署层用进程管理器或编排工具实现多进程扩展。

这些工具可以组合使用。以图片上传服务为例，`cluster` 把连接分给多个服务进程。每个进程再通过 `worker_threads` 执行 JavaScript 图像处理，或通过 `child_process` 调用外部图像处理程序，让该进程的事件循环继续处理其他请求。[Node.js 官方选型指南](https://nodejs.org/learn/concurrency/comparing-nodejs-concurrency-models#choosing-between-them)

## 子进程 `node:child_process`

### 四种启动子进程的方法

需要在 Node.js 中运行 shell 命令、可执行文件或其他语言的脚本时，可以使用 `child_process`。它也能启动一个独立运行、内存与父进程隔离的 Node.js 进程，再通过标准输入输出（stdio）或进程间通信（IPC）与它交互。[Node.js 官方子进程指南](https://nodejs.org/learn/concurrency/comparing-nodejs-concurrency-models#child-process)

| 方法 | 工作方式 | 适用场景 |
| --- | --- | --- |
| `spawn()` | 以流的方式提供 `stdout` 和 `stderr` | 长时间运行、输出量大或需要边运行边读取输出的程序 |
| `exec()` | 通过 shell 执行命令，将 `stdout` 和 `stderr` 缓冲后一次性交给回调 | 执行耗时短、输出量小的命令 |
| `execFile()` | 默认直接启动可执行文件，逐项传入参数并缓冲输出 | 已知要运行的可执行文件，且只需收集少量输出 |
| `fork()` | 基于 `spawn()` 启动另一个 Node.js 进程，并建立 IPC 通道 | Node.js 父子进程相互发送消息 |

用 `spawn()` 启动 CLI 并连接标准输入输出，了解 `execFile()` 和 `fork()` 的用途。练习读取输出、处理退出码和结束子进程。

### `ChildProcess` 常用 API

直接调用 `exec()`、`execFile()`、`spawn()` 或 `fork()` 时，返回的都是 `ChildProcess` 实例。启动方式和标准流配置决定了实例上有哪些流可读写。[Node.js `ChildProcess` 文档](https://nodejs.org/api/child_process.html#class-childprocess)

#### 属性

| 属性 | 用途 |
| --- | --- |
| `child.pid` | 子进程的进程 ID。启动失败时为 `undefined`。 |
| `child.stdin` | 可写流。父进程用 `write()` 发送数据，用 `end()` 关闭输入。 |
| `child.stdout`、`child.stderr` | 可读流。父进程可以用 `.pipe()` 转发，或监听 `'data'` 分块读取。 |
| `child.stdio` | 按文件描述符排列的流数组。索引 `0`、`1`、`2` 分别对应 `stdin`、`stdout`、`stderr`。 |
| `child.exitCode`、`child.signalCode` | 分别记录退出码和终止进程的信号。运行期间两者都为 `null`。自行退出时看 `exitCode`，被信号终止时看 `signalCode`。 |
| `child.killed` | 表示 `child.kill()` 是否已成功发送信号。要确认进程已经结束，可以监听 `'exit'` 或 `'close'`。 |
| `child.connected` | 表示父子进程之间的 IPC 通道是否还可以收发消息。 |

对 `spawn()` 或 `fork()` 使用 `stdio` 选项时，父进程可直接读写通过管道连接的标准流；设为 `'inherit'` 或 `'ignore'` 的那一路没有对应的可读写流。`exec()` 和 `execFile()` 会收集输出，如果只需要最终结果，可以直接从回调取得 `stdout` 和 `stderr`。[Node.js `options.stdio` 文档](https://nodejs.org/api/child_process.html#optionsstdio)

#### 方法

| 方法 | 用途 |
| --- | --- |
| `child.kill([signal])` | 给子进程发送信号，默认是 `'SIGTERM'`。返回值表示信号是否发送成功。 |
| `child.on(event, listener)`、`child.once(event, listener)` | 注册事件监听器，`once()` 只执行一次。常见的事件和参数见[子进程事件](#子进程事件)。 |
| `child.unref()`、`child.ref()` | 解除或恢复子进程句柄对父进程事件循环的引用。调用 `unref()` 后，父进程可以在其他活跃资源都结束时先退出。 |
| `child.send(message)`、`child.disconnect()` | 通过 IPC 发送消息或关闭 IPC 通道。适用于 `fork()` 等已建立 IPC 通道的子进程，可以用 `child.connected` 查看通道是否仍然连通。 |

#### 子进程事件

| 事件 | 监听函数签名 | 触发时机 |
| --- | --- | --- |
| `'spawn'` | `() => void` | 子进程成功启动后触发。它只表示启动成功，命令之后仍可能以非零状态码退出。 |
| `'error'` | `(error: Error) => void` | 子进程启动失败、无法向它发送终止信号，或通过 `AbortSignal` 取消等情况。 |
| `'exit'` | `(code: number \| null, signal: string \| null) => void` | 子进程退出时触发，此时标准流可能仍然打开。 |
| `'close'` | `(code: number \| null, signal: string \| null) => void` | 子进程结束且标准流都已关闭后触发。要等输出收尾，就用这个事件。 |
| `'message'` | `(message: unknown, sendHandle?: Handle) => void` | `fork()` 等方式建立 IPC 通道后，子进程调用 `process.send(message)` 时，父进程在 `child` 上收到此事件。第二个参数是随消息传递的可选句柄，例如套接字。 |
| `'disconnect'` | `() => void` | IPC 通道关闭时触发。此后 `child.connected` 为 `false`，父子进程无法继续通过该通道收发消息。 |

`'message'` 是双向通信的一部分。子进程用 `process.send()` 发给父进程，父进程用 `child.on('message', listener)` 接收。反过来，父进程用 `child.send()` 发给子进程，子进程用 `process.on('message', listener)` 接收。[Node.js `'message'` 事件文档](https://nodejs.org/api/child_process.html#event-message)

对于已经成功启动的子进程，自行退出时 `code` 是退出码，`signal` 为 `null`。如果进程被信号终止，`code` 为 `null`，`signal` 是信号名，例如 `'SIGTERM'`。启动失败时，具体原因从 `'error'` 监听函数收到的 `error` 获取。[Node.js 子进程事件文档](https://nodejs.org/api/child_process.html#class-childprocess)

**直接调用 `spawn()` 或 `fork()` 时，应当处理 `'error'`。** 例如，可执行文件找不到时，`child` 会发出带 `ENOENT` 的 `'error'`。如果没有监听器，Node.js 会抛出这个错误，通常会导致父进程退出。`exec()` 和 `execFile()` 内部会监听子进程的 `'error'`，通常处理回调的 `error` 或 Promise 的拒绝即可。命令以非零状态码退出会通过 `'exit'` 和 `'close'` 的 `code` 报告。[子进程事件文档](https://nodejs.org/api/child_process.html#class-childprocess) · [EventEmitter 错误事件](https://nodejs.org/api/events.html#error-events)

**启动失败时，`'close'` 仍会在 `'error'` 之后触发，通常没有 `'exit'`。** 启动成功后，通常是 `'exit'` 先于 `'close'`。如果运行中因发送信号失败之类的问题触发了 `'error'`，子进程可能还在运行，`'close'` 仍需等进程结束且标准流关闭。可以在 `'error'` 里报告具体错误，在 `'close'` 里统一收尾，避免两个处理器重复收尾。[Node.js `'close'` 与 `'error'` 事件文档](https://nodejs.org/api/child_process.html#event-close)

### `exec()`

#### 调用签名

```text
exec(command[, options][, callback]) → ChildProcess
callback(error, stdout, stderr)
```

`command` 是交给 shell 执行的命令字符串。`exec()` 会立即返回 `ChildProcess`，随后通过回调提供命令的执行结果。[Node.js `exec()` 文档](https://nodejs.org/api/child_process.html#child_processexeccommand-options-callback)

#### `exec()` 的 `options`

`exec()` 的 `shell` 选项接受 shell 路径字符串。默认在 Unix 上用 `/bin/sh`，在 Windows 上用 `process.env.ComSpec` 指定的命令解释器。[Node.js `exec()` 文档](https://nodejs.org/api/child_process.html#child_processexeccommand-options-callback)

##### 共用选项

以下选项也适用于 `execFile()`。

| 选项 | 用途 | 默认行为 |
| --- | --- | --- |
| `cwd` | 设置子进程的工作目录，可以传路径或 `file:` URL | 使用 `process.cwd()` |
| `env` | 指定子进程的环境变量。要在继承的基础上增改变量，可以传 `{ ...process.env, LANG: 'C' }` | 使用 `process.env` |
| `encoding` | 设置 `stdout` 和 `stderr` 的解码方式。设为 `'buffer'` 可拿到原始字节 | `'utf8'` |
| `maxBuffer` | 限制每个输出流可缓冲的字节数。超出上限会终止子进程并截断输出 | 每个流 1 MiB |
| `timeout` | 设置等待时间，单位为毫秒。超时后向子进程发送 `killSignal` | `0`，不限时 |
| `killSignal` | 设置超时或取消时向子进程发送的信号 | `'SIGTERM'` |
| `signal` | 传入 `AbortController` 的 `signal`，调用 `abort()` 可取消执行 | 省略时不使用 `AbortSignal` |
| `uid`、`gid` | 在支持的平台指定子进程的用户 ID 和组 ID | 使用当前进程的用户和组 |
| `windowsHide` | 隐藏 Windows 下通常会为子进程创建的控制台窗口 | `false` |

例如，`exec('node --version', { timeout: 5_000 }, callback)` 会在执行超过 5 秒时向子进程发送终止信号。[Node.js `exec()` 选项](https://nodejs.org/api/child_process.html#child_processexeccommand-options-callback) · [Node.js `execFile()` 选项](https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback)

#### 示例

用 `exec()` 执行 `node --version`。命令结束后，回调从 `stdout` 读出版本号。

```js
import { exec } from 'node:child_process';

exec('node --version', (error, stdout) => {
	if (error) {
		console.error(error.message);
		process.exitCode = 1;
		return;
	}

	console.log(stdout.trim());
});
```

#### 输出缓冲与适用场景

`exec()` 会在内存中分别缓冲标准输出 `stdout` 和标准错误 `stderr`，等命令结束后再把收集到的输出交给回调。`maxBuffer` 默认限制每个流最多缓冲 1 MiB（1,048,576 字节）。任一流超过上限，Node.js 就会终止子进程、截断输出，并通过回调返回错误。[Node.js `maxBuffer` 文档](https://nodejs.org/api/child_process.html#maxbuffer-and-unicode)

因此，`exec()` 适合执行输出少且可预期的简单命令，例如查看版本号。输出量大、难以预估，或需要边执行边处理输出时，用 `spawn()` 流式读取。

#### 用 `async/await` 调用

`exec()` 本身就是异步的。它实现了 `exec[util.promisify.custom]`，所以 `promisify(exec)` 会返回这个定制的 Promise 版本。命令成功时，`await` 得到的结果对象 `res` 包含 `stdout` 和 `stderr`。命令失败时，Promise 以 `error` 拒绝，`error` 对象也会附带已收集的 `stdout` 和 `stderr`，因此两条路径都可以解构这两个字段。输出仍然受 `maxBuffer` 限制。[Node.js `exec()` 文档](https://nodejs.org/api/child_process.html#child_processexeccommand-options-callback) · [自定义 `promisify` 文档](https://nodejs.org/api/util.html#custom-promisified-functions)

```js
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

try {
	const res = await execAsync('node --version');
	const { stdout, stderr } = res;
	if (stdout) console.log(stdout.trimEnd());
	if (stderr) console.error(stderr.trimEnd());
} catch (error) {
	const { stdout, stderr } = error;
	if (stdout) console.log(stdout.trimEnd());
	console.error(stderr ? stderr.trimEnd() : error.message);
	process.exitCode = 1;
}
```

把命令换成 `node -e "console.log('partial result'); console.error('failed'); process.exitCode = 1"`，就能看到 `catch` 从 `error` 里读出 `partial result` 和 `failed`。需要同步等待时，可以用会阻塞事件循环的 `execSync()`。

#### 写入标准输入 `stdin`

`exec()` 返回的 `ChildProcess` 提供了可写流 `child.stdin`。父进程可以用 `child.stdin.write()` 分次发送数据，发完后调用 `child.stdin.end()`。如果只有一段数据，直接调用 `child.stdin.end(data)` 就能写入并关闭输入，让子进程读到 EOF。对于等到 EOF 才退出的命令，只调用 `write()` 会让命令继续等待，回调也会继续等命令结束。[Node.js `subprocess.stdin` 文档](https://nodejs.org/api/child_process.html#subprocessstdin)

下面的子进程会把标准输入原样写回标准输出。`exec()` 仍然会缓冲输出，命令结束后，回调才拿到 `stdout`。

```js
import { exec } from 'node:child_process';

const child = exec('node -e "process.stdin.pipe(process.stdout)"', (error, stdout) => {
	if (error) throw error;
	console.log(stdout.trimEnd()); // hello
});

child.stdin.end('hello\n');
```

沿用上一节的 `execAsync = promisify(exec)` 时，Promise 的 `child` 属性就是对应的 `ChildProcess`。先通过 `pending.child.stdin` 写完输入，再 `await pending`。[Node.js `exec()` 文档](https://nodejs.org/api/child_process.html#child_processexeccommand-options-callback)

```js
const pending = execAsync('node -e "process.stdin.pipe(process.stdout)"');
pending.child.stdin.end('hello\n');

const { stdout } = await pending;
console.log(stdout.trimEnd()); // hello
```

#### 用 `cat` 观察 `stdin` 等待

在 macOS 或 Linux 上，直接运行 `cat` 会让它从标准输入读取数据，并把读到的内容写到标准输出。只要 `child.stdin` 保持打开，即使父进程一直没写入数据，`cat` 也会继续等待，`exec()` 的回调也还没到执行时机。

```js
import { exec } from 'node:child_process';

const child = exec('cat', (error, stdout) => {
	if (error) throw error;
	process.stdout.write(stdout); // hello from stdin
});

child.stdin.write('hello from stdin\n');
child.stdin.end();
```

`write()` 发送一行文本，`end()` 让 `cat` 读到 EOF 并退出，回调这时才拿到缓冲的 `stdout`。只调用 `end()` 也能让 `cat` 退出，此时 `stdout` 是空字符串。

### `execFile()`

#### 调用签名

```text
execFile(file[, args][, options][, callback]) → ChildProcess
callback(error, stdout, stderr)
```

`file` 是要启动的**可执行文件名或路径**。直接写文件名（如 `'node'`）时，Node.js 会按用于启动子进程的 `PATH` 查找可执行文件。也可以直接传相对路径（如 `'./bin/tool'`）或绝对路径（如 `process.execPath`，即当前 Node.js 的可执行文件路径）。命令参数写在 `args` 字符串数组里，每项是一个独立的参数。例如，查询版本可以调用 `execFile('node', ['--version'], callback)`。[Node.js `execFile()` 文档](https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback)

`execFile()` 和 `exec()` 都会立即返回 `ChildProcess`，分别缓冲 `stdout` 和 `stderr`，并在进程结束后把结果交给回调。两者的 `maxBuffer` 默认都是每个流 1 MiB。启动方式不同。`exec()` 把整条命令字符串交给 shell 解析，`execFile()` 默认直接启动指定的可执行文件，并原样传递数组里的参数。因此，用默认设置时，`|` 和 `>` 等符号作为参数传给程序，由程序自己处理。[Node.js `exec()` 与 `execFile()` 文档](https://nodejs.org/api/child_process.html#asynchronous-process-creation)

#### `execFile()` 的 `options`

`execFile()` 支持前面的[共用选项](#共用选项)。例如，`execFile('node', ['--version'], { timeout: 5_000 }, callback)` 把参数数组放在第二个位置，把选项对象放在第三个位置。

- `shell` 默认为 `false`，直接启动可执行文件。设为 `true` 时使用平台默认的 shell，也可以传 shell 路径字符串来指定解释器。
- `windowsVerbatimArguments` 默认是 `false`。在 Windows 上设为 `true` 时，Node.js 会关闭对命令行参数的自动加引号和转义。Unix 忽略这一选项。[Node.js `execFile()` 文档](https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback)

#### 示例

**执行 `cat`。** 在 macOS 或 Linux 上，`execFile('cat', callback)` 会从 `PATH` 查找并启动 `cat`。这里省略 `args`，所以 `cat` 从标准输入读取。调用 `child.stdin.end(data)` 写入数据并发送 EOF，`cat` 退出后，回调拿到缓冲的输出。

```js
import { execFile } from 'node:child_process';

const child = execFile('cat', (error, stdout) => {
	if (error) throw error;
	process.stdout.write(stdout); // hello from stdin
});

child.stdin.end('hello from stdin\n');
```

**执行 `node --version`。** 把 `'node'` 作为可执行文件名，把 `'--version'` 作为 `args` 数组中的一个参数传入。

```js
import { execFile } from 'node:child_process';

execFile('node', ['--version'], (error, stdout) => {
	if (error) throw error;
	console.log(stdout.trimEnd());
});
```

**直接执行 `./child.js`。** 在 macOS 或 Linux 上，把下面的脚本保存为 `child.js`。第一行是 shebang，指定通过 `/usr/bin/env` 从 `PATH` 找到 `node` 来解释脚本。

```js
#!/usr/bin/env node

process.stdout.write('hello from stdout\n');
process.stderr.write('hello from stderr\n');
```

在同一目录运行 `chmod +x ./child.js`，给脚本添加执行权限。然后把下面的代码保存为 `parent.mjs`，在该目录运行 `node parent.mjs`。

```js
import { execFile } from 'node:child_process';

execFile('./child.js', (error, stdout, stderr) => {
	if (error) throw error;
	process.stdout.write(stdout);
	process.stderr.write(stderr);
});
```

`execFile()` 根据相对路径直接启动 `child.js`，回调分别拿到两路输出。这个脚本虽然写入了 `stderr`，但仍以状态码 `0` 正常退出，所以回调里的 `error` 是 `null`。

#### 用 `async/await` 调用

`execFile()` 本身就是异步的，也实现了 `execFile[util.promisify.custom]`。`promisify(execFile)` 得到的 Promise 版本在成功时返回包含 `stdout` 和 `stderr` 的结果对象，在失败时把这两个字段附加到 `error` 上。两条路径都可以解构这两个字段。[Node.js `execFile()` 文档](https://nodejs.org/api/child_process.html#child_processexecfilefile-args-options-callback)

```js
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

try {
	const res = await execFileAsync(process.execPath, ['--version']);
	const { stdout, stderr } = res;
	if (stdout) console.log(stdout.trimEnd());
	if (stderr) console.error(stderr.trimEnd());
} catch (error) {
	const { stdout, stderr } = error;
	if (stdout) console.log(stdout.trimEnd());
	console.error(stderr ? stderr.trimEnd() : error.message);
	process.exitCode = 1;
}
```

### `spawn()`

#### 调用签名

```text
spawn(command[, args][, options]) → ChildProcess
```

`command` 是可执行文件名或路径，`args` 是逐项传给程序的字符串数组。`spawn()` 会立即返回 `ChildProcess`。默认可以通过 `child.stdin` 写入，通过 `child.stdout` 和 `child.stderr` 边运行边读取。父进程通过事件观察启动失败、退出和标准流关闭。[Node.js `spawn()` 文档](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options)

#### `spawn()` 的 `options`

`spawn()` 也支持[共用选项](#共用选项)中的 `cwd`、`env`、`uid`、`gid`、`windowsHide`、`signal`、`timeout` 和 `killSignal`。省略 `timeout` 时没有时间限制。下面几项控制标准流和启动方式。[Node.js `spawn()` 选项](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options)

| 选项 | 用途 | 默认行为 |
| --- | --- | --- |
| `stdio` | 配置子进程的 `stdin`、`stdout` 和 `stderr`，也能配置额外的文件描述符 | `['pipe', 'pipe', 'pipe']` |
| `shell` | 设为 `true` 时通过平台默认 shell 启动，也可以传 shell 路径 | `false`，直接启动可执行文件 |
| `detached` | 让子进程可以独立于父进程运行，具体行为随平台而异 | `false` |
| `argv0` | 指定传给子进程的 `argv[0]` | 使用 `command` |
| `windowsVerbatimArguments` | 在 Windows 上设为 `true` 时关闭参数的自动加引号和转义 | 通常为 `false`，通过 `cmd.exe` 运行时会自动启用 |

`stdio` 可以写成一个字符串，也可以用数组按 `stdin`、`stdout`、`stderr` 的顺序分别设置。`'pipe'` 让父进程通过 `child` 上的流读写，`'inherit'` 让子进程沿用父进程对应的标准流，`'ignore'` 则丢弃输出或让子进程读到空输入。例如，`['ignore', 'pipe', 'inherit']` 让父进程读取 `stdout`，同时让子进程把 `stderr` 直接写到父进程的标准错误流。[Node.js `options.stdio` 文档](https://nodejs.org/api/child_process.html#optionsstdio)

`spawn()` 通过流提供输出，读取时可以用 `child.stdout.setEncoding('utf8')` 解码。接收端可以边读边处理，无需设置 `encoding` 或 `maxBuffer` 选项。[Node.js `spawn()` 文档](https://nodejs.org/api/child_process.html#child_processspawncommand-args-options)

#### 示例

用当前 Node.js 可执行文件启动一段脚本。子进程先输出 `first`，稍后再输出 `second`。父进程把两路输出分别接到自己的标准输出和标准错误流，数据一到就会转发。

```js
import { spawn } from 'node:child_process';

const script = `
	process.stderr.write('child started\\n');
	process.stdout.write('first\\n');
	setTimeout(() => process.stdout.write('second\\n'), 200);
`;

const child = spawn(process.execPath, ['-e', script], {
	stdio: ['ignore', 'pipe', 'pipe'],
});

child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);

child.on('error', (error) => {
	console.error(error.message);
	process.exitCode = 1;
});

child.on('close', (code) => {
	if (code !== 0) process.exitCode = 1;
});
```

另一个示例见[流笔记中用 `pipeline()` 连接子进程](/blog/nodejs-apis/modules/stream#用一条-pipeline-连接子进程)。

### `fork()`

#### 调用签名

```text
fork(modulePath[, args][, options]) → ChildProcess
```

`modulePath` 是子进程要执行的 Node.js 模块，可以传文件路径或 `file:` URL。`args` 是传给模块的字符串参数，可以在子进程里用 `process.argv.slice(2)` 读取。`fork()` 会启动一个新的 Node.js 进程，返回 `ChildProcess`，并自动建立 IPC 通道。[Node.js `fork()` 文档](https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options)

#### `fork()` 的 `options`

| 选项 | 用途 | 默认行为 |
| --- | --- | --- |
| `execPath` | 指定用来启动子进程的 Node.js 可执行文件 | `process.execPath` |
| `execArgv` | 传给 Node.js 本身的启动选项，例如 `['--trace-warnings']`。`args` 则传给子进程的模块 | `process.execArgv` |
| `silent` | 设为 `true` 时，通过管道连接子进程的 `stdin`、`stdout` 和 `stderr` | `false`，子进程继承父进程的标准流 |
| `stdio` | 配置标准流，优先于 `silent`。使用数组时，必须恰好包含一个 `'ipc'`，例如 `['ignore', 'pipe', 'inherit', 'ipc']` | 由 `silent` 决定三路标准流的连接方式，另外保留 IPC 通道 |
| `serialization` | 设置 IPC 消息的序列化方式。`'advanced'` 支持 `Map`、`Set`、`BigInt` 等 JSON 无法直接表示的值 | `'json'` |

`fork()` 也支持[共用选项](#共用选项)中的 `cwd`、`env`、`uid`、`gid`、`windowsHide`、`signal`、`timeout`、`killSignal`，以及 `spawn()` 小节介绍的 `detached` 和 `windowsVerbatimArguments`。[Node.js `fork()` 选项](https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options) · [高级序列化](https://nodejs.org/api/child_process.html#advanced-serialization)

#### 示例：父子进程双向通信

把 `parent.mjs` 和 `child.mjs` 保存到同一目录，然后运行 `node parent.mjs`。父进程用 `child.send()` 发送 `ping`，子进程用 `process.on()` 或 `process.once()` 接收，再用 `process.send()` 回复 `pong`。父进程收到回复后关闭 IPC 通道。

`parent.mjs`

```js
import { fork } from 'node:child_process';

const child = fork(new URL('./child.mjs', import.meta.url));

child.on('error', (error) => {
	console.error(error.message);
	process.exitCode = 1;
});

child.once('message', (message) => {
	console.log('父进程收到', message);
	child.disconnect();
});

child.send({ type: 'ping', id: 1 });
```

`child.mjs`

```js
process.once('message', (message) => {
	console.log('子进程收到', message);
	process.send({ type: 'pong', id: message.id });
});
```

父子进程各打印一条消息，`pong` 带回相同的 `id`。`send()` 发送的是 IPC 消息，示例里的 `console.log()` 则写入各自的标准输出。[Node.js `subprocess.send()` 文档](https://nodejs.org/api/child_process.html#subprocesssendmessage-sendhandle-options-callback)

#### 多个子进程之间通信

`fork()` 为每个子进程建立一条连到父进程的 IPC 通道。同一个父进程启动 A 和 B 时，可以由父进程转发消息。A 用 `process.send()` 发出带 `to: 'B'` 的消息，父进程找到 B 对应的 `ChildProcess`，再用 `child.send()` 转发。转发时的 `from` 由父进程根据收到消息的通道填写。[Node.js `fork()` 文档](https://nodejs.org/api/child_process.html#child_processforkmodulepath-args-options)

把下面两个文件保存到同一目录，然后运行 `node route.mjs`。父进程用同一份脚本启动 A 和 B。A 向 B 发 `ping`，B 向 A 回 `pong`，两条消息携带同一个 `id`。父进程收到 A 对这次往返的完成通知后关闭 IPC 通道。

`route.mjs`

```js
import { fork } from 'node:child_process';

const modulePath = new URL('./peer.mjs', import.meta.url);
const children = new Map(['A', 'B'].map((name) => [name, fork(modulePath, [name])]));

function disconnectChildren() {
	for (const child of children.values()) {
		if (child.connected) child.disconnect();
	}
}

for (const [from, child] of children) {
	child.on('error', (error) => {
		console.error(error.message);
		process.exitCode = 1;
		disconnectChildren();
	});

	child.on('message', ({ type, to, id }) => {
		if (type === 'done' && from === 'A' && id === 1) {
			disconnectChildren();
			return;
		}

		const recipient = children.get(to);
		if (recipient?.connected) recipient.send({ type, from, id });
	});
}

children.get('A').send({ type: 'start', id: 1 });
```

`peer.mjs`

```js
const name = process.argv[2];

process.on('message', ({ type, from, id }) => {
	if (type === 'start') {
		process.send({ type: 'ping', to: 'B', id });
	} else if (type === 'ping') {
		console.log(`${name} 收到 ${from} 的 ping`);
		process.send({ type: 'pong', to: from, id });
	} else if (type === 'pong') {
		console.log(`${name} 收到 ${from} 的 pong`);
		process.send({ type: 'done', id });
	}
});
```

运行后依次打印 `B 收到 A 的 ping` 和 `A 收到 B 的 pong`。如果子进程只是分别执行父进程分配的任务，可以让它们各自把结果返回父进程，由父进程决定下一步交给谁。需要确认某个子进程已处理消息时，让它带着同一个 `id` 回复结果。`send()` 的回调表示发送结果，调用回调时接收方可能还没收到消息。[Node.js `subprocess.send()` 文档](https://nodejs.org/api/child_process.html#subprocesssendmessage-sendhandle-options-callback)

## 工作线程 `node:worker_threads`

用 `Worker` 把 CPU 密集计算放到工作线程，通过 `postMessage()` 传递参数和结果，并处理工作线程退出。

示例见 [Buffer 笔记中用 `SharedArrayBuffer` 让工作线程共享内存](/blog/nodejs-apis/modules/buffer#sharedarraybuffer)。

### `Worker` 构造函数

```text
new Worker(filename[, options]) → Worker
```

`filename` 可以是绝对路径、以 `./` 或 `../` 开头的相对路径，或 `file:` / `data:` URL。相对路径以 `process.cwd()` 为基准。在 ES 模块里，`new URL('./worker.mjs', import.meta.url)` 可以用当前模块所在的目录定位脚本。传入字符串并设置 `eval: true` 时，字符串会作为 JavaScript 代码执行。[Node.js `Worker` 构造函数文档](https://nodejs.org/api/worker_threads.html#new-workerfilename-options)

#### `Worker` 的 `options`

| `options` | 用途 |
| --- | --- |
| `workerData` | 指定工作线程启动时拿到什么。工作线程从 `node:worker_threads` 导入 `workerData` 来读取。 |
| `transferList` | 指定哪些资源要交给工作线程使用。要交过去的对象仍然放在 `workerData` 里，再把同一对象列进 `transferList`。传入 `MessagePort` 时必须这样做。 |
| `argv` | 把参数转成字符串并追加到工作线程的 `process.argv`。 |
| `execArgv` | 指定工作线程的 Node.js 启动选项。省略时继承创建线程的选项，传 `[]` 可以清空继承的选项。 |
| `env` | 设置工作线程初始的 `process.env`。默认使用创建线程环境变量的副本，设为 `SHARE_ENV` 可以共享环境变量。 |
| `eval` | 设为 `true` 时把字符串形式的 `filename` 当作代码执行，默认为 `false`。 |
| `stdin` | 设为 `true` 时，创建线程可以通过 `worker.stdin` 写入工作线程的标准输入。 |
| `stdout`、`stderr` | 对应项设为 `true` 时，关闭该路输出向创建线程标准流的自动转发，改由调用方读取 `worker.stdout` 或 `worker.stderr`。 |
| `name` | 为工作线程设置便于调试和辨认的名字。 |
| `resourceLimits` | 限制该线程的 V8 堆、代码区和栈，可设置 `maxOldGenerationSizeMb`、`maxYoungGenerationSizeMb`、`codeRangeSizeMb`、`stackSizeMb`。这些限制只覆盖 JS 引擎资源，`ArrayBuffer` 等外部内存另计。 |
| `trackUnmanagedFds` | 跟踪通过 `fs.open()` 打开的原始文件描述符，并在线程退出时关闭仍然打开的描述符，默认为 `true`。 |

**结构化克隆会给工作线程复制一份数据。** 普通对象和数组可以复制，线程各自修改自己的副本。函数可能引用创建时作用域里的变量，结构化克隆会拒绝函数并抛出 `DataCloneError`。通常让工作线程自己导入函数，主线程只传任务名和参数，例如 `{ task: 'square', args: [7] }`。传源码字符串只能重新创建函数，原来的闭包不会跟过去。[结构化克隆规范](https://html.spec.whatwg.org/multipage/structured-data.html#structuredserializeinternal)

**数组和普通对象可以做结构化克隆。** 把数组或普通对象本身放进 `transferList` 会抛出 `DataCloneError`。工作线程会得到主线程传入的 `workerData` 的副本，其中列在 `transferList` 里的对象按转移处理。以 `workerData: [42, buffer]` 搭配 `transferList: [buffer]` 为例，工作线程拿到的新数组第一项是 `42`，第二项是接管了原有字节内存的 `ArrayBuffer`。主线程原数组的第二项仍指向原来的 `ArrayBuffer` 对象，它的内存已转走，`byteLength` 变成了 `0`。`MessagePort` 也可以转移，工作线程接手后就能用它收发消息。[Node.js 消息传递文档](https://nodejs.org/api/worker_threads.html#portpostmessagevalue-transferlist)

##### 示例：复制配置，转移缓冲区

把下面两个文件存到同一目录，运行 `node data-main.mjs`。`workerData` 同时传入配置对象和缓冲区，`transferList` 只列出缓冲区。

`data-main.mjs`

```js
import { Worker } from 'node:worker_threads';

const config = { count: 1 };
const buffer = new ArrayBuffer(8);
const worker = new Worker(new URL('./data-worker.mjs', import.meta.url), {
	workerData: { config, buffer },
	transferList: [buffer],
});

worker.once('message', (result) => {
	console.log('主线程', config.count, buffer.byteLength); // 主线程 1 0
	console.log('工作线程', result.count, result.byteLength); // 工作线程 2 8
});
```

`data-worker.mjs`

```js
import { parentPort, workerData } from 'node:worker_threads';

const { config, buffer } = workerData;
config.count += 1;
parentPort.postMessage({ count: config.count, byteLength: buffer.byteLength });
```

工作线程改的是配置副本，所以主线程的 `count` 仍是 `1`。缓冲区转移后，主线程看到 `0` 字节，工作线程看到 `8` 字节。删掉 `transferList` 再运行，两个线程都会有各自的 8 字节缓冲区。

### `Worker` 实例 API

#### 属性

| 属性 | 用途 |
| --- | --- |
| `worker.threadId`、`worker.threadName` | 读取线程 ID 和线程名称。 |
| `worker.stdin` | 工作线程的标准输入，设置 `stdin: true` 后可写入。 |
| `worker.stdout`、`worker.stderr` | 工作线程的标准输出和标准错误，可作为可读流消费。 |
| `worker.resourceLimits` | 读取工作线程的 JS 引擎资源限制。 |
| `worker.performance` | 通过 `worker.performance.eventLoopUtilization()` 查看该工作线程的事件循环利用率。 |

#### 方法

| 方法 | 用途 |
| --- | --- |
| `worker.postMessage(value[, transferList])` | 向工作线程发送消息。普通值使用结构化克隆，`transferList` 用于转移 `MessagePort` 或 `ArrayBuffer` 等对象。 |
| `worker.terminate()` | 请求停止工作线程，返回一个在线程退出后解析为退出码的 Promise。 |
| `worker.unref()`、`worker.ref()` | 解除或恢复该 Worker 对创建线程事件循环的引用。调用 `unref()` 后，如果没有其他活跃资源，创建线程可以先退出。 |
| `worker.on(event, listener)`、`worker.once(event, listener)` | 注册事件监听器，`once()` 只执行一次。 |
| `worker.cpuUsage([prev])` | 异步读取工作线程的 CPU 使用数据，可以传入上一次的结果来计算差值。 |
| `worker.getHeapStatistics()`、`worker.getHeapSnapshot([options])` | 异步获取 V8 堆统计或堆快照。堆快照通过可读流返回。 |
| `worker.startCpuProfile([options])`、`worker.startHeapProfile([options])` | 启动 CPU 或堆性能分析，并取得用于结束分析的句柄。 |
| `worker[Symbol.asyncDispose]()` | 调用 `terminate()`，可用于 `await using` 的作用域清理。 |

诊断和清理相关 API 的可用版本见 [Node.js `Worker` 类文档](https://nodejs.org/api/worker_threads.html#class-worker)。

#### 事件

| 事件 | 监听函数签名 | 触发时机 |
| --- | --- | --- |
| `'online'` | `() => void` | 工作线程开始执行 JavaScript。 |
| `'message'` | `(value: unknown) => void` | 工作线程用 `parentPort.postMessage()` 发来消息。 |
| `'messageerror'` | `(error: Error) => void` | 收到的消息无法反序列化。 |
| `'error'` | `(error: unknown) => void` | 工作线程出现未捕获异常，随后终止。 |
| `'exit'` | `(exitCode: number) => void` | 工作线程停止。这是该 `Worker` 实例最后一个事件。 |

### 主线程和工作线程双向通信

主线程用 `worker.postMessage()` 发送任务，并监听 `worker` 的 `'message'` 事件接收结果。工作线程用 `parentPort` 接收任务并回复。把下面两个文件保存到同一目录，然后运行 `node main.mjs`。[Node.js `parentPort` 文档](https://nodejs.org/api/worker_threads.html#worker_threadsparentport)

`main.mjs`

```js
import { Worker } from 'node:worker_threads';

const worker = new Worker(new URL('./worker.mjs', import.meta.url));

worker.on('error', (error) => {
	console.error(error);
	process.exitCode = 1;
});

worker.once('message', ({ id, result }) => {
	console.log(`任务 ${id} 的结果是 ${result}`);
});

worker.postMessage({ id: 1, number: 7 });
```

`worker.mjs`

```js
import { parentPort } from 'node:worker_threads';

parentPort.once('message', ({ id, number }) => {
	parentPort.postMessage({ id, result: number ** 2 });
	parentPort.close();
});
```

主线程输出 `任务 1 的结果是 49`。工作线程回复时带回任务的 `id`，然后关闭端口结束这次通信。

### 两个子线程通信

用 `MessageChannel` 建立一对相连的端口。创建线程用 `workerData` 和 `transferList` 把 `port1` 交给 A，把 `port2` 交给 B。之后 A 和 B 通过各自的 `MessagePort` 直接收发消息，创建线程只负责建立通道。把下面两个文件保存到同一目录，然后运行 `node peer-main.mjs`。[Node.js `MessageChannel` 文档](https://nodejs.org/api/worker_threads.html#class-messagechannel)

`peer-main.mjs`

```js
import { MessageChannel, Worker } from 'node:worker_threads';

const { port1, port2 } = new MessageChannel();
const filename = new URL('./peer-worker.mjs', import.meta.url);

for (const [name, port] of [['A', port1], ['B', port2]]) {
	const worker = new Worker(filename, {
		workerData: { name, port },
		transferList: [port],
	});

	worker.on('error', (error) => {
		console.error(error);
		process.exitCode = 1;
	});
}
```

`peer-worker.mjs`

```js
import { workerData } from 'node:worker_threads';

const { name, port } = workerData;

port.once('message', ({ type, from }) => {
	console.log(`${name} 收到 ${from} 的 ${type}`);

	if (type === 'ping') {
		port.postMessage({ type: 'pong', from: name });
	}

	port.close();
});

if (name === 'A') {
	port.postMessage({ type: 'ping', from: name });
}
```

B 收到 A 的 `ping` 后直接回 `pong`。两端处理完各自收到的消息就关闭端口。对于已知目标线程 ID 的场景，支持 `postMessageToThread()` 的 Node.js 版本也可以按 ID 发送消息，接收线程用 `process.on('workerMessage', listener)` 监听。[Node.js `postMessageToThread()` 文档](https://nodejs.org/api/worker_threads.html#worker_threadspostmessagetothreadthreadid-value-transferlist-timeout)

### `BroadcastChannel` 广播

在同一个 Node.js 进程里，主线程和各个 Worker 可以分别用 `new BroadcastChannel(name)` 加入同名频道。一个实例调用 `postMessage(value)` 后，其他已加入的同名实例可以通过 `onmessage` 收到消息，内容在 `event.data` 里。发送实例不会收到自己的消息，后来加入的实例也收不到历史消息。用完后调用 `close()` 离开频道。Node.js 15.4.0 引入这个 API，18.0.0 起稳定。[Node.js `BroadcastChannel` 文档](https://nodejs.org/api/worker_threads.html#class-broadcastchannel-extends-eventtarget)

要给多个 Worker 发相同消息，用 `BroadcastChannel` 可以让它们按名称加入。只需要两个线程独立收发，或需要用 `transferList` 移交 `ArrayBuffer` 或 `MessagePort` 时，可以使用前一节的 `MessageChannel`。`BroadcastChannel.postMessage()` 只有消息参数。[Node.js `BroadcastChannel` 与 `MessagePort` 文档](https://nodejs.org/api/worker_threads.html#class-broadcastchannel-extends-eventtarget)

#### 主线程向子线程广播

下面的主线程等 A、B 都装好监听器，再广播一条 `hello`。`parentPort` 这里只用来报告 Worker 已就绪。把代码保存为 `broadcast.mjs`，运行 `node broadcast.mjs`。

```js
import { once } from 'node:events';
import {
	BroadcastChannel,
	Worker,
	isMainThread,
	parentPort,
	workerData,
} from 'node:worker_threads';

const channel = new BroadcastChannel('updates');

if (isMainThread) {
	const workers = ['A', 'B'].map((name) => {
		return new Worker(new URL(import.meta.url), { workerData: name });
	});

	await Promise.all(workers.map((worker) => once(worker, 'message')));
	channel.postMessage('hello');
	channel.close();
} else {
	channel.onmessage = ({ data }) => {
		console.log(`${workerData} 收到：${data}`);
		channel.close();
	};
	parentPort.postMessage('ready');
}
```

A 和 B 各收到一次 `hello`，打印顺序由线程调度决定。

#### 两组 Worker 互相广播

在支持 ES 模块的项目中，把下面两段保存为 `ab.js` 和 `cd.js`。同一个主线程用 `ab.js` 分别启动 A、B，用 `cd.js` 分别启动 C、D，并通过 `workerData` 传入各自的名字。等四个 Worker 都返回 `'ready'` 后，主线程可以用 `worker.postMessage()` 让指定 Worker 发起广播。

`ab.js`

```js
import { BroadcastChannel, parentPort, workerData } from 'node:worker_threads';

const outgoing = new BroadcastChannel('ab-to-cd');
const incoming = new BroadcastChannel('cd-to-ab');

incoming.onmessage = ({ data }) => {
	console.log(`${workerData} 收到：${data}`);
};

parentPort.on('message', (data) => outgoing.postMessage(data));
parentPort.postMessage('ready');
```

`cd.js`

```js
import { BroadcastChannel, parentPort, workerData } from 'node:worker_threads';

const outgoing = new BroadcastChannel('cd-to-ab');
const incoming = new BroadcastChannel('ab-to-cd');

incoming.onmessage = ({ data }) => {
	console.log(`${workerData} 收到：${data}`);
};

parentPort.on('message', (data) => outgoing.postMessage(data));
parentPort.postMessage('ready');
```

主线程让 A 广播时，C 和 D 都会收到，B 不会收到。反过来，让 C 广播时，A 和 B 都会收到。`parentPort` 只用来接收发起广播的指令，组间消息直接通过 `BroadcastChannel` 送达。

### `SharedArrayBuffer` 共享内存

把 `SharedArrayBuffer` 放进 `workerData` 时，两个线程各有自己的 JavaScript 对象，但它们访问的是**同一块底层内存**。工作线程写入的字节，主线程也能读到。`SharedArrayBuffer` 直接放进 `workerData` 即可，放进 `transferList` 会报错。普通 `ArrayBuffer` 在省略 `transferList` 时会复制底层字节，两个线程各自修改自己的数据。[Node.js 消息传递文档](https://nodejs.org/api/worker_threads.html#portpostmessagevalue-transferlist)

把下面两个文件保存到同一目录，运行 `node buffer-main.mjs`。两次都把初始值 `7` 交给同一段 Worker 脚本，由它把第一个字节加倍。

`buffer-main.mjs`

```js
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';

const filename = new URL('./buffer-worker.mjs', import.meta.url);

for (const BufferType of [ArrayBuffer, SharedArrayBuffer]) {
	const buffer = new BufferType(1);
	const view = new Uint8Array(buffer);
	view[0] = 7;

	const worker = new Worker(filename, { workerData: buffer });
	const [workerValue] = await once(worker, 'message');
	console.log(`${BufferType.name}：主线程 ${view[0]}，工作线程 ${workerValue}`);
}
```

`buffer-worker.mjs`

```js
import { parentPort, workerData } from 'node:worker_threads';

const view = new Uint8Array(workerData);
view[0] *= 2;
parentPort.postMessage(view[0]);
```

```text
ArrayBuffer：主线程 7，工作线程 14
SharedArrayBuffer：主线程 14，工作线程 14
```

主线程收到消息后再读自己的视图。`ArrayBuffer` 那次读到的还是原来的 `7`，因为 Worker 改的是副本。`SharedArrayBuffer` 那次读到 `14`，因为 Worker 改了两边共用的内存。如果多个线程需要同时访问同一位置，可以用 `Atomics` 协调。另见 [Buffer 笔记中两个 Worker 分段处理共享数组的示例](/blog/nodejs-apis/modules/buffer#sharedarraybuffer)。

## 多进程服务 `node:cluster`

### 工作原理

`cluster` 用 `child_process.fork()` 从主进程（primary）启动多个 Node.js 工作进程（worker）。同一个入口脚本会分别在这些进程里执行，通过 `cluster.isPrimary` 和 `cluster.isWorker` 区分角色。每个工作进程都有自己的 PID、内存和事件循环，可以在不同 CPU 核心上并行处理连接。主进程与各个工作进程通过 IPC 通信。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)

下面是 `SCHED_RR` 模式下的进程结构。主进程和两个工作进程都运行同一份 `cluster-http.mjs`，根据各自的角色执行不同分支。图中的箭头表示**新 TCP 连接**的分发方向。

```text
                         客户端
                            |
                    TCP 127.0.0.1:3000
                            |
            +--------------------------------+
            | 主进程：cluster-http.mjs       |
            | isPrimary 分支：监听并接收连接 |
            +--------------------------------+
                      /               \
                 IPC /                 \ IPC
                    /                   \
  +------------------------------+  +------------------------------+
  | 工作进程 1：cluster-http.mjs |  | 工作进程 2：cluster-http.mjs |
  | else 分支：处理 HTTP 请求    |  | else 分支：处理 HTTP 请求    |
  +------------------------------+  +------------------------------+
```

`cluster.schedulingPolicy` 决定谁接收连接。`SCHED_RR` 是 Windows 之外平台的默认策略，主进程调用 `accept` 接收连接，再通过 IPC 将连接句柄轮流分给各个工作进程。`SCHED_NONE` 下，主进程创建并共享监听套接字，工作进程直接接收连接，由操作系统决定哪个进程接到连接。[Node.js 连接分发与调度策略](https://nodejs.org/api/cluster.html#how-it-works)

### 常用属性、方法和事件

`cluster` 是模块对象。`cluster.fork()` 返回 `cluster.Worker`，它代表一个**工作进程**，并提供集群管理相关的属性和方法。[Node.js `cluster.Worker` 文档](https://nodejs.org/api/cluster.html#class-worker)

#### 属性

| 属性 | 用途 |
| --- | --- |
| `cluster.isPrimary`、`cluster.isWorker` | 判断当前进程的角色。 |
| `cluster.workers`、`cluster.worker` | 主进程用 `cluster.workers[id]` 查找工作进程，工作进程用 `cluster.worker` 取得自己的 `Worker` 对象。 |
| `cluster.settings` | 查看 `fork()` 创建工作进程时使用的设置，通过 `setupPrimary()` 修改之后创建的进程所用的设置。 |
| `cluster.schedulingPolicy` | 选择 `cluster.SCHED_RR` 或 `cluster.SCHED_NONE`。在第一次 `fork()` 或调用 `setupPrimary()` 前设置。 |
| `worker.id` | `cluster` 为每个 Worker 自动分配的整数 ID，没有公开 API 可以自行指定。Worker 存活时，主进程可以用 `cluster.workers[worker.id]` 查找它。 |
| `worker.process` | 在主进程中，它是 `child_process.fork()` 返回的 `ChildProcess` 对象，可以用来读取 PID、退出码等。在工作进程中，`cluster.worker.process` 就是当前进程的全局 `process` 对象。 |
| `worker.process.pid` | 工作进程的 PID，由操作系统分配。 |
| `worker.exitedAfterDisconnect` | 标记通过 `worker.disconnect()` 发起的主动退出，可用于决定该进程退出后是否补建。 |

例如，主进程可以写 `const worker = cluster.fork()`，再用 `worker.id` 查看集群分配的 ID、用 `worker.process.pid` 查看操作系统分配的 PID。[Node.js `worker.process` 文档](https://nodejs.org/api/cluster.html#workerprocess)

#### 方法

| 方法 | 用途 |
| --- | --- |
| `cluster.setupPrimary([settings])` | 配置后续工作进程，例如用 `exec` 指定入口脚本、用 `args` 指定传给脚本的参数。 |
| `cluster.fork([env]) → cluster.Worker` | 由主进程调用，启动一个工作进程并返回 `cluster.Worker` 实例。可选的 `env` 为工作进程追加环境变量。 |
| `cluster.disconnect([callback])` | 断开所有工作进程，等 IPC 和内部句柄关闭后调用回调。 |
| `worker.send(message[, sendHandle[, options]][, callback])` | 通过 IPC 发消息。主进程可以发给指定 worker，工作进程也可以通过 `process.send()` 发给主进程。 |
| `worker.disconnect()` | 让该工作进程停止接收新连接，等待现有服务连接结束，再断开 IPC。 |
| `worker.kill([signal])` | 结束工作进程，默认使用 `SIGTERM`。 |
| `worker.isConnected()`、`worker.isDead()` | 分别检查 IPC 是否仍然连通、工作进程是否已退出。 |

需要自定义工作进程的名称或角色时，可以调用 `cluster.fork({ WORKER_NAME: 'api-1' })`，再在工作进程里通过 `process.env.WORKER_NAME` 读取。[Node.js `cluster.fork()` 文档](https://nodejs.org/api/cluster.html#clusterforkenv)

#### 事件

下面是主进程在 `cluster` 上常用的事件。用单个 `worker` 对象监听 `'online'`、`'listening'`、`'message'`、`'disconnect'` 和 `'exit'` 时，监听函数少了表中开头的 `worker` 参数。单个 `worker` 还可以监听 `'error'`。[Node.js `cluster` 事件文档](https://nodejs.org/api/cluster.html#event-fork)

| 事件 | 监听函数参数 | 触发时机 |
| --- | --- | --- |
| `'fork'` | `(worker)` | 主进程调用 `fork()` 创建了工作进程。 |
| `'online'` | `(worker)` | 工作进程已启动并向主进程报到。 |
| `'listening'` | `(worker, address)` | 工作进程的服务开始监听。`address` 包含地址、端口和地址类型。 |
| `'message'` | `(worker, message, handle)` | 主进程收到工作进程的 IPC 消息，可选的 `handle` 是随消息传来的句柄。 |
| `'disconnect'` | `(worker)` | 与工作进程的 IPC 通道关闭。 |
| `'exit'` | `(worker, code, signal)` | 工作进程退出。自行退出时看 `code`，被信号终止时看 `signal`。 |
| `'setup'` | `(settings)` | 调用了 `cluster.setupPrimary()`。 |

`cluster` 由应用决定创建多少工作进程。工作进程退出后，如果需要继续维持原来的数量，可以在主进程的 `'exit'` 监听器里按需调用 `cluster.fork()`。[Node.js `cluster` 工作进程管理](https://nodejs.org/api/cluster.html#how-it-works)

### `cluster.fork()` 如何选择入口脚本

`cluster.fork()` 默认使用 `process.argv[1]`，也就是启动 Node.js 时指定的脚本路径。比如用 `node main.js` 启动，`main.js` 导入了 `server.js`，而 `cluster.fork()` 写在 `server.js` 里。工作进程依然会从 `main.js` 开始执行，再按 `main.js` 的代码导入 `server.js`。[Node.js `cluster.settings.exec` 文档](https://nodejs.org/api/cluster.html#clustersettings)

```text
主进程：main.js → 导入 server.js → isPrimary 为 true  → cluster.fork()
子进程：main.js → 导入 server.js → isPrimary 为 false → 启动服务
```

把入口改名为 `app.js` 并用 `node app.js` 启动，工作进程就会从 `app.js` 开始执行。想让后续创建的工作进程改为运行单独的脚本，可以在主进程中先调用 `cluster.setupPrimary({ exec: './worker.js' })`，再调用 `cluster.fork()`。[Node.js `cluster.setupPrimary()` 文档](https://nodejs.org/api/cluster.html#clustersetupprimarysettings)

### 示例：多个工作进程共享 HTTP 端口

把下面的代码保存为 `cluster-http.mjs`，运行 `node cluster-http.mjs`。这个例子启动两个工作进程，方便从响应里对比 PID。两个进程执行同一段 `listen(port, '127.0.0.1')`，默认端口是 `3000`。[Node.js 官方 HTTP 服务扩展示例](https://nodejs.org/learn/concurrency/comparing-nodejs-concurrency-models#example-scaling-an-http-server-across-cores)

```js
import cluster from 'node:cluster';
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 3000);

if (cluster.isPrimary) {
	cluster.on('listening', (worker, address) => {
		console.log(`Worker ${worker.process.pid} 正在监听 ${address.address}:${address.port}`);
	});

	for (let i = 0; i < 2; i += 1) {
		cluster.fork();
	}
} else {
	createServer((_request, response) => {
		response.end(`Worker PID: ${process.pid}\n`);
	}).listen(port, '127.0.0.1');
}
```

两个工作进程就绪后，在另一个终端多开几条独立的 TCP 连接，例如运行下面的命令。响应地址相同，返回的 PID 可以不同。分发单位是 **TCP 连接**。如果客户端用 HTTP keep-alive 在同一条连接上连续发请求，这些请求会由同一个工作进程处理。

```sh
for i in 1 2 3 4; do curl -s http://127.0.0.1:3000; done
```

同一个端口能被这两个 HTTP 服务使用，是因为 `http.Server.listen()` 最终用的是 TCP 监听。工作进程调用 `listen()` 时，会通过 IPC 把监听请求交给主进程来协调。在默认的轮询模式下，**主进程绑定这个端口，工作进程拿到的是已建立的连接**，所以每个工作进程的代码都能写同一个 `listen()`。在共享监听句柄的模式下，工作进程则从同一个监听套接字接收连接。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)

### HTTP 之外的适用场景

- **自定义 TCP 或 TLS 服务。** 例如用 `net.createServer()` 写的长连接协议服务，多个工作进程可分担同一端口上的连接处理。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)
- **WebSocket 服务。** 将不同客户端的长连接分给不同工作进程。每条连接由接入它的进程维护，跨进程的房间状态或广播需要用 IPC 或外部存储协调。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)
- **UDP 服务。** 例如接收 UDP 遥测数据。`dgram.Socket.bind()` 的 `exclusive` 默认为 `false`，允许 cluster 工作进程共享底层套接字句柄。[Node.js `dgram.Socket.bind()` 文档](https://nodejs.org/api/dgram.html#socketbindoptions-callback)
- **需要进程隔离的任务池。** 例如分批处理文件，由主进程通过 IPC 分派任务、工作进程返回结果。如何选空闲进程和处理失败任务由应用决定。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)

### 部署时怎么选 `cluster`

**如果微服务已经用容器编排平台做多副本部署，通常可以省掉应用里的 `cluster`。** 例如在 Kubernetes 上，每个 Pod 运行一个普通的 Node.js 服务进程，各自在自己的网络空间监听 `3000`。用 Deployment 管理副本数，用 Service 把流量分给这些 Pod。增加副本能利用更多 CPU，也可以把实例分布到不同节点。Node.js 官方指南也把进程管理器和编排平台列为扩展服务的方案。[Node.js 选型指南](https://nodejs.org/learn/concurrency/comparing-nodejs-concurrency-models#choosing-between-them) · [Kubernetes Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) · [Kubernetes Service](https://kubernetes.io/docs/concepts/services-networking/service/)

| 部署方式 | 谁分发连接 | 适用场景 |
| --- | --- | --- |
| 应用内使用 `cluster` | 同一台机器上，由 primary 分发连接，或由 Worker 共享监听套接字 | 单机部署，应用自己控制 Worker 的数量、重启及 IPC，需要多个进程共享一个端口 |
| 用进程管理器启动多进程 | 取决于管理器的运行模式。例如 PM2 的 cluster 模式底层使用 Node.js 的 `cluster` | 单机部署，希望把进程启动、重启和共享端口交给进程管理器。[PM2 Cluster Mode](https://pm2.keymetrics.io/docs/usage/cluster-mode/) |
| 容器多副本 | 由 Service 或前置负载均衡器把流量分给独立的服务实例 | 已经有容器编排、健康检查和滚动发布，希望独立部署、替换和扩缩实例 |

每个实例运行一个 Node.js 服务进程，是个合理的起点。普通 Node.js 进程在一个主线程上执行应用的 JavaScript，但每个容器的 CPU 配额需要按负载设置。比如 Kubernetes 的 `limits.cpu: '1'` 表示 CPU 用量上限相当于一个核心的计算能力，进程可以由操作系统调度到不同核心上。只有当单个实例分到多核、压测也表明在实例内部增加 Worker 有收益时，再考虑在每个实例里加 `cluster`。[Kubernetes CPU 资源说明](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#meaning-of-cpu)

两种多进程方案都需要考虑本地状态。比如登录会话只存进程内存时，请求换了 Worker 或 Pod 就可能读不到这份会话。需要跨实例访问的数据，可以放在共享存储中。[Node.js `cluster` 工作原理](https://nodejs.org/api/cluster.html#how-it-works)
