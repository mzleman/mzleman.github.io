---
title: "全局对象 globalThis"
label: "globalThis"
description: "全局对象与内置成员"
order: 1
---

## 学习要点

`globalThis` 是 JavaScript 访问当前环境的全局对象的标准写法，CommonJS 和 ES Module 都可以直接使用。Node.js 以前用 `global` 来访问同一个对象，所以在 Node.js 中 `global === globalThis`。官方文档把 `global` 标记为旧版 API，新代码用 `globalThis`。

JavaScript 内置和 Node.js 提供的**全局类、构造函数、函数和对象**，都可以通过 `globalThis` 访问。这里的「全局」描述的是暴露方式，属性值可以是类（如 `Buffer`）、构造函数（如 `Array`）、普通函数（如 `setTimeout`），也可以是对象（如 `process` 和 `console`）。

- `Array` 是 JavaScript 标准提供的数组构造函数，例如 `Array.isArray([])` 可以判断一个值是不是数组。
- `Buffer` 是 Node.js 提供的二进制数据类，例如 `Buffer.from('hello', 'utf8')` 可以把字符串转换成字节。也可以从 `node:buffer` 显式导入。
- `setTimeout` 是运行环境提供的定时器函数。Node.js 和浏览器都提供这个函数。

```js
console.log(Array === globalThis.Array) // true
console.log(Buffer === globalThis.Buffer) // true
console.log(setTimeout === globalThis.setTimeout) // true
```

一个名字可以直接使用，也可能是因为它由模块作用域提供。比如 CommonJS 的 `require`、`module` 和 `__dirname` 来自模块包装函数的参数，在普通模块文件中都没有对应的 `globalThis` 属性。如果当前作用域声明了与全局属性同名的变量，直接写这个名字会优先找到局部绑定，仍可通过 `globalThis` 访问全局属性。

```js
{
  const Array = '局部变量'
  console.log(Array) // '局部变量'
  console.log(globalThis.Array.isArray([])) // true
}
```

模块顶层有自己的作用域。无论是 CommonJS 还是 ESM，顶层声明的 `var`、`let`、`const` 和 `function` 都留在当前模块内。显式给 `globalThis` 添加属性后，同一全局环境中的其他模块也能访问它。

```js
// 保存为 .cjs 或 .mjs 文件运行
const localName = 'module'
console.log(global === globalThis) // true
console.log(Object.hasOwn(globalThis, 'localName')) // false

globalThis.demoName = 'global'
console.log(global.demoName) // 'global'
delete globalThis.demoName
```

参考 [Node.js 全局对象文档](https://nodejs.org/api/globals.html#global)和 [ECMAScript 的 `globalThis` 定义](https://tc39.es/ecma262/multipage/global-object.html#sec-globalthis)。
