---
title: "工具模块 node:util"
label: "node:util"
description: "参数解析、对象检查与回调转换"
order: 3
---

Node.js 的内置工具模块叫 `node:util`。这里先看三个常用函数。`parseArgs()` 用来解析命令行参数，`inspect()` 用来格式化调试输出，`promisify()` 用来接入使用回调的 API。

## `parseArgs()`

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

### 开启位置参数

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

### 用重复选项传数组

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

### 用 JSON 字符串传对象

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

## `inspect()`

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

## `promisify()`

`promisify(fn)` 接收一个回调风格的函数，并返回一个可以用 `await` 调用的函数。默认情况下，原函数的最后一个参数应是错误优先回调 `callback(err, ...values)`。包装函数会把调用时传入的实参转发给原函数，并在末尾补上回调。Promise 默认只用 `err` 后面的第一个值兑现。

- `callback(null, 'John', 20)` → 兑现为 `'John'`，后面的 `20` 被忽略。
- `callback(null)` → 兑现为 `undefined`。
- `callback(new Error('boom'))` → 以该错误拒绝。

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

### 用 `promisify.custom` 保留多个成功值

在原函数上设置 `fn[promisify.custom]` 后，`promisify(fn)` 会直接返回这个自定义函数。自定义函数自行声明参数、调用原函数并传入回调，再决定用什么值兑现 Promise。

下面用同一个 `getUser()` 比较两次转换的结果。默认转换得到 `'John'`，设置自定义函数后再转换，就能得到包含 `name` 和 `age` 的对象。

```js
// promisify-custom.mjs
import { promisify } from 'node:util'

function getUser(opt, callback) {
  callback(null, opt.name, opt.age)
}

const user = { name: 'John', age: 20 }
const getNameAsync = promisify(getUser)
console.log(await getNameAsync(user)) // John

getUser[promisify.custom] = (opt) =>
  new Promise((resolve, reject) => {
    getUser(opt, (err, name, age) => {
      if (err) {
        reject(err)
        return
      }
      resolve({ name, age })
    })
  })

const getUserAsync = promisify(getUser)
console.log(await getUserAsync(user)) // { name: 'John', age: 20 }
```

调用 `getUserAsync(user)` 时，`user` 是实参，`opt` 是接收它的形参，两者指向同一个对象。示例里的回调由自定义实现传给 `getUser`。如果原函数的签名是 `fn(a, b, callback)`，自定义函数也可以声明 `(a, b)`，再调用 `fn(a, b, callback)`。 [Node.js `util.promisify.custom` 文档](https://nodejs.org/api/util.html#utilpromisifycustom)
