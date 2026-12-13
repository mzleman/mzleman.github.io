---
title: "发送 HTTP 请求 fetch"
label: "fetch"
description: "请求选项、响应元数据、响应体流和超时处理"
order: 20
---

`fetch(input, options)` 是 Node.js 的全局函数，用来发起 HTTP 请求。第一个参数可以是绝对 URL 字符串、`URL` 对象或 `Request` 对象。Node.js 内置的 `fetch()` 由 Undici 实现，无需安装依赖。收到响应头后，`await fetch()` 就会返回 `Response`，此时响应体可能还在传输。[Node.js `fetch` 文档](https://nodejs.org/api/globals.html#fetch) · [Undici Fetch 文档](https://undici.nodejs.org/api/Fetch)

## 请求选项

第二个参数通常叫 `options` 或 `init`，类型是 `RequestInit`。下表的默认值适用于第一个参数为 URL 字符串或 `URL` 对象时。传入 `Request` 对象时，以它为模板。例如，省略 `method` 会沿用原请求的方法，显式传入 `headers` 会替换原请求头。[Undici Fetch 文档](https://undici.nodejs.org/api/Fetch#fetch) · [MDN `RequestInit`](https://developer.mozilla.org/en-US/docs/Web/API/RequestInit)

| 选项 | 默认值 | 用法 |
| --- | --- | --- |
| `method` | `'GET'` | HTTP 方法，例如 `'POST'`、`'PUT'` 或 `'DELETE'`。使用 `GET` 或 `HEAD` 时不能传请求体 |
| `headers` | 未指定自定义头 | 可传普通对象、`Headers` 或 `[name, value]` 数组。Undici 仍会按请求补充 `Host` 等协议所需的头 |
| `body` | `null` | 可传字符串、`Buffer`、`ArrayBuffer`、类型化数组、`Blob`、`FormData`、`URLSearchParams` 或可读流。JSON 对象先用 `JSON.stringify()` 再设置 `Content-Type: application/json` |
| `duplex` | 选项省略时为 `undefined` | 普通请求可省略。以 `ReadableStream` 或异步可迭代对象作为新请求体时，须显式传 `'half'`。构造好的 `Request.duplex` 返回 `'half'` |
| `signal` | `null` | 省略时没有调用方提供的取消信号或总时限。需要时传 `AbortSignal`，例如 `AbortSignal.timeout(5000)` |
| `redirect` | `'follow'` | 默认跟随重定向。`'manual'` 可在 Node.js 中读取当前 3xx 响应，`'error'` 遇到重定向会让 Promise 拒绝 |
| `integrity` | `''` | 默认不做内容完整性校验。可指定 `sha256-` 加上 Base64 编码的预期摘要 |
| `dispatcher` | Undici 的全局 dispatcher | Node.js 扩展。可为本次请求指定兼容的 `Pool`、`Agent` 或 `ProxyAgent` |
| `mode` | `'cors'` | Fetch 的请求模式。Undici 默认不执行浏览器的 CORS 检查 |
| `credentials` | `'same-origin'` | Fetch 的凭据模式。Node.js 中 `'include'` 不会自动保存和回送服务端的 Cookie |
| `cache` | `'default'` | Fetch 的缓存模式。需要 HTTP 缓存时，可以配置 Undici 的缓存拦截器 |
| `referrer` | `'about:client'` | Fetch 的来源设置。该默认值代表由客户端决定来源 |
| `referrerPolicy` | `''` | 空字符串表示未显式指定来源策略 |
| `keepalive` | `false` | Web Fetch 的请求生命周期选项。Node.js 中的 HTTP 连接复用由 Undici 连接池管理 |

[Undici 规范兼容性](https://undici.nodejs.org/#specification-compliance) · [Undici 拦截器](https://undici.nodejs.org/api/Interceptors)

下面的示例可以分别保存为 `.mjs` 文件运行。使用 `FormData` 时，让 `fetch()` 自动生成带有 `boundary` 的 `Content-Type`。

```js
const response = await fetch('https://jsonplaceholder.typicode.com/posts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'Hello, fetch', userId: 1 }),
});

if (!response.ok) {
  await response.body?.cancel();
  throw new Error(`HTTP ${response.status}`);
}

console.log(await response.json());
```

## 请求选项的具体行为

### 自动重定向

`redirect: 'follow'` 只处理 `301`、`302`、`303`、`307` 和 `308`。`fetch()` 读取 `Location`，以当前响应的 URL 为基准解析相对地址，再发出下一跳请求。每一跳都使用相同的规则。

| 状态码 | 下一跳的方法和请求体 |
| --- | --- |
| `301`、`302` | 原方法是 `POST` 时改成 `GET` 并丢弃请求体。其他方法保留原方法和请求体 |
| `303` | 除 `GET` 和 `HEAD` 外，其他方法都改成 `GET` 并丢弃请求体 |
| `307`、`308` | 保留原方法和请求体，例如 `POST` 加 JSON 请求体会再次发送 |

改成 `GET` 时，`Content-Type` 等与原请求体关联的头也会被移除。例如，`POST /orders` 收到 `303 Location: /orders/123` 后，下一跳是 `GET /orders/123`。流式上传的请求体可能无法重放，遇到 `307`、`308` 等需要继续携带原请求体的跳转时，`fetch()` 会拒绝。[Fetch 标准 · HTTP 重定向算法](https://fetch.spec.whatwg.org/#http-redirect-fetch)

缺少 `Location` 时，`follow` 会直接返回当前响应。目标 URL 无法解析、目标协议不是 HTTP(S)，或需要跟随第 21 次跳转时，请求会失败。成功跟随后，`response.status`、`response.headers` 和 `response.url` 来自最终响应，`response.redirected` 为 `true`。`304` 是条件请求的响应，`fetch()` 不会将它作为跳转处理。[Fetch 标准 · HTTP 重定向算法](https://fetch.spec.whatwg.org/#http-redirect-fetch) · [Undici `Response` 文档](https://undici.nodejs.org/api/Fetch#response)

### HTTP 缓存

**默认的 Node.js 内置 `fetch()` 不会在进程里保存 HTTP 响应来供下一次请求命中。** 即使服务端返回 `Cache-Control: max-age=60`，连续两次 `fetch(url)` 仍会各自发出 HTTP 请求。两次可以复用同一条连接，也可能由上游 CDN 或代理缓存响应。浏览器则可以直接从自己的 HTTP 缓存返回仍然新鲜的响应。[Undici Fetch 实现](https://github.com/nodejs/undici/blob/main/lib/web/fetch/index.js) · [MDN `Request.cache`](https://developer.mozilla.org/en-US/docs/Web/API/Request/cache)

`cache: 'force-cache'` 不会给 Node.js 启用本地缓存。如果需要在客户端缓存响应，可以安装 `undici`，把 `interceptors.cache()` 配到 dispatcher 上，并在多次请求间复用该 dispatcher 和缓存存储。下面的示例把缓存保存在进程内存里。若第一次响应符合缓存条件，且第二次请求时仍然新鲜，第二次就可以命中。[Undici 缓存拦截器](https://undici.nodejs.org/api/Interceptors#interceptorscache)

```js
import { Agent, cacheStores, interceptors } from 'undici';

const dispatcher = new Agent().compose(
  interceptors.cache({ store: new cacheStores.MemoryCacheStore() }),
);

try {
  const url = 'https://example.com/';
  const first = await fetch(url, { dispatcher });
  await first.text();
  const second = await fetch(url, { dispatcher });
  await second.text();
} finally {
  await dispatcher.close();
}
```

也可以由应用保存 `ETag` 和响应体，下次发送 `If-None-Match`。如果收到 `304`，就使用自己保存的响应体。[MDN HTTP 缓存](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching)

### 同源策略和 Cookie

同源指两个 URL 的**协议、主机和端口**都相同。例如 `https://app.example.com` 和 `https://api.example.com` 的主机不同，因此不同源。浏览器根据页面的源限制脚本读取跨源响应，目标服务器可以通过 CORS 响应头允许读取。Node.js 脚本没有浏览器页面作为发起源，Undici 默认允许直接请求其他源，不自动发送 CORS 预检，也不要求响应包含 `Access-Control-Allow-Origin`。[MDN 同源策略](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy) · [Undici CORS 说明](https://undici.nodejs.org/#cors)

`mode: 'same-origin'` 也没有浏览器页面的源可以比较。在 Node.js v26.14.0 中，首个 HTTP(S) 请求可以正常发出，后续跨源重定向会被拒绝。若应用只允许请求某个源，可以用 `new URL(url).origin` 和允许的源比较。若还要检查每一跳的目标，可用 `redirect: 'manual'` 读取 `Location` 并在跟随前检查。在默认模式下，Undici 可以自动跨源重定向，并会移除显式传入的 `Cookie` 和 `Authorization` 等头。[Undici Fetch 实现](https://github.com/nodejs/undici/blob/main/lib/web/fetch/index.js)

**Node.js 的内置 `fetch()` 默认没有 Cookie jar。** 服务器返回的 `Set-Cookie` 可以用 `response.headers.getSetCookie()` 读取，但 `fetch()` 不会自动保存，也不会在后续请求或重定向中把它变成 `Cookie` 请求头。`credentials: 'same-origin'` 和 `'include'` 都不会开启这种行为。应用可以在请求中显式传入 `headers: { Cookie: 'session=abc' }`。需要维护会话时，可以使用 Cookie jar，按目标 URL 和 Cookie 的 `Domain`、`Path`、`Secure`、有效期等规则选取，再发送 `Cookie` 头。`Set-Cookie` 是服务端的设置指令，发送时使用筛选后的 `name=value`。[Undici Cookies 文档](https://undici.nodejs.org/api/Cookies) · [Undici Fetch 实现](https://github.com/nodejs/undici/blob/main/lib/web/fetch/index.js) · [MDN `Set-Cookie`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

## Response 的属性和方法

### 属性

| 属性 | 含义 |
| --- | --- |
| `status` | 数字状态码，例如 `200`、`404` |
| `ok` | 状态码处于 `200` 到 `299` 时为 `true` |
| `statusText` | 状态说明，例如 `'OK'`，也可能为空。判断请求结果时用 `status` 或 `ok` |
| `headers` | `Headers` 对象，可以按名称读取或遍历响应头 |
| `url` | 响应的最终 URL |
| `redirected` | 是否已经跟随过重定向 |
| `type` | Fetch 定义的响应类型，例如网络响应的 `'basic'` 和手动构造响应的 `'default'` |
| `body` | Web `ReadableStream`，无响应体时为 `null`，例如 `HEAD` 或 `204` 响应 |
| `bodyUsed` | 响应体是否已开始读取或已取消。流也可能已锁定但还没读取，这时可用 `body.locked` 检查 |

### 实例方法

| 方法 | 返回值或作用 |
| --- | --- |
| `json()` | 读完整个响应体并解析 JSON。响应体为空或格式无效时会拒绝 |
| `text()` | 读完整个响应体，按 UTF-8 解码成字符串 |
| `arrayBuffer()` | 读取二进制内容，返回 `ArrayBuffer` |
| `bytes()` | 读取二进制内容，返回 `Uint8Array`。旧版 Node.js 可以用 `new Uint8Array(await response.arrayBuffer())` |
| `blob()` | 读取内容并用响应的媒体类型构造 `Blob` |
| `formData()` | 将 `multipart/form-data` 或 `application/x-www-form-urlencoded` 响应解析为 `FormData` |
| `clone()` | 同步返回一份响应副本。需要读取两次时，在响应体被读取或锁定之前调用 |

前六个方法都异步读取完整响应体。读过 `json()` 后，同一个响应就不能再用 `text()` 读取。对于大响应，`clone()` 的两份流如果消费速度不同，较慢的一份可能积累大量数据。类本身还有 `Response.json(data, init)`、`Response.redirect(url, status)` 和 `Response.error()`，用于创建响应。实例方法 `response.json()` 用于解析已收到的响应。[Undici `Response` 文档](https://undici.nodejs.org/api/Fetch#response) · [MDN `Response.clone()`](https://developer.mozilla.org/en-US/docs/Web/API/Response/clone)

## 读取状态码和响应头

`fetch()` 收到 `404`、`500` 等 HTTP 响应时仍会兑现 Promise。用 `response.ok` 判断是不是 2xx，用 `response.status` 分别处理特定状态码。只需要状态和响应头、且服务端支持 `HEAD` 时，可以直接发 `HEAD` 请求。[Node.js Fetch 教程](https://nodejs.org/learn/getting-started/fetch) · [Undici 响应体说明](https://undici.nodejs.org/#garbage-collection)

```js
const response = await fetch('https://example.com', { method: 'HEAD' });

console.log(response.status, response.ok);
console.log(response.headers.get('content-type'));
console.log(response.headers.has('etag'));

for (const [name, value] of response.headers) {
  console.log(name, value);
}
```

`headers.get(name)` 的名称不区分大小写，找不到时返回 `null`。也可以用 `entries()`、`keys()`、`values()` 或 `forEach()` 遍历。需要保留多条独立的 `Set-Cookie` 时，用 `headers.getSetCookie()` 取得数组。网络响应的 `Headers` 只读。[Undici `Headers` 文档](https://undici.nodejs.org/api/Fetch#headers) · [MDN `Headers`](https://developer.mozilla.org/en-US/docs/Web/API/Headers)

## 流式读取响应体

`response.body` 是 Web Streams API 的可读字节流，数据块是 `Uint8Array`。可以逐块处理大文件或持续推送的数据。要接入接收 Node.js `Readable` 的 API，可以用 `Readable.fromWeb(response.body)` 转换。[Undici 响应体文档](https://undici.nodejs.org/#responsebody) · [Node.js Web Streams 文档](https://nodejs.org/api/webstreams.html)

| API | 用法 |
| --- | --- |
| `for await (const chunk of body)` | 逐块异步处理，提前退出循环默认会取消流 |
| `body.values({ preventCancel: true })` | 获取异步迭代器，提前退出时保留流，之后可以继续读取 |
| `body.getReader()` | 持有 reader 并逐次调用 `await reader.read()`，得到 `{ value, done }`。reader 持有期间流会锁定，读完可以用 `reader.releaseLock()` 释放锁 |
| `body.getReader({ mode: 'byob' })` | 为字节流创建 BYOB reader，向 `reader.read(view)` 提供读取所用的缓冲区视图 |
| `body.pipeThrough(transform)` | 接上转换流，例如 `new TextDecoderStream()`，返回转换后的可读流 |
| `body.pipeTo(writable)` | 将数据写入 Web `WritableStream`，返回在管道结束时兑现的 Promise |
| `body.tee()` | 把流分成两个可分别消费的分支，并锁定原流 |
| `body.cancel(reason)` | 取消尚未读完的流。流已被 reader 锁定时用 `reader.cancel(reason)` |

```js
const response = await fetch('https://example.com');

if (!response.ok) {
  await response.body?.cancel();
  throw new Error(`HTTP ${response.status}`);
}

if (response.body) {
  for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
    process.stdout.write(text);
  }
}
```

`TextDecoderStream` 会处理跨数据块的 UTF-8 字符。HTTP 数据块的边界也不一定是文本的行边界，按行处理时需要自己拼接跨块的行。

### 跳过响应体

不需要响应体时，可以用 `await response.body?.cancel()` 停止接收剩余数据。中途取消可能关闭 HTTP/1.1 连接。如果希望读完并丢弃响应体，可以逐块遍历到末尾，避免把完整响应体留在内存里。消费或取消响应体都可以及时释放资源。[Undici 响应体说明](https://undici.nodejs.org/#garbage-collection)

## 设置并判断超时

`fetch()` 用 `signal: AbortSignal.timeout(ms)` 设置客户端时限。计时从创建信号时开始。超时既可能发生在等待响应头时，也可能发生在读取响应体时，所以应把两个 `await` 放在同一个 `try` 里。该信号超时时，`signal.reason` 是名为 `TimeoutError` 的 `DOMException`。[Node.js `AbortSignal.timeout()`](https://nodejs.org/api/globals.html#static-method-abortsignaltimeoutdelay) · [MDN 超时示例](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static)

```js
const signal = AbortSignal.timeout(5000);

try {
  const response = await fetch('https://jsonplaceholder.typicode.com/posts/1', {
    signal,
  });

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }

  console.log(await response.json());
} catch (error) {
  if (error.name === 'TimeoutError') {
    console.error('客户端等待响应或读取响应体超过 5 秒');
    process.exitCode = 1;
  } else {
    throw error;
  }
}
```

| 看到什么 | 如何判断 |
| --- | --- |
| `error.name === 'TimeoutError'` | 上面示例中由 `AbortSignal.timeout()` 主动触发的客户端超时 |
| `error.name === 'AbortError'` | 常见于调用 `controller.abort()` 时未提供自定义原因。需要支持手动取消和超时，可以用 `AbortSignal.any([controller.signal, timeoutSignal])`，组合信号的 `reason` 来自先取消的信号 |
| `error.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'` | 内置 `fetch()` 的底层 Undici 建连超时可能表现为外层 `TypeError`，具体原因在 `cause` 中 |
| `response.status === 408` 或 `504` | 已经收到 HTTP 响应。分别表示服务端等待请求超时和网关等待上游超时，按状态码处理 |

直接使用 `undici.request()` 时，可以检查错误本身的 `code`。Undici 客户端能分别配置 `connectTimeout`、`headersTimeout` 和 `bodyTimeout`，对应建连、等待完整响应头和等待相邻响应体数据块的时限。后两类错误码为 `UND_ERR_HEADERS_TIMEOUT` 和 `UND_ERR_BODY_TIMEOUT`。持续收到数据的响应仍可能超过应用设置的总时限。[Undici 客户端选项](https://undici.nodejs.org/api/Client#client-constructor) · [Undici 错误码](https://undici.nodejs.org/api/Errors) · [AbortController 笔记](/blog/nodejs-apis/modules/abort-controller)

## 进阶用法见 Undici

需要配置代理、管理连接池或在测试中模拟响应时，可以安装 `undici`，使用 `ProxyAgent`、`Pool` 或 `MockAgent`。可以通过 `dispatcher` 把它们传给内置 `fetch()`。[Node.js 自定义 dispatcher 文档](https://nodejs.org/api/globals.html#custom-dispatcher) · [Undici 官方文档](https://undici.nodejs.org/)
