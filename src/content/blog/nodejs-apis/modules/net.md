---
title: "TCP 模块 node:net"
label: "node:net"
description: "搭建 TCP 回显服务与终端客户端，用长度前缀处理粘包和半包。"
order: 10
---

`node:net` 提供 TCP 服务端和客户端 API。服务端用 `createServer()` 接受连接，每条连接对应一个 `net.Socket`。客户端用 `createConnection()` 发起连接。连接建立后，两端都能通过各自的 socket 读写字节。下面先做一个回显服务，再给字节流加上应用层消息边界。 [Node.js Net 文档](https://nodejs.org/api/net.html)

## 建立 TCP 服务端

保存为 `server.mjs`。它监听本机的 `127.0.0.1:9000`，每收到一块字节就原样写回。

```js
import { createServer } from 'node:net'

const server = createServer(socket => {
  console.log(`客户端已连接（${socket.remoteAddress}:${socket.remotePort}）`)

  socket.on('data', chunk => {
    console.log(`收到 ${chunk.length} 字节 ${JSON.stringify(chunk.toString('utf8'))}`)
    socket.write(chunk)
  })

  socket.on('close', () => {
    console.log('客户端已断开')
  })

  socket.on('error', error => {
    console.error('连接出错', error.message)
  })
})

server.on('error', error => {
  console.error('服务端出错', error.message)
  process.exitCode = 1
})

server.listen(9000, '127.0.0.1', () => {
  console.log('正在监听 127.0.0.1:9000')
})
```

`server.listen()` 启动监听。`createServer()` 的回调会在每次有客户端连接时执行，传进来的 `socket` 专门负责这条连接。没有给 socket 设置文本编码时，`'data'` 事件交过来的是 `Buffer`。上面的 `toString()` 用于观察收到的字节，回显仍然发送原始 `Buffer`。 [Node.js `net.createServer()`](https://nodejs.org/api/net.html#netcreateserveroptions-connectionlistener) · [Node.js `'data'` 事件](https://nodejs.org/api/net.html#event-data)

## 在终端输入，按 F2 连接并发送

保存为 `client.mjs`。Enter 把当前行加入待发送列表。按 `F2` 时，输入框里尚未按 Enter 的文字也会加入列表，客户端随后建立一条 TCP 连接，依次发送这些内容。运行脚本时需要使用交互式终端。 [Node.js Readline 文档](https://nodejs.org/api/readline.html)

```js
import { createConnection } from 'node:net'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline'

const rl = createInterface({
  input: stdin,
  output: stdout,
  terminal: true,
  prompt: '> ',
})
const messages = []

console.log('输入消息，Enter 暂存，F2 连接并发送，Ctrl+C 退出。')
rl.prompt()

rl.on('line', line => {
  if (line.length > 0) messages.push(line)
  rl.prompt()
})

stdin.on('keypress', handleKeypress)

rl.once('close', () => {
  stdin.off('keypress', handleKeypress)
})

function handleKeypress(_text, key) {
  if (key?.name !== 'f2') return

  if (rl.line.length > 0) {
    messages.push(rl.line)
  }
  if (messages.length === 0) return

  rl.close()
  stdout.write('\n')
  send(messages)
}

function send(messages) {
  const socket = createConnection({ host: '127.0.0.1', port: 9000 })

  socket.on('connect', () => {
    for (const message of messages) {
      socket.write(message, 'utf8')
    }
    socket.end()
  })

  socket.on('data', chunk => {
    console.log(`收到回显 ${chunk.length} 字节 ${JSON.stringify(chunk.toString('utf8'))}`)
  })

  socket.on('error', error => {
    console.error('连接出错', error.message)
    process.exitCode = 1
  })
}
```

`readline` 的终端模式处理行编辑，并在输入流上启用 `'keypress'` 事件。按 Enter 会触发 `'line'` 事件，按 `F2` 时则通过 `rl.line` 读取还在编辑的那一行。 [Node.js `'line'` 事件](https://nodejs.org/api/readline.html#event-line) · [Node.js `rl.line`](https://nodejs.org/api/readline.html#rlline)

在第一个终端运行 `node server.mjs`，在第二个终端运行 `node client.mjs`。输入 `foo` 后按 Enter，再输入 `bar` 并按 `F2`。客户端等到 `'connect'` 事件才写入。写完后，`socket.end()` 会在待发送数据写出后关闭发送方向，客户端仍能接收回显。服务端使用默认的 `allowHalfOpen: false`，读到客户端的发送结束后会把已排队的回显写完，再关闭自己的发送方向。 [Node.js `'connect'` 事件](https://nodejs.org/api/net.html#event-connect) · [Node.js `socket.end()`](https://nodejs.org/api/net.html#socketenddata-encoding-callback) · [Node.js `'end'` 事件](https://nodejs.org/api/net.html#event-end)

## 为什么会粘包和半包

TCP 提供有序的字节流，应用消息的边界由应用层协议定义。客户端连续写入 `foo` 和 `bar` 后，服务端看到的是连续的 6 个字节。每次 `socket.write()` 和每次 `'data'` 事件的分块位置可以不同。 [TCP 规范 RFC 9293](https://www.rfc-editor.org/rfc/rfc9293.html#section-2.2)

| 服务端可能收到的字节块 | 现象 |
| --- | --- |
| `"foo"`、`"bar"` | 这次恰好按两条消息分开 |
| `"foobar"` | 一块里包含两条消息，俗称粘包 |
| `"fo"`、`"ob"`、`"ar"` | 同一条消息跨多块，俗称半包 |

实际收到的分块每次都可能不同。如果一端只拿到了 `foobar`，仅凭这些原始字节就无法知道它原来是几条消息。启用 `setNoDelay(true)` 可以关闭 Nagle 算法，应用仍然需要定义自己的消息边界。 [Node.js `socket.setNoDelay()`](https://nodejs.org/api/net.html#socketsetnodelaynodelay)

## 用长度前缀定义一个应用层协议

给每条消息加一个固定 4 字节的包头，包头记录包体长度。这样接收方就知道应该再读多少字节才算收齐一条消息。

| 字段 | 格式 |
| --- | --- |
| 包头 | 4 字节无符号大端整数，值为包体的字节数，范围为 0 到 65536 |
| 包体 | 指定长度的 UTF-8 文本 |

例如 `你好` 的 UTF-8 编码占 6 字节，所以包头是 `00 00 00 06`，完整包是 `00 00 00 06 e4 bd a0 e5 a5 bd`。封包时先用 `Buffer.from()` 编码，再用 `body.length` 取字节数。 [Node.js Buffer 与字符编码](https://nodejs.org/api/buffer.html#buffers-and-character-encodings)

### 封包和拆包

保存为 `protocol.mjs`。发送端使用 `encode()`。接收端为每条连接创建一个解码器，收到字节就调用 `decoder.push(chunk)`。解码器先等满 4 字节包头，再按长度等完整包体。当前缓冲里有多个完整包时，循环取出所有消息，并把剩余的半包留到下一次。 [Node.js `writeUInt32BE()`](https://nodejs.org/api/buffer.html#bufwriteuint32bevalue-offset) · [Node.js `readUInt32BE()`](https://nodejs.org/api/buffer.html#bufreaduint32beoffset)

```js
import { Buffer } from 'node:buffer'

const HEADER_SIZE = 4
const MAX_BODY_SIZE = 64 * 1024

export function encode(message) {
  const body = Buffer.from(message, 'utf8')
  if (body.length > MAX_BODY_SIZE) {
    throw new RangeError('包体超过 64 KiB')
  }

  const header = Buffer.alloc(HEADER_SIZE)
  header.writeUInt32BE(body.length, 0)
  return Buffer.concat([header, body])
}

export function createDecoder() {
  let pending = Buffer.alloc(0)

  return {
    push(chunk) {
      pending = Buffer.concat([pending, chunk])
      const messages = []
      let offset = 0

      while (pending.length - offset >= HEADER_SIZE) {
        const bodySize = pending.readUInt32BE(offset)
        if (bodySize > MAX_BODY_SIZE) {
          throw new RangeError('包体超过 64 KiB')
        }

        const bodyStart = offset + HEADER_SIZE
        const frameEnd = bodyStart + bodySize
        if (frameEnd > pending.length) break

        messages.push(pending.toString('utf8', bodyStart, frameEnd))
        offset = frameEnd
      }

      pending = pending.subarray(offset)
      return messages
    },

    finish() {
      if (pending.length > 0) {
        throw new Error('字节流结束时还有未收齐的包')
      }
    },
  }
}
```

包头声明的长度超过上限时，解码器立即报错。字节流结束时调用 `finish()`，可以发现截断的包头或包体。UTF-8 文本等到包体收齐才解码，因此一个汉字的字节跨越两次 `'data'` 也能正确还原。

### 接到 TCP 服务端和客户端

先停止原来的服务端。在 `server.mjs` 和 `client.mjs` 的导入区都加上这一行。

```js
import { createDecoder, encode } from './protocol.mjs'
```

在 `server.mjs` 中，用下面这段替换原来负责回显的 `socket.on('data', ...)`。每条连接都在 `createServer()` 的回调中创建自己的解码器。服务端把每条拆出的消息重新封包后写回。

```js
const decoder = createDecoder()

socket.on('data', chunk => {
  try {
    for (const message of decoder.push(chunk)) {
      console.log('收到消息', JSON.stringify(message))
      socket.write(encode(message))
    }
  } catch (error) {
    socket.destroy(error)
  }
})

socket.on('end', () => {
  try {
    decoder.finish()
  } catch (error) {
    socket.destroy(error)
  }
})
```

在 `client.mjs` 中，把 `send()` 整个替换成下面的版本。客户端先封好所有包，再发起连接。收回显时也按相同的协议拆包。

```js
function send(messages) {
  let frames
  try {
    frames = messages.map(encode)
  } catch (error) {
    console.error('封包失败', error.message)
    process.exitCode = 1
    return
  }

  const decoder = createDecoder()
  const socket = createConnection({ host: '127.0.0.1', port: 9000 })

  socket.on('connect', () => {
    for (const frame of frames) {
      socket.write(frame)
    }
    socket.end()
  })

  socket.on('data', chunk => {
    try {
      for (const message of decoder.push(chunk)) {
        console.log('收到回显', JSON.stringify(message))
      }
    } catch (error) {
      socket.destroy(error)
    }
  })

  socket.on('end', () => {
    try {
      decoder.finish()
    } catch (error) {
      socket.destroy(error)
    }
  })

  socket.on('error', error => {
    console.error('连接出错', error.message)
    process.exitCode = 1
  })
}
```

重新运行 `node server.mjs` 和 `node client.mjs`，输入 `你好` 后按 Enter，再输入 `world` 后按 `F2`。无论收到了几个 `'data'` 事件，两端都按顺序打印两条独立的消息。

### 固定分块验证粘包和半包

把下面的代码保存为同目录下的 `demo.mjs`，运行 `node demo.mjs`。这里直接把字节交给拆包器，可以指定每一块在哪里切开。

```js
import { Buffer } from 'node:buffer'
import { createDecoder, encode } from './protocol.mjs'

const bytes = Buffer.concat([encode('你好'), encode('world')])
const decoder = createDecoder()

console.log(decoder.push(bytes.subarray(0, 2))) // []
console.log(decoder.push(bytes.subarray(2, 5))) // []
console.log(decoder.push(bytes.subarray(5))) // [ '你好', 'world' ]
decoder.finish()
```

第一块只有半个包头。第二块补齐包头，并带来了 `你` 的第一个字节。第三块带来第一条消息剩下的字节和整个第二条消息，所以这次调用一次返回两条完整消息。
