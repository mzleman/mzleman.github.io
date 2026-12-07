---
title: "文件系统模块 node:fs"
label: "node:fs"
description: "读写文件、目录与文件流"
order: 7
---

`node:fs` 用来读写文件、管理目录和查询文件元数据。小文件可以一次性读写，大文件可以用流分块处理。 [Node.js 文件系统文档](https://nodejs.org/api/fs.html)

## 文件权限和模式

### 读懂 `rwx` 和八进制权限

在 macOS、Linux 等系统上，`ls -l` 的第一列以文件类型字符开头。`-rw-r--r--` 的 `-` 表示普通文件，`drwxr-xr-x` 的 `d` 表示目录。接下来的九个字符分成三组，依次对应文件所有者、文件所属组和其他用户。例如，普通文件示例分成 `rw-`、`r--`、`r--`，目录示例分成 `rwx`、`r-x`、`r-x`。

每组把已有权限的数值相加，`r` 是 `4`，`w` 是 `2`，`x` 是 `1`，缺失的权限记作 `0`。`rw-r--r--` 因此写成 `644`，在 JavaScript 中用 `0o644` 表示八进制数。 [GNU Coreutils 文件权限手册](https://www.gnu.org/s/coreutils/manual/coreutils.pdf#page=259)

`chmod()` 等 API 接收数值形式的权限位，因此 `chmod(file, 420)` 和 `chmod(file, 0o644)` 等价，`493` 也等价于 `0o755`。直接写 `644` 时，JavaScript 会把它当成十进制，其八进制表示是 `0o1204`。写权限时用 `0o` 前缀，可以直接按三组权限读出每一位。

| 权限 | 对普通文件 | 对目录 |
| --- | --- | --- |
| `r`（4） | 读取内容 | 列出目录项的名字 |
| `w`（2） | 修改内容 | 添加、删除或重命名目录项，这些操作通常还需要 `x` |
| `x`（1） | 执行文件 | 穿过目录，并按已知名称查找其中的目录项 |

`0o600`（`rw-------`）允许所有者读写文件。`0o755`（`rwxr-xr-x`）用于目录时，允许所有者管理目录项，也允许其他用户列出和穿过目录。读取目录里的文件还要满足文件本身的读权限。 [OpenBSD `chmod` 手册](https://man.openbsd.org/OpenBSD-7.5/chmod.1)

### 创建时的 `mode` 和 `umask`

`umask` 是进程的**文件创建权限掩码**。它让启动环境统一限制新建文件和目录的权限，比如让服务创建的日志文件默认只对所有者开放。Node.js 启动时继承父进程的 `umask`。从终端启动时，可以先运行 `umask` 查看当前 shell 的值。Node 程序也可以用 `process.umask(mask)` 修改自身的掩码，之后启动的子进程会继承新值。常见值是 `022`，例如 systemd 系统服务默认使用 `0022`。 [Node.js `process.umask(mask)` 文档](https://nodejs.org/api/process.html#processumaskmask) · [systemd `UMask=` 文档](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#UMask=)

`writeFile(path, data, { mode })` 为新文件请求的默认权限是 `0o666`，`mkdir(path, { mode })` 为新目录请求的默认权限是 `0o777`。在采用 POSIX 权限且无额外规则的情况下，实际权限按 `mode & ~umask` 计算。`umask` 中置为 `1` 的位表示要清除的权限，`~` 取反后留下可以保留的位。 [Node.js `writeFile()` 文档](https://nodejs.org/api/fs.html#fspromiseswritefilefile-data-options) · [Node.js `mkdir()` 文档](https://nodejs.org/api/fs.html#fspromisesmkdirpath-options) · [Linux `open(2)` 手册](https://www.kernel.org/pub/linux/docs/man-pages/book/man-pages-6.11.pdf#page=548)

| 请求的 `mode` | `umask` | 实际权限 |
| --- | --- | --- |
| `0o666`（新文件默认） | `0o022` | `0o644`，去掉所属组和其他用户的写权限 |
| `0o777`（新目录默认） | `0o022` | `0o755`，去掉所属组和其他用户的写权限 |
| `0o644`（`rw-r--r--`） | `0o077` | `0o600`（`rw-------`），只留下所有者原有的读写权限 |

以最后一行为例，`0o644 & 0o077` 得到 `0o044`，选出的是所属组和其他用户**要去掉**的读权限。`0o644 & ~0o077` 才是清除这些位后的结果 `0o600`。

### 查看、修改和检查权限

`stat()` 返回的 `mode` 包含文件类型和权限信息。用 `mode & 0o777` 提取九个基本权限位，用 `chmod(path, mode)` 修改已有文件的权限。下面的 `.mjs` 示例会创建一个新文件，并读回权限。Node.js 的 `chmod()` 在 Windows 上只支持修改写权限。 [Node.js `stats.mode` 文档](https://nodejs.org/api/fs.html#statsmode) · [Node.js `chmod()` 文档](https://nodejs.org/api/fs.html#fspromiseschmodpath-mode)

```js
import { chmod, stat, writeFile } from 'node:fs/promises'

const file = 'permissions-demo.txt'
await writeFile(file, '权限示例\n', { flag: 'wx', mode: 0o600 })
await chmod(file, 0o640)

const { mode } = await stat(file)
console.log((mode & 0o777).toString(8)) // macOS、Linux 上输出 640
```

`flag: 'wx'` 表示以写入方式打开并要求文件此前不存在。`access(path, mode)` 的 `mode` 用于指定要检查的权限，例如用 `constants.R_OK` 检查可读性。 [Node.js 文件打开标志](https://nodejs.org/api/fs.html#file-system-flags) · [Node.js `access()` 文档](https://nodejs.org/api/fs.html#fspromisesaccesspath-mode)

## 选择 API

| 形式 | 示例 | 适用场景 |
| --- | --- | --- |
| Promise | `await readFile(path, 'utf8')`，从 `node:fs/promises` 导入 | 用 `async` / `await` 组织文件操作 |
| 回调 | `readFile(path, 'utf8', (err, text) => { … })`，从 `node:fs` 导入 | 接入使用错误优先回调的代码 |
| 同步 | `readFileSync(path, 'utf8')`，从 `node:fs` 导入 | 一次性脚本、进程启动时读取小配置 |

Promise 和回调形式在文件 I/O 期间让事件循环继续处理其他任务。同步形式会阻塞当前线程，应避开服务端的请求处理路径。文件流的 `createReadStream()` 和 `createWriteStream()` 从 `node:fs` 导入。 [Node.js 文件系统 API](https://nodejs.org/api/fs.html#file-system)

## 路径相对于哪里

`readFile('config.json')` 从 `process.cwd()` 指向的工作目录找文件。ES 模块要读取和脚本放在一起的文件，可以把 `new URL('./config.json', import.meta.url)` 直接传给 `readFile()`。 [Node.js 文件路径文档](https://nodejs.org/api/fs.html#file-paths)

## 读写小文件

下面的示例用 ES 模块语法。把代码保存为 `.mjs` 文件，在空目录中用 `node` 运行，示例会在当前工作目录创建 `data` 目录。

```js
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'

await mkdir('data', { recursive: true })
await writeFile('data/notes.txt', '第一行\n', 'utf8')
await appendFile('data/notes.txt', '第二行\n', 'utf8')

const text = await readFile('data/notes.txt', 'utf8')
console.log(text)
```

- `readFile()` 把整个文件读入内存。指定 `'utf8'` 时返回字符串，省略编码时返回 `Buffer`，适合读取图片等二进制文件。 [Node.js `readFile()` 文档](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options)
- `writeFile()` 默认创建文件或覆盖现有内容。只允许创建新文件时，传入 `{ flag: 'wx' }`，同名文件已存在时会报 `EEXIST`。父目录需要先创建。 [Node.js `writeFile()` 文档](https://nodejs.org/api/fs.html#fspromiseswritefilefile-data-options) · [文件打开标志](https://nodejs.org/api/fs.html#file-system-flags)
- `appendFile()` 把内容追加到末尾，文件不存在时会创建。多次写同一个文件时，依次 `await` 每次写入。 [Node.js `appendFile()` 文档](https://nodejs.org/api/fs.html#fspromisesappendfilepath-data-options)

## 用 `open()` 打开文件

`node:fs/promises` 的 `open(path, flags, mode)` 打开文件并返回 `FileHandle`。需要在同一次打开期间做多次操作时，可以通过句柄调用 `read()`、`write()` 或 `stat()`。只需要按路径一次性读写整个文件时，可以直接用 `readFile()` 或 `writeFile()`。 [Node.js `open()` 文档](https://nodejs.org/api/fs.html#fspromisesopenpath-flags-mode) · [Node.js `FileHandle` 文档](https://nodejs.org/api/fs.html#class-filehandle)

### 常用打开标志 `flags`

| `flags` | 读取 | 写入 | 文件不存在时 | 文件已存在时 |
| --- | --- | --- | --- | --- |
| `'r'`（默认） | 可以 | — | 报 `ENOENT` | 保留内容 |
| `'r+'` | 可以 | 可以 | 报 `ENOENT` | 保留内容 |
| `'w'` | — | 可以 | 创建 | 打开时立即清空 |
| `'w+'` | 可以 | 可以 | 创建 | 打开时立即清空 |
| `'a'` | — | 追加 | 创建 | 保留内容 |
| `'a+'` | 可以 | 追加 | 创建 | 保留内容 |
| `'wx'` | — | 可以 | 创建 | 报 `EEXIST` |

`r+`、`w+` 和 `a+` 都允许读写。`w` 和 `w+` 在打开成功时就会清空已有文件，即使之后没有调用 `write()`。`mode` 只在创建文件时指定请求的权限，默认是 `0o666`，实际权限还受 `umask` 影响。 [Node.js 文件打开标志](https://nodejs.org/api/fs.html#file-system-flags)

下面对前面创建的 `data/notes.txt` 先查字节数，再读取内容。把 `close()` 放在 `finally` 中，两次操作中任何一次失败也会关闭句柄。

```js
import { open } from 'node:fs/promises'

const file = await open('data/notes.txt', 'r')
try {
  const { size } = await file.stat()
  console.log(size)
  console.log(await file.readFile('utf8'))
} finally {
  await file.close()
}
```

`node:fs` 还提供回调式 `open()` 和同步式 `openSync()`。它们给出数字文件描述符 `fd`，分别用 `close(fd, callback)` 和 `closeSync(fd)` 关闭。 [Node.js 回调式 `open()` 文档](https://nodejs.org/api/fs.html#fsopenpath-flags-mode-callback) · [Node.js `openSync()` 文档](https://nodejs.org/api/fs.html#fsopensyncpath-flags-mode)

### 省略 `position` 时从哪里写

用 `'r+'`、`'w'`、`'w+'` 或 `'wx'` 打开后，文件的当前位置从 `0` 开始。省略 `position` 或传 `null` 时，`write()` 从当前位置写入，再按实际写入的字节数推进位置。`'a'` 和 `'a+'` 省略位置时，每次都写到当时的文件末尾。 [Node.js `FileHandle.write()` 文档](https://nodejs.org/api/fs.html#filehandlewritestring-position-encoding) · [Node.js 文件打开标志](https://nodejs.org/api/fs.html#file-system-flags)

假设文件原本是 `ABCDE`，每行都重新从该内容开始，用同一个句柄依次写入 `X` 和 `Y`，中间没有其他读写。

| `flags` | 第一次写 `X` | 第二次写 `Y` | 结果 |
| --- | --- | --- | --- |
| `'r+'` | 从位置 `0` 覆盖 `A` | 从位置 `1` 覆盖 `B` | `XYCDE` |
| `'w'` / `'w+'` | 文件已清空，从位置 `0` 写 | 从位置 `1` 继续写 | `XY` |
| `'a'` / `'a+'` | 追加到位置 `5` | 追加到位置 `6` | `ABCDEXY` |

### 指定位置写入和越过文件末尾

`position` 是从文件开头算起、从 `0` 开始的**字节偏移量**。用 `'r+'` 打开 `ABCDE` 后执行 `await file.write('XY', 2)`，`X` 和 `Y` 会覆盖位置 `2` 和 `3` 上的 `C` 和 `D`，结果是 `ABXYE`。UTF-8 下常见汉字占 3 个字节，处理中文时也要按字节计算位置。 [Node.js `FileHandle.write()` 文档](https://nodejs.org/api/fs.html#filehandlewritestring-position-encoding)

如果写入位置超过当前文件长度，写入成功后文件会扩展，跳过的字节读出来是 `0x00`。原文件 `ABCDE` 有 5 个字节，占据位置 `0` 到 `4`，所以位置 `5` 紧接末尾，位置 `6` 会空出一个字节。每行都从原始内容独立开始。 [Linux `lseek(2)` 手册](https://man7.org/linux/man-pages/man2/lseek.2.html)

| 写入操作 | 写入后的内容 | 字节数 |
| --- | --- | --- |
| `await file.write('X', 5)` | `ABCDEX` | 6 |
| `await file.write('X', 6)` | `ABCDE\x00X` | 7 |
| `await file.write('X', 8)` | `ABCDE\x00\x00\x00X` | 9 |

### 读写交替时的当前位置

在同一个 `'r+'` 句柄上，省略 `position` 的 `read()` 和 `write()` 共用当前位置，并按实际读取或写入的字节数推进。显式传入一个从 `0` 开始的位置只影响当次操作。比如先顺序读 3 个字节，再指定位置 `0` 覆盖前 3 个字节，接下来的顺序读取仍从位置 `3` 开始。想再读一次文件开头，就给这次 `read()` 传 `position: 0`。 [Node.js `FileHandle.read()` 文档](https://nodejs.org/api/fs.html#filehandlereadbuffer-offset-length-position) · [Linux `pread(2)` / `pwrite(2)` 手册](https://man7.org/linux/man-pages/man2/pread.2.html)

下面假设 `demo.txt` 原本是 `ABCDEF`。

```js
import { open } from 'node:fs/promises'

const file = await open('demo.txt', 'r+')
try {
  const buffer = Buffer.alloc(3)

  await file.read(buffer)
  console.log(buffer.toString()) // ABC，当前位置推进到 3

  await file.write('XYZ', 0) // 文件变成 XYZDEF，当前位置仍是 3

  await file.read(buffer)
  console.log(buffer.toString()) // DEF，当前位置推进到 6

  await file.read(buffer, { position: 0 })
  console.log(buffer.toString()) // XYZ，当前位置仍是 6
} finally {
  await file.close()
}
```

如果把示例里的写入改成 `await file.write('XYZ')`，它会从位置 `3` 覆盖 `DEF`，得到 `ABCXYZ`，并把当前位置推进到 `6`。紧接着的顺序读取将到达文件末尾，返回 `bytesRead: 0`。 [Node.js `FileHandle.read()` 文档](https://nodejs.org/api/fs.html#filehandlereadbuffer-offset-length-position) · [Node.js `FileHandle.write()` 文档](https://nodejs.org/api/fs.html#filehandlewritestring-position-encoding)

### 追加模式能否指定写入位置

给 `'a'` 或 `'a+'` 打开的文件传入 `position` 时，结果取决于操作系统。假设原内容是 `ABCDE`，执行 `await file.write('XY', 0)`，在 macOS（Node.js v24 实测）会覆盖文件开头，得到 `XYCDE`。在 Linux 上，内核会忽略位置参数并追加，得到 `ABCDEXY`。需要跨平台覆盖已有文件的指定位置时，用 `'r+'` 打开并传入 `position`。 [Node.js 文件打开标志](https://nodejs.org/api/fs.html#file-system-flags) · [Linux `pwrite(2)` 手册](https://man7.org/linux/man-pages/man2/pread.2.html#BUGS)

## 列出目录和查询元数据

`readdir()` 默认返回目录项名称。加上 `{ withFileTypes: true }` 会返回 `Dirent` 对象，可以用 `isFile()`、`isDirectory()` 和 `isSymbolicLink()` 判断每一项的类型。 [Node.js `readdir()` 文档](https://nodejs.org/api/fs.html#fspromisesreaddirpath-options)

```js
import { readdir, stat } from 'node:fs/promises'

const entries = await readdir('data', { withFileTypes: true })
console.log(entries.filter(entry => entry.isFile()).map(entry => entry.name))

const info = await stat('data/notes.txt')
console.log(info.size, info.mtime) // 文件的字节数和最后修改时间
```

`stat()` 返回 `Stats` 对象。路径指向符号链接时，`stat()` 查询链接目标，`lstat()` 查询链接本身。 [Node.js `stat()` 文档](https://nodejs.org/api/fs.html#fspromisesstatpath-options) · [Node.js `lstat()` 文档](https://nodejs.org/api/fs.html#fspromiseslstatpath-options)

## 用 `access()` 检查存在性和权限

`access(path, mode)` 检查文件或目录是否存在，或当前进程是否具备指定的访问权限。省略 `mode` 时只检查存在性。Promise 成功时得到 `undefined`，检查失败时会拒绝并提供错误对象。 [Node.js `access()` 文档](https://nodejs.org/api/fs.html#fspromisesaccesspath-mode)

| `mode` | 检查内容 |
| --- | --- |
| `constants.F_OK`（默认） | 路径是否存在 |
| `constants.R_OK` | 是否可读 |
| `constants.W_OK` | 是否可写 |
| `constants.X_OK` | 是否具有执行权限（Windows 上等同于 `F_OK`） |

用按位或 `|` 组合权限。下面检查前面创建的文件是否同时可读、可写。 [Node.js 文件访问常量](https://nodejs.org/api/fs.html#file-access-constants)

```js
import { access, constants } from 'node:fs/promises'

try {
  await access('data/notes.txt', constants.R_OK | constants.W_OK)
  console.log('文件可读、可写')
} catch (error) {
  console.error('访问检查失败', error.code)
}
```

## 处理文件操作错误

需要打开、读取或写入文件时，直接执行操作并处理错误。即使 `access()` 检查成功，文件也可能在检查和读写之间被删除或改动。用 `error.code` 判断业务能够处理的情况，其余错误继续抛出。 [Node.js `access()` 文档](https://nodejs.org/api/fs.html#fspromisesaccesspath-mode)

```js
import { readFile } from 'node:fs/promises'

async function readOptionalText(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

console.log(await readOptionalText('data/optional.txt')) // 文件缺失时输出 null
```

| 错误码 | 常见原因 |
| --- | --- |
| `ENOENT` | 文件或路径中的某级目录不存在 |
| `EACCES` | 当前进程没有足够的访问权限 |
| `EEXIST` | 要创建的文件或目录已存在 |
| `ENOTDIR` | 路径中需要是目录的某一项实际是文件 |

更多错误码见 [Node.js 系统错误文档](https://nodejs.org/api/errors.html#common-system-errors)。

## 用流处理大文件

`createReadStream()` 按块读取，`createWriteStream()` 按块写入。用 `node:stream/promises` 的 `pipeline()` 串联读流、转换流和写流，处理背压，并通过 Promise 报告完成或失败。下面把前面创建的文件压缩成 gzip。 [Node.js `createReadStream()` 文档](https://nodejs.org/api/fs.html#fscreatereadstreampath-options) · [Node.js `pipeline()` 文档](https://nodejs.org/api/stream.html#streampipelinesource-transforms-destination-options)

```js
import { createReadStream, createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'

await pipeline(
  createReadStream('data/notes.txt'),
  createGzip(),
  createWriteStream('data/notes.txt.gz'),
)
```

如果只是复制文件，可以直接用 `node:fs/promises` 的 `copyFile()`。需要在读写之间做压缩等转换时，再使用 `pipeline()`。 [Node.js `copyFile()` 文档](https://nodejs.org/api/fs.html#fspromisescopyfilesrc-dest-mode)
