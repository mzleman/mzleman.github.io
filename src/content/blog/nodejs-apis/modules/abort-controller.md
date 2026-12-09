---
title: "取消异步操作 AbortController"
label: "AbortController"
description: "取消异步操作、组合信号与设置超时"
order: 14
---

`AbortController` 和 `AbortSignal` 是 WHATWG DOM 标准定义的 Web API。Node.js 将这两个类作为全局类提供，可以直接写 `new AbortController()`，也可以通过 `globalThis.AbortController` 访问，无需导入。 [Node.js 全局对象文档](https://nodejs.org/api/globals.html#class-abortcontroller) · [WHATWG DOM 标准](https://dom.spec.whatwg.org/#aborting-ongoing-activities)

## 学习要点

调用方持有 `controller`，通过 `controller.abort()` 发出取消信号。异步操作接收 `controller.signal`，在取消时停止自己的工作、释放资源或结束等待。Promise 本身没有取消方法，操作需要支持 `signal` 才能响应取消。 [DOM 规范 · 在 API 中使用取消信号](https://dom.spec.whatwg.org/#using-abortcontroller-and-abortsignal-objects-in-apis)

示例可分别保存为 `.mjs` 文件运行。

## `AbortController` 与 `AbortSignal`

| 成员 | 作用 |
| --- | --- |
| `controller.signal` | 取得控制器关联的信号，同一个控制器始终返回同一个信号 |
| `controller.abort([reason])` | 将信号标记为已取消，保存原因，并同步触发一次 `'abort'` 事件 |
| `signal.aborted` | 取消前为 `false`，取消后始终为 `true` |
| `signal.reason` | 取消前为 `undefined`，取消后保存第一次取消的原因。省略原因时是名为 `AbortError` 的 `DOMException` |
| `signal.throwIfAborted()` | 信号已取消时直接抛出 `signal.reason`，可用来在开始工作前检查信号 |
| `signal.addEventListener('abort', fn, { once: true })` | 注册一次性监听器，响应后续的取消。信号已取消时，新注册的监听器不会补收到事件 |

`AbortSignal` 继承自 `EventTarget`，也可以给 `signal.onabort` 赋值来处理取消。一个信号可以传给多个操作，让它们一起响应取消。信号一旦取消就无法重置，下一轮操作需要一个新的控制器。 [Node.js `AbortSignal` 文档](https://nodejs.org/api/globals.html#class-abortsignal)

```js
const controller = new AbortController()
const { signal } = controller
const reason = new Error('切换任务')

signal.addEventListener('abort', () => {
  console.log(signal.aborted, signal.reason === reason) // true true
}, { once: true })

controller.abort(reason)
// 信号已经取消，第二次调用会直接返回，保留第一次的 reason，也不会再次触发 'abort' 事件。
controller.abort(new Error('再次取消'))

try {
  signal.throwIfAborted()
} catch (error) {
  console.log(error.message) // 切换任务
}
```

## 取消 Node.js 定时器

`node:timers/promises` 的 `setTimeout(delay, value, { signal })` 支持取消。下面先开始等待，再手动取消。定时器的 Promise 以 `AbortError` 拒绝，自定义原因可以从错误的 `cause` 取到。 [Node.js 定时器文档](https://nodejs.org/api/timers.html#cancelling-timers)

```js
import { setTimeout as delay } from 'node:timers/promises'

const controller = new AbortController()
const reason = new Error('用户取消等待')
const waiting = delay(1000, '完成', { signal: controller.signal })

controller.abort(reason)

try {
  await waiting
} catch (error) {
  if (error.name !== 'AbortError') throw error
  console.log(error.name, error.cause === reason) // AbortError true
}
```

也可以直接对 `delay()` 返回的 Promise 调用 `.catch()`。这里先注册错误处理函数，再调用 `abort()`。

```js
import { setTimeout as delay } from 'node:timers/promises'

const controller = new AbortController()
const reason = new Error('用户取消等待')
const waiting = delay(1000, '完成', { signal: controller.signal })
  .catch(error => {
    if (error.name !== 'AbortError') throw error
    console.log(error.name, error.cause === reason) // AbortError true
  })

controller.abort(reason)

console.log(await waiting) // undefined
```

`waiting` 是 `.catch()` 返回的新 Promise。定时器正常完成时，`await waiting` 得到 `'完成'`。取消时，回调处理了 `AbortError` 且没有返回值，所以 `await waiting` 得到 `undefined`。回调重新抛出的其他错误会在 `await waiting` 时继续抛出。

取消的范围和错误由各 API 定义。例如，`fs.readFile()` 收到取消信号后停止内部缓冲，已经发出的操作系统读请求仍可能完成。 [Node.js `fs.readFile()` 文档](https://nodejs.org/api/fs.html#fsreadfilepath-options-callback)

## 取消 `fetch()` 请求

Node.js 和浏览器的 `fetch()` 都可以接收 `{ signal }`。下面发起请求后立即调用 `controller.abort()`。省略取消原因时，尚未完成的 `fetch()` 会以 `AbortError` 拒绝。 [Fetch 规范 · `fetch()`](https://fetch.spec.whatwg.org/#fetch-method)

```js
const controller = new AbortController()
const request = fetch('https://example.com', {
  signal: controller.signal,
})

controller.abort()

try {
  const response = await request
  console.log(await response.text())
} catch (error) {
  if (error.name !== 'AbortError') throw error
  console.log('请求已取消')
}
```

如果 `fetch()` 已经返回 `Response`，调用 `abort()` 仍能中止尚未读完的响应体，此时 `response.text()` 或 `response.json()` 返回的 Promise 会拒绝。 [Fetch 规范 · 中止 `fetch()`](https://fetch.spec.whatwg.org/#abort-fetch)

## 超时与组合信号

| 方法 | 作用 |
| --- | --- |
| `AbortSignal.abort([reason])` | 创建一个已经取消的信号，适合测试调用前就已取消的情况 |
| `AbortSignal.timeout(ms)` | 创建一个在指定毫秒数后取消的信号，取消原因为名叫 `TimeoutError` 的 `DOMException` |
| `AbortSignal.any(signals)` | 任意一个输入信号取消时，组合信号也取消，并采用最先触发取消的原因。传入时已有信号取消，则采用列表中第一个已取消信号的原因 |

用 `AbortSignal.any()` 可以让同一个操作同时响应手动取消和超时。下面由超时触发取消，定时器仍用 `AbortError` 拒绝，`signal.reason.name` 则是 `TimeoutError`。如果手动取消先触发，组合信号会保留手动取消的原因。 [Node.js `AbortSignal` 静态方法](https://nodejs.org/api/globals.html#class-abortsignal) · [DOM 规范 · `AbortSignal`](https://dom.spec.whatwg.org/#interface-AbortSignal)

```js
import { setTimeout as delay } from 'node:timers/promises'

const controller = new AbortController()
const deadline = AbortSignal.timeout(50)
const signal = AbortSignal.any([controller.signal, deadline])

try {
  await delay(1000, '完成', { signal })
} catch (error) {
  if (error.name !== 'AbortError') throw error
  console.log(error.name, signal.reason.name) // AbortError TimeoutError
  console.log(signal.reason === deadline.reason) // true
}
```

## `addAbortListener()` 与 `Symbol.dispose`

`addAbortListener(signal, listener)` 从 `node:events` 导入，用来注册一次性的 `'abort'` 监听器。即使其他监听器调用了 `stopImmediatePropagation()`，这个回调也仍会执行。 [Node.js `events.addAbortListener()` 文档](https://nodejs.org/api/events.html#eventsaddabortlistenersignal-listener)

`Symbol.dispose` 是 ECMAScript 定义的一个 Symbol，可以用作对象上清理方法的属性键。`addAbortListener()` 返回的订阅对象提供了这个方法，可以通过 `subscription[Symbol.dispose]()` 调用。 [ECMAScript · `Symbol.dispose`](https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-symbol.dispose)

- **信号先取消**。一次性监听器自动移除，回调负责清理操作自己的资源，例如调用 `clearTimeout()`。
- **操作先结束，信号尚未取消**。监听器仍然注册在信号上。如果该操作已经不需要响应取消，就调用 `subscription[Symbol.dispose]()` 主动移除监听器。

```js
import { addAbortListener } from 'node:events'

const controller = new AbortController()
const { signal } = controller

const subscription = addAbortListener(signal, () => {
  console.log('第一个监听器')
})

addAbortListener(signal, () => {
  console.log('第二个监听器')
})

subscription[Symbol.dispose]()
controller.abort() // 只输出「第二个监听器」
```

## 给自己的异步函数加上 `signal`

开始工作前用 `signal.throwIfAborted()` 检查是否已取消。运行中收到取消事件时，先清理操作占用的资源，再用 `signal.reason` 拒绝 Promise。正常完成时也要移除取消监听器，因为信号可能一直不会触发。 [DOM 规范 · 在 API 中使用取消信号](https://dom.spec.whatwg.org/#using-abortcontroller-and-abortsignal-objects-in-apis)

```js
import { addAbortListener } from 'node:events'

async function wait(ms, { signal } = {}) {
  signal?.throwIfAborted()

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      subscription?.[Symbol.dispose]()
      resolve()
    }, ms)

    const subscription = signal && addAbortListener(signal, () => {
      clearTimeout(timer)
      reject(signal.reason)
    })
  })
}

const reason = new Error('任务已取消')
const controller = new AbortController()
const pending = wait(1000, { signal: controller.signal })
controller.abort(reason)

try {
  await pending
} catch (error) {
  console.log(error === reason) // true
}

try {
  await wait(1000, { signal: AbortSignal.abort(reason) })
} catch (error) {
  console.log(error === reason) // true
}
```

### 观察取消和定时器回调的执行顺序

下面是加了日志的版本。保存为 `wait-order.mjs`，用 `node wait-order.mjs --abort` 观察主动取消，用 `node wait-order.mjs` 观察定时器正常完成。示例从 `setImmediate()` 的回调开始，观察 Node.js 在该回调结束后如何处理 `nextTick` 队列和 Promise 微任务。 [Node.js `process.nextTick()` 与微任务](https://nodejs.org/api/process.html#when-to-use-queuemicrotask-vs-processnexttick)

```js
import { addAbortListener } from 'node:events'

async function wait(ms, { signal } = {}) {
  signal?.throwIfAborted()

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      console.log('timer 回调：移除取消监听器')
      subscription?.[Symbol.dispose]()
      resolve()
    }, ms)

    const subscription = signal && addAbortListener(signal, () => {
      console.log('abort 回调：清除定时器')
      clearTimeout(timer)
      reject(signal.reason)
    })
  })
}

setImmediate(() => {
  const controller = new AbortController()
  const pending = wait(20, { signal: controller.signal })

  pending
    .then(() => console.log('Promise 的 then 回调'))
    .catch(() => console.log('Promise 的 catch 回调'))

  if (process.argv.includes('--abort')) {
    console.log('调用 abort() 前')
    controller.abort()
    console.log('调用 abort() 后')
  }

  process.nextTick(() => console.log('nextTick 回调'))
  console.log('同步代码结束')
})
```

主动取消时的输出

```text
调用 abort() 前
abort 回调：清除定时器
调用 abort() 后
同步代码结束
nextTick 回调
Promise 的 catch 回调
```

`abort` 回调在 `controller.abort()` 返回前就清除了定时器。当前同步回调结束后，Node.js 先执行这里排入的 `nextTick` 回调，再执行 Promise 的 `catch` 回调。

定时器正常完成时的输出

```text
同步代码结束
nextTick 回调
timer 回调：移除取消监听器
Promise 的 then 回调
```

定时器到期后，`timer` 回调先移除取消监听器，再调用 `resolve()`。`then` 回调在定时器回调返回后作为 Promise 微任务执行。
