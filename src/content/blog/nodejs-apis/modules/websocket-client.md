---
title: "WebSocket Client"
label: "WebSocket"
description: "WebSocket 握手、数据帧和 Node.js 内置客户端"
order: 21
---

## WebSocket 如何工作

WebSocket 在一条长连接上提供双向通信。连接建立后，客户端和服务端都能主动发送消息。常用 URL 协议是 `ws://` 和 `wss://`，后者通过 TLS 加密传输。下面以 HTTP/1.1 上的 WebSocket 为例。[RFC 6455 · 协议概览](https://www.rfc-editor.org/rfc/rfc6455.html#section-1.2)

### HTTP 握手与协议升级

客户端先发送 HTTP/1.1 `GET` 请求。相应的升级头表明它希望在当前连接上改用 WebSocket。

```http
GET /chat HTTP/1.1
Host: example.com
Connection: Upgrade
Upgrade: websocket
Sec-WebSocket-Version: 13
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
```

每次握手的 `Sec-WebSocket-Key` 由客户端随机生成，这里使用 RFC 的示例值。服务端将收到的 Key 字符串与协议规定的固定 GUID 拼接，计算 SHA-1，再把摘要编码为 Base64，放进 `Sec-WebSocket-Accept`。下面是服务端接受升级时的响应。

```http
HTTP/1.1 101 Switching Protocols
Connection: Upgrade
Upgrade: websocket
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
```

客户端验证状态码和握手头后，继续使用原连接。HTTP 响应头结束的空行之后，双方按 WebSocket 帧格式收发数据。握手期间还可以用 `Sec-WebSocket-Protocol` 协商应用层子协议，用 `Sec-WebSocket-Extensions` 协商扩展，例如消息压缩。[RFC 6455 · 握手](https://www.rfc-editor.org/rfc/rfc6455.html#section-4) · [`node:http` 笔记](/blog/nodejs-apis/modules/http)

### WebSocket 帧格式

帧头用二进制字段记录消息类型、分片状态和载荷字节数。一个应用消息可以放在单帧里，也可以由起始帧和多条延续帧组成。客户端 API 把所有分片组装成一条完整消息后才触发 `message` 事件。[RFC 6455 · 数据帧与分片](https://www.rfc-editor.org/rfc/rfc6455.html#section-5)

| 字段 | 位数 | 含义 |
| --- | --- | --- |
| `FIN` | 1 | 当前帧是否为这条消息的最后一帧 |
| `RSV1–3` | 3 | 扩展保留位，未协商相关扩展时为 0 |
| `opcode` | 4 | `0x0` 延续帧，`0x1` 文本，`0x2` 二进制，`0x8` Close，`0x9` Ping，`0xA` Pong |
| `MASK` | 1 | 是否使用掩码。客户端发出的帧必须掩码，服务端发出的帧不掩码 |
| `Payload length` | 7，必要时再加 16 或 64 | `0–125` 直接表示长度。`126` 表示随后两个字节给出长度，`127` 表示随后八个字节给出长度 |
| `Masking key` | 0 或 32 | `MASK` 为 1 时才有。用这四个字节循环与载荷做异或 |
| `Payload data` | 取决于载荷长度 | 应用数据，以及协商的扩展可能需要的数据 |

例如服务端用单帧发送文本 `Hi` 时，线上字节可以是 `81 02 48 69`。其中 `81` 代表 `FIN=1`、`opcode=1`，`02` 代表无掩码且载荷长两字节，`48 69` 是 `Hi` 的 UTF-8 编码。Close、Ping 和 Pong 属于控制帧，最多携带 125 字节，也不能分片。[RFC 6455 · 帧格式和控制帧](https://www.rfc-editor.org/rfc/rfc6455.html#section-5.2)

## Node.js 的全局 WebSocket 类

Node.js 从 **v22.0.0** 起默认提供全局 `WebSocket`，从 **v22.4.0** 起标为稳定。它由 Undici 实现，提供与浏览器兼容的客户端 API，可以直接写 `new WebSocket(url)`，无需导入。[Node.js 22 全局对象文档](https://nodejs.org/download/release/latest-v22.x/docs/api/globals.html#websocket) · [Node.js WebSocket 教程](https://nodejs.org/learn/getting-started/websocket)

**全局 `WebSocket` 类只用于发起客户端连接。** 要在 Node.js 中监听端口、处理入站握手和接收客户端连接，可以使用第三方库 `ws` 提供的 `WebSocketServer`。[Node.js WebSocket 教程 · 服务端说明](https://nodejs.org/learn/getting-started/websocket#important-to-understand) · [`ws` 服务端示例](https://github.com/websockets/ws#simple-server)

构造实例时会开始握手。收到 `open` 事件后可以调用 `send()`，用 `message` 处理消息，用 `error` 处理连接错误，用 `close` 处理断开。需要主动结束通信时，可以调用 `socket.close()`。[Undici WebSocket 文档](https://undici.nodejs.org/api/WebSocket)

## 两个通信示例

以下两个例子沿用 Node.js 官网教程的场景。分别保存为 `.mjs` 文件运行，先在 `localhost:8080` 启动一个 WebSocket 回显服务，并让服务端按收到的消息类型回显。[Node.js WebSocket 教程](https://nodejs.org/learn/getting-started/websocket)

### 发送和接收纯文本

```js
const socket = new WebSocket('ws://localhost:8080');

socket.addEventListener('open', () => {
  console.log('连接已建立');
  socket.send('你好，WebSocket！');
});

socket.addEventListener('message', ({ data }) => {
  console.log('服务端消息', data);
});

socket.addEventListener('close', ({ code, reason }) => {
  console.log('连接已关闭', code, reason);
});

socket.addEventListener('error', (event) => {
  console.error('连接错误', event);
});
```

### 发送和接收 JSON

```js
const socket = new WebSocket('ws://localhost:8080');

socket.addEventListener('open', () => {
  const message = { type: 'greeting', text: '你好，Node.js！' };
  socket.send(JSON.stringify(message));
});

socket.addEventListener('message', ({ data }) => {
  if (typeof data !== 'string') {
    console.error('收到二进制消息，预期为 JSON 文本');
    return;
  }

  try {
    const message = JSON.parse(data);
    console.log('收到 JSON', message);
  } catch (error) {
    console.error('JSON 解析失败', error, data);
  }
});

socket.addEventListener('error', (event) => {
  console.error('连接错误', event);
});
```

### 为什么这两个例子读到的是字符串

`send('你好')` 发送文本消息，`JSON.stringify()` 的结果也是字符串，所以第二个例子同样发送文本消息。接收时的类型由**服务端发回的消息类型**决定。服务端按原类型回显文本时，客户端将 UTF-8 数据解码为字符串，再从 `event.data` 交给应用。JSON 是双方约定的文本内容格式，应用负责调用 `JSON.parse()`。[WHATWG WebSockets · 消息事件](https://websockets.spec.whatwg.org/#feedback-from-the-protocol) · [Undici `message` 事件](https://undici.nodejs.org/api/WebSocket#message)

| 服务端发送的消息 | 客户端的 `event.data` |
| --- | --- |
| 文本 | JavaScript `string` |
| 二进制，默认 `binaryType = 'blob'` | `Blob` |
| 二进制，设置 `socket.binaryType = 'arraybuffer'` | `ArrayBuffer` |

`binaryType` 只控制二进制消息在 JavaScript 中用哪种类型呈现。如果服务端把 JSON 字节放在二进制消息里，收到的仍是 `Blob` 或 `ArrayBuffer`。要解析其中的 UTF-8 JSON，可以先用 `await data.text()` 或 `new TextDecoder().decode(data)` 解码，再调用 `JSON.parse()`。[Undici `binaryType` 文档](https://undici.nodejs.org/api/WebSocket#websocketbinarytype)

## 构造参数和选项

第一个参数是目标地址，通常传入使用 `ws://` 或 `wss://` 的绝对 URL 字符串，也可以传入 `URL` 对象。浏览器兼容的第二个参数是子协议名或子协议名数组，例如 `new WebSocket(url, 'chat.v1')`。Node.js 内置的实现也支持 Undici 扩展的选项对象，作为第二个参数传入。[WHATWG WebSockets · 构造函数](https://websockets.spec.whatwg.org/#dom-websocket) · [Node.js v22.4.0 构造函数实现](https://github.com/nodejs/node/blob/v22.4.0/deps/undici/src/lib/web/websocket/websocket.js) · [Undici WebSocket 构造函数](https://undici.nodejs.org/api/WebSocket#websocket-constructor)

| 选项对象字段 | 默认值 | 用途 |
| --- | --- | --- |
| `protocols` | `[]` | 提议一个或多个应用层子协议。服务端选定的协议可以在连接建立后通过 `socket.protocol` 读取 |
| `headers` | 无额外请求头 | 为 HTTP 握手添加请求头，例如服务要求的 `Authorization`。可传 `Headers`、普通对象或键值对数组 |
| `dispatcher` | Undici 的全局 dispatcher | 自定义握手连接的调度方式，例如传入 Undici 的 `ProxyAgent` |

下面的示例向支持 `chat.v1` 的服务发起握手，并携带身份令牌。

```js
const socket = new WebSocket('wss://chat.example.com/connect', {
  protocols: ['chat.v1'],
  headers: { Authorization: `Bearer ${process.env.CHAT_TOKEN}` },
});

socket.addEventListener('open', () => {
  console.log('协商的子协议', socket.protocol);
});
```

子协议是客户端和服务端约定的应用协议，例如消息结构或版本。选择某个子协议后，发送 JSON 时仍由应用负责序列化和解析。`binaryType` 则是实例属性，可以在构造后设置。[Undici WebSocket 构造函数和实例属性](https://undici.nodejs.org/api/WebSocket#websocket-constructor)
