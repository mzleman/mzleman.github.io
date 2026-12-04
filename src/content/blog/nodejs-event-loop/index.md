---
title: Node.js Event Loop
description: 浏览器事件循环回顾、Node.js 的六个阶段、微任务与 nextTick、进程退出流程和运行案例。
date: 2026-12-04
tags:
  - nodejs
  - javascript
draft: false
---

## 回顾浏览器的 Task 和 Microtask

![浏览器从有可执行任务的 Task Queue 选一个任务执行，然后清空微任务队列，并在有渲染机会时更新页面](./assets/browser-event-loop.svg)

HTML 标准把定时器回调、真实用户输入触发的事件派发等工作称为 **task**，平时也叫宏任务。每个事件循环可以有一个或多个 **task queue**。任务先按来源（task source）归类，例如定时器、用户交互和网络活动。每个来源关联到一个队列，多个来源也可以共用同一个队列。

事件循环从有可执行任务的队列里选一个，再取该队列里最早的可执行任务。浏览器可以优先选有键盘、鼠标输入的队列，因此常见图里的“宏任务队列”只是对这些队列的简化画法，跨队列没有全局 FIFO 顺序。

每个事件循环还有一条 **microtask queue**。已敲定的 Promise 的反应回调、`await` 之后恢复执行的代码、`queueMicrotask()` 登记的回调都走这条队列。事件循环执行完一个 task 后会做微任务检查点，把微任务按入队顺序跑到清空，期间新加入的微任务也会继续跑。之后浏览器才会处理下一项工作，例如执行另一个 task，或在有渲染机会时更新页面。持续追加微任务会推迟输入处理和渲染。[HTML 标准的事件循环处理模型](https://html.spec.whatwg.org/multipage/webappapis.html#event-loop-processing-model)

## Node.js 的六个阶段

Node.js 由 libuv 驱动事件循环。沿图中左侧的箭头往下读，从执行全局代码、首次额外执行 timers，到 `pending callbacks` 进入第一轮。绿色标出日常开发最常碰到的四个阶段，图下方接着画出循环何时停止，以及进程退出前会执行哪些回调。

![Node.js 首次进入或重入 libuv 时会额外检查到期的定时器。循环无工作时触发 beforeExit，监听器返回后清空 nextTick 和微任务队列，再判断重入循环或触发 exit](./assets/node-event-loop-lifecycle.svg)

1. **执行全局代码。** 以普通 CommonJS 入口为例，Node.js 先运行脚本的同步顶层代码。这时可以登记 `setTimeout()`、`setImmediate()`，或发起异步 I/O。同步代码返回后，Node.js 会处理已排队的 nextTick 和微任务，再进入下面的 libuv 循环。ESM 入口的队列顺序见后文。
2. **进入 libuv 时额外检查 timers。** 从 libuv 1.45.0（Node.js 20）起，每次调用 `uv_run(UV_RUN_DEFAULT)` 时，如果循环仍然活跃，libuv 会在进入内部 `while` 循环前检查一次定时器。这个检查在首次启动和 `beforeExit` 之后重新进入 libuv 时都适用。只有已经到期的定时器会在这一步执行。
3. **进入常规循环。** 每轮从 pending callbacks 开始，在 check 和 close callbacks 之后处理常规的 timers。如果循环仍然活跃，就回到 pending callbacks 进入下一轮。

| 阶段 | 执行哪些回调 | 什么时候退出 | 本批处理范围如何确定 |
| --- | --- | --- | --- |
| **timers** | 达到延迟阈值的 `setTimeout()`、`setInterval()` 回调 | 没有待处理定时器，或最早的定时器相对于本次处理采用的时间还没到期 | 按固定的 `now` 判断到期范围，效果类似于取出开始时已到期的一批。实现上会逐项检查定时器 |
| pending callbacks | 被延后处理的底层 I/O 回调，例如部分系统上的 TCP 连接错误通知 | 当前摘出的这一批回调执行完 | 以 Unix 实现为例，每次处理先摘下已有队列。poll 返回后，libuv 还会有限次处理新积累的 pending callbacks |
| idle, prepare | libuv 内部的 idle、prepare 句柄回调 | 本次内部回调处理完，随后进入 poll | 普通 JS 代码没有对应的回调队列 |
| **poll** | 发现就绪的 I/O 并分派回调，例如 socket 可读、文件操作完成 | 当前可分派的事件处理完，或达到平台轮询上限后返回。没有就绪事件时，可以等到 I/O 就绪或轮询超时。有默认保持事件循环活跃的 `setImmediate()` 待执行时，poll 不会阻塞等待 I/O | 由底层轮询分批取得就绪事件 |
| **check** | `setImmediate()` 回调 | 本次摘出的这一批处理完 | 入口摘下当前队列。正在执行的 `setImmediate()` 回调里再登记一个，会留到下一轮的 check |
| **close callbacks** | libuv 句柄关闭后的回调，例如一些 socket 销毁路径上的 `'close'` 监听器 | 本次摘出的关闭回调处理完 | 以 Unix 实现为例，入口先摘下关闭句柄链表，本批处理中新增的关闭句柄留待后续处理 |

上表加粗的是日常开发最常碰到的四个阶段。像 check 这样在入口摘下一批回调的做法，可以称为**队列快照**。timers 则可以从到期条件上理解成**到期范围的快照**。它给本次处理固定一个 `now`，所以仅仅因为执行期间时间过去了，原本没到期的定时器也不会加入本批。具体实现以 Node.js 24 源码为例。[check 的取队列逻辑](https://github.com/nodejs/node/blob/v24.x/lib/internal/timers.js#L491) · [timers 的到期判断](https://github.com/nodejs/node/blob/v24.x/lib/internal/timers.js#L563)

每个阶段退出后，事件循环继续处理后面的阶段。

poll 无需等所有已发出的 I/O 完成，timers 会把尚未到期的定时器留给后续处理。

- **每个timer** 的延迟毫秒数决定了该回调最早何时可以执行。`setTimeout(fn, 0)` 按 1ms 处理。如果到期时 JavaScript 还在忙，`fn` 会晚一些运行。比如本次扫描的 `now` 是第 10ms，B 要到第 12ms 才到期。即使先执行的 A 一直跑到第 15ms，B 也要等下一次扫描。扫描期间如果调用 `clearTimeout()` 或 `timeout.refresh()`，仍能取消定时器或重设它的到期时间。[Node.js Timers API](https://nodejs.org/api/timers.html)
- **poll** 负责等 I/O 和处理已经就绪的 I/O。没有就绪事件时，下一次定时器到期时间会限制 poll 最长能等多久。底层的轮询上限也无法打断一个已经开始执行的 JS 回调。
- **check** 紧接在 poll 之后，执行 `setImmediate()` 登记的回调。
- **close callbacks** 处理底层句柄的关闭。JS 对象的 `'close'` 事件具体何时发出取决于实现，有些路径会用 `process.nextTick()`。判断监听器的顺序时，还要看 API 本身的行为。

## 事件循环何时退出

每轮执行完 timers 后，libuv 会检查还有没有工作能让循环继续，比如有引用的活动句柄、待完成的 I/O 请求、待处理的底层回调或正在关闭的句柄。即使回调还没就绪，一个正在监听的服务器或一个普通定时器也会让进程继续运行。反过来，调用了 `.unref()` 的定时器可以等到其他工作期间再运行，它自己留不住进程。仅注册 `process.on('beforeExit', fn)` 或 `process.on('exit', fn)` 也不会让循环一直运行。

1. **准备自然退出。** libuv 返回后，Node.js 处理剩余的 V8 平台任务，并再次检查循环是否活跃。仍有工作就重新进入 libuv。启动时如果没有工作，也可以直接来到这一步。
2. **触发 `beforeExit`。** 确认没有工作后，Node.js 调用已注册的 `beforeExit` 监听器。监听器返回后，Node.js 会先处理排入 nextTick 队列和微任务队列的回调，再检查循环是否仍然活跃。只登记 `queueMicrotask()`、已兑现 Promise 的 `.then()` 或 `process.nextTick()` 时，这些回调会在退出前执行，清空后进程便可以退出。如果监听器或这些回调登记了能让循环继续的工作，例如一个普通定时器，Node.js 就再次调用 `uv_run(UV_RUN_DEFAULT)`，先检查到期的定时器，再进入常规循环。额外工作完成后，`beforeExit` 还可能再次触发。
3. **触发 `exit` 并结束进程。** 仍无工作时，Node.js 同步调用 `exit` 监听器，随后以退出码结束进程。在 `exit` 监听器里登记的定时器或异步 I/O 回调不会执行。显式调用 `process.exit(code)` 会跳过 `beforeExit`，直接走 `exit` 路径，也可能截断尚未完成的 I/O。

如果执行beforeExit事件回调之后，剩下的都是**已经入队的微任务**，就沿图中「队列里还有回调？」的短回路继续执行。微任务中新登记的微任务也在这个检查点处理。如果队列清空时没有产生能保持 libuv 活跃的工作，Node.js 就沿下方路径触发 `exit`。如果微任务持续追加，队列一直清不空，退出判断就一直到不了。一个仍是 `pending` 的 Promise 则还没有把对应的 `.then()` 回调排进微任务队列，它本身也不会让 libuv 保持活跃。[Node.js 队列处理源码](https://github.com/nodejs/node/blob/v24.x/lib/internal/process/task_queues.js#L59)

下面的例子用 `once` 只安排一次额外工作，同时用 `on` 观察两次 `beforeExit`。

```js
function loop(ms) {
  const now = Date.now();
  while (Date.now() - now < ms) {
    // do nothing
  }
}

process.on('beforeExit', (code) => console.log('beforeExit', code));
process.once('beforeExit', () => {
  setImmediate(() => console.log('setImmediate'));
  setTimeout(() => console.log('额外timer 工作完成 0ms'), 0);
  setTimeout(() => console.log('额外timer 工作完成 5ms'), 5);
  loop(4);
});
process.on('exit', (code) => console.log('exit', code));

// beforeExit 0
// 额外timer 工作完成 0ms
// setImmediate
// 额外timer 工作完成 5ms
// beforeExit 0
// exit 0
```

## 微任务队列与 nextTick 队列

![Node.js 通常先清空 nextTick 队列，再清空 V8 微任务队列。示例在 CJS 入口先输出 nextTick，在 ESM 入口先输出微任务](./assets/node-microtasks.svg)

Node.js 有两条各自按入队顺序执行的队列。

- **V8 微任务队列**接收 Promise 的反应回调、`await` 之后的续体和 `queueMicrotask(fn)` 登记的回调。Promise 的 executor 在创建 Promise 时同步执行。
- **Node.js nextTick 队列**接收 `process.nextTick(fn, ...args)` 登记的回调。它在六个阶段之外处理。

在 Node.js 从一次外层 JS 操作返回后，通常先清空 nextTick 队列，再清空微任务队列。这个检查点可以出现在同一阶段的两个回调之间。两条队列都能处理清空过程中追加的工作。如果微任务里登记了 nextTick，Node.js 会先跑完正在清空的这批微任务，再回来处理 nextTick。持续递归追加 nextTick 或微任务，都可能让 I/O 和定时器长时间得不到执行。[Node.js process API](https://nodejs.org/api/process.html#when-to-use-queuemicrotask-vs-processnexttick) · [队列处理源码](https://github.com/nodejs/node/blob/v24.x/lib/internal/process/task_queues.js#L60)

```js
// 保存为 order.cjs
Promise.resolve().then(() => console.log('promise'));
queueMicrotask(() => console.log('microtask'));
process.nextTick(() => console.log('nextTick'));
console.log('sync');

// sync → nextTick → promise → microtask
```

把同一段代码保存为 `order.mjs`，输出会变成 `sync → promise → microtask → nextTick`。ESM 入口的顶层求值已经在微任务处理中，V8 会继续清空微任务队列，之后 Node.js 才有机会处理新登记的 nextTick。这个差异来自入口代码的执行上下文。

**为什么有 nextTick？** Node.js 的回调式 API 需要一种方式，让调用者先把当前同步代码执行完，再尽早收到回调。比如缓存命中可以立刻拿到结果，缓存未命中得等 I/O。如果命中时直接调用回调，调用者观察到的顺序就会随缓存状态改变。用 `process.nextTick()` 推迟命中路径后，两条路径都能保持异步。构造函数需要等调用者装好监听器再发出事件，也是同一类需求。现代 Node.js 文档建议，大多数用户代码只需推迟执行时用 `queueMicrotask()`。[Node.js process API](https://nodejs.org/api/process.html#processnexttickcallback-args) · [nextTick 的使用场景](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick#why-use-processnexttick)

![缓存命中时用 nextTick 推迟回调，未命中时等待异步 I/O，两条路径都让调用者先跑完同步代码](./assets/node-next-tick-cache.svg)

## 案例与输出

把每个案例分别保存为对应的 `.cjs` 文件，再用 Node.js 运行。可以先看代码预测输出，再对照下面的顺序。

### 案例一 · 同一阶段的两个回调之间会处理微任务

保存为 `callback-checkpoint.cjs`，运行 `node callback-checkpoint.cjs`。

```js
setImmediate(() => {
  console.log('A');

  queueMicrotask(() => {
    console.log('microtask 1');
    process.nextTick(() => console.log('nextTick from microtask'));
  });
  Promise.resolve().then(() => console.log('microtask 2'));
  process.nextTick(() => console.log('nextTick from A'));
});

setImmediate(() => console.log('B'));
```

```text
A
nextTick from A
microtask 1
microtask 2
nextTick from microtask
B
```

A 返回后，Node.js 先执行已排队的 nextTick，再清空 V8 微任务队列。`microtask 1` 新登记的 nextTick 要等 `microtask 2` 执行完。两条队列都清空后，check 才继续执行同一批中的 B。[Node.js 队列处理源码](https://github.com/nodejs/node/blob/v24.x/lib/internal/process/task_queues.js#L59)

### 案例二 · check 回调里新增的 immediate 留到下一轮

保存为 `immediate-batch.cjs`，运行 `node immediate-batch.cjs`。

```js
setImmediate(() => {
  console.log('A');
  setImmediate(() => console.log('C'));
});

setImmediate(() => console.log('B'));
```

```text
A
B
C
```

本轮 check 开始时摘下的队列里有 A 和 B。A 执行时把 C 登记到新的队列，当前批次继续执行 B，下一轮 check 才执行 C。[Node.js Timers API](https://nodejs.org/api/timers.html#setimmediatecallback-args)

### 案例三 · 定时器在本次扫描期间到期

保存为 `timer-cutoff.cjs`，运行 `node timer-cutoff.cjs`。

```js
setTimeout(() => {
  setTimeout(() => console.log('B：定时器回调'), 0);
  setImmediate(() => console.log('check：immediate 回调'));

  // 故意占住 JS 线程，让 B 在 A 返回前就达到 1ms 的延迟阈值。
  const end = performance.now() + 30;
  while (performance.now() < end) {
    // 等待时间经过。
  }
  console.log('A：定时器回调返回');
}, 1);
```

```text
A：定时器回调返回
check：immediate 回调
B：定时器回调
```

Node.js 在进入这次 timers 处理时已经取好了 `now`，B 是 A 执行期间才登记的。等 A 返回时，虽然 B 的实际等待时间已经超过 1ms，当前扫描仍用原来的 `now` 判断，所以 B 留到下一次处理。期间 check 先执行 A 登记的 immediate。[Node.js 定时器源码](https://github.com/nodejs/node/blob/v24.x/lib/internal/timers.js#L563)

### 案例四 · beforeExit 里的微任务与循环重入

保存为 `before-exit.cjs`。用同一个脚本对照只登记微任务，以及在微任务里再登记一个 immediate 的结果。

```js
const scheduleImmediate = process.argv.includes('--with-immediate');

process.on('beforeExit', () => console.log('beforeExit'));
process.once('beforeExit', () => {
  queueMicrotask(() => {
    console.log('microtask');
    if (scheduleImmediate) {
      setImmediate(() => console.log('immediate'));
    }
  });
});
process.on('exit', () => console.log('exit'));
```

`node before-exit.cjs` 的输出

```text
beforeExit
microtask
exit
```

`node before-exit.cjs --with-immediate` 的输出

```text
beforeExit
microtask
immediate
beforeExit
exit
```

两次运行都会在退出检查前执行微任务。带参数时，微任务登记的 immediate 会让 libuv 重新运行。immediate 执行完后，Node.js 再次触发 `beforeExit`。用于登记任务的监听器由 `once` 注册，因此第二次只打印事件名。[Node.js 退出流程源码](https://github.com/nodejs/node/blob/v24.x/src/api/embed_helpers.cc#L37)

## FAQ

### `setTimeout(cb, 0)` 和 `setImmediate(cb)` 谁先执行？

**在入口脚本的同步顶层代码中同时登记这两个回调，Node.js 不保证谁先执行。** 以普通 CommonJS 入口为例，`setTimeout(cb, 0)` 按 1ms 处理。首次额外检查 timers 时，会有两种结果。

- **定时器已经到期。** 这次检查就会执行 timeout 回调，随后第一轮 check 执行 immediate 回调。
- **定时器还没到期。** 首次检查会把它留给后续处理。第一轮先在 check 执行 immediate 回调，再到 timers 处理已到期的定时器。

如果在**同一个 I/O 回调**里登记这两个回调，`setImmediate(cb)` 会先执行，因为该 I/O 回调之后，check 阶段先于常规 timers 阶段。[Node.js 指南中的对照示例](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick#setimmediate-vs-settimeout) · [libuv 循环源码](https://github.com/nodejs/node/blob/v24.x/deps/uv/src/unix/core.c#L399)

![入口顶层登记时，首次检查 timers 决定哪一个先执行。同一个 I/O 回调里，setImmediate 先执行。check 阶段中新登记的 immediate 留到下一轮](./assets/node-io-and-immediate.svg)

把下面的代码保存为 `io-order.cjs` 后用 Node.js 运行，可以看到 I/O 回调里两个调度 API 的执行顺序。

```js
const { readFile } = require('node:fs');

readFile(__filename, (err) => {
  if (err) throw err;
  setTimeout(() => console.log('timeout'), 0);
  setImmediate(() => console.log('immediate'));
});

// immediate
// timeout
```
