---
title: ArrayBuffer、TypedArray、Buffer
description: Node.js 中的二进制数据视图、Buffer 创建与读写、内存池与回收，以及两个 Worker 共享内存的示例。
date: 2026-12-05
tags:
  - nodejs
  - javascript
draft: false
---

## 底层内存与视图

先分清两个角色。**底层内存**保存原始字节。**视图**引用其中一段连续的字节，并规定怎样读取和写入。同一块内存可以有多个视图，重叠位置上的字节由这些视图共享。

| 角色 | 名称 | 用途 |
| --- | --- | --- |
| 底层内存 | `ArrayBuffer` | JavaScript 标准类型。`new ArrayBuffer(16)` 分配 16 字节，读写时要创建视图 |
| 底层内存 | `SharedArrayBuffer` | JavaScript 标准类型，用于让多个线程访问同一块内存 |
| 视图 | `TypedArray` | JavaScript 的一组数组类型。每种类型都按固定宽度和数值类型解释元素，例如 `Uint8Array` 每个元素占 1 字节，`Uint16Array` 每个元素占 2 字节 |
| 视图 | `DataView` | JavaScript 标准类型。每次读写可以指定字节偏移、数值类型和字节序，例如先读 1 字节，再读 2 字节 |
| 视图 | `Buffer` | Node.js 提供的 `Uint8Array` 子类。每个元素占一个字节，取值为 0 到 255，还提供文本编码、解码和多字节整数读写方法 |

`TypedArray` 是这组类型的统称。创建时直接用具体类型，例如 `new Uint8Array(memory)`。除了 `Uint8Array`，标准还定义了这些类型。

- 其余整数视图有 `Int8Array`、`Uint8ClampedArray`、`Int16Array`、`Uint16Array`、`Int32Array` 和 `Uint32Array`。
- 浮点数视图有 `Float16Array`、`Float32Array` 和 `Float64Array`。
- `BigInt64Array` 和 `BigUint64Array` 每个元素占 8 字节，读写的值是 `BigInt`。

早期 Node.js 在 ECMAScript 标准化 `TypedArray` 之前就提供了 `Buffer`，用来读写文件和 TCP 连接中的原始字节。现在的 `Buffer` 继承自 `Uint8Array`，可以直接创建。 [ECMAScript TypedArray 类型表](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-typedarray-objects) · [ECMAScript DataView](https://tc39.es/ecma262/multipage/structured-data.html#sec-dataview-objects) · [Node.js 早期 Buffer 文档](https://nodejs.org/download/release/v5.7.0/docs/api/buffer.html)

比如，先分配 16 字节，再创建一个从偏移 `4` 开始、长度为 `3` 的 `Buffer` 视图。`buf[0]`、`buf[1]`、`buf[2]` 就对应底层偏移 `4`、`5`、`6`。`buf.buffer` 指向底层内存对象，`buf.byteOffset` 表示起点，`buf.length` 表示这段视图的字节数。 [Node.js Buffer 的字节偏移](https://nodejs.org/api/buffer.html#bufbyteoffset)

```js
import { Buffer } from 'node:buffer'

const memory = new ArrayBuffer(16)
const buf = Buffer.from(memory, 4, 3)

console.log(buf.buffer === memory) // true
console.log(buf.byteOffset, buf.length) // 4 3
console.log(buf instanceof Uint8Array) // true
```

即使创建时没有传入 `ArrayBuffer`，两个小 `Buffer` 也可能共用同一块底层内存。Node.js 会从预分配的内存池中为它们各取一段。下面用两个短字符串创建 Buffer，再比较底层对象和各自的字节范围。 [Node.js Buffer 内存池文档](https://nodejs.org/api/buffer.html#bufferpoolsize)

```js
const a = Buffer.from('hello', 'utf8')
const b = Buffer.from('world', 'utf8')

console.log(a.buffer === b.buffer) // 一次运行的结果是 true
console.log(a.buffer.byteLength) // 65536，整块底层内存的大小
console.log(a.byteOffset, a.length) // 0 5
console.log(b.byteOffset, b.length) // 8 5
```

这次 `a` 占底层偏移 `0–4`，`b` 占 `8–12`。两段各有 5 字节，修改 `a[0]` 时，`b` 的内容保持原样。两个 Buffer 是否分到同一个池块以及各自的偏移量取决于分配时池里的可用空间。

## 在 Node.js 中怎么选

- **处理 Node.js 的文件、套接字或文本编码时，用 `Buffer`。** 例如 `fs.promises.readFile()` 省略编码时就返回 `Buffer`，可以直接读字节或调用 `toString('utf8')` 解码。 [Node.js `readFile()` 文档](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options)
- **编写 Node.js 和浏览器共用的代码时，用 JavaScript 标准视图。** 逐字节处理用 `Uint8Array`，处理一组定宽数值用对应的 `TypedArray`，按偏移读取不同宽度或字节序的字段用 `DataView`。 [ECMAScript TypedArray](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-typedarray-objects) · [ECMAScript DataView](https://tc39.es/ecma262/multipage/structured-data.html#sec-dataview-objects)
- **接口明确要求 `ArrayBuffer` 时，确认它需要哪一段字节。** `buf.buffer` 是整块底层内存。需要只传 `buf` 覆盖的字节时，可以用 `new Uint8Array(buf).buffer` 取得大小恰好的副本。 [Node.js `buf.buffer` 文档](https://nodejs.org/api/buffer.html#bufbuffer)

## 创建和读取 `Uint8Array`

| 写法 | 内存行为 |
| --- | --- |
| `new Uint8Array(4)` | 分配 4 字节，初始值全为 `0` |
| `new Uint8Array([65, 66])` 或 `Uint8Array.from([65, 66])` | 分配新内存，把数组元素转换成字节写入 |
| `new Uint8Array(typedArray)` | 分配新内存，复制源视图的元素。源是 `Uint8Array` 或 `Buffer` 时，覆盖的字节原样复制 |
| `new Uint8Array(arrayBuffer, byteOffset, length)` | 在已有内存上创建共享视图，偏移和长度在这里都以字节为单位 |

逐字节读取用 `bytes[i]`，下标从 `0` 开始。例如 `new Uint8Array([65, 66])[0]` 返回 `65`。用 `[...bytes]` 可以查看整个视图里的字节值。 [ECMAScript TypedArray 构造规则](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-typedarray)

下面用 `Buffer` 当作已有视图，比较两种构造方式。

- **`new Uint8Array(buf)` 按 ECMAScript 规范复制视图里的字节。** 规范明确要求分配一个长度为 `buf.length` 的新 `ArrayBuffer`，将 `buf` 覆盖的字节原样写入新内存，并将副本的 `byteOffset` 设为 `0`。原视图前后的字节都留在原来的内存里。 [ECMAScript 从 TypedArray 复制的规则](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-initializetypedarrayfromtypedarray)
- **`new Uint8Array(buf.buffer, buf.byteOffset, buf.length)` 创建共享视图。** 传入的是原来的底层 `ArrayBuffer`，后两个参数选中 `buf` 所覆盖的同一段字节，因此两个视图的偏移和长度相同。 [ECMAScript 从 ArrayBuffer 创建视图的规则](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-initializetypedarrayfromarraybuffer)

```js
const buf = Buffer.from(new ArrayBuffer(16), 4, 3)
buf.write('ABC')

const copy = new Uint8Array(buf)
const view = new Uint8Array(buf.buffer, buf.byteOffset, buf.length)

// 依次打印底层内存大小、视图偏移和视图看到的字节
console.log(buf.buffer.byteLength, buf.byteOffset, [...buf]) // 16 4 [65, 66, 67]
console.log(copy.buffer.byteLength, copy.byteOffset, [...copy]) // 3 0 [65, 66, 67]
console.log(view.buffer.byteLength, view.byteOffset, [...view]) // 16 4 [65, 66, 67]
```

## `SharedArrayBuffer`

在 Node.js 中，可以把同一个 `SharedArrayBuffer` 通过 `workerData` 传给多个 Worker。主线程和每个 Worker 都有自己的 `Int32Array` 视图，这些视图读写的是同一块底层内存。 [Node.js Worker 共享内存文档](https://nodejs.org/api/worker_threads.html#portpostmessagevalue-transferlist)

下面的示例对 6 个整数分别求平方。第一个 Worker 写入索引 `0–2`，第二个写入 `3–5`，两边的写入范围不重叠。每个 Worker 写完后用 `parentPort.postMessage()` 通知主线程，主线程收到两个完成消息后才读取数组。把代码保存为 `shared-array-buffer.mjs`，运行 `node shared-array-buffer.mjs`。

```js
import { once } from 'node:events'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'

if (isMainThread) {
  const memory = new SharedArrayBuffer(6 * Int32Array.BYTES_PER_ELEMENT)
  const values = new Int32Array(memory)
  values.set([1, 2, 3, 4, 5, 6])

  const ranges = [[0, 3], [3, 6]]
  const done = ranges.map(([start, end]) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { memory, start, end },
    })
    return once(worker, 'message')
  })

  await Promise.all(done)
  console.log([...values]) // [1, 4, 9, 16, 25, 36]
} else {
  const { memory, start, end } = workerData
  const values = new Int32Array(memory)

  for (let i = start; i < end; i++) {
    values[i] **= 2
  }

  parentPort.postMessage('done')
}
```

主线程和两个 Worker 执行同一个文件，`isMainThread` 决定各自走哪个分支。消息只通知完成，计算结果从共享数组直接读取。 [Node.js Worker API 文档](https://nodejs.org/api/worker_threads.html) · [Node.js `events.once()` 文档](https://nodejs.org/api/events.html#eventsonceemitter-name-options)

如果把示例里的 `new SharedArrayBuffer(...)` 换成 `new ArrayBuffer(...)`，变化发生在 `new Worker(..., { workerData })` 这一步。Node.js 默认会把普通 `ArrayBuffer` 的字节复制给每个 Worker，所以两个 Worker 各自在自己的副本上计算。两条 `done` 消息照样会到达主线程，但消息只包含完成通知，主线程最后读到的还是 `[1, 2, 3, 4, 5, 6]`。用 `SharedArrayBuffer` 时，三个线程访问同一块底层内存，主线程读到的是 `[1, 4, 9, 16, 25, 36]`。如果用普通 `ArrayBuffer` 实现同一个计算，可以让 Worker 把算好的那一半通过消息发回去，再由主线程合并。 [Node.js Worker 数据传递文档](https://nodejs.org/api/worker_threads.html#portpostmessagevalue-transferlist)

## 创建 Buffer

### `Buffer.from()`

从已有数据创建 Buffer。第一个参数的类型决定怎样得到字节。

| 写法 | 字节从哪里来 |
| --- | --- |
| `Buffer.from('你好', 'utf8')` | 把字符串编码成字节，默认用 UTF-8 |
| `Buffer.from([65, 66])` | 把数组元素逐个转换成单字节 |
| `Buffer.from(buf)` 或 `Buffer.from(uint8Array)` | 复制原视图覆盖的字节。视图已经包含范围信息，无需再传偏移和长度 |
| `Buffer.from(arrayBuffer, byteOffset, length)` | 在传入的 `ArrayBuffer` 上创建视图，偏移和长度都以字节为单位，修改视图会写到底层内存 |

Node.js 可能从同一个内存池给多个小 Buffer 分配各自的范围。因此，即使 `Buffer.from(buf)` 复制了字节，两个实例的 `.buffer` 也可能指向同一个 `ArrayBuffer`。复制得到的字节范围彼此独立。 [Node.js `Buffer.from()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferfrombuffer)

#### 从其他视图创建 Buffer

`Buffer.from(view.buffer, view.byteOffset, view.byteLength)` 会**共享**原视图覆盖的字节。这种写法适用于 `Uint8Array`、其他 `TypedArray` 和 `DataView`。`view.buffer` 是整块底层内存，只传它会让新 Buffer 覆盖整块。所以要保留原视图的范围，就把 `byteOffset` 和 `byteLength` 一起传进去。对 `Uint16Array` 等每个元素占多个字节的视图，`byteLength` 才是这里需要的字节数。 [Node.js 从 `ArrayBuffer` 创建 Buffer 的规则](https://nodejs.org/api/buffer.html#static-method-bufferfromarraybuffer-byteoffset-length)

```js
const bytes = new Uint8Array([10, 20, 30, 40])
const part = new Uint8Array(bytes.buffer, 1, 2)
const view = new DataView(bytes.buffer, 1, 2)

const copy = Buffer.from(part)
const shared = Buffer.from(view.buffer, view.byteOffset, view.byteLength)

shared[0] = 99
console.log([...part]) // [99, 30]，共享视图看到了改动
console.log([...copy]) // [20, 30]，副本保留了复制时的值
```

直接传 `DataView` 没有读取它覆盖的字节这一用法，Node.js v24.23.0 实测 `Buffer.from(view)` 返回空 Buffer。直接传 `Uint16Array` 则会把每个元素转成一个字节，例如 `Buffer.from(new Uint16Array([0x1234]))` 得到 `[0x34]`。想复制 `Uint16Array` 底层的原始字节，可以用 `Buffer.copyBytesFrom()`。 [Node.js `Buffer.from()` 和 `Buffer.copyBytesFrom()` 文档](https://nodejs.org/api/buffer.html#static-method-buffercopybytesfromview-offset-length)

#### 数组元素的转换

传入数组时，每个元素对应一个字节。要原样保留数值，元素应为 0 到 255 的整数。转换遵循 `ToUint8` 规则，先按数值处理，再向零截去小数部分并取模 256。`NaN` 和正负无穷变成 `0`，因此无法解析的字符串也会变成 `0`。如果元素是 `BigInt` 或 `Symbol`，转换会抛出 `TypeError`。 [ECMAScript `ToUint8` 规则](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-touint8)

数组里的布尔值、字符串和嵌套数组也各自只占一个字节。对普通嵌套数组，转数值前会先转成字符串。

| 数组元素 | 转成数值的过程 | 最终字节 |
| --- | --- | --- |
| `true` | 布尔值转成 `1` | `1` |
| `''` | 空字符串转成 `0` | `0` |
| `[1]` | 转成字符串 `'1'`，再转成 `1` | `1` |
| `[1, 2]` | 转成字符串 `'1,2'`，再转成 `NaN` | `0` |
| `[]` | 转成空字符串 `''`，再转成 `0` | `0` |

```js
console.log([...Buffer.from([65, '66', 3.9, 256, -1, 'abc'])])
// [65, 66, 3, 0, 255, 0]

console.log([...Buffer.from([true, '', [1], [1, 2], []])])
// [1, 0, 1, 0, 0]
```

### `Buffer.alloc(size[, fill[, encoding]])`

分配指定字节数并初始化。省略 `fill` 时全部清零。传数字会用这个字节填满，传字符串则按指定编码把字节序列重复填入。`Buffer.alloc()` 单独分配底层内存，两次调用各自有一个 `ArrayBuffer`。 [Node.js `Buffer.alloc()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferallocsize-fill-encoding)

```js
console.log([...Buffer.alloc(4)]) // [0, 0, 0, 0]
console.log([...Buffer.alloc(4, 0xff)]) // [255, 255, 255, 255]
console.log(Buffer.alloc(4, 'AB', 'utf8').toString()) // ABAB
console.log(Buffer.alloc(4).buffer === Buffer.alloc(4).buffer) // false
```

### `Buffer.allocUnsafe(size)`

分配指定字节数，跳过初始化。初始内容可能是旧数据，读取或传给别处之前要确认整段字节都已经写过。较小的分配可以从预分配的内存池里取一段，所以两个小 Buffer 可能共用一个 `ArrayBuffer`。适合分配后马上写满的场景。需要零值或固定填充值时，直接用 `Buffer.alloc()`。 [Node.js `Buffer.allocUnsafe()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferallocunsafesize)

```js
const buf = Buffer.allocUnsafe(4)
buf.writeUInt32BE(0x12345678, 0) // 一次写满 4 字节
console.log(buf.toString('hex')) // 12345678
```

### `Buffer.allocUnsafeSlow(size)`

`Buffer.allocUnsafeSlow(size)` 用于**需要独立内存，而且分配后会马上写满**的场景。例如，从池块里取 40 字节长期保存，先单独分配 40 字节，再一次复制进去。`Buffer.alloc(40)` 也能分配独立内存，但它会先把 40 字节清零。既然接下来的复制会覆盖每一个字节，`allocUnsafeSlow(40)` 就可以省去这一步初始化。 [Node.js 独立分配示例](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferallocunsafeslowsize)

方法名里的两部分分别描述初始化和分配方式。

- **`Unsafe`** 表示跳过初始化。刚分配的字节可能留有旧数据，读取或传出之前要先写满。`Buffer.alloc(size)` 同样独立分配，但默认会把字节清零。
- **`Slow`** 表示这次分配绕过内部池。小尺寸的 `Buffer.allocUnsafe(size)` 可以从现有池块取一段，省一次底层内存分配。`Buffer.allocUnsafeSlow(size)` 即使只要几个字节，也会为它单独分配底层内存。 [Node.js `Buffer.allocUnsafeSlow()` 文档](https://nodejs.org/docs/latest-v24.x/api/buffer.html#static-method-bufferallocunsafeslowsize)

```js
const pooled = Buffer.allocUnsafe(4)
const standalone = Buffer.allocUnsafeSlow(4)
standalone.write('ABCD') // 先写满 4 字节

console.log(pooled.length, pooled.buffer.byteLength) // 4 65536（池块为 64 KiB 时）
console.log(standalone.length, standalone.buffer.byteLength) // 4 4
console.log(standalone.toString()) // ABCD
```

## 内存池与内存统计

**池块大小。** `Buffer.poolSize` 表示每次新建池块时分配的字节数。Node.js v24.23.0 实测默认值为 `65536`（64 KiB）。修改这个值会影响之后新建的池块，已有池块保持原来的大小。 [Node.js `Buffer.poolSize` 文档](https://nodejs.org/api/buffer.html#bufferpoolsize) · [Node.js v24.23.0 实现](https://github.com/nodejs/node/blob/v24.23.0/lib/buffer.js)

**池块。** 每个池块对应一整个 `ArrayBuffer`。Node.js 从当前池块顺序取出小段空间，剩余空间不足时就换一块新的。旧池块仍可能被已有的 Buffer 引用，所以可以同时有多块存活。`buf.length` 是当前视图的字节数，`buf.buffer.byteLength` 是它所用的整块底层内存的字节数。Node.js 没有公开字段单独统计所有存活池块的总大小。 [Node.js Buffer 的字节偏移](https://nodejs.org/api/buffer.html#bufbyteoffset) · [Node.js v24.23.0 实现](https://github.com/nodejs/node/blob/v24.23.0/lib/buffer.js)

**独立分配。** `Buffer.alloc(size)` 和 `Buffer.allocUnsafeSlow(size)` 都会为该 Buffer 单独分配底层内存。前者会初始化，后者跳过初始化，读之前要先写满。在 Node.js v24.23.0 中，`Buffer.allocUnsafe(size)` 和复制现有 Buffer 的 `Buffer.from(buf)` 在长度达到 `Buffer.poolSize` 的一半时也会独立分配。JavaScript 的 `new ArrayBuffer(size)` 和 `new Uint8Array(buf)` 同样会创建独立的底层内存。要计算手上一组 Buffer 占用的底层字节，可以按 `.buffer` 对象去重后，把各自的 `.byteLength` 加起来。 [Node.js Buffer 分配文档](https://nodejs.org/api/buffer.html#static-method-bufferallocunsafeslowsize) · [ECMAScript TypedArray 复制规则](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-initializetypedarrayfromtypedarray)

**`process.memoryUsage().arrayBuffers`。** 这个值以字节为单位，包含 Node.js 跟踪到的 `ArrayBuffer` 和 `SharedArrayBuffer` 底层内存，其中既有 Buffer 池块和独立分配，也有程序创建的其他 `ArrayBuffer`。从现有池块里分出一个视图，可以不增加这个值。两次采样的差值是这段时间内分配和回收共同造成的净变化。 [Node.js 内存统计文档](https://nodejs.org/api/process.html#processmemoryusage)

```js
const before = process.memoryUsage().arrayBuffers
const buf = Buffer.alloc(1024 * 1024)
const after = process.memoryUsage().arrayBuffers

console.log(buf.buffer.byteLength) // 此次独立分配的底层大小，1048576
console.log(after - before) // 本次运行的净增量，1048576
```

## 内存回收

Buffer 对象本身位于 V8 的 JavaScript 堆上。底层字节通常存放在 V8 堆之外，仍属于同一个 Node.js 进程。

`Buffer` 和其他 `TypedArray` 的视图对象可以各自回收。对于固定大小的底层内存，回收的是整块分配的内存。即使一个视图只覆盖几个字节，只要它还能被访问到，就会让整个底层 `ArrayBuffer` 继续存活。原来的大视图即使已经不可达，也不影响这一点。若底层内存来自 Buffer 池，Node.js 也可能仍持有当前池块。等相关引用都消失后，这块内存才有机会被回收，具体时机由运行时决定。 [Node.js `subarray()` 文档](https://nodejs.org/api/buffer.html#bufsubarraystart-end) · [Node.js Buffer 内存池说明](https://nodejs.org/api/buffer.html#static-method-bufferallocunsafeslowsize)

只需保留原 Buffer 的一小段数据时，用 `Buffer.alloc()` 为 `newView` 分配独立内存，再用 `view.copy(newView)` 把字节写入。 [Node.js `Buffer.alloc()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferallocsize-fill-encoding)

```js
function readPrefix() {
  const source = Buffer.alloc(1024 * 1024)
  source.write('hello')
  const view = source.subarray(0, 5)

  const newView = Buffer.alloc(view.length)
  view.copy(newView)
  return newView
}

const prefix = readPrefix()
console.log(prefix.toString(), prefix.buffer.byteLength) // hello 5
```

函数返回后，外部只保留了独立的 5 字节副本。原来的 1 MiB 内存没有了引用，可以等待垃圾回收。如果只需要一个标准字节视图，`new Uint8Array(view)` 也会分配新的 `ArrayBuffer` 并复制字节。 [ECMAScript TypedArray 复制规则](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-initializetypedarrayfromtypedarray)

## Buffer 实例属性

### `buf.length`

当前视图的元素个数。Buffer 的每个元素占一个字节，所以 `buf.length` 等于 `buf.byteLength`。

### `buf.byteLength`

当前视图覆盖的字节数。视图只覆盖底层内存的一部分时，这个值小于 `buf.buffer.byteLength`。

### `buf.byteOffset`

当前视图在底层内存里的起始字节偏移。即使 `buf.byteOffset` 大于零，读写 `buf` 时的下标仍从 `0` 开始。 [Node.js `buf.byteOffset` 文档](https://nodejs.org/api/buffer.html#bufbyteoffset)

### `buf.buffer`

整个底层 `ArrayBuffer` 或 `SharedArrayBuffer`，其大小是 `buf.buffer.byteLength`。在同一块内存上创建范围相同的视图时，可以传入 `buf.buffer`、`buf.byteOffset` 和 `buf.byteLength`。 [Node.js `buf.buffer` 文档](https://nodejs.org/api/buffer.html#bufbuffer)

### `buf[i]`

通过下标读取一个字节。用 `buf[i] = value` 可以直接改写这个位置的字节。

## Buffer 实例方法

### `buf.readUInt8(offset)`

读取指定偏移处的一个字节，返回 `0` 到 `255` 的无符号整数。

### `buf.readUInt16BE(offset)`

从指定偏移读取两个字节，按高位字节在前的顺序解释成无符号整数。

### `buf.readUInt16LE(offset)`

从指定偏移读取两个字节，按低位字节在前的顺序解释成无符号整数。

### `buf.toString(encoding, start, end)`

将指定范围内的字节解码成字符串，默认用 UTF-8，范围不包含 `end`。

### `buf.indexOf(value)`

查找字节或文本首次出现的位置，返回字节偏移，找不到时返回 `-1`。

### `buf.includes(value)`

判断是否包含指定的字节或文本，返回 `true` 或 `false`。

### `buf.writeUInt8(value, offset)`

将 `0` 到 `255` 的无符号整数写入指定位置，占一个字节。

### `buf.writeUInt16BE(value, offset)`

从指定偏移开始写入两个字节，高位字节在前。读取同一个字段时用 `readUInt16BE()`。

### `buf.writeUInt16LE(value, offset)`

从指定偏移开始写入两个字节，低位字节在前。读取同一个字段时用 `readUInt16LE()`。

### `buf.write(text, offset, length, encoding)`

写入编码后的文本。`length` 是字节上限，返回实际写入的字节数。UTF-8 字符只会完整写入。 [Node.js `buf.write()` 文档](https://nodejs.org/api/buffer.html#bufwritestring-offset-length-encoding)

```js
import { Buffer } from 'node:buffer'

const buf = Buffer.alloc(8)
buf.writeUInt16BE(0x1234, 0)
const written = buf.write('你好', 2, 6, 'utf8')

console.log(buf[0]) // 18，即 0x12
console.log(buf.readUInt16BE(0)) // 4660，即 0x1234
console.log(buf.toString('utf8', 2, 2 + written)) // 你好
```

### `buf.fill(value, start, end)`

原地填充指定范围的字节，范围不包含 `end`。

### `buf.set(bytes, offset)`

从 `offset` 开始，把数组或 `TypedArray` 的元素逐个写进 `buf`，每个元素占一个字节。

### `buf.copy(target, targetStart, sourceStart, sourceEnd)`

把 `buf` 的指定范围复制到已有的 `target`，范围不包含 `sourceEnd`，返回实际复制的字节数。`buf.set()` 的接收者是写入目标，`buf.copy()` 的接收者是复制来源。 [Node.js `buf.copy()` 文档](https://nodejs.org/api/buffer.html#bufcopytarget-targetstart-sourcestart-sourceend)

### `buf.subarray(start, end)`

创建一个共享底层内存的子视图，范围不包含 `end`。改写子视图的字节也会写到原 Buffer，原 Buffer 的长度保持不变。 [Node.js `subarray()` 文档](https://nodejs.org/api/buffer.html#bufsubarraystart-end)

```js
const buf = Buffer.from('ABCDE')
const view = buf.subarray(1, 3)

console.log(view.toString(), buf.length) // BC 5
view[0] = 0x58
console.log(buf.toString()) // AXCDE
```

### `buf.slice(start, end)`

旧版 API，同样创建共享视图，现已弃用。新代码用 `buf.subarray()`。 [Node.js `slice()` 文档](https://nodejs.org/api/buffer.html#bufslicestart-end)

## Buffer 静态属性

### `Buffer.poolSize`

Node.js 新建一个内部池块时使用的字节数。 [Node.js `Buffer.poolSize` 文档](https://nodejs.org/api/buffer.html#bufferpoolsize)

### `Buffer.BYTES_PER_ELEMENT`

每个元素占用的字节数，继承自 `Uint8Array`，值为 `1`。

## Buffer 其他静态方法

### `Buffer.byteLength(value[, encoding])`

传入字符串时，计算按指定编码转换后的字节数，默认用 UTF-8。例如 `Buffer.byteLength('你好', 'utf8')` 返回 `6`。传入 Buffer、TypedArray 或 DataView 时，返回视图覆盖的字节数。 [Node.js `Buffer.byteLength()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferbytelengthstring-encoding)

### `Buffer.compare(a, b)`

按字节顺序比较两个 Buffer 或 Uint8Array。`a` 在前时返回 `-1`，字节完全相同时返回 `0`，`a` 在后时返回 `1`。可以用 `[a, b].sort(Buffer.compare)` 排序。 [Node.js `Buffer.compare()` 文档](https://nodejs.org/api/buffer.html#static-method-buffercomparebuf1-buf2)

### `Buffer.concat(list[, totalLength])`

按顺序把多个 Buffer 或 Uint8Array 的字节复制到一个新 Buffer。省略 `totalLength` 时，结果长度是所有输入的字节数之和。指定长度较短时截断，较长时用零填充尾部。 [Node.js `Buffer.concat()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferconcatlist-totallength)

### `Buffer.copyBytesFrom(view[, offset[, length]])`

原样复制 TypedArray 覆盖的底层字节。可选的 `offset` 和 `length` 按源视图的元素计数。例如从 `Uint16Array` 复制一个元素会得到两个字节。 [Node.js `Buffer.copyBytesFrom()` 文档](https://nodejs.org/api/buffer.html#static-method-buffercopybytesfromview-offset-length)

### `Buffer.isBuffer(value)`

判断一个值是否为 Buffer。传入普通 `Uint8Array` 时返回 `false`。 [Node.js `Buffer.isBuffer()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferisbufferobj)

### `Buffer.isEncoding(encoding)`

判断编码名称是否受 Buffer 支持。例如 `Buffer.isEncoding('utf8')` 返回 `true`。 [Node.js `Buffer.isEncoding()` 文档](https://nodejs.org/api/buffer.html#static-method-bufferisencodingencoding)

参考 [Node.js Buffer API 文档](https://nodejs.org/api/buffer.html)。
