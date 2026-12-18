---
title: "HTTP 模块 node:http"
label: "node:http"
description: "从 HTTP/1.1 报文到 Node.js 请求与响应"
order: 11
---

在 Node.js 服务端，`http.createServer()` 的请求处理函数接收两个对象：`req` 代表客户端发来的请求，`res` 用来构造发回客户端的响应。请求头已经由 Node.js 解析好，请求体可能还在路上。下面以 HTTP/1.1 为例，从报文对应到这两个对象。

本文沿用官方教程的顺序读取请求，再写回响应。[Node.js · Anatomy of an HTTP Transaction](https://nodejs.org/learn/http/anatomy-of-an-http-transaction)

## HTTP 请求报文

```http
POST /echo?source=demo HTTP/1.1
Host: localhost:3000
Content-Type: application/json
Content-Length: 16

{"text":"hello"}
```

1. **请求行**依次写请求方法、请求目标和 HTTP 版本。这里是 `POST`、`/echo?source=demo` 和 `HTTP/1.1`。
2. **请求头**每行一个字段。这里 `Host` 指定目标主机和端口，`Content-Type` 描述请求体格式，`Content-Length` 给出请求体的字节数。
3. **空行**结束头部。HTTP/1.1 规定，请求行和每一行请求头都以 `\r\n`（回车加换行）结束。最后再加一个 `\r\n` 表示空行，所以头部以 `\r\n\r\n` 结尾。
4. **请求体**跟在空行后面。示例中的 JSON 正好是 16 字节，末尾没有换行。

**请求体总长度未知时**，HTTP/1.1 可以用 `Transfer-Encoding: chunked` 分块发送。每块先写一行十六进制长度，再写指定字节数的数据。比如正文 `123` 可以作为一块发送，写成 `3\r\n123\r\n`。下面每组 8 位代表一个字节。

```text
字符：3         \r        \n        1         2         3         \r        \n
字节：00110011  00001101  00001010  00110001  00110010  00110011  00001101  00001010
```

服务器读到第一个 `\r\n`，就知道长度行结束了。它把前面的 `3` 解析为长度，再精确读取 3 个字节，得到正文 `123`。随后读掉块尾的 `\r\n`，再读下一块的长度。如果只有这一块，发送方还要追加 `0\r\n\r\n` 来结束请求体。Node.js 会处理这些分隔符，应用从 `req` 读到的是 `123`。[RFC 9112 · 分块传输编码](https://www.rfc-editor.org/rfc/rfc9112.html#section-7.1)

## HTTP 响应报文

```http
HTTP/1.1 200 OK
Content-Type: application/json
Content-Length: 16

{"text":"hello"}
```

**状态行**由 HTTP 版本、状态码和可选的原因短语组成。客户端根据数字状态码判断结果。后面依次是**响应头、空行和响应体**。像 `HEAD` 请求的响应、`204` 和 `304` 响应，在线路上都没有响应体。[RFC 9112 · 状态行](https://www.rfc-editor.org/rfc/rfc9112.html#section-4) · [消息体长度](https://www.rfc-editor.org/rfc/rfc9112.html#section-6.3)

响应体总长度未知时，服务器也可以用 `Transfer-Encoding: chunked`，分块格式和请求相同。[RFC 9112 · 分块传输编码](https://www.rfc-editor.org/rfc/rfc9112.html#section-7.1)

## 常见请求方法

| 方法 | 语义 | 使用场景 |
| --- | --- | --- |
| `GET` | 获取资源当前的表示 | 读取文章、查询列表 |
| `HEAD` | 获取与 GET 对应的响应头，省略响应体 | 查看文件大小、缓存标识 |
| `POST` | 让目标资源按自己的规则处理提交的数据 | 提交表单、在集合下创建记录、触发操作 |
| `PUT` | 用提交的数据创建或替换指定 URI 的资源状态 | 将 `/users/42/profile` 设置为提交的完整资料 |
| `PATCH` | 对目标资源应用一组修改 | 只改用户昵称 |
| `DELETE` | 移除目标 URI 与当前功能或资源的关联 | 删除指定文章 |
| `OPTIONS` | 查询目标资源支持的通信选项 | 查询允许的方法、处理 CORS 预检 |

**安全方法**的语义是只读，例如 GET、HEAD 和 OPTIONS。**幂等**指重复执行同一个请求，预期效果与执行一次相同。PUT 和 DELETE 都是幂等的。例如删除同一条记录，第一次可以返回 `204`，第二次可以返回 `404`，记录最终都处于已删除状态。POST 和 PATCH 没有通用的幂等保证。[RFC 9110 · 方法语义](https://www.rfc-editor.org/rfc/rfc9110.html#section-9) · [RFC 5789 · PATCH](https://www.rfc-editor.org/rfc/rfc5789.html#section-2)

## 常见状态码

状态码首位表示类别。**1xx** 是临时响应，**2xx** 表示成功，**3xx** 涉及重定向或缓存，**4xx** 表示请求存在问题或当前无法满足，**5xx** 表示服务端处理失败。

| 状态码 | 语义与使用场景 |
| --- | --- |
| `100 Continue` | 客户端用了 `Expect: 100-continue` 时，通知它可以继续发送请求体 |
| `200 OK` | 请求已成功处理，例如返回查询结果 |
| `201 Created` | 已创建资源，可用 `Location` 指明新资源地址 |
| `202 Accepted` | 已接受请求，处理尚未完成，例如任务入队 |
| `204 No Content` | 已成功处理，无响应体，例如删除成功 |
| `301` / `302` | 永久或临时重定向。客户端跟随时可能把 POST 改成 GET |
| `307` / `308` | 临时或永久重定向。客户端跟随时保留原方法 |
| `304 Not Modified` | 条件 GET 或 HEAD 命中，客户端可以继续使用缓存 |
| `400 Bad Request` | 请求有误，例如 JSON 格式错误 |
| `401 Unauthorized` | 缺少有效认证凭据，响应应带 `WWW-Authenticate` |
| `403 Forbidden` | 服务端理解请求，但拒绝执行，例如账号权限不足 |
| `404 Not Found` | 找不到目标资源，或服务端选择隐藏它 |
| `405 Method Not Allowed` | 目标资源不支持该方法，响应需用 `Allow` 列出支持的方法 |
| `413 Content Too Large` | 请求体超过服务端限制 |
| `415 Unsupported Media Type` | 不支持提交的数据格式，例如接口只接收 JSON |
| `429 Too Many Requests` | 请求频率超出限制，可用 `Retry-After` 提示重试时机 |
| `500 Internal Server Error` | 服务端遇到意外错误 |
| `502 Bad Gateway` | 网关收到无效的上游响应 |
| `503 Service Unavailable` | 服务暂不可用，例如过载或维护 |
| `504 Gateway Timeout` | 网关未能及时收到上游响应 |

[RFC 9110 · 状态码](https://www.rfc-editor.org/rfc/rfc9110.html#section-15) · [RFC 6585 · 429](https://www.rfc-editor.org/rfc/rfc6585.html#section-4)

## HTTP Hello World

把下面的代码保存为 `hello.mjs`，运行 `node hello.mjs`，再用 `curl -i http://127.0.0.1:3000/` 查看响应。

```js
import { createServer } from 'node:http';

function handleRequest(req, res) {
  req.on('error', (err) => console.error('Request:', err.message));
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end('Hello, HTTP!\n');
}

const server = createServer(handleRequest);

server.on('error', (err) => {
  console.error('HTTP server:', err.code, err.message);
  process.exitCode = 1;
});

server.listen({ host: '127.0.0.1', port: 3000 }, () => {
  console.log('Listening on http://127.0.0.1:3000');
});
```

### 注册请求处理函数

**Request handler** 是 `server` 的 `'request'` 事件监听器。Node.js 每收到一个普通 HTTP 请求就会调用它，并传入 `http.IncomingMessage` 和 `http.ServerResponse`。同一个持久连接可以承载多个请求，每次请求都有各自的 `req` 和 `res`。

把函数传给工厂函数 `createServer(handleRequest)`，等价于先创建实例，再注册事件。用构造函数也可以直接传入监听器，例如 `new Server(handleRequest)`，其中 `Server` 从 `node:http` 导入。

```js
const server = createServer();
server.on('request', handleRequest);
```

### 开始监听

`listen()` 发起异步绑定，回调在 `'listening'` 事件触发时运行。也可以写成 `server.listen(3000, '127.0.0.1', callback)`。监听失败时看 `server` 的 `'error'` 事件，常见的 `EADDRINUSE` 表示地址或端口已被占用。

| `listen(options)` 字段 | 用途 |
| --- | --- |
| `port` | TCP 端口。用 `0` 让系统分配空闲端口，监听成功后从 `server.address().port` 读取 |
| `host` | 绑定地址。`127.0.0.1` 只接受本机 IPv4 连接，`0.0.0.0` 绑定所有 IPv4 接口 |
| `backlog` | 待接受连接的队列长度，实际大小受操作系统限制 |
| `path` | 用 Unix 域套接字或 Windows 命名管道监听时使用 |
| `signal` | 用 `AbortSignal` 取消监听，例如外部超时或取消操作 |

`listen()` 管绑定地址。请求接收超时、请求头大小上限等 HTTP 行为可在 `createServer({ requestTimeout, maxHeaderSize }, handleRequest)` 中配置。[Node.js · http.createServer()](https://nodejs.org/api/http.html#httpcreateserveroptions-requestlistener) · [Node.js · server.listen()](https://nodejs.org/api/net.html#serverlistenoptions-callback)

## 处理请求

### 读取请求头

HTTP 字段名不区分大小写。Node.js 把 `req.headers` 的键转成小写，所以用 `req.headers['content-type']` 或 `req.headers.host` 读取，缺失的字段值是 `undefined`。

**同名字段重复出现**时，`req.headers` 按字段处理：

- `cookie` 的值用 `; ` 连接。
- `set-cookie` 的值总是数组。这个字段通常出现在响应上。
- `host`、`content-type`、`authorization` 等一组字段默认只保留首次出现的值。开启 `joinDuplicateHeaders` 会让这组字段用 `, ` 合并。该选项作用于已被解析器接受的请求。
- 其他字段通常用 `, ` 合并。

**要逐条查看字段**，用 `req.headersDistinct`，键为小写，每个字段的值都是数组。[Node.js · IncomingMessage.headersDistinct](https://nodejs.org/api/http.html#messageheadersdistinct)

**要查看原始请求头字段**，用 `req.rawHeaders`。它保留字段名的原始大小写、字段出现的顺序和重复项，按 `[字段名, 值, 字段名, 值, ...]` 排列。比如客户端发来以下三行请求头：

```http
Host: localhost:3000
X-Tag: node
x-tag: http
```

```js
console.log(req.rawHeaders);
// ['Host', 'localhost:3000', 'X-Tag', 'node', 'x-tag', 'http']
```

如果「完整内容」指原始报文的字节，连冒号周围的空白和 `\r\n` 都要保留，就需要在 HTTP 解析前记录收到的字节。`req.rawHeaders` 提供的是解析后的字段列表，从中拼出的文本可能和收到的报文不同。[Node.js · IncomingMessage.rawHeaders](https://nodejs.org/api/http.html#messagerawheaders)

### 读取方法与解析 URL

`req.method` 给出方法，例如 `'POST'`。普通请求的 `req.url` 通常是路径加查询字符串，例如 `/echo?tag=node&tag=http`。

`new URL()` 解析相对地址时需要第二个参数作为基址。这里只读路径和查询参数，传固定的 `http://localhost` 就可以了。[Node.js · new URL(input[, base])](https://nodejs.org/api/url.html#new-urlinput-base)

```js
const url = new URL(req.url, 'http://localhost');

console.log(req.method);                   // POST
console.log(url.pathname);                 // /echo
console.log(url.searchParams.get('tag'));  // node
console.log(url.searchParams.getAll('tag')); // ['node', 'http']
```

### 读取请求体

**Node.js 先解析完请求头，再调用请求处理函数。** 对普通 HTTP/1.1 请求，流程是：

1. Node.js 接受 TCP 连接，HTTP 解析器从连接收到的字节中读取请求行和请求头。如果字节分批到达，它会继续等，直到读到结束头部的空行。
2. 请求头解析完成后，Node.js 触发 `'request'` 事件，把 `req` 和 `res` 交给处理函数。这时可以直接读取 `req.method`、`req.url` 和 `req.headers`，也可以根据这些信息决定是否读取正文。
3. 请求体可能还在传输。Node.js 按 `Content-Length` 或分块编码识别正文边界，通过 `req` 这个 **Readable** 交付正文。这样应用可以边收边处理，尤其是上传大文件时，可以省去等待和缓存整份正文的开销。[Node.js · request 事件](https://nodejs.org/api/http.html#event-request) · [Node.js · Request Body](https://nodejs.org/learn/http/anatomy-of-an-http-transaction#request-body)

官方教程用 `'data'` 收集每个块，再用 `'end'` 确认数据读完。默认读到的是 `Buffer`，块的边界由流决定。UTF-8 字符可能跨块，先合并字节再转字符串就能保留完整字符。

```js
const chunks = [];

req.on('error', (err) => {
  chunks.length = 0;
  console.error('Request read:', err.message);
});

req.on('data', (chunk) => {
  chunks.push(chunk);
});

req.on('end', () => {
  const body = Buffer.concat(chunks).toString('utf8');
  console.log(body);
});
```

也可以在异步函数里用 `for await (const chunk of req)` 逐块读取，并用 `try/catch` 捕获读取失败。Node.js 保留原始请求体，JSON 需要应用自己用 `JSON.parse()` 解析。需要缓存完整请求体时，按实际收到的字节数限制内存占用。上传大文件时，可以逐块处理或接到下游流。[Node.js · Request Body](https://nodejs.org/learn/http/anatomy-of-an-http-transaction#request-body) · [Node.js · 可读流](https://nodejs.org/api/stream.html#class-streamreadable)

### 处理请求失败

进入 handler 后，`req` 的 `'error'` 表示**请求流本身发生了错误**。常见的触发方式有两种：

- **请求体还没收完，连接就断了。** 例如客户端声明要发 5 个字节，发了 2 个就断开。Node.js 会中止请求流，监听器可能收到 `ECONNRESET`。连接已经断开，此时应清理读到一半的数据或临时文件。
- **应用主动用错误终止请求流。** 例如上传已经写入临时文件，下游写入失败，应用调用 `req.destroy(err)`。请求流会将这个错误交给 `'error'` 监听器，同时底层连接也会被销毁。[Node.js · message.destroy()](https://nodejs.org/api/http.html#messagedestroyerror)

**用事件读取请求体时，进入 handler 就给 `req` 注册 `'error'` 监听器。** 如果 `req` 发出 `'error'` 而没有监听器，Node.js 会抛出该错误，未捕获时进程会退出。用 `for await...of` 读取时，在循环外用 `try/catch` 处理读取失败。[Node.js · 请求流错误](https://nodejs.org/learn/http/anatomy-of-an-http-transaction#a-quick-thing-about-errors) · [Node.js · EventEmitter 错误事件](https://nodejs.org/api/events.html#error-events)

排查提前断开时，可以在 `req` 的 `'close'` 回调里查看 `req.complete`。值为 `false` 表示完整的 HTTP 请求还没被接收并解析。[Node.js · message.complete](https://nodejs.org/api/http.html#messagecomplete)

### 请求行与请求头解析失败

请求行或请求头解析失败时，请求还没进入 handler，Node.js 默认会处理这个错误。需要自定义时，可以注册 `server.on('clientError', (err, socket) => { ... })`。注册后由应用决定如何处理 `err`，并负责关闭或销毁底层 `socket`。[Node.js · clientError](https://nodejs.org/api/http.html#event-clienterror)

## 写回响应

### 设置状态码和响应头

状态码默认是 `200`。用 `res.statusCode` 设置状态码，再用 `res.setHeader(name, value)` 设置单个字段。也可以用 `res.writeHead(statusCode, headers)` 一次指定状态码和响应头。同一个字段先用 `setHeader()` 再传给 `writeHead()` 时，以 `writeHead()` 的值为准。

```js
res.statusCode = 201;
res.setHeader('Location', '/items/42');
res.setHeader('Content-Type', 'application/json');
res.end(JSON.stringify({ id: 42 }));
```

`setHeader()` 可以在发头前重复调用来替换原值。要送出多个 `Set-Cookie` 字段，可以一次传数组。手动设置 `Content-Length` 时，用 `Buffer.byteLength(body)` 计算字符串的字节数。[Node.js · response.setHeader()](https://nodejs.org/api/http.html#responsesetheadername-value) · [Node.js · response.writeHead()](https://nodejs.org/api/http.html#responsewriteheadstatuscode-statusmessage-headers)

### 为什么先写头，再写响应体？

HTTP/1.1 在线路上的顺序是**状态行 → 响应头 → 空行 → 响应体**。客户端读到空行后，就会按已经收到的头部信息处理剩下的字节。第一次调用 `res.write()` 或 `res.end()` 时，如果头还没发，Node.js 会自动先把当时的状态码和响应头提交，再发送正文。也可以调用 `res.flushHeaders()` 主动发头。

所以可以**先用变量准备正文，再设置头，最后调用 `res.end(body)`**。已经调用 `res.write(body)` 后，还能继续写更多正文，但再调用 `res.setHeader()` 会触发 `ERR_HTTP_HEADERS_SENT`。可以用 `res.headersSent` 判断头是否已提交。[Node.js · response.write()](https://nodejs.org/api/http.html#responsewritechunk-encoding-callback) · [Node.js · response.headersSent](https://nodejs.org/api/http.html#responseheaderssent)

### 写入并结束响应

`res` 是可写流接口，可以接收字符串或二进制数据。

- **一次写完**用 `res.end(body)`。没有响应体就调用 `res.end()`。
- **分批写**用 `res.write(chunk)`，最后调用 `res.end()`。如果 `write()` 返回 `false`，等 `'drain'` 后再继续写，避免数据持续堆在内存里。
- **接入已有可读流**时，可以将其传给 `stream.pipeline(source, res, callback)`，让流机制处理背压和结束。管道出错可能销毁响应，启动前能确定的错误应先处理。

`res.writableEnded` 表示已经调用过 `end()`。`'finish'` 表示响应已经交给操作系统发送给客户端，客户端是否收齐还取决于连接。[Node.js · ServerResponse](https://nodejs.org/api/http.html#class-httpserverresponse) · [Node.js · stream.pipeline()](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-callback)

### 处理响应失败

**用事件处理流式响应时，在开始写入前给 `res` 注册 `'error'` 监听器。** 如果 `res` 发出 `'error'` 而没有监听器，Node.js 会抛出该错误，未捕获时进程会退出。例如，调用 `res.end()` 后继续 `res.write()` 可能触发 `ERR_STREAM_WRITE_AFTER_END`。使用 `stream.pipeline()` 时，可以在回调或 Promise 中统一处理流错误。[Node.js · EventEmitter 错误事件](https://nodejs.org/api/events.html#error-events) · [Node.js · stream.pipeline()](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-callback)

- **发头前遇到业务错误**时，连接仍可用就可以设置相应的 `4xx` 或 `5xx`，再结束响应。
- **发头后遇到无法继续的错误**时，状态码已经提交。记录错误，停止数据来源，并在必要时用 `res.destroy()` 终止不完整的响应。
- **客户端中途断开**时，`res` 可能只发出 `'close'`。在回调里检查 `res.writableFinished === false`，即可判断响应是否提前结束，并停止尚在运行的读取或生成任务。

[Node.js · ServerResponse 事件](https://nodejs.org/api/http.html#class-httpserverresponse)

## 把流程连起来

下面把官方教程的回显示例收成一个 `POST /echo` 路由。它按字节限制缓存，读取时区分断开和正常结束，读完后再决定状态码，最后一次性返回 JSON。

```js
import { createServer } from 'node:http';

const maxBodyBytes = 64 * 1024;

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}

const server = createServer(async (req, res) => {
  res.on('error', (err) => console.error('Response write:', err.message));

  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    sendJson(res, 400, { error: 'Invalid URL' });
    return;
  }

  if (url.pathname !== '/echo') {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Use POST' });
    return;
  }

  const mediaType = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    sendJson(res, 415, { error: 'Use application/json' });
    return;
  }

  const chunks = [];
  let size = 0;

  try {
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= maxBodyBytes) chunks.push(chunk);
    }
  } catch (err) {
    console.error('Request read:', err.message);
    if (!res.destroyed) res.destroy();
    return;
  }

  if (size > maxBodyBytes) {
    sendJson(res, 413, { error: 'Request body too large' });
    return;
  }

  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    sendJson(res, 400, { error: 'Invalid JSON' });
    return;
  }

  sendJson(res, 200, body);
});

server.on('error', (err) => {
  console.error('HTTP server:', err.code, err.message);
  process.exitCode = 1;
});

server.listen({ host: '127.0.0.1', port: 3000 });
```

这个例子在超限后停止缓存，继续读完请求，再返回 `413`。因此限制的是缓存大小，响应时机仍取决于请求何时接收完。运行示例后可以用下面两条命令分别观察 `200` 和 `400`。

```sh
curl -i --json '{"text":"中文"}' http://127.0.0.1:3000/echo
curl -i --json '{"text":' http://127.0.0.1:3000/echo
```

## 处理 TCP 连接中断

TCP 连接提前断开时，HTTP 请求可能还没收完，响应也可能还没发完。对于先读完请求体再写响应的路由，可以结合 `req` 和 `res` 判断中断发生在哪一步。

| 中断时机 | 怎么判断 | 怎么处理 |
| --- | --- | --- |
| **还在接收请求体** | `req` 发出 `'error'`，或异步读取抛出错误。也可以在 `req` 的 `'close'` 回调里检查 `req.complete === false`，确认这次 HTTP 请求没有收完整。 | 停止读取，清理缓存、临时文件或下游流。连接已断开时直接结束这次处理。 |
| **请求已经收完，响应还在生成或发送** | 在 `res` 的 `'close'` 回调里，`req.complete === true` 表示请求已收完整，`res.writableFinished === false` 表示响应在写完前就结束了。 | 取消还在运行的查询或数据生成任务，关闭仍在使用的流。 |

`res` 正常结束也会发出 `'close'`，所以要结合 `res.writableFinished` 判断。调用了 `res.end()` 只代表应用已提交最后一批数据。如果缓冲区还没写完就断开，`res.writableFinished` 仍然可能是 `false`。如果两处监听器都会清理同一个资源，让清理逻辑可以安全地重复调用。[Node.js · req.complete](https://nodejs.org/api/http.html#messagecomplete) · [Node.js · ServerResponse](https://nodejs.org/api/http.html#class-httpserverresponse)
