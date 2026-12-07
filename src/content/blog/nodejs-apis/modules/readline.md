---
title: "逐行读取模块 node:readline"
label: "node:readline"
description: "逐行读取与交互输入"
order: 8
---

`node:readline` 把可读流拆成一行行字符串。输入可以来自终端、管道或文件。比如，用 `process.stdin` 接收用户输入，用 `createReadStream()` 逐行处理日志。 [Node.js Readline 文档](https://nodejs.org/api/readline.html)

## 创建接口

`createInterface(options)` 返回一个 `Interface`。用哪个模块导入 `createInterface()`，决定了 `question()` 的调用方式。两个版本都支持 `'line'` 事件和 `for await...of`。 [Node.js Promise 接口](https://nodejs.org/api/readline.html#class-readlinepromisesinterface) · [Node.js 回调接口](https://nodejs.org/api/readline.html#class-readlineinterface)

| 选项 | 用途 |
| --- | --- |
| `input` | 必填，提供数据的可读流 |
| `output` | 用来写提示语的可写流。只读文件时可以省略 |
| `crlfDelay` | 读文件时可设为 `Infinity`，让相邻的 `\r\n` 始终算作一个换行，即使 `\r` 和 `\n` 分两批到达 |

## 在终端提问

`question()` 先把提示语写入 `output`，再等待用户输入一行。用 Promise 版本时，可以直接 `await` 拿到回答。把示例保存为 `ask.mjs`，运行 `node ask.mjs`，输入名字后按 Enter。 [Node.js `question()` 文档](https://nodejs.org/api/readline.html#rlquestionquery-options)

```js
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'

const rl = createInterface({ input: stdin, output: stdout })
try {
  const answer = await rl.question('你叫什么名字？')
  console.log(`你好，${answer.trim()}！`)
} finally {
  rl.close()
}
```

可以按顺序 `await` 多个问题。`node:readline` 的回调版本用 `rl.question(query, callback)`，在回调中收到回答字符串。 [Node.js 回调版 `question()`](https://nodejs.org/api/readline.html#rlquestionquery-options-callback)

### 用 `signal` 取消提问

给 Promise 版 `question()` 传入 `{ signal }` 后，用户提交答案之前如果信号触发，该次提问就会取消，Promise 以 `AbortError` 拒绝。`AbortSignal.timeout(5000)` 会在 5 秒后触发，适合给输入设置时限。 [Node.js `question()` 文档](https://nodejs.org/api/readline.html#rlquestionquery-options) · [Node.js `AbortSignal.timeout()` 文档](https://nodejs.org/api/globals.html#static-method-abortsignaltimeoutdelay)

```js
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'

const rl = createInterface({ input: stdin, output: stdout })
try {
  const answer = await rl.question('请输入名字（限时 5 秒）：', {
    signal: AbortSignal.timeout(5000),
  })
  console.log(`你好，${answer.trim()}！`)
} catch (error) {
  if (error.name !== 'AbortError') throw error
  console.log('\n输入超时。')
} finally {
  rl.close()
}
```

需要由程序主动取消时，用 `new AbortController()` 创建控制器，把 `controller.signal` 传给 `question()`，再在取消条件满足时调用 `controller.abort()`。传给 `question()` 的信号只取消当前提问，接口仍可用来提下一个问题。若把信号传给 `createInterface()`，触发后会关闭整个接口。上面的示例只提一个问题，所以在 `finally` 中关闭接口。 [Node.js `AbortController` 文档](https://nodejs.org/api/globals.html#class-abortcontroller) · [Node.js Promise 版 `createInterface()` 文档](https://nodejs.org/api/readline.html#readlinepromisescreateinterfaceoptions)

## 用 `for await...of` 逐行读文件

把下面的示例保存为 `read-lines.mjs`，在含有 `input.txt` 的目录运行 `node read-lines.mjs`。循环每次得到一行，不含行尾换行符。末行有内容时，即使文件末尾没有换行符，也会读到这一行。 [Node.js 逐行读取文件示例](https://nodejs.org/api/readline.html#example-read-file-stream-line-by-line) · [Node.js `'line'` 事件](https://nodejs.org/api/readline.html#event-line)

```js
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

const input = createReadStream('input.txt', { encoding: 'utf8' })
const rl = createInterface({ input, crlfDelay: Infinity })

rl.on('error', error => {
  console.error(`读取 input.txt 失败（${error.code}）`)
  process.exitCode = 1
  rl.close()
})

let lineNumber = 0
for await (const line of rl) {
  lineNumber += 1
  console.log(`${lineNumber}. ${line}`)
}
```

`createInterface()` 创建后就会开始读取输入。创建接口后应尽快进入循环，避免中间等待其他异步操作时漏掉行。异步迭代不会把输入流的错误抛到循环里，上面的示例通过接口的 `'error'` 事件处理文件缺失等情况。 [Node.js 异步迭代文档](https://nodejs.org/api/readline.html#rlsymbolasynciterator) · [Node.js `'error'` 事件](https://nodejs.org/api/readline.html#event-error)

### CRLF 和 `crlfDelay`

CR（`\r`，回车）原本表示回到本行开头，LF（`\n`，换行）表示移到下一行。两个动作组合成 CRLF（`\r\n`），沿用为 Windows 文本文件常见的行结束符。终端按下 Enter 时收到哪些字符取决于输入模式。例如，Windows Terminal 的 VT 按键映射中，Enter 可发送 `\r` 或 `\r\n`，Ctrl+Enter 可单独发送 `\n`。 [Microsoft 文本模式说明](https://learn.microsoft.com/en-us/cpp/c-runtime-library/file-translation-constants?view=msvc-170) · [Windows Terminal 按键实现](https://github.com/microsoft/terminal/blob/main/src/terminal/input/terminalInput.cpp)

`readline` 遇到单独的 `\r` 就会交出当前行。`crlfDelay` 决定的是后续紧跟的 `\n` 是否还算前一个换行。默认 `100` 毫秒以内会合并，超过就分别处理。假设流先送来 `"第一行\r"`，200 毫秒后才送来 `"\n第二行\n"`： [Node.js `'line'` 事件](https://nodejs.org/api/readline.html#event-line) · [Node.js `crlfDelay` 文档](https://nodejs.org/api/readline.html#readlinecreateinterfaceoptions)

| 时刻 | 默认 `crlfDelay: 100` | `crlfDelay: Infinity` |
| --- | --- | --- |
| 收到 `"第一行\r"` 时 | 交出 `"第一行"` | 交出 `"第一行"` |
| 收到 `"\n第二行\n"` 时 | 再交出 `""` 和 `"第二行"` | 再交出 `"第二行"` |

有限的间隔可以保留相隔较久的两次独立换行输入。读文件时，相邻的 `\r\n` 属于文件里的同一个行结束符，两批数据之间的等待时间不应影响行数，所以逐行读文件通常设置 `crlfDelay: Infinity`。 [Node.js 6.6.0 发布记录](https://nodejs.org/en/blog/release/v6.6.0) · [Node.js 逐行读取文件示例](https://nodejs.org/api/readline.html#example-read-file-stream-line-by-line)

## 用 `'line'` 事件处理输入

`rl.on('line', handler)` 会在读到每一行时调用处理函数。下面的脚本从标准输入数行，可以保存为 `count-lines.mjs`，再运行 `node count-lines.mjs < input.txt`。 [Node.js `'line'` 事件](https://nodejs.org/api/readline.html#event-line)

```js
import { once } from 'node:events'
import { stdin } from 'node:process'
import { createInterface } from 'node:readline'

const rl = createInterface({ input: stdin, crlfDelay: Infinity })
let count = 0
rl.on('line', () => {
  count += 1
})

await once(rl, 'close')
console.log(`共 ${count} 行`)
```

如果每一行都要等异步处理完成再处理下一行，使用 `for await...of`，并在循环体内 `await`。给 `'line'` 事件注册 `async` 回调时，事件分发会继续，多个回调里的异步操作可能重叠。 [Node.js 异步迭代文档](https://nodejs.org/api/readline.html#rlsymbolasynciterator) · [Node.js 事件监听器的执行顺序](https://nodejs.org/api/events.html#asynchronous-vs-synchronous)

## 接口什么时候关闭

- 输入读到末尾时，接口会关闭并触发 `'close'`。文件读完或管道输入结束都属于这种情况。 [Node.js `'close'` 事件](https://nodejs.org/api/readline.html#event-close)
- 终端问答结束后，调用 `rl.close()` 交还输入和输出流的控制权，否则接口可能继续等待输入。 [Node.js `close()` 文档](https://nodejs.org/api/readline.html#rlclose)
- 用 `break` 提前退出 `for await...of` 时，迭代器会关闭接口。如果脚本自己创建了文件读流，并且确定不再需要它，可以调用 `input.destroy()` 结束该流。 [Node.js 异步迭代文档](https://nodejs.org/api/readline.html#rlsymbolasynciterator) · [Node.js `readable.destroy()` 文档](https://nodejs.org/api/stream.html#readabledestroyerror)
