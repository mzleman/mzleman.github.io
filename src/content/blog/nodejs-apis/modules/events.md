---
title: "事件模块 node:events"
label: "node:events"
description: "注册监听器、触发与等待事件"
order: 5
---

`node:events` 提供 `EventEmitter` 类，用来注册监听器和触发事件。事件名可以是字符串或 `Symbol`。 [Node.js Events 文档](https://nodejs.org/api/events.html)

## `EventEmitter` 实例方法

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

## `'error'` 事件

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

## `events.once()`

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

### 等待期间收到 `'error'`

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

## `events.on()`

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
