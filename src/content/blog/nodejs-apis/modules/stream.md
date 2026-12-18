---
title: "流模块 node:stream"
label: "node:stream"
description: "数据流、背压与关闭"
order: 9
---

## `node:stream` 简介

流把数据分成一块一块处理。程序可以一边读取文件，一边压缩并写入结果，无需等整个文件读完才开始处理。Node.js 的 `node:stream` 提供了四种流基类。

| 基类 | 作用 | Node.js 中的例子 |
| --- | --- | --- |
| `Readable`（可读流） | 从数据源取数，向消费者提供数据 | `fs.createReadStream()` |
| `Writable`（可写流） | 接收数据，交给文件、网络等目的地 | `fs.createWriteStream()` |
| `Duplex`（双工流） | 同时有可读端和可写端，两端可以独立工作 | TCP 的 `net.Socket` |
| `Transform`（转换流） | 一种双工流，根据写入端的输入产生可读端的输出 | gzip 压缩流 |

Node.js 提供了几种常见的操作方式。用可读流的实例方法 `source.pipe(destination)` 可以把数据转给可写流。用模块函数 `pipeline(source, transform, destination)` 可以连接整条链路，并统一处理完成、错误和流的清理。`node:stream/promises` 提供了可用 `await` 等待的 `pipeline()`。如果应用想自己逐块处理可读流，可以用 `for await (const chunk of source)`，它使用的是可读流的异步迭代协议。 [Node.js 文档 · 流的类型](https://nodejs.org/api/stream.html#types-of-streams) · [连接流](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-callback) · [异步迭代](https://nodejs.org/api/stream.html#readablesymbolasynciterator)

## 什么是 Readable

`Readable` 把文件、网络连接或程序生成的数据包装成同一种可读接口。写自定义流时，可以继承 `Readable` 并实现 `_read(size)`。当 Node.js 需要更多数据时，会调用这个方法。实现者通过 `this.push(buffer)` 交付数据，数据源用尽时调用 `this.push(null)`。消费者只需要决定怎样读取这些数据。 [Node.js 文档 · 实现 Readable](https://nodejs.org/api/stream.html#implementing-a-readable-stream)

## 例子：实现一个计数流

Node.js 官方文档用一个计数流演示如何实现 `Readable`。下面沿用这个例子，只生成 1 到 3，并把每个数放进一个单字节 `Buffer`。保存为 `counter.cjs`，运行 `node counter.cjs`。 [Node.js 文档 · An example counting stream](https://nodejs.org/api/stream.html#an-example-counting-stream)

```js
const { Readable } = require('node:stream');

class Counter extends Readable {
  constructor(max, options) {
    super(options);
    this.next = 1;
    this.max = max;
  }

  _read() {
    if (this.next > this.max) {
      this.push(null);
      return;
    }

    this.push(Buffer.from([this.next++]));
  }
}

const counter = new Counter(3);
counter.on('data', (chunk) => console.log(chunk));
counter.on('end', () => console.log('end'));
```

这个例子的数据源是计数器，每次 `_read()` 只交付一块。运行后会收到 `<Buffer 01>`、`<Buffer 02>` 和 `<Buffer 03>`，最后输出 `end`。如果只需要写一个简单的流，也可以用 `new Readable({ read(size) { /* 取数并 push */ } })`。这里的 `read` 是构造选项，Node.js 会把它用作实例的 `_read()` 实现。 [Node.js 文档 · `new Readable(options)`](https://nodejs.org/api/stream.html#new-streamreadableoptions)

## Readable 中的钩子

实现自定义 `Readable` 时，**必须提供 `_read(size)`**。如果用构造选项 `read(size)`，Node.js 会把它用作 `_read()`。`_construct()` 和 `_destroy()` 可按需实现。这些钩子由 Node.js 调用。

| 钩子 | 什么时候调用 | 实现者要做什么 |
| --- | --- | --- |
| `_construct(callback)` | 可选。构造函数返回后，Node.js 安排调用一次；完成前会延后 `_read()` 和 `_destroy()` | 初始化资源，例如打开文件。成功调用 `callback()`，失败调用 `callback(err)` |
| `_read(size)` | `read()` 判断需要补充数据、且当前允许发起读取时调用。监听 `'data'` 或 `'readable'`、`resume()`、`pipe()`、异步迭代等操作，也能通过内部的读取过程走到这里 | 从数据源取数，再用 `push(buffer)` 交付。到达 EOF 时用 `push(null)`，读取失败时用 `destroy(err)` |
| `_destroy(err, callback)` | 调用 `destroy([err])` 时进入销毁流程。默认启用 `autoDestroy`，流正常读完后也会进入这条流程 | 按需清理底层资源，再调用 `callback(err)` 或传回清理错误 |

一次 `read()` 可以只消费已有的缓冲，不必发起新的 `_read()`。`push()` 交付数据以后也可能安排下一次读取。读取与补读的衔接见 [Readable 的流动模式](#readable-的流动模式)。 [Node.js 文档 · `_construct()`](https://nodejs.org/api/stream.html#readable_constructcallback) · [`_read()`](https://nodejs.org/api/stream.html#readable_readsize) · [`_destroy()`](https://nodejs.org/api/stream.html#readable_destroyerr-callback)

## Readable 的属性

### `highWaterMark`

`highWaterMark` 是**可读缓冲区的背压阈值**。`read()` 用它判断取走本次数据后是否需要预取，`push()` 用它判断当前要不要暂停推入。整块数据入队时可以超过阈值。例如，阈值为 2 字节时，一次推入 3 字节仍会把这 3 字节放进缓冲区，同时返回 `false`。 [Node.js 文档 · 缓冲](https://nodejs.org/api/stream.html#buffering)

Node.js v24 中，普通字节流默认是 **64 KiB**（Windows 上是 **16 KiB**），对象模式默认是 **16 个对象**。`getDefaultHighWaterMark(false)` 和 `getDefaultHighWaterMark(true)` 分别返回当前的字节流和对象模式默认值。要查看某个实例实际使用的阈值，读 `source.readableHighWaterMark`。 [Node.js 文档 · 默认阈值](https://nodejs.org/api/stream.html#streamgetdefaulthighwatermarkobjectmode) · [Node.js v24 源码 · 默认值](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/state.js)

| 设置方式 | 对阈值的影响 |
| --- | --- |
| 构造选项 `highWaterMark` | 创建实例时指定，例如 `new Counter(3, { highWaterMark: 2 })`。计数流会把选项传给 `super(options)` |
| 直接给 `source.readableHighWaterMark` 赋值 | 这个属性只有 getter，赋值不会改变阈值。v24 内部的 `source._readableState.highWaterMark` 可以赋值，但它属于私有实现 |
| 调用 `source.read(size)` | 在 v24 中，如果有效的 `size` 大于当前阈值，Node.js 会把阈值上调到大于或等于 `size` 的最小 2 的幂。较小的 `size` 不会调低阈值 |
| `setDefaultHighWaterMark(objectMode, value)` | 修改后续采用默认值的流所使用的阈值，现有实例保留各自的阈值 |

下面先让实际缓冲量超过阈值，再通过一次主动读取观察阈值如何从 2 上调到 8。 [Node.js 文档 · 构造选项](https://nodejs.org/api/stream.html#new-streamreadableoptions) · [Node.js v24 源码 · 阈值 getter](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1700-L1706) · [Node.js v24 源码 · `read(size)` 上调阈值](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L627-L685) · [Node.js 文档 · 设置默认值](https://nodejs.org/api/stream.html#streamsetdefaulthighwatermarkobjectmode-value)

```js
const { Readable } = require('node:stream');

const source = new Readable({
  highWaterMark: 2,
  read() {},
});

console.log(source.push(Buffer.from([1, 2, 3]))); // false
console.log(source.readableHighWaterMark);         // 2
console.log(source.readableLength);                // 3

console.log(source.read(5));                       // null，暂时凑不够 5 字节
console.log(source.readableHighWaterMark);         // 8
```

### `readableLength`

当前缓冲区中所有 chunk 的数据总量。普通字节流按字节数计，对象模式按排队的值的个数计。字节流调用 `setEncoding()` 后，按解码后字符串的 `.length` 计，单位是 UTF-16 码元。

### `readableObjectMode`

当前流是否使用对象模式。在对象模式下，一个 `Buffer` 也只算一个值。

### `readableFlowing`

流的自动读取状态。`null` 是新流的初始状态，只手动调用 `push()` 和 `read()` 可以保持这个状态。`true` 表示流正在自动交付数据。`false` 表示当前停止自动交付，例如调用了 `pause()` 或下游出现背压。 [Node.js 文档 · 流动的三种状态](https://nodejs.org/api/stream.html#three-states)

## Readable事件监听

应用用 `readable.on(event, listener)` 监听普通 `Readable` 的数据、流动状态和生命周期事件。 [Node.js 文档 · Readable 的事件](https://nodejs.org/api/stream.html#class-streamreadable)

### `'data'` 和 `'readable'`

- `'data'` 见 [Readable 的流动模式](#readable-的流动模式)。
- `'readable'` 见 [Readable 的暂停模式](#readable-的暂停模式)。

### `'pause'` 和 `'resume'`

这两个事件都由对应的方法调用触发，流的当前状态决定这次调用是否安排派发。

- **`'pause'`** 在 `pause()` 将 `readableFlowing` 切换为 `false` 时同步派发。管道下游产生背压时，Node.js 也会调用上游的 `pause()`。如果给正在流动的流添加 `'readable'` 监听器，Node.js 会直接把状态改为 `false`，这条路径不会派发 `'pause'`。
- **`'resume'`** 在 `resume()` 安排的 `nextTick` 回调中派发。添加 `'data'` 监听器或连接管道也可能在内部调用 `resume()`。如果仍有 `'readable'` 监听器，收到 `'resume'` 时，`readableFlowing` 仍可能为 `false`。 [Node.js v24 源码 · 注册监听器](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1159-L1197) · [暂停和恢复通知](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1268-L1319)

判断流此刻是否在自动交付数据，直接读取 [`readableFlowing`](#readableflowing)。要跟踪应用自己发起的操作，可以在调用前后比较这个值。公开 API 没有专门的 `readableFlowing` 变更事件，轮询也只能看到采样时的值。 [Node.js 文档 · `readableFlowing`](https://nodejs.org/api/stream.html#readablereadableflowing)

### `'error'`

读取失败时，自定义流的实现者应调用 `this.destroy(err)`，例如在 `_read()` 中发现底层 I/O 失败，或者在异步读取回调中收到错误。Node.js 会启动销毁流程，并通过 `'error'` 把错误对象传给监听器。流内部也可能检测到错误，例如字节流收到不支持的 chunk 类型。 [Node.js 文档 · 读取错误](https://nodejs.org/api/stream.html#errors-while-reading) · [Node.js v24 源码 · 校验推入的数据](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L477-L499)

流在正常读完前发出 `'error'` 后，会停止派发 `'data'` 和 `'readable'`，也不会再派发表示正常读完的 `'end'`。走 `destroy(err)` 路径时，Node.js 先等 `_destroy()` 的完成回调，再派发 `'error'`，随后在默认的 `emitClose: true` 下派发 `'close'`。 [Node.js v24 源码 · 数据通知](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L798-L875) · [结束检查](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1953-L1965) · [销毁后的事件顺序](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L90-L150)

如果错误由流内部发现，默认的 `autoDestroy: true` 会让 Node.js 调用 `destroy(err)`。设为 `false` 时，流可以先发出 `'error'`，等应用手动调用 `destroy()` 才清理和关闭。显式调用 `destroy(err)` 会直接启动销毁流程。 [Node.js v24 源码 · 内部错误与自动销毁](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L204-L242)

### `'end'`

表示**生产者已告知 EOF，消费者也已取完所有数据**。调用 `push(null)` 告知 EOF 后，流会等缓冲区里的剩余数据被读完，再安排派发这个事件。空流在读取逻辑确认 EOF 后也会发出 `'end'`。 [Node.js 文档 · `'end'`](https://nodejs.org/api/stream.html#event-end) · [Node.js v24 源码 · 结束处理](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1943-L1965)

### `'close'`

表示**流的关闭流程已经完成**，例如流持有的文件描述符已经关闭。Node.js 处理完 `_destroy()` 的完成回调后，默认会派发 `'close'`。正常读完后自动销毁和提前调用 `destroy()` 都可以到达这一阶段。`emitClose: false` 会省略这个事件。 [Node.js 文档 · `'close'`](https://nodejs.org/api/stream.html#event-close_1) · [Node.js v24 源码 · 关闭流程](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L90-L149)

## Readable生命周期状态

### 状态列表
| 属性 | 语义 | 何时变为 `true` 或有值 |
| --- | --- | --- |
| `readable` | 普通 `Readable` 仍可读取，判断条件是 `!errorEmitted && !endEmitted && !destroyed` | Node.js 紧接着派发 `'error'`、`'end'` 之前，分别将 `errorEmitted`、`endEmitted` 设为 `true`。`destroy()` 会同步将 `destroyed` 设为 `true`，然后才调用 `_destroy()`。任一标记为 `true` 时，`readable` 就为 `false`。缓冲量不足时，`read(size)` 可以暂时返回 `null`，此时 `readable` 仍可为 `true` |
| `readableDidRead` | 流是否曾经交付过数据 | 第一次发出 `'data'` 前变为 `true`。主动调用 `read()` 取到一块数据时也会发出 `'data'` |
| `readableEnded` | 读取内部标记 `endEmitted` 的值 | `read()` 确认 EOF 已到且缓冲区为空后，调用 `endReadable()`，由它通过 `process.nextTick()` 安排 `endReadableNT()`。等该Tick函数执行时，Node.js 才把 `endEmitted` 设为 `true`，紧接着同步派发 `'end'` |
| `readableAborted` | 流是否在 `'end'` 前已被销毁或出错 | 只要还没发出 `'end'`，调用 `destroy()` 或 Node.js 记录到错误，读取此属性就会得到 `true`。此时即使已经调用 `push(null)`，判断也一样 |
| `destroyed` | 销毁流程是否已启动 | `destroy()` 同步将它设为 `true`，在调用 `_destroy()` 之前 |
| `closed` | 关闭流程是否已完成 | Node.js 处理 `_destroy()` 的完成回调时设为 `true`，之后才会发出 `'close'`。同步完成清理时，`destroy()` 返回前就可能读到 `true` |
| `errored` | 流记录的错误对象 | 初始为 `null`。Node.js 记录错误时变为对应的 `Error`，例如调用 `destroy(err)` 时就会记录，应用可能稍后才收到 `'error'` |

以上时序以 Node.js v24 的普通 `Readable` 为例。 [Node.js v24 源码 · 读取状态](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1661-L1793) · [销毁与关闭](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L29-L149)

### 图解生命周期状态变更

回到前面的 `new Counter(3)`。它在流动模式下交付 `<Buffer 01>`、`<Buffer 02>` 和 `<Buffer 03>`，使用默认的 `autoDestroy: true` 和 `emitClose: true`。每条横轴画出一个回调及其内部调用。方块标记状态变更，圆点标记事件派发，向下的橙色箭头标记 `push()`。`push(01)` 等标签里的数字是 `Buffer` 中的字节值。

**正常读完。** 四次 `push()` 都在 `resume_()` 的调用栈里。第一次由启动用的 `read(0)` 触发，其余三次由 `flow(stream)` 里的读取触发。`push(null)` 发生在最后一次取到数据的 `read()` 中。这次读取取出第 3 块并确认缓冲区为空，先调用 `endReadable()` 安排下一条时间轴上的回调，再同步派发最后一次 `'data'`。循环随后再读一次，得到 `null` 后退出。 [Node.js v24 源码 · 启动流动模式](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1295-L1325) · [预取与交付数据](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L732-L803)

`endReadableNT()` 先设置内部的 `endEmitted`，此时 `readableEnded` 变为 `true`，然后同步派发 `'end'`。监听器返回后，同一回调自动调用 `destroy()`。它先同步设置 `destroyed`，再调用 `_destroy()` 钩子。钩子的完成回调 `onDestroy()` 设置 `closed = true`，并用 `nextTick` 安排 `emitCloseNT()`。最后一条时间轴上的 `emitCloseNT()` 设置内部标记 `closeEmitted`，再派发 `'close'`。 [Node.js v24 源码 · 结束与自动销毁](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1943-L1985) · [销毁与关闭时序](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L67-L149)

![正常路径的三条时间轴分别是 resume_、endReadableNT 和 emitCloseNT。前三次流动读取在 resume_ 内；endReadableNT 设置 endEmitted 后派发 end 并调用 destroy。清理回调设置 closed，emitCloseNT 设置 closeEmitted 后派发 close](./assets/stream/readable-lifecycle-normal.svg)

**读取中途出错。** 假设第 3 块改成异步读取，并且在前两块已经交付后失败。取数回调调用 `destroy(err)`，流记录错误并进入销毁流程。`_destroy()` 完成后，`onDestroy(err)` 设置 `closed`，然后安排 `emitErrorCloseNT()`。在下一条时间轴上，它先调用 `emitErrorNT()` 派发 `'error'`，再调用 `emitCloseNT()` 派发 `'close'`。这条路径在 EOF 前中止，`readableEnded` 始终为 `false`。 [Node.js v24 源码 · 销毁与错误派发](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/destroy.js#L49-L170)

![错误路径的第一条时间轴显示第三块读取失败后调用 destroy，清理完成时设置 closed。第二条时间轴显示 emitErrorCloseNT 依次派发 error 和 close](./assets/stream/readable-lifecycle-error.svg)

### 判断已收到 EOF，但缓冲区还有数据

公开属性里没有专门表示「已经调用过 `push(null)`」的标记。`readableLength > 0` 只能说明缓冲区还有数据，而 `readableEnded` 要等到发出 `'end'` 前才变为 `true`。因此，`readableEnded === false` 且 `readableLength > 0` 既可能是生产者还在取数，也可能是它已推送 EOF、剩余数据还没读完。 [Node.js 文档 · `readableEnded`](https://nodejs.org/api/stream.html#readablereadableended) · [`readableLength`](https://nodejs.org/api/stream.html#readablereadablelength)

如果是自己实现的流，可以在调用 `push(null)` 前先设置一个自定义标记，例如 `this.sourceEnded = true`。之后用 `source.sourceEnded && source.readableLength > 0` 判断。如果是在调试 Node.js v24，内部的 `source._readableState.ended && source.readableLength > 0` 也能反映这个状态，其中 `_readableState.ended` 是私有实现。 [Node.js v24 源码 · 内部 EOF 标记](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L806-L818)

## Readable主要实例方法

| 用途 | 方法 | 作用 |
| --- | --- | --- |
| 主动读取 | `read([size])` | 尝试取出数据。暂时读不到时返回 `null` |
| 监听读取 | `on('data', fn)`、`on('readable', fn)` | `'data'` 直接交付 chunk，`'readable'` 通知应用可以调用 `read()` |
| 控制流动 | `pause()`、`resume()`、`isPaused()` | 暂停、恢复或检查自动流动的状态 |
| 连接流 | `pipe()` | 将数据转发到下游可写流 |
| 异步迭代 | `[Symbol.asyncIterator]()` | 支持用 `for await...of` 逐块读取 |
| 交付与缓冲 | `push()`、`unshift()`、`setEncoding()` | 实现者用 `push()` 交付数据。`unshift()` 把数据放回队首。`setEncoding()` 配置字节的解码方式 |
| 销毁流 | `destroy()` | 停止读取并启动资源清理 |

`on()` 来自 `EventEmitter`，而 `Readable` 会在注册 `'data'` 或 `'readable'` 监听器时调整读取策略。通常为同一个流选择一种消费方式，例如只监听 `'data'`，或只用 `for await...of`。其他实例方法可按需查阅官方参考。 [Node.js 文档 · Readable 实例 API](https://nodejs.org/api/stream.html#class-streamreadable) · [选择一种消费方式](https://nodejs.org/api/stream.html#choose-one-api-style)

## Readable 的流动模式

### `read()` 取数据，`_read()` 请求生产数据

| 方法 | 谁调用 | 含义 |
| --- | --- | --- |
| `readable.read([size])` | 应用可以主动调用。在流动模式下，Node.js 会自动调用 | 尝试取一些可读数据，本节的字节流同步返回 `Buffer` 或 `null` |
| `readable._read(size)` | Node.js 内部调用，由流的实现者提供 | 请求生产者从数据源取数。取到后调用 `push(chunk)`，数据源结束时调用 `push(null)` |

`read()` 返回 `null` 可能只是当前还没有足够的数据。例如，`read()` 已经触发了 `_read()`，底层 I/O 还在进行。`_read()` 可以同步 `push()`，也可以等数据就绪后再 `push()`。它收到的 `size` 是取数提示，有一块数据可交付时就可以推入流。 [Node.js 文档 · `read()`](https://nodejs.org/api/stream.html#readablereadsize) · [Node.js 文档 · `_read()`](https://nodejs.org/api/stream.html#readable_readsize)

### `on('data')` 如何启动自动读取

以一个刚创建、未显式暂停、也没有 `'readable'` 监听器的流为例。注册 `'data'` 后，`resume()` 会安排在当前同步代码执行完后启动读取。下面的调用顺序以 Node.js v24 为例。 [Node.js v24 源码 · 注册监听器](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1159) · [Node.js v24 源码 · `resume()` 和 `flow()`](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1268-L1327)

```text
on('data', handler)
  → resume()
  → process.nextTick(resume_)
      → read(0)  尝试启动生产
      → flow()   循环调用 read()，取出可读数据
```

`read(0)` 本身总是返回 `null`，它给流一次检查是否需要启动读取的机会。如果缓冲区为空，又没有一次读取正在进行，通常会触发第一次 `_read()`。生产者在这次 `_read()` 里同步推入的数据会留在缓冲区，随后由 `flow()` 取走。 [Node.js 文档 · `read(0)`](https://nodejs.org/api/stream.html#readableread0)

`flow()` 会持续调用 `read()`，直到读到 `null` 或流退出流动模式。异步数据源还没交付数据时，这轮循环就先停下来。它能继续运转，靠的是生产者随后调用的 `push()`。 [Node.js v24 源码 · `flow()`](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1321)

### `push()` 如何交付数据并安排下一次读取

`read()` 调用 `_read()` 前会设置内部的 `reading` 标记，表示已经向生产者请求了数据。这一标记还在时，后续的 `read()` 可以消费已有缓冲，但会跳过再次调用 `_read()`。生产者推入一块有效数据时，`push(chunk)` 清除这个标记，让下一次读取有机会请求更多数据。这个时机由 **`push()` 交付数据**决定，异步 `_read()` 返回的 Promise 不参与调度。 [Node.js v24 源码 · 设置读取状态](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L731-L766) · [Node.js v24 源码 · `push()` 清除读取状态](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L477-L528)

清除标记后，`addChunk()` 根据当时的状态交付数据。

- **本次 `_read()` 同步推入数据。** `read()` 还在调用 `_read()`，内部同步标记仍然有效，chunk 会先入队。在计数流的启动阶段，`read(0)` 返回后，`flow()` 通过普通的 `read()` 取出数据并发出 `'data'`。如果同步推入发生在普通的 `read()` 期间，这次 `read()` 自己就能利用新数据。
- **异步数据稍后到达。** 如果流仍在流动、缓冲区为空且有 `'data'` 监听器，`addChunk()` 可以直接发出 `'data'`。随后它通过 `maybeReadMore()` 安排一次补读检查。检查条件满足时，`maybeReadMore_()` 会调用 `read(0)`，再由 `read(0)` 按需触发下一次 `_read()`。如果数据走的是入队分支，且流正在等待数据，`emitReadable()` 也会安排通知，随后通过 `flow()` 尝试继续消费。 [Node.js v24 源码 · `addChunk()`](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L564-L593) · [Node.js v24 源码 · 可读通知与补读](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L846-L926)

对于每次异步取一块的流，缓冲区为空时通常会经历下面的调用顺序。

```text
read(0) → _read() 启动异步取数
  → 暂无数据，当前这轮 flow() 读到 null，先退出
  → 数据就绪，生产者调用 push(chunk)
  → 清除 reading → 发出 'data'
  → maybeReadMore() 安排下一个 nextTick
  → maybeReadMore_() → read(0) → 按需再次调用 _read()
```

### 每次 `push()` 对应几次 `'data'`

在计数流这样的字节流里，生产者每次推入一个非空 `Buffer`，消费者只通过 `'data'` 读取。只要流正常消费完毕，**每次 `push(buffer)` 对应一次 `'data'` 事件，监听器收到的 `chunk` 就是那一块 `Buffer`**。直接交付时，`push()` 内部会触发事件。先入队时，流动模式的 `flow()` 使用无参 `read()`，每次取队首的一块，因此即使缓冲区里积攒了多块，它们也会分别交付。 [Node.js v24 源码 · 直接交付和入队](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L564-L593) · [Node.js v24 源码 · 计算读取量](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L646-L661)

计数流总共调用四次 `push()`，消费者收到三次 `'data'`。第四次是 `push(null)`，它标记数据源结束，待缓冲区里的数据读完才触发 `'end'`。字节流中的空 `Buffer` 也不会产生 `'data'`。设置编码以后，数据块的边界会随解码发生变化，见本节末尾。 [Node.js 文档 · `push()`](https://nodejs.org/api/stream.html#readablepushchunk-encoding) · [Node.js 文档 · `'end'`](https://nodejs.org/api/stream.html#event-end)

### `push()` 的返回值与背压

`push(buffer)` 会先交付或入队，再用当前的缓冲状态判断生产者能否继续推送。

| 返回值 | 生产者该怎么做 |
| --- | --- |
| `true` | 当前可以继续推下一块。如果像计数流一样每次只取一块，也可以结束本次 `_read()`，让 Node.js 调度下一次 |
| `false` | 暂停生产，等 Node.js 再次调用 `_read()`。正常交付时，当前这块已经被接受，无需重推 |

例如，`highWaterMark` 为 2 字节，原先缓冲区为空。如果一次推入的 2 字节进入缓冲区，缓冲量就达到阈值，`push()` 返回 `false`。如果同一块数据直接交给了 `'data'` 监听器，缓冲量仍为 0，`push()` 可以返回 `true`。所以这个值反映的是**可读流还能不能继续接收数据**。对同步取数的生产者，可以在 `_read()` 内连续推送，遇到 `false` 就停止。 [Node.js 文档 · `push()`](https://nodejs.org/api/stream.html#readablepushchunk-encoding) · [Node.js v24 源码 · `canPushMore()`](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L556-L562)

### `read()` 先判断预取，再取出数据

`read()` 会先算出本次可以取多少，记为 `n`。接着，它用 `state.length - n` 预测取完之后的缓冲量。如果预计剩余量低于 `highWaterMark`，且流允许发起读取，它就可以先调用 `_read()`，再把已有的数据交给消费者。

下面是这条路径的伪代码，省略了 EOF、错误处理和其他状态分支。 [Node.js v24 源码 · `read()`](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L663-L789)

```js
let n = howMuchToRead(requestedSize, state);

const shouldRead =
  state.needReadable ||
  state.length === 0 ||
  state.length - n < state.highWaterMark;

if (shouldRead && canStartRead(state)) {
  state.reading = true;
  this._read(state.highWaterMark);

  // 同步 push() 可以清除 reading 状态，并改变缓冲区。
  if (!state.reading) {
    n = howMuchToRead(requestedSize, state);
  }
}

return n > 0 ? takeFromBuffer(n) : null;
```

1. **调用 `_read()` 前，预测取完后是否需要补充数据。** 假设缓冲区有 4 字节，`highWaterMark` 是 4，这次要取 1 字节。取完预计剩 3 字节，因此可以先发起下一次读取，再交付已有的 1 字节。
2. **调用 `_read()` 后，根据同步交付的结果重算本次可读量。** 假设缓冲区为空，调用 `read(2)`，第一次算出 `n = 0`。如果 `_read()` 当场推入 `Buffer.from([1, 2])`，Node.js 会按原始请求量 `2` 重算，所以这次 `read(2)` 就能拿到 `<Buffer 01 02>`。如果数据要稍后才到，本次调用先返回 `null`。

### 用计数流观察同步和异步路径

保留 `counter.cjs` 中的导入和 `Counter` 定义，把创建实例及其后面的代码换成下面这段。运行 `node counter.cjs` 观察同步生产，再运行 `node counter.cjs --async` 观察数据晚一点到达时的路径。`TraceCounter` 只为演示记录 `read()` 和 `push()` 的调用，并用 `setImmediate()` 模拟异步取数。

```js
const asyncSource = process.argv.includes('--async');

class TraceCounter extends Counter {
  read(size) {
    const label = size === undefined ? 'read()' : `read(${size})`;
    console.log('→', label);
    const chunk = super.read(size);
    console.log('←', label, chunk);
    return chunk;
  }

  _read() {
    console.log('  _read');
    if (asyncSource) {
      setImmediate(() => {
        if (!this.destroyed) super._read();
      });
      return;
    }
    super._read();
  }

  push(chunk) {
    console.log('  push', chunk);
    return super.push(chunk);
  }
}

const source = new TraceCounter(2, { highWaterMark: 2 });
source.on('data', (chunk) => console.log('  data', chunk));
source.on('end', () => console.log('  end'));
console.log('监听器已注册');
```

同步生产时，Node.js v24 的输出开头如下。

```text
监听器已注册
→ read(0)
  _read
  push <Buffer 01>
← read(0) null
→ read()
  _read
  push <Buffer 02>
  data <Buffer 01>
← read() <Buffer 01>
```

第一次 `read(0)` 把 `<Buffer 01>` 留在缓冲区。接下来的 `read()` 预计取走这一块后缓冲区会变空，因此先调用 `_read()` 取到 `<Buffer 02>`，再交付第一块。

异步生产时，可以看到第一次普通的 `read()` 返回了 `null`。等第一块就绪后，`push()` 直接触发 `'data'`，下一次 `read(0)` 才启动第二次取数。

```text
监听器已注册
→ read(0)
  _read
← read(0) null
→ read()
← read() null
  push <Buffer 01>
  data <Buffer 01>
→ read(0)
  _read
← read(0) null
```

### 设置 `encoding` 后，Readable 怎样解码

调用 `setEncoding('utf8')` 后，生产者仍可以逐块推入 `Buffer`，消费者会收到解码后的字符串。一个多字节字符可能跨越两个 `Buffer`，所以这时 `push(buffer)` 和 `'data'` 的次数、数据边界都可能不同。 [Node.js 文档 · `setEncoding()`](https://nodejs.org/api/stream.html#readablesetencodingencoding)

下面的流推入三块字节。UTF-8 中 `中` 的三个字节是 `e4 b8 ad`，这里故意把它拆在前两块里。把代码保存为 `split-utf8.cjs`，用 `node split-utf8.cjs` 和 `node split-utf8.cjs --utf8` 分别运行。

```js
const { Readable } = require('node:stream');

const parts = [
  Buffer.from([0xe4, 0xb8]),
  Buffer.from([0xad, 0x41]),
  Buffer.from([0x42]),
];
let index = 0;

const source = new Readable({
  read() {
    this.push(parts[index++] ?? null);
  },
});

if (process.argv.includes('--utf8')) {
  source.setEncoding('utf8');
}

source.on('data', (chunk) => {
  console.log(Buffer.isBuffer(chunk) ? chunk : JSON.stringify(chunk));
});
```

| 运行方式 | `'data'` 收到的 chunk（按顺序） |
| --- | --- |
| 默认 | `<Buffer e4 b8>`、`<Buffer ad 41>`、`<Buffer 42>` |
| `--utf8` | `"中A"`、`"B"` |

内部用的是同一个 `StringDecoder`。当 `push(buffer)` 收到字节时，流先调用 `decoder.write(buffer)`。解码结果为空时，本次没有可交付的数据，流仍会安排补读。解码得到非空字符串后，流才将它入队或直接交给 `'data'`。可以用 `node:string_decoder` 单独复现这个过程。 [Node.js v24 源码 · 创建 decoder](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L600-L621) · [Node.js v24 源码 · `push()` 解码](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L517-L527) · [Node.js 文档 · `StringDecoder`](https://nodejs.org/api/string_decoder.html)

```js
const { StringDecoder } = require('node:string_decoder');
const decoder = new StringDecoder('utf8');

console.log(JSON.stringify(decoder.write(Buffer.from([0xe4, 0xb8])))); // ""
console.log(JSON.stringify(decoder.write(Buffer.from([0xad, 0x41])))); // "中A"
console.log(JSON.stringify(decoder.write(Buffer.from([0x42]))));       // "B"
console.log(JSON.stringify(decoder.end()));                            // ""
```

第一块只有 `中` 的前两个字节，decoder 把它们留到下一次。第二块的 `ad` 补齐了 `中`，同一块里的 `41` 又解码出 `A`，所以这次一起交付 `"中A"`。第三块独立解码为 `"B"`。流收到 `push(null)` 时会调用 `decoder.end()`。这里已经没有残留字节，如果 UTF-8 字符在流结束时仍未补齐，decoder 会输出替换字符 `�`。 [Node.js v24 源码 · EOF 时结束解码](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L799-L818) · [Node.js 文档 · `decoder.end()`](https://nodejs.org/api/string_decoder.html#stringdecoderendbuffer)

解码也会改变缓冲量的计法。默认按字节算，设置编码后按缓冲中字符串的 `.length` 算，单位是 UTF-16 码元。例如，`"中A"` 的 UTF-8 输入占 4 字节，解码后的字符串长度是 2。若这段字符串进入缓冲区，它就按 2 和 `highWaterMark` 比较。 [Node.js 文档 · 设置编码后的 `highWaterMark`](https://nodejs.org/api/stream.html#highwatermark-discrepancy-after-calling-readablesetencoding)

## Readable 的暂停模式

### 官方示例

Node.js Learn 的例子把 `highWaterMark` 设为 1 字节，每次 `_read()` 同步推入一个 3 字节的 `:-)`，共推五块。监听 `'readable'` 后，应用在回调里主动读取。下面是同一逻辑的可运行版本。 [Node.js Learn · 使用 readable 事件](https://nodejs.org/learn/modules/how-to-use-streams#advanced-control-with-the-readable-event)

```js
const { Readable } = require('node:stream');

let remaining = 5;
const source = new Readable({
  highWaterMark: 1,
  read() {
    this.push(Buffer.from(':-)'));
    if (--remaining === 0) this.push(null);
  },
});

source.on('readable', () => {
  console.count('readable');
  for (let chunk = source.read(); chunk !== null; chunk = source.read()) {
    console.log(chunk.toString());
  }
});
source.on('end', () => console.log('end'));
```

在 Node.js v24 中，这个例子的输出如下。

```text
readable: 1
:-):-)
:-)
:-)
:-)
readable: 2
readable: 3
readable: 4
end
```

### 第一次读取怎样启动

注册 `'readable'` 后，Node.js 将 `readableFlowing` 设为 `false`，并标记应用正在等待可读数据。如果缓冲区已经有数据，就安排一次通知。如果缓冲区为空且还没开始取数，就安排 `nReadingNextTick() → read(0) → _read()`。示例的第一块数据在这次 `_read()` 里入队，再由 `emitReadable()` 安排第一个 `'readable'` 回调。 [Node.js v24 源码 · 注册监听器和启动读取](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L1174-L1193) · [派发可读通知](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L846-L875)

### 为什么合并了两块，后面的通知却读不到数据

1. **第一次 `read()` 预取了第 2 块。** 应用准备取出缓冲区里的第 1 块，Node.js 预计取完后剩余 0 字节，低于阈值 1，于是先调用 `_read()`。生产者同步推入第 2 块后，`read()` 重算可读量。v24 的暂停模式下，无参 `read()` 可以取出当时缓冲区里的全部字节，所以这次返回 `:-):-)`。从 v26 起，无参 `read()` 每次返回一个缓冲 chunk，这行合并输出来自旧版行为。 [Node.js v24 源码 · 计算读取量](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L646-L662) · [预取与重算](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L732-L779) · [Node.js 文档 · v26 的变更](https://nodejs.org/api/stream.html#readablereadsize)
2. **后续通知先入队，数据却在当前循环里读完了。** 每次普通的 `read()` 都会重置可读通知标记。第 3、4、5 次 `_read()` 都在缓冲区为空时启动，对应的同步 `push()` 各安排了一次 `'readable'` 通知。当前监听器的同步循环立即取走了这三块。等排队的回调执行时，缓冲区已经为空，但 EOF 已到，Node.js v24 仍允许这些回调发出 `'readable'`。因此第 2 到第 4 次通知里，`read()` 都返回 `null`。 [Node.js v24 源码 · 推入数据时安排通知](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L564-L593) · [重置可读通知标记](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L675-L679) · [检查缓冲区与 EOF 后派发](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/readable.js#L846-L875)

## Readable 的异步迭代

`Readable` 实现了 `[Symbol.asyncIterator]()`，所以可以用 `for await...of` 从流中逐块取数据。下面用 `fs.createReadStream()` 一边读文件，一边累加字节数。字节流没设置 `encoding` 时，这里的 `chunk` 是 `Buffer`，`chunk.length` 是这一块的字节数。 [Node.js 文档 · Readable 的异步迭代器](https://nodejs.org/api/stream.html#readablesymbolasynciterator)

用 `try...catch` 包住整个 `for await...of` 循环。文件打不开或读取过程中出错时，错误会从循环抛出，由外层的 `catch` 捕获。循环体里的异常也能在这里统一处理。

```js
const { createReadStream } = require('node:fs');

async function printByteCount(filename) {
  try {
    let total = 0;
    for await (const chunk of createReadStream(filename)) {
      total += chunk.length;
    }
    console.log(`共 ${total} 字节`);
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}

printByteCount(__filename);
```

## Writable

### 官方示例

Node.js Learn 的例子实现了一个把输入转换成大写、写到标准输出的 `Writable`。应用调用 `write()` 交付数据，Node.js 调用 `_write()` 处理一块。`_write()` 的回调告诉流这块数据已处理完，可以继续处理后续写入。下面把写入次数缩到四次，保留文档中的 10 字节阈值和 5 字节输入。 [Node.js Learn · Creating a Writable](https://nodejs.org/learn/modules/how-to-use-streams#creating-a-writable)

```js
const { once } = require('node:events');
const { Writable } = require('node:stream');
const { finished } = require('node:stream/promises');

async function main() {
  const output = new Writable({
    highWaterMark: 10,
    write(chunk, encoding, done) {
      const line = chunk.toString().toUpperCase() + '\n';
      process.stdout.write(line, done);
    },
  });

  for (const word of ['hello', 'hello', 'hello', 'hello']) {
    if (!output.write(word)) await once(output, 'drain');
  }
  output.end('world');
  await finished(output);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

### Writable 的实现钩子

应用通过 `write()`、`end()` 和 `destroy()` 操作流，Node.js 在相应阶段调用实现钩子。自定义 `Writable` 至少要实现 `_write()` 或 `_writev()` 中的一个。上面示例中的构造选项 `write` 就是在提供 `_write()` 的实现。 [Node.js 文档 · 实现 Writable](https://nodejs.org/api/stream.html#implementing-a-writable-stream)

| 钩子 | 什么时候调用，负责什么 |
| --- | --- |
| `_construct(callback)` | 构造完成后调用，可异步打开文件等资源。回调完成前，Node.js 会暂缓调用写入、收尾和销毁钩子 |
| `_write(chunk, encoding, callback)` | 处理单个 chunk。处理完后调用 `callback()`，Node.js 才能继续处理后续写入 |
| `_writev(chunks, callback)` | 批量处理待写的 chunk。`chunks` 是一组 `{ chunk, encoding }`，整批处理完后调用一次回调。比如用 `cork()` 暂存多次 `write()`，再用 `uncork()` 恢复写入时，Node.js 可以用这个钩子处理整批数据 |
| `_final(callback)` | 调用 `end()` 且所有待写数据处理完毕后调用。可以在这里补写尾部或把实现自身缓存的数据写出去。回调成功后，流才可以派发 `'finish'` |
| `_destroy(err, callback)` | 流销毁时调用，用于释放文件、连接等资源。正常结束后的自动销毁和手动调用 `destroy()` 都走这条路径。清理完成后调用 `callback(err)`，没有错误时传 `null` 或省略参数 |

写入或收尾失败时，用 `callback(err)` 把错误交给流处理。 [Node.js 文档 · 写入错误](https://nodejs.org/api/stream.html#errors-while-writing)

### `write()` 的返回值和 `'drain'`

`write(chunk)` **同步返回布尔值**。在正常写入时，`true` 表示调用方可以继续写；如果收下当前 chunk 后，待处理的数据量达到或超过 `highWaterMark`，就返回 `false`。当前 chunk 已经被接收，调用方暂停的是**下一次写入**。待处理的数据量包含正在执行的写入和排队的数据，可以通过 `writableLength` 查看。以官方示例为例，如果第一笔 5 字节写入还未完成，第二笔进来就会让待写量达到 10 字节。 [Node.js 文档 · `write()`](https://nodejs.org/api/stream.html#writablewritechunk-encoding-callback) · [`writableLength`](https://nodejs.org/api/stream.html#writablewritablelength)

写入返回 `false` 后，等 **`'drain'`** 再继续。这个事件表示此前的待写数据已处理完，可以恢复写入。单次 `write()` 的完成回调则报告对应的 chunk 什么时候处理完成。全部输入都提交后调用 `end()`，用 `'finish'` 或 `finished()` 等待写入结束。 [Node.js 文档 · `'drain'`](https://nodejs.org/api/stream.html#event-drain) · [Node.js v24 源码 · 派发条件](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/writable.js#L701-L713)

### Writable 的事件

| 事件 | 什么时候派发，表示什么 |
| --- | --- |
| `'drain'` | `write()` 返回 `false` 后，待写数据处理完毕时通知调用方可以继续写。见上一节 |
| `'finish'` | 调用 `end()` 后，所有写入都已成功处理，且 `_final()`（如果实现了）也已成功完成 |
| `'error'` | 写入或收尾失败时派发，监听器收到 `Error`。默认配置会自动销毁流，随后派发 `'close'` |
| `'close'` | 流的销毁流程和资源清理已经完成。手动 `destroy()` 也能触发，设置 `emitClose: false` 会关闭此通知 |
| `'pipe'` | 上游调用 `source.pipe(writable)`，将当前流设为写入目标时派发。监听器收到 `source` |
| `'unpipe'` | 当前流从上游的管道目标中移除时派发，例如上游调用 `source.unpipe(writable)`。监听器收到 `source` |

正常结束时，默认顺序是 `end()` → 待写数据处理完毕 → `_final()`（如果实现了）→ `'finish'` → 自动销毁并执行 `_destroy()` → `'close'`。`'finish'` 对应写入完成，`'close'` 对应资源清理完成。 [Node.js 文档 · Writable 事件](https://nodejs.org/api/stream.html#class-streamwritable)

### 从 Readable 向 Writable 传输时遵守背压

下面用一个慢速 `Writable` 演示手动传输。每块 2 字节，阈值是 4 字节，所以每两块就能观察到一次 `write() === false`。在循环体里等待 `'drain'`，意味着这段传输代码会暂停向源流索取下一块。源流仍可以按自己的 `highWaterMark` 预取。 [Node.js Learn · Backpressuring in Streams](https://nodejs.org/learn/modules/backpressuring-in-streams)

```js
const { once } = require('node:events');
const { Readable, Writable } = require('node:stream');
const { finished } = require('node:stream/promises');

async function main() {
  const source = Readable.from(['01', '02', '03', '04'].map((value) => Buffer.from(value)));
  const destination = new Writable({
    highWaterMark: 4,
    write(chunk, encoding, done) {
      setTimeout(() => {
        console.log('写完', chunk.toString());
        done();
      }, 20);
    },
  });

  for await (const chunk of source) {
    const canContinue = destination.write(chunk);
    console.log('write', chunk.toString(), canContinue);
    if (!canContinue) {
      await once(destination, 'drain');
      console.log('drain，继续读取');
    }
  }

  destination.end();
  await finished(destination);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

直接连接输入和输出时，可以用 `node:stream/promises` 的 `await pipeline(source, destination)`。它会处理背压，也会在链路出错时清理相关的流。 [Node.js 文档 · `pipeline()`](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)

## Duplex 双工流

`Duplex` 把可读端和可写端放在同一个实例里，两端各有自己的数据和缓冲区。Node.js Learn 用 TCP 的 `net.Socket` 举例。服务器通过 `socket.write()` 向客户端发送字节，通过 `socket.on('data', handler)` 接收客户端发来的字节。同一个连接可以同时收发。 [Node.js Learn · Duplex](https://nodejs.org/learn/modules/how-to-use-streams#duplex) · [Node.js 文档 · `stream.Duplex`](https://nodejs.org/api/stream.html#class-streamduplex)

### 实现读写两端

最基本的自定义双工流要提供 `_read()` 和 `_write()`。

| 钩子 | 谁触发，做什么 |
| --- | --- |
| `_read(size)` | 可读端需要数据时，Node.js 调用它。实现者用 `push(chunk)` 交付数据，用 `push(null)` 表示可读端到达 EOF |
| `_write(chunk, encoding, callback)` | 应用或上游调用 `write(chunk)` 后，Node.js 用它处理可写端收到的数据。这一块处理完后调用 `callback()`，失败时调用 `callback(err)` |

下面用内存中的数据模拟两端。可读端交付一条消息并结束。应用用 `setImmediate()` 把写入推迟到 `'end'` 监听器返回之后，再调用 `end('outgoing')` 向可写端交付最后一块。 [Node.js 文档 · 实现 Duplex](https://nodejs.org/api/stream.html#implementing-a-duplex-stream)

```js
const { Duplex } = require('node:stream');

class Endpoint extends Duplex {
  _read() {
    this.push(Buffer.from('incoming'));
    this.push(null);
  }

  _write(chunk, encoding, done) {
    console.log('写入端处理', chunk.toString());
    done();
  }
}

const endpoint = new Endpoint();
endpoint.on('data', (chunk) => console.log('读取端交付', chunk.toString()));
endpoint.on('end', () => {
  console.log('读取端结束');
  setImmediate(() => endpoint.end('outgoing'));
});
endpoint.on('finish', () => console.log('写入端结束'));
```

```text
读取端交付 incoming
读取端结束
写入端处理 outgoing
写入端结束
```

`'end'` 属于可读端，表示数据已读完。`'finish'` 属于可写端，表示应用已经调用 `end()`，提交的写入也都处理完了。基础 `Duplex` 的 `allowHalfOpen` 默认是 `true`，所以示例可以在读端结束后继续写。设为 `false` 时，Node.js 会在读端结束后自动结束写端。 [Node.js 文档 · `allowHalfOpen`](https://nodejs.org/api/stream.html#duplexallowhalfopen) · [`'finish'`](https://nodejs.org/api/stream.html#event-finish)

## Transform

`Transform` 是一种 `Duplex`。普通双工流的读写两端可以各自工作，例如 TCP Socket 可以独立收发。Transform 用 `_transform(chunk, encoding, callback)` 把两端连起来。可写端收到输入，转换逻辑处理它，可读端再交付转换后的输出。两端各有自己的缓冲区。 [Node.js 文档 · Duplex 和 Transform](https://nodejs.org/api/stream.html#duplex-and-transform-streams) · [`_transform()`](https://nodejs.org/api/stream.html#transform_transformchunk-encoding-callback)

### 谁提供输入，谁取走输出

在管道里，Transform 通常位于数据源和目的地之间。它的两端也都可以由应用直接操作。

| 一端 | 交接方式 |
| --- | --- |
| 可写端 | 上游可读流可以用 `source.pipe(transform)` 提供输入，应用也可以直接调用 `transform.write(chunk)` 或 `transform.end(chunk)` |
| 可读端 | 可以用 `transform.pipe(destination)` 把结果交给下游，应用也可以通过 `'data'` 监听器、`read()` 或异步迭代自己取结果 |

从 Transform 的角度看，`_transform()` 消费当前输入，并按转换规则产生输出。目标文件、网络连接或应用代码负责后续处理。如果输出暂时无人读取，它会积存在可读缓冲区，背压可以进一步传到可写端。 [Node.js 文档 · 实现 Transform](https://nodejs.org/api/stream.html#implementing-a-transform-stream)

### 官方示例

Node.js Learn 用大写转换演示 `Transform`。`new Transform({ transform(...) { ... } })` 中的 `transform` 会成为实例的 `_transform()`。下面由应用通过 `end('hello\n')` 给出输入，并把输出连到标准输出。 [Node.js Learn · Creating a Transform Stream](https://nodejs.org/learn/modules/how-to-use-streams#creating-a-transform-stream)

```js
const { Transform } = require('node:stream');

const toUpperCase = new Transform({
  transform(chunk, encoding, done) {
    this.push(chunk.toString().toUpperCase());
    done();
  },
});

toUpperCase.pipe(process.stdout);
toUpperCase.end('hello\n'); // 输出 HELLO
```

### Transform 的常用写法

基础写法把读写两端的职责分开。

- **`this.push(result)`** 向可读端交付一块新数据，供下游读取。
- **`done()`** 向可写端报告当前输入已经处理完毕，Node.js 可以安排处理上游提交的下一块。

只有一块输出时，`done(null, result)` 是这两步的简写。Node.js 会先把第二个参数推入可读端，再处理写入完成。 [Node.js 文档 · 转换回调](https://nodejs.org/api/stream.html#transform_transformchunk-encoding-callback)

| 场景 | 写法 |
| --- | --- |
| 输入一块，输出一块 | 先调用 `this.push(result)`，再调用 `done()` |
| 当前输入不产生输出 | 调用 `done()` |
| 当前输入产生多块输出 | 逐块调用 `this.push(chunk)`，最后调用一次 `done()` |
| 输入结束时还有暂存的数据 | 在 `flush(done)`（子类中为 `_flush(done)`）里输出剩余数据，再报告完成 |
| 处理失败 | 调用 `done(err)` 上报错误 |

同一块结果只交付一次。同时调用 `this.push(result)` 和 `done(null, result)` 会交付两份。

连接上游和下游时，用 `node:stream/promises` 的 `await pipeline(source, transform, destination)`。 [Node.js 文档 · `pipeline()`](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)

### Transform 怎样改变交付节奏

在大写示例里，每个输入 chunk 正好产生一个输出 chunk。**`_transform()` 可以为一个输入调用零次、一次或多次 `push()`**，所以它能决定什么时候交付，以及把多少数据放在同一个输出 chunk 里。 [Node.js 文档 · `_transform()` 的输出规则](https://nodejs.org/api/stream.html#transform_transformchunk-encoding-callback)

- **暂存**。收到一块时先存到自己维护的缓冲里，调用 `done()` 继续接收输入，等凑齐后再输出。
- **裁剪**。只保留一块中需要的部分。整块都要丢弃时，直接调用 `done()`，这一块没有输出。
- **合并**。等多块数据到齐后，合成一个 chunk 再 `push()`。也可以反过来把一个输入拆成多个输出 chunk。

下面的流丢掉负数，把剩余值每两个合成一组。输入 `1` 时先暂存，输入 `-1` 时直接丢弃，输入 `2` 时才交付 `[1, 2]`。最后剩下的 `3` 等可写端的输入处理完后，在 `_flush()` 里交付为 `[3]`。这个钩子运行在可读端发出 `'end'` 之前。 [Node.js 文档 · `_flush()`](https://nodejs.org/api/stream.html#transform_flushcallback)

```js
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

async function main() {
  const pending = [];
  const batches = new Transform({
    objectMode: true,
    transform(value, encoding, done) {
      if (value >= 0) pending.push(value);
      if (pending.length === 2) this.push(pending.splice(0));
      done();
    },
    flush(done) {
      if (pending.length > 0) this.push(pending.splice(0));
      done();
    },
  });

  await pipeline(Readable.from([1, -1, 2, 3]), batches, async (groups) => {
    for await (const group of groups) console.log(JSON.stringify(group));
  });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

```text
[1,2]
[3]
```

`done()` 表示当前输入处理完毕，Node.js 才能继续处理下一块。因此，第一块可以暂存起来，同时允许后续输入到达。`pending` 是转换逻辑自己维护的缓冲，由批次大小限制。流两端的 `highWaterMark` 分别管理各自的队列。 [Node.js 文档 · 转换回调与串行处理](https://nodejs.org/api/stream.html#transform_transformchunk-encoding-callback) · [流的缓冲](https://nodejs.org/api/stream.html#buffering)

## 连接流：`pipe()` 和 `pipeline()`

### `pipe()` 的基础用法

`source.pipe(destination)` 是可读流的实例方法。它把源流的数据写入目的地，并处理背压。下游的 `write()` 返回 `false` 时暂停传输，等下游发出 `'drain'` 再继续。`pipe()` 返回目的地，所以可以继续在 Transform 上调用 `pipe()`。默认情况下，每一段的上游发出 `'end'` 后，都会调用下一段的 `end()`。 [Node.js 文档 · `readable.pipe()`](https://nodejs.org/api/stream.html#readablepipedestination-options)

```js
const { createReadStream, createWriteStream } = require('node:fs');
const { createGzip } = require('node:zlib');

createReadStream('input.txt')
  .pipe(createGzip())
  .pipe(createWriteStream('input.txt.gz'));
```

### `pipeline()` 的基础用法

`pipeline(source, ...transforms, destination)` 一次接收整条链路，同样处理背压。`node:stream/promises` 版本可以用 `await` 等待整条链路完成，用 `try...catch` 处理失败。`node:stream` 也提供回调版本，最后一个参数传 `(err) => { ... }`。 [Node.js 文档 · `pipeline()`](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)

```js
const { createReadStream, createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { createGzip } = require('node:zlib');

async function gzipFile() {
  try {
    await pipeline(
      createReadStream('input.txt'),
      createGzip(),
      createWriteStream('input.txt.gz'),
    );
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}

gzipFile();
```

### 用一条 `pipeline()` 连接子进程

对于链路中间的流，`pipeline()` 把上游的数据写入它的可写端，再把它的可读端交给下游。写成 `pipeline(source, child.stdin, child.stdout, destination)` 时，`pipeline()` 会尝试从 `child.stdin` 读取数据交给下一段。`child.stdin` 是父进程用来写入子进程的流，输出要从 `child.stdout` 读取。子进程内部的程序负责把输入变成输出。

用 `Duplex.from({ writable: child.stdin, readable: child.stdout })` 可以把两个流合成一个中间阶段。父进程往这个双工流写入时，数据进入子进程的 stdin。从双工流读取时，拿到的是子进程的 stdout。下面的 `cat` 直接原样转发输入。 [Node.js 文档 · `Duplex.from()`](https://nodejs.org/api/stream.html#streamduplexfromsrc)

```js
const { spawn } = require('node:child_process');
const { createReadStream } = require('node:fs');
const { Duplex } = require('node:stream');
const { pipeline } = require('node:stream/promises');

async function run() {
  const child = spawn('cat', [], { stdio: ['pipe', 'pipe', 'inherit'] });
  const childStream = Duplex.from({
    writable: child.stdin,
    readable: child.stdout,
  });

  await pipeline(createReadStream('input.txt'), childStream, process.stdout, {
    end: false,
  });
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
```

### `{ end: false }` 只作用于最后的目的地

`pipeline()` 默认会在传输结束时对最后的目的地调用 `end()`。例子里的 `{ end: false }` 让 `process.stdout` 保持可写，后续代码还可以调用 `console.log()`。中间阶段的写入端仍然会正常结束。文件读完后，`child.stdin` 会结束写入，`cat` 收到 EOF 后退出。 [Node.js 文档 · `pipeline()` 的 `end` 选项](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)

### 为什么通常优先用 `pipeline()`

上游读取失败时，`pipe()` 不会自动把上游的 `'error'` 传给下游，也不会自动关闭下游。即使应用监听并记录了上游的错误，仍然要负责清理链路里的其他流。`pipeline()` 会监控各个阶段。任一阶段失败时，它会对链路中尚未结束或关闭的流调用 `destroy(err)`，让这些流通过 `_destroy()` 清理资源，并把失败报告给调用方。 [Node.js 文档 · `pipe()` 的错误处理](https://nodejs.org/api/stream.html#readablepipedestination-options) · [Node.js 文档 · `pipeline()` 的销毁规则](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-callback)

下面沿用 Node.js Learn 的大写转换例子。每次从文件读 1 字节，Transform 处理前 10 个 chunk，第 11 个通过 `done(new Error('BOOM!'))` 报错。写入端用一个普通的 `Writable` 接收转换结果，方便单独观察各流的事件。把代码保存为 `demo.cjs`，运行 `node demo.cjs pipe` 和 `node demo.cjs pipeline` 对比。 [Node.js Learn · `pipeline()`](https://nodejs.org/learn/modules/how-to-use-streams#pipeline)

```js
const { createReadStream } = require('node:fs');
const { Transform, Writable, pipeline } = require('node:stream');

let count = 0;
const source = createReadStream(__filename, { highWaterMark: 1 });
const upper = new Transform({
  transform(chunk, encoding, done) {
    if (++count === 11) return done(new Error('BOOM!'));
    this.push(chunk.toString().toUpperCase());
    done();
  },
});
const sink = new Writable({
  write(chunk, encoding, done) {
    done();
  },
});

for (const [name, stream] of [['source', source], ['upper', upper], ['sink', sink]]) {
  stream.on('error', (err) => console.log(name, 'error', err.message));
  stream.on('close', () => console.log(name, 'close'));
}

if (process.argv[2] === 'pipe') {
  upper.once('close', () => {
    console.log('手动清理前', source.destroyed, sink.destroyed);
    source.destroy();
    sink.destroy();
  });
  source.pipe(upper).pipe(sink);
} else {
  pipeline(source, upper, sink, (err) => {
    if (err) console.log('pipeline callback', err.message);
  });
}
```

在 Node.js v24 上，`pipe()` 这组先出现 `upper error` 和 `upper close`。此时两端的 `destroyed` 都是 `false`，手动调用 `destroy()` 后才看到它们的 `'close'`。

```text
upper error BOOM!
upper close
手动清理前 false false
sink close
source close
```

换成 `pipeline()`，三个流都会收到错误并关闭，回调也会收到 `BOOM!`。跨流事件的具体顺序取决于各流何时完成清理，例如文件流还要等待文件描述符关闭。

```text
upper error BOOM!
upper close
sink error BOOM!
sink close
source error BOOM!
source close
pipeline callback BOOM!
```

### `pipeline()` 为什么能接收异步生成器

`pipeline()` 的每个阶段都可以是一个数据生产或消费环节。它能把上游数据作为可异步迭代的数据交给下一段，也能消费 `async function*` 返回的异步迭代器。中间阶段用 `for await...of` 读上游，用 `yield` 交付输出，相当于用迭代协议实现一个转换环节。输出接到 Node.js 的 Writable 时，`pipeline()` 会逐块写入，遇到背压就等 `'drain'` 再继续。 [Node.js 文档 · 在 `pipeline()` 中使用异步生成器](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options) · [Node.js v24 源码 · 管道实现](https://github.com/nodejs/node/blob/v24.23.0/lib/internal/streams/pipeline.js)

```js
const { pipeline } = require('node:stream/promises');
const { setTimeout } = require('node:timers/promises');

async function main() {
  const result = await pipeline(
    async function* ({ signal }) {
      for (const word of ['hello', 'world']) {
        await setTimeout(10, undefined, { signal });
        yield word;
      }
    },
    async function* (source) {
      for await (const word of source) {
        yield word.toUpperCase();
      }
    },
    async function (source) {
      const words = [];
      for await (const word of source) words.push(word);
      return words.join(' ');
    },
  );
  console.log(result); // HELLO WORLD
}

main().catch(console.error);
```

源函数收到 `{ signal }`，中间函数收到 `(source, { signal })`。如果阶段里有定时器、网络请求等异步等待，把 `signal` 传给支持取消的 API，使管道失败或被取消时能中断这些等待。示例的末尾用普通 `async` 函数消费数据，所以 `await pipeline(...)` 取得它返回的结果。 [Node.js 文档 · `pipeline()` 的函数参数与取消](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)
