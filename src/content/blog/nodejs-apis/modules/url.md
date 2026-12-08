---
title: "URL 模块 node:url"
label: "node:url"
description: "用 URL 解析地址，用 URLPattern 匹配路径，用 URLSearchParams 操作查询参数。"
order: 12
---

## `URL`

`new URL(input[, base])` 把地址解析成一个对象。解析相对地址时需要提供基准 URL。以 `/` 开头的路径从站点根目录开始，普通相对路径则按基准 URL 的路径解析。构造失败时会抛出 `TypeError`。 [Node.js `URL` 文档](https://nodejs.org/api/url.html#class-url)

### 静态方法

- `URL.canParse(input[, base])` 判断地址能否解析，返回布尔值。
- `URL.parse(input[, base])` 直接返回解析后的 `URL` 对象，无法解析时返回 `null`。如果还要使用解析结果，可以直接调用这个方法。 [Node.js `URL.parse()` 文档](https://nodejs.org/api/url.html#urlparseinput-base)

```js
import { URL } from 'node:url'

const base = 'https://example.com:8443/docs/'
console.log(URL.canParse('intro')) // false
console.log(URL.parse('intro', base)?.href) // https://example.com:8443/docs/intro
console.log(URL.parse('/intro', base)?.href) // https://example.com:8443/intro
console.log(URL.parse('intro')) // null
```

### 实例属性

以下取值以 `https://example.com:8443/docs?q=node#intro` 为例。 [Node.js URL 组成部分](https://nodejs.org/api/url.html#url-strings-and-url-objects)

| 属性 | 用途 | 示例值 |
| --- | --- | --- |
| `href` | 完整 URL | `https://example.com:8443/docs?q=node#intro` |
| `origin` | 源，包含协议和主机部分，只读 | `https://example.com:8443` |
| `protocol` | 协议，含末尾的 `:` | `https:` |
| `host` / `hostname` | 主机部分 / 主机名 | `example.com:8443` / `example.com` |
| `port` | 端口字符串。缺省或使用协议默认端口时为空字符串 | `8443` |
| `pathname` | 路径部分 | `/docs` |
| `search` | 查询字符串，有内容时带 `?` | `?q=node` |
| `searchParams` | 与 URL 联动的 `URLSearchParams` 对象 | `get('q')` 返回 `'node'` |
| `hash` | 片段，有内容时带 `#` | `#intro` |

可以直接给 `pathname`、`search`、`hash` 赋值，完整地址会随之更新。`searchParams` 属性本身只读，调用它的 `set()`、`append()` 等方法会同步更新当前 URL。 [Node.js `url.searchParams` 文档](https://nodejs.org/api/url.html#urlsearchparams)

### 实例方法

`toString()` 和 `toJSON()` 都返回与 `href` 相同的完整地址。对 `URL` 对象调用 `JSON.stringify()` 时，会自动使用 `toJSON()` 的结果。 [Node.js `url.toJSON()` 文档](https://nodejs.org/api/url.html#urltojson)

## `URLPattern`

`URLPattern` 按规则匹配 URL，可以用对象指定要检查的部分。下面的路径规则用 `:id` 捕获一个路径段。Node.js 从 v23.8.0 起提供这个类，v26.14.0 文档仍将它标为实验性。 [Node.js `URLPattern` 文档](https://nodejs.org/api/url.html#class-urlpattern)

### 实例属性

`pathname`、`hostname`、`protocol` 等是只读的模式字符串。例如，只指定 `{ pathname: '/posts/:id' }` 时，`pathname` 是 `'/posts/:id'`，`hostname` 是通配模式 `'*'`。 [WHATWG `URLPattern` 规范](https://urlpattern.spec.whatwg.org/#urlpattern-class)

### 实例方法

- `test(input[, baseURL])` 判断是否匹配，返回布尔值。
- `exec(input[, baseURL])` 返回匹配结果，未匹配时返回 `null`。命名参数可以从对应 URL 部分的 `groups` 读取。传入相对地址字符串时，可以通过第二个参数提供基准 URL。 [Node.js `urlPattern.exec()` 文档](https://nodejs.org/api/url.html#urlpatternexecinput-baseurl)

```js
import { URLPattern } from 'node:url'

const pattern = new URLPattern({ pathname: '/posts/:id' })
console.log(pattern.test('https://example.com/posts/42')) // true
console.log(pattern.test('https://example.com/posts/42/comments')) // false

const match = pattern.exec('/posts/42', 'https://example.com')
console.log(match?.pathname.groups.id) // 42（字符串）
```

## `URLSearchParams`

用 `url.searchParams` 编辑现有 URL 的查询参数，也可以用 `new URLSearchParams(input)` 单独构建一组参数。构造器接受查询字符串（开头的 `?` 可省略）、普通对象，或者由 `[键, 值]` 组成的可迭代对象。同一个键可以出现多次。 [Node.js `URLSearchParams` 文档](https://nodejs.org/api/url.html#class-urlsearchparams)

### 实例属性

`size` 返回键值对的总数。例如 `tag=node&tag=web` 的 `size` 是 `2`。 [Node.js `urlSearchParams.size` 文档](https://nodejs.org/api/url.html#urlsearchparamssize)

### 实例方法

| 方法 | 用途 |
| --- | --- |
| `get(name)` / `getAll(name)` | 读取同名参数的第一个值 / 所有值。缺失时分别返回 `null` / `[]` |
| `has(name[, value])` | 检查参数是否存在。传入第二个参数时，也检查对应值 |
| `append(name, value)` | 追加一对参数，允许同名 |
| `set(name, value)` | 设置参数的值。已有同名参数时替换第一项的值，并删除其余同名项 |
| `delete(name[, value])` | 删除所有同名参数。传入第二个参数时，只删除名称和值都匹配的项 |
| `entries()` | 按顺序遍历 `[键, 值]`，也可以直接对对象使用 `for...of` |
| `toString()` | 生成查询字符串，开头没有 `?`，空格编码为 `+` |

### 读取和修改重复参数

从 `tag=node&tag=web` 开始，每次修改后都用 `get('tag')` 读取第一个值，用 `getAll('tag')` 按顺序读取所有值。 [Node.js `get()` 文档](https://nodejs.org/api/url.html#urlsearchparamsgetname) · [Node.js `getAll()` 文档](https://nodejs.org/api/url.html#urlsearchparamsgetallname)

```js
import { URL } from 'node:url'

const url = new URL('https://example.com/search?tag=node&tag=web')
const params = url.searchParams

// 初始状态有两个 tag
console.log(params.get('tag'))    // node
console.log(params.getAll('tag')) // [ 'node', 'web' ]

// set() 把第一个 tag 改为 javascript，并删除其余 tag
params.set('tag', 'javascript')
console.log(params.get('tag'))    // javascript
console.log(params.getAll('tag')) // [ 'javascript' ]

// append() 在末尾追加一个 tag
params.append('tag', 'node')
console.log(params.get('tag'))    // javascript
console.log(params.getAll('tag')) // [ 'javascript', 'node' ]

// q 还不存在
console.log(params.get('q'))    // null
console.log(params.getAll('q')) // []

params.set('q', 'http server')
console.log(params.size) // 3
console.log(params.toString()) // tag=javascript&tag=node&q=http+server
console.log(url.href) // https://example.com/search?tag=javascript&tag=node&q=http+server
```

修改 `url.searchParams` 会同步更新 `url.href`。`params.toString()` 只返回查询字符串，值里的空格会编码成 `+`。 [Node.js `urlSearchParams.toString()` 文档](https://nodejs.org/api/url.html#urlsearchparamstostring) · [WHATWG URL 编码规范](https://url.spec.whatwg.org/#urlsearchparams-stringification-behavior)
