---
title: "执行上下文模块 node:vm"
label: "node:vm"
description: "在指定上下文执行 JavaScript，复用已编译的脚本，并理解状态与超时的边界。"
order: 13
---

`node:vm` 可以把 JavaScript 源码字符串编译成脚本或函数，再放到指定的 V8 上下文里执行。每个新上下文有自己的 `globalThis` 和 `Array`、`Object` 等内建对象。比如，测试同一段脚本在两套全局配置下的行为时，可以给每套配置建一个上下文。这些代码仍在当前 Node.js 进程和调用线程中运行。`node:vm` 提供的是 JavaScript 上下文隔离，不能作为安全沙箱。只运行可信源码。 [Node.js VM 文档](https://nodejs.org/api/vm.html#vm-executing-javascript)

下面的代码块各自是一个完整的 `.mjs` 文件，文件名写在第一行注释里。保存后用 `node 文件名.mjs` 运行。最后的 ES Module 示例需要额外的启动参数。

## `runInNewContext()`：调用时准备上下文

`runInNewContext(code, contextObject, options)` 可以一次准备上下文、编译并执行脚本。传入对象的属性在脚本里可以像全局变量一样读取，脚本对这些全局属性的写入也能从原对象上读到。

```js
// vm-once.mjs
import { runInNewContext } from 'node:vm'

const input = { subtotal: 240, minimum: 200 }
const result = runInNewContext(`
  globalThis.discount = subtotal >= minimum ? 30 : 0
  subtotal - discount
`, input)

console.log(result) // 210
console.log(input.discount) // 30
```

这里有两个输出渠道。`subtotal - discount` 的值是脚本求值结果，写到 `globalThis.discount` 的值会留在 `input` 上。传进去的对象没有被深拷贝。比如 `input` 有一个嵌套对象 `order`，脚本写入 `order.total` 时，调用方也会看到这次修改。 [Node.js `vm.runInNewContext()`](https://nodejs.org/api/vm.html#vmruninnewcontextcode-contextobject-options)

## ECMAScript 脚本求值规则

`runInContext()` 和 `runInNewContext()` 返回脚本的求值结果。ECMAScript 用完成值（*completion value*）记录语句求值产生的值。表达式语句会产生表达式的值。对一组顺序执行的语句，如果后一条语句的完成值为空，就沿用前面已有的完成值。整段脚本正常结束时，如果完成值仍为空，求值结果就是 `undefined`。这里的「空」是规范里的内部状态，和表达式实际产生的 `undefined` 有区别。 [ECMAScript 语句列表求值](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-block-runtime-semantics-evaluation) · [ECMAScript 脚本求值](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-runtime-semantics-scriptevaluation)

| 传给 `runInNewContext()` 的源码 | 返回值 | 原因 |
| --- | --- | --- |
| `1 + 2` | `3` | 表达式语句产生 `3` |
| `const x = 9` | `undefined` | 声明的完成值为空 |
| `1 + 2; const x = 9` | `3` | 后面的声明保留前一条语句的值 |
| `99; const x = 1; const y = 2` | `99` | 两条声明的完成值都为空，逐条沿用 `99` |
| `1 + 2; undefined` | `undefined` | 最后一条表达式实际产生 `undefined` |
| `if (true) { 42 }` | `42` | `if` 语句带出所执行分支的值 |
| `99; if (false) { 42 }` | `undefined` | 没有进入分支，`if` 的完成值是 `undefined` |
| `99; if (true) {}` | `undefined` | 进入了分支，但空块的完成值由 `if` 转为 `undefined` |
| `99; for (let i = 0; i < 0; i++) { i }` | `undefined` | 循环体执行零次，保留循环自身的初始结果 `undefined` |
| `for (let i = 0; i < 3; i++) { i }` | `2` | 最后一轮循环体求得 `2` |
| `99; while (false) { 42 }` | `undefined` | 循环体执行零次，保留循环自身的初始结果 `undefined` |
| `let i = 0; while (i < 3) { ++i }` | `3` | 最后一轮循环体里的 `++i` 求得 `3` |

`for` 和 `while` 都从 `undefined` 开始记录循环结果。每轮循环体的完成值只要非空，就会更新这个结果。`for` 的更新表达式 `i++` 只推进计数器，循环结果由循环体更新。表里以 `99` 开头的例子可以看出，即使没有执行分支或循环体，整条语句的完成值仍可能是 `undefined`，从而覆盖前面的 `99`。 [ECMAScript `if` 求值](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-if-statement-runtime-semantics-evaluation) · [ECMAScript `for` 循环体求值](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-forbodyevaluation) · [ECMAScript `while` 求值](https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-whileloopevaluation)

前面的折扣脚本特意把 `subtotal - discount` 写成最后一条表达式语句，调用方就能直接拿到计算结果。

### 源码解析方式与顶层 `await`

ECMAScript 的 `Script` 和 `Module` 是两种源码解析方式。`Module` 允许顶层 `await`，`Script` 中的 `await` 表达式要写在 `async` 函数里。调用方文件即使是 `.mjs`，传给 `vm` 的字符串仍按所用 API 的规则解析。 [ECMAScript Script 语法](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-scripts) · [ECMAScript Module 语法](https://tc39.es/ecma262/multipage/ecmascript-language-scripts-and-modules.html#sec-modules)

| API | 源码如何解析 | `await` 和 `return` |
| --- | --- | --- |
| `runInContext()`、`runInNewContext()`、`runInThisContext()`、`new Script()` | `Script` | 顶层 `await` 和 `return` 都会触发 `SyntaxError` |
| `new SourceTextModule()`（实验性） | `Module`（ESM） | 支持顶层 `await`，顶层 `return` 会触发 `SyntaxError` |
| `compileFunction()` | 普通函数体 | 支持直接写 `return`，`await` 表达式要写在内部定义的 `async` 函数里 |

用脚本 API 做异步计算时，可以把 `await` 放进一个立即调用的 `async` 函数。这个调用表达式产生的 Promise 就是脚本的求值结果，调用方可以再 `await` 它。

```js
// vm-async-script.mjs
import { runInNewContext } from 'node:vm'

try {
  runInNewContext('await Promise.resolve(42)')
} catch (error) {
  console.log(error.name) // SyntaxError
}

const pending = runInNewContext(`
  (async () => {
    const result = await Promise.resolve(42)
    return result
  })()
`)

console.log(await pending) // 42
```

如果源码本身要写 `export const result = await Promise.resolve(42)`，可以用文末介绍的 `SourceTextModule()`，启动时加上 `--experimental-vm-modules`。链接后等 `await module.evaluate()` 完成，再从 `module.namespace.result` 读取导出值。 [Node.js `vm.SourceTextModule`](https://nodejs.org/api/vm.html#class-vmsourcetextmodule) · [Node.js `module.evaluate()`](https://nodejs.org/api/vm.html#moduleevaluateoptions)

## `createContext()` 和 `runInContext()`：让多段脚本共享状态

`createContext(object)` 会把原对象准备成一个可执行脚本的上下文，并返回同一个对象。之后可以把它反复交给 `runInContext(code, context)`。如果手上只有一个普通对象，可以用 `isContext(object)` 检查它是否已完成这一步。

```js
// vm-context.mjs
import { createContext, isContext, runInContext } from 'node:vm'

const settings = { language: 'zh-CN' }
console.log(isContext(settings)) // false

const context = createContext(settings)
console.log(context === settings, isContext(context)) // true true

runInContext(`
  let prefix = language.toLowerCase()
  globalThis.formatKey = key => prefix + ':' + key
`, context)

console.log(runInContext('formatKey("title")', context)) // zh-cn:title
console.log(runInContext('prefix', context)) // zh-cn
console.log(Object.hasOwn(settings, 'prefix')) // false
```

这适合测试有加载顺序的脚本。第一段初始化环境，第二段使用它提供的函数。`formatKey` 是全局对象的属性，`prefix` 则由顶层 `let` 建立全局词法绑定。同一个上下文里的后续脚本可以读到 `prefix`，即使 `settings` 上没有这个属性。顶层 `const` 也会保留在词法环境中。再次在同一个上下文里执行含 `let prefix` 的初始化脚本，会因重复声明抛出 `SyntaxError`。

新上下文有标准 JavaScript 内建对象。调用方的模块局部变量、`process`、`require` 和 `setTimeout` 不会自动注入。把对象或函数传进去时，脚本拿到的是实际引用。 [Node.js `vm.createContext()`](https://nodejs.org/api/vm.html#vmcreatecontextcontextobject-options) · [Node.js `vm.runInContext()`](https://nodejs.org/api/vm.html#vmrunincontextcode-contextifiedobject-options)

### `runInContext()` 和 `runInNewContext()` 的区别

区别主要在于**准备上下文的时机**。`runInContext()` 要求调用方先用 `createContext()` 准备好对象，之后再编译并执行脚本。`runInNewContext()` 可以接收普通对象，在这次调用里完成准备、编译和执行。 [Node.js `vm.runInNewContext()`](https://nodejs.org/api/vm.html#vmruninnewcontextcode-contextobject-options)

在 Node.js v26.14.0 中，`runInNewContext()` 收到已经准备好的对象时会复用对应的上下文。下面的 `state` 只在第一次调用时被准备，接下来两个 API 都能访问同一个 `count`。每次传一个新的普通对象，或者省略第二个参数，才会为这次调用创建新的上下文。 [Node.js v26.14.0 实现](https://github.com/nodejs/node/blob/v26.14.0/lib/vm.js#L211-L215)

```js
// vm-context-reuse.mjs
import { isContext, runInContext, runInNewContext } from 'node:vm'

const state = {}
console.log(isContext(state)) // false

runInNewContext('let count = 0', state)
console.log(isContext(state)) // true
console.log(runInNewContext('++count', state)) // 1
console.log(runInContext('++count', state)) // 2
console.log(runInNewContext('typeof count', {})) // undefined
```

### 从上下文中取回对象

数组和错误对象返回后仍然可以使用，它们也会保留创建时的原型。下面用两个方法检查从新上下文拿回来的数组。

```js
// vm-array.mjs
import { runInNewContext } from 'node:vm'

const tags = runInNewContext('["node", "vm"]')

console.log(tags instanceof Array) // false
console.log(Array.isArray(tags)) // true
```

- `tags instanceof Array` 会在 `tags` 的原型链上查找**宿主的 `Array.prototype`**。数组字面量是在 VM 上下文里创建的，原型链上是那个上下文自己的 `Array.prototype`，所以结果是 `false`。 [ECMAScript `OrdinaryHasInstance`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-ordinaryhasinstance)
- `Array.isArray(tags)` 调用规范的内部操作 `IsArray`，检查对象是否属于规范所说的 *Array exotic object*。这类对象具有数组特有的内部行为，比如写入超出当前长度的数组索引会更新 `length`。检查时无需读取 `constructor`、`length` 或查找 `Array.prototype`。`tags` 由数组字面量创建，传回宿主后仍然是数组对象，所以结果是 `true`。 [ECMAScript `Array.isArray`](https://tc39.es/ecma262/multipage/indexed-collections.html#sec-array.isarray) · [ECMAScript `IsArray`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-isarray)

反过来，把普通对象的原型设成 `Array.prototype`，即使再加上数字索引和 `length`，也只会让 `instanceof Array` 通过。

```js
// vm-array-like.mjs
const arrayLike = Object.create(Array.prototype)
arrayLike[0] = 'node'
arrayLike.length = 1

console.log(arrayLike instanceof Array) // true
console.log(Array.isArray(arrayLike)) // false
```

遇到 `Proxy` 时，`IsArray` 会继续检查代理的目标。因此 `Array.isArray(new Proxy([], {}))` 返回 `true`。如果代理已被撤销，就会抛出 `TypeError`。 [ECMAScript `IsArray`](https://tc39.es/ecma262/multipage/abstract-operations.html#sec-isarray)

## `new Script()`：把编译和执行拆开

`runInContext()` 每次接收源码字符串。需要反复执行同一段源码时，可以先创建一个 `Script`，然后调用它的 `runInContext()`。`new Script()` 会检查脚本语法，函数体仍可能由 V8 在第一次调用时才完成编译。脚本代码里的全局名字在执行时才从目标上下文查找。 [Node.js `vm.Script`](https://nodejs.org/api/vm.html#class-vmscript)

```js
// vm-script.mjs
import { createContext, Script } from 'node:vm'

const script = new Script(`
  globalThis.runs += 1
  Math.round(priceInCents * (1 - rate))
`, { filename: 'discount-rule.js' })

const retail = createContext({ priceInCents: 2500, rate: 0.1, runs: 0 })
const member = createContext({ priceInCents: 2500, rate: 0.2, runs: 0 })

console.log(script.runInContext(retail)) // 2250
console.log(script.runInContext(member)) // 2000
console.log(script.runInContext(retail)) // 2250
console.log(retail.runs, member.runs) // 2 1
```

例如，测试一条由项目维护的定价规则，可以复用同一个 `Script` 跑普通和会员两套配置。`runs` 的结果说明状态由各自的上下文保存。`filename` 会出现在异常堆栈里，便于从多条规则中找到出错的源码。它只是调试名称，源码仍由第一个参数传入。

手上只有普通输入对象时，也可以用 `script.runInNewContext(input)`。如果后续要重新构造 `Script`，`script.createCachedData()` 可以生成 V8 编译缓存，传给构造器的 `cachedData` 选项。缓存不包含执行结果或上下文状态，是否被接收可以看 `script.cachedDataRejected`。只在当前进程内重复执行时，保留 `Script` 实例即可。 [Node.js `script.createCachedData()`](https://nodejs.org/api/vm.html#scriptcreatecacheddata)

## `runInThisContext()`：使用当前全局对象

`runInThisContext()` 在当前 V8 上下文里执行脚本，可以访问当前的 `globalThis`，但读不到调用它的模块里的局部绑定。已有 `Script` 实例时，对应的方法是 `script.runInThisContext()`。 [Node.js `vm.runInThisContext()`](https://nodejs.org/api/vm.html#vmruninthiscontextcode-options)

```js
// vm-this-context.mjs
import { runInNewContext, runInThisContext } from 'node:vm'

const moduleLabel = 'vm demo'
globalThis.vmDemoLabel = 'host global'

try {
  console.log(runInThisContext('typeof moduleLabel')) // undefined
  console.log(runInThisContext('globalThis.vmDemoLabel')) // host global
  console.log(runInNewContext('typeof globalThis.vmDemoLabel')) // undefined
} finally {
  delete globalThis.vmDemoLabel
}
```

如果调试工具要执行一段依赖宿主全局变量的可信脚本，这个方法可以直接使用已有的全局环境。写入 `globalThis` 也会影响宿主，所以示例用 `finally` 清理了临时属性。

## `compileFunction()`：把输入做成函数参数

如果拿到的是一段函数体，并且每次调用都要换参数，可以用 `compileFunction(body, params, options)`。它返回一个可直接调用的函数。`parsingContext` 可以提供函数引用的全局配置，参数则在每次调用时传入。

```js
// vm-function.mjs
import { compileFunction, createContext } from 'node:vm'

const pricing = createContext({ freeShippingAt: 10000 })
const shippingFee = compileFunction(
  'return subtotalInCents >= freeShippingAt ? 0 : baseFeeInCents',
  ['subtotalInCents', 'baseFeeInCents'],
  { parsingContext: pricing, filename: 'shipping-rule.js' },
)

console.log(shippingFee(8000, 600)) // 600
console.log(shippingFee(12000, 600)) // 0
```

这里的两笔订单通过参数进入函数，共用 `freeShippingAt`。调用 `shippingFee(...)` 和调用普通函数一样，也会同步占用当前线程。`compileFunction()` 及返回函数的调用都没有 `timeout` 选项。 [Node.js `vm.compileFunction()`](https://nodejs.org/api/vm.html#vmcompilefunctioncode-params-options)

## `timeout`：中断本次脚本执行

`timeout` 放在执行方法的选项里，单位是毫秒，值为正整数。比如，测试里可以中断因逻辑错误而停不下来的同步循环。中断后会抛出 `ERR_SCRIPT_EXECUTION_TIMEOUT`，中断前已经发生的写入会保留。

```js
// vm-timeout.mjs
import { runInNewContext } from 'node:vm'

const state = { started: false }

try {
  runInNewContext('started = true; while (true) {}', state, { timeout: 50 })
} catch (error) {
  if (error.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw error
  console.log(error.code) // ERR_SCRIPT_EXECUTION_TIMEOUT
}

console.log(state.started) // true
```

脚本如果安排了 Promise 回调，默认情况下回调可能在执行方法返回后才运行。创建上下文时设置 `microtaskMode: 'afterEvaluate'`，会在本次求值结束前处理该上下文排入的微任务，它们也计入这次 `timeout`。这里用一个有限的 Promise 回调观察执行顺序。

```js
// vm-microtasks.mjs
import { runInNewContext } from 'node:vm'

const code = 'Promise.resolve().then(() => { done = true })'
const normal = { done: false }
const afterEvaluate = { done: false }

const pending = runInNewContext(code, normal, { timeout: 500 })
runInNewContext(code, afterEvaluate, {
  timeout: 500,
  microtaskMode: 'afterEvaluate',
})

console.log(normal.done, afterEvaluate.done) // false true
await pending
console.log(normal.done) // true
```

用 `createContext()` 时，也是在创建上下文时设置 `microtaskMode`，而 `timeout` 仍在 `runInContext()` 时指定。注入的 `setTimeout` 等调度函数使用共享队列，其回调不受本次 `timeout` 控制。从宿主直接传入的函数用作 Promise 回调时，也可能进入宿主的微任务队列。使用 `afterEvaluate` 后，上下文拥有独立的微任务队列，宿主直接 `await` 从里面拿到的 Promise 可能一直等不到续跑。示例只 `await` 默认模式返回的 Promise。 [Node.js `timeout` 与异步任务](https://nodejs.org/api/vm.html#timeout-interactions-with-asynchronous-tasks-and-promises)

## 在几种执行方式之间选择

| 要做的事 | API |
| --- | --- |
| 传入普通对象，在执行时准备上下文 | `runInNewContext()` |
| 在执行前显式准备上下文，之后交给一段或多段脚本使用 | `createContext()` + `runInContext()` |
| 用多套上下文测试同一段源码 | `new Script()` + `script.runInContext()` |
| 执行依赖宿主全局对象的脚本 | `runInThisContext()` |
| 编译一段函数体，之后用不同参数多次调用 | `compileFunction()` |

## 扩展：执行带静态 `import` 和 `export` 的源码

**`node:vm` 中用于在指定 V8 上下文里链接和执行 ESM 的模块 API 仍处于实验阶段（Stability: 1）。** `SourceTextModule` 和 `SyntheticModule` 都需要通过 `--experimental-vm-modules` 启用。这些 API 应用于可信模块的执行和测试，不能作为安全沙箱运行不可信模块。 [Node.js VM 文档](https://nodejs.org/api/vm.html#vm-executing-javascript) · [Node.js `vm.SourceTextModule`](https://nodejs.org/api/vm.html#class-vmsourcetextmodule) · [Node.js `vm.SyntheticModule`](https://nodejs.org/api/vm.html#class-vmsyntheticmodule)

`import { rate } from 'rates'` 和 `export const total = 2000` 属于模块语法。需要在内存中测试这样的 ESM 源码时，可以用 `SourceTextModule` 表示源码模块，配合 `SyntheticModule` 提供内存中的测试依赖。链接时由调用方决定 `rates` 对应哪个模块，链接完成后执行，再从 `namespace` 读取导出。

```js
// vm-module.mjs
import { createContext, SourceTextModule, SyntheticModule } from 'node:vm'

const context = createContext()
const rates = new SyntheticModule(['rate'], function () {
  this.setExport('rate', 0.2)
}, { context })
const rule = new SourceTextModule(`
  import { rate } from 'rates'
  export const total = Math.round(2500 * (1 - rate))
`, { context })

await rule.link(specifier => {
  if (specifier === 'rates') return rates
  throw new Error(`找不到模块 ${specifier}`)
})
await rule.evaluate()
console.log(rule.namespace.total) // 2000
```

运行 `node --experimental-vm-modules vm-module.mjs`。两个模块要使用同一个上下文。示例用 `link()` 处理依赖，较新的 Node.js 版本也提供了 `moduleRequests`、`linkRequests()` 和 `instantiate()`，用于分别处理依赖请求、链接和实例化。动态 `import()` 有单独的加载配置，通过 `importModuleDynamically` 指定。 [Node.js `vm.SourceTextModule`](https://nodejs.org/api/vm.html#class-vmsourcetextmodule) · [Node.js `vm.SyntheticModule`](https://nodejs.org/api/vm.html#class-vmsyntheticmodule) · [Node.js 动态 `import()` 支持](https://nodejs.org/api/vm.html#support-of-dynamic-import-in-compilation-apis)
