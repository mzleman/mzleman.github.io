---
title: "路径模块 node:path"
label: "node:path"
description: "拼接与拆解文件路径"
order: 6
---

`node:path` 用来拼接、拆解和转换文件路径。它处理的是路径字符串，调用这些方法时不会访问文件系统，所以路径指向的文件可以不存在。 [Node.js Path 文档](https://nodejs.org/api/path.html)

## 拼接路径和生成绝对路径

- `path.join(...parts)` 从左到右拼接路径，再处理 `.`、`..` 和重复的分隔符。第一个路径片段是相对路径时，结果通常也是相对路径。
- `path.resolve(...parts)` 返回绝对路径。按 POSIX 路径规则，从右向左找到第一个以 `/` 开头的片段后，就以它为起点，忽略它左边的片段。所有片段都是相对路径时，以 `process.cwd()` 为起点。 [Node.js `resolve()` 文档](https://nodejs.org/api/path.html#pathresolvepaths)

```js
import path from 'node:path/posix'

console.log(path.join('src', '..', 'data', 'config.json')) // data/config.json
console.log(path.join('/app', '/data', 'config.json'))   // /app/data/config.json
console.log(path.resolve('/app', '/data', 'config.json')) // /data/config.json
```

`resolve('config.json')` 以进程当前的工作目录为起点。如果配置文件就在当前 ES 模块旁边，可以用 `path.join(import.meta.dirname, 'config.json')`。 [Node.js `import.meta.dirname` 文档](https://nodejs.org/api/esm.html#importmetadirname)

## 拆解路径

以下结果以 `/app/logs/server.log` 为例。

| API | 结果 |
| --- | --- |
| `path.dirname(file)` | `/app/logs` |
| `path.basename(file)` | `server.log` |
| `path.basename(file, '.log')` | `server` |
| `path.extname(file)` | `.log`，包含点 |
| `path.parse(file)` | `{ root: '/', dir: '/app/logs', base: 'server.log', name: 'server', ext: '.log' }` |
| `path.format(parts)` | 把 `parse()` 返回的对象重新拼成路径 |

`extname()` 只取最后一段扩展名，所以 `archive.tar.gz` 得到 `.gz`。`.env` 只有开头的点，结果是空字符串。 [Node.js `extname()` 文档](https://nodejs.org/api/path.html#pathextnamepath)

## 相对路径和路径判断

| API | 作用 | 示例 |
| --- | --- | --- |
| `path.relative(from, to)` | 计算从 `from` 到 `to` 的相对路径 | `path.relative('/app/src', '/app/data/config.json')` → `../data/config.json` |
| `path.normalize(file)` | 处理路径中的 `.`、`..` 和重复分隔符 | `path.normalize('src//../data/./config.json')` → `data/config.json` |
| `path.isAbsolute(file)` | 判断字符串是否表示绝对路径 | `path.isAbsolute('/app/config.json')` → `true` |

## Windows 和 POSIX 路径

默认导入的 `node:path` 使用当前系统的路径规则。上面的输出按 POSIX 规则书写，在任意系统上都可以用 `path.posix` 得到相同结果。处理 Windows 路径时可以显式使用 `path.win32`。 [Windows 与 POSIX 路径规则](https://nodejs.org/api/path.html#windows-vs-posix)

```js
import path from 'node:path'

const file = 'C:\\app\\logs\\server.log'
console.log(path.win32.basename(file)) // server.log
console.log(path.posix.basename(file)) // C:\app\logs\server.log
```
