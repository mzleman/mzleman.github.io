---
title: "定时器模块 node:timers"
label: "node:timers"
description: "定时回调、进程存活与 Promise 定时器"
order: 19
---

`node:timers` 用来安排延迟执行、周期执行和 I/O 回调后的工作。`setTimeout()`、`setInterval()`、`setImmediate()` 和对应的清除函数都是 Node.js 的全局函数，可以直接使用，也可以从 `node:timers` 导入。需要用 `await` 等待时，从 `node:timers/promises` 导入相应的 API。 [Node.js Timers 文档](https://nodejs.org/api/timers.html)

下面的示例可分别保存为 `.mjs` 文件运行。

## 安排与取消回调

| API | 调用时机 | 取消方式 |
| --- | --- | --- |
| `setTimeout(fn, delay, ...args)` | 等待指定时间后调用一次 `fn` | `clearTimeout(handle)` |
| `setInterval(fn, delay, ...args)` | 按指定间隔重复调用 `fn` | `clearInterval(handle)` |
| `setImmediate(fn, ...args)` | 在事件循环的 check 阶段调用一次 `fn` | `clearImmediate(handle)` |

`setTimeout()` 和 `setInterval()` 的 `delay` 以毫秒计。到期后，事件循环会在有机会时执行回调。同步代码或其他回调占用线程时，实际执行会更晚。`setTimeout(fn, 0)` 在 Node.js 中按 `1` 毫秒处理，回调要等当前同步代码执行完。 [Node.js 定时器调度文档](https://nodejs.org/api/timers.html#scheduling-timers)

```js
const timeout = setTimeout(() => console.log('稍后执行'), 100)
clearTimeout(timeout)

let count = 0
const interval = setInterval(() => {
  count += 1
  console.log('第', count, '次')

  if (count === 3) {
    clearInterval(interval)
  }
}, 20)
```

输出依次是「第 1 次」「第 2 次」「第 3 次」。第一个定时器在回调开始前被清除了。 [Node.js 取消定时器文档](https://nodejs.org/api/timers.html#cancelling-timers)

## 返回值与定时器类

调用清除函数时，Node.js 可以传入创建定时器时返回的对象，浏览器则传入返回的数字 ID。浏览器的 ID 是正整数，在 JavaScript 中的类型为 `number`。 [Node.js 取消定时器文档](https://nodejs.org/api/timers.html#cancelling-timers) · [WHATWG HTML 标准 · Timers](https://html.spec.whatwg.org/multipage/timers-and-user-prompts.html#timers)

| 回调版 API | Node.js 返回值 | 浏览器 HTML 标准返回值 |
| --- | --- | --- |
| `setTimeout()` | `Timeout` 实例 | 数字 ID |
| `setInterval()` | `Timeout` 实例 | 数字 ID |
| `setImmediate()` | `Immediate` 实例 | HTML 标准未定义此 API |

```js
const timeout = setTimeout(() => {}, 1000)
const interval = setInterval(() => {}, 1000)
const immediate = setImmediate(() => {})

console.log(typeof timeout, timeout.constructor.name)     // object Timeout
console.log(typeof interval, interval.constructor.name)   // object Timeout
console.log(typeof immediate, immediate.constructor.name) // object Immediate

clearTimeout(timeout)
clearInterval(interval)
clearImmediate(immediate)
```

Node.js 在内部创建 `Timeout` 和 `Immediate` 实例。`node:timers` 提供创建定时器的函数，两个类的构造函数都没有公开导出。两个类的官方文档均未定义公开的实例属性或静态方法，下面列出它们公开的实例方法。 [Node.js `Timeout` 文档](https://nodejs.org/api/timers.html#class-timeout) · [Node.js `Immediate` 文档](https://nodejs.org/api/timers.html#class-immediate)

### `Timeout` 的实例方法

| 方法 | 作用 |
| --- | --- |
| `timeout.hasRef()` | 返回布尔值，表示该定时器是否持有让事件循环继续运行的引用 |
| `timeout.ref()` | 让仍在等待执行的定时器保持事件循环活跃，返回原实例 |
| `timeout.unref()` | 允许进程在只有这个定时器等待执行时退出，返回原实例 |
| `timeout.refresh()` | 从当前时间起按原延迟重新计时，返回原实例。对已触发的一次性定时器调用时，可以再次安排它的回调 |
| `timeout[Symbol.toPrimitive]()` | 返回可用于取消该定时器的数字 ID。这个 ID 只能在创建定时器的线程中使用，`Number(timeout)` 也能取得它 |
| `timeout[Symbol.dispose]()` | 取消定时器 |
| `timeout.close()` | 旧版取消方法，返回原实例。现代代码通常使用 `clearTimeout()` 或 `clearInterval()` |

### `Immediate` 的实例方法

| 方法 | 作用 |
| --- | --- |
| `immediate.hasRef()` | 返回布尔值，表示该任务是否持有让事件循环继续运行的引用 |
| `immediate.ref()` | 让仍在等待执行的任务保持事件循环活跃，返回原实例 |
| `immediate.unref()` | 允许进程在只有这个任务等待执行时退出，返回原实例 |
| `immediate[Symbol.dispose]()` | 取消尚未执行的任务，作用同 `clearImmediate()` |

## `setImmediate()` 与 `setTimeout()` 的顺序

在模块顶层同时安排 `setTimeout(fn, 0)` 和 `setImmediate(fn)`，两者的执行顺序没有保证。在一次文件读取的 I/O 回调里同时安排它们，事件循环会先到 check 阶段，因此这里的 `setImmediate()` 先执行。 [Node.js 事件循环指南](https://nodejs.org/learn/asynchronous-work/event-loop-timers-and-nexttick#setimmediate-vs-settimeout)

```js
import { readFile } from 'node:fs'

readFile(new URL(import.meta.url), error => {
  if (error) throw error

  setTimeout(() => console.log('setTimeout'), 0)
  setImmediate(() => console.log('setImmediate'))
  console.log('I/O 回调结束')
})
```

```text
I/O 回调结束
setImmediate
setTimeout
```

## 定时器会让进程继续运行吗？

默认情况下，仍在等待执行的 `Timeout` 和 `Immediate` 会让事件循环保持活跃。如果一项后台工作只需要在进程本来就还活着时执行，可以调用 `unref()`。它保留回调，但允许进程在没有其他待处理工作时先退出。`ref()` 恢复默认行为，`hasRef()` 用来查看该对象是否会让事件循环继续运行。 [Node.js `Timeout` 文档](https://nodejs.org/api/timers.html#class-timeout) · [Node.js `Immediate` 文档](https://nodejs.org/api/timers.html#class-immediate)

```js
const timer = setTimeout(() => console.log('后台任务'), 1000)

console.log(timer.hasRef()) // true
timer.unref()
console.log(timer.hasRef()) // false
```

单独运行时，脚本打印 `true` 和 `false` 后就会退出。如果进程因其他工作持续运行到定时器到期，仍会打印「后台任务」。

## Promise 版定时器

`node:timers/promises` 的 `setTimeout()` 和 `setImmediate()` 返回 Promise，可以直接 `await`。`setInterval()` 返回异步迭代器，用 `for await...of` 消费。 [Node.js Timers Promises API](https://nodejs.org/api/timers.html#timers-promises-api)

### `value` 用来传递什么？

| API | `value` 何时交给调用方 |
| --- | --- |
| `setTimeout(delay, value, options)` | 定时器到期后，`await` 取得该值 |
| `setImmediate(value, options)` | 安排的任务执行后，`await` 取得该值 |
| `setInterval(delay, value, options)` | 异步迭代器每次产出同一个值 |

省略 `value` 时，得到的是 `undefined`，适合只想等待一段时间的场景。传入的表达式在调用 API 时就会求值。比如 `setInterval(100, Date.now())` 可以让每轮循环拿到同一个起始时间，再用循环里的 `Date.now()` 算经过了多久。 [Node.js `timersPromises.setInterval()` 文档](https://nodejs.org/api/timers.html#timerspromisessetintervaldelay-value-options)

当结果已经准备好，只想延后交付时，可以直接传 `value`。例如 `await delay(50, '稍后重试')` 就把等待和返回值写在同一行。传入函数时，拿到的是函数本身，仍需显式调用它。

另一个用途是给 `Promise.race()` 的定时器分支提供兜底结果。下面模拟读取最新状态，如果 20 毫秒内还没拿到，就先使用缓存状态。取消信号只传给兜底定时器，因此读取操作会继续完成。

```js
import { setTimeout as delay } from 'node:timers/promises'

const controller = new AbortController()
const cachedStatus = { source: 'cache', online: true }
const loading = delay(100, { source: 'live', online: true })

try {
  const status = await Promise.race([
    loading,
    delay(20, cachedStatus, { signal: controller.signal }),
  ])
  console.log(status.source) // cache
} finally {
  controller.abort() // 最新结果先到时，清除仍在等待的兜底定时器
}
```

### `options` 有哪些选项？

这三个 API 的 `options` 都只有 `signal` 和 `ref` 两个文档化选项。 [Node.js `setTimeout()`](https://nodejs.org/api/timers.html#timerspromisessettimeoutdelay-value-options) · [`setImmediate()`](https://nodejs.org/api/timers.html#timerspromisessetimmediatevalue-options) · [`setInterval()`](https://nodejs.org/api/timers.html#timerspromisessetintervaldelay-value-options)

| 选项 | 默认值 | 作用 |
| --- | --- | --- |
| `signal` | `undefined` | 传入 `AbortSignal` 后可以取消等待。`setTimeout()`、`setImmediate()` 或迭代器的 `next()` 所返回的待完成 Promise 会以 `AbortError` 拒绝 |
| `ref` | `true` | 默认允许正在等待的定时器保持事件循环活跃。设为 `false` 后，如果没有其他工作保持进程运行，进程可以在定时器触发前退出 |

`options` 在 `value` 后面。只需要配置选项时，用 `undefined` 占住 `value` 的位置，例如 `delay(1000, undefined, { ref: false })` 或 `setImmediate(undefined, { signal })`。

```js
import { setTimeout as delay } from 'node:timers/promises'

const controller = new AbortController()
const pending = delay(1000, undefined, { signal: controller.signal })
controller.abort()

try {
  await pending
} catch (error) {
  if (error.name !== 'AbortError') throw error
  console.log(error.name) // AbortError
}
```

取消时，`await pending` 会抛出 `AbortError`。取消原因和监听器的用法可以参照 [AbortController 笔记](/blog/nodejs-apis/modules/abort-controller)。

```js
import { setTimeout as delay } from 'node:timers/promises'

delay(1000, '后台任务', { ref: false }).then(console.log)
console.log('同步代码结束')
```

单独运行这个脚本时，只会看到「同步代码结束」。如果有其他工作让进程持续运行到定时器到期，`.then()` 回调也会执行。

### 用 `for await...of` 消费周期定时器

`node:timers/promises` 的 `setInterval(delay, value, options)` 返回异步迭代器，每次迭代得到传入的 `value`。用 `break` 退出循环时，迭代器会关闭并清除定时器。 [Node.js `timersPromises.setInterval()` 文档](https://nodejs.org/api/timers.html#timerspromisessetintervaldelay-value-options)

```js
import { setInterval as every } from 'node:timers/promises'

let count = 0
for await (const value of every(20, '检查状态')) {
  count += 1
  console.log(value, count)
  if (count === 3) break
}
```

如果每轮检查要等待 I/O，可以在循环内 `await`，这样上一轮处理完才会进入下一轮。也可以在每轮工作完成后再 `await delay(ms)`，让间隔从工作结束时开始计算。
