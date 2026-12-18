---
title: Hello World：怎么写一篇笔记
description: 普通 Markdown 笔记、Topic 目录和 3D 模块导航的写法，以及图片目录和相对路径约定。
date: 2026-11-04
tags:
  - blog
  - markdown
draft: false
---

这是 [mzleman.github.io](https://mzleman.github.io/) 的写作说明。首页有最新笔记和可搜索归档，文章可以用普通 Markdown 阅读页、Topic 目录或 3D 模块导航。

## 普通 Markdown 笔记

每篇笔记在 `src/content/blog/` 下有一个文件夹，文件夹名会成为网址的一部分。

```text
src/content/blog/blog-hello-world/
  index.md
  assets/
    note-layout.svg
```

这篇笔记的地址是 `/blog/blog-hello-world`。普通笔记的正文直接写在 `index.md` 里，省略 `layout` 就会使用普通阅读模板。

## 开头的 YAML

`index.md` 顶部用 `---` 包住字段，注意列表项要缩进：

```yaml
---
title: Hello World：怎么写一篇笔记
description: 一句话摘要，会出现在首页列表里。
date: 2026-11-04
tags:
  - blog
  - markdown
draft: false
---
```

`draft: true` 的笔记不会出现在首页和归档里。

## 图片放在相对的 assets 目录

图片、示意图不要放到站点根目录，也不要用 `images`。放到**这篇笔记旁边的** `assets/`，用相对路径引用：

```md
![目录示意图](./assets/note-layout.svg)
```

Astro 和编辑器预览都能找到 `./assets/...`。下面这张就是按这个规则放进去的演示图，点击可以放大：

![一篇笔记的目录结构，以及 Markdown 如何相对引用 assets 里的图片](./assets/note-layout.svg)

## 链接

- 站外：`[GitHub](https://github.com/mzleman)`
- 站内笔记：`[这篇说明](/blog/blog-hello-world)`
- 本地资源：只写相对路径，例如 `./assets/note-layout.svg`

写普通笔记时，复制 `blog-hello-world` 的目录结构，修改文件夹名和 `index.md`，配图放在同级 `assets/`。

## Topic 目录

Topic 目录列出各主题的标题、摘要和链接。点击后进入对应阅读页。[Node.js One Page](/blog/nodejs)

在入口 `index.md` 的文件头保留 `title`、`description` 和 `date`，再加上这两项。

```yaml
layout: topic-page
topics:
  - id: event-loop
    title: Event Loop
  - id: apis
    title: Node.js APIs
    post: nodejs-apis
```

- 省略 `post` 时，正文写在 `topics/<id>.md`，子页的文件头填写 `description`。例如 `topics/event-loop.md` 对应 `/blog/nodejs/topics/event-loop`。
- 填写 `post` 时，链接直接跳到对应博客文章。`post: nodejs-apis` 指向 `/blog/nodejs-apis`。
- `topics` 里的顺序就是目录顺序。子页通过总页进入，博客归档收录总页。

## 3D 模块导航

模块导航用带标签的 3D 拼图作为入口，点击拼图进入单独的 Markdown 阅读页。[Node.js APIs](/blog/nodejs-apis)

在入口 `index.md` 的文件头加上 `layout: module-index`，每个模块的正文放在 `modules/` 下。例如 `modules/events.md` 对应 `/blog/nodejs-apis/modules/events`，文件头可以这样写。

```yaml
---
title: 事件模块 node:events
label: node:events
description: 注册、触发和等待事件。
order: 1
---
```

`title` 是阅读页标题，`label` 是拼图上的文字，`order` 决定导航顺序。模块可以用 `draft: true` 暂时隐藏。Topic 和模块正文都可以从 `##` 开始写，二级至四级标题会进入阅读页大纲。

## Topic 和模块的图片目录

两种子页都在 Markdown 所在的目录下建 `assets/`，再按子页文件名分组。图片路径以引用它的 Markdown 文件为起点。

| Markdown 文件 | 图片位置 | Markdown 写法 |
| --- | --- | --- |
| `topics/event-loop.md` | `topics/assets/event-loop/browser-event-loop.svg` | `![浏览器事件循环](./assets/event-loop/browser-event-loop.svg)` |
| `modules/events.md` | `modules/assets/events/flow.png` | `![事件触发流程](./assets/events/flow.png)` |

同一目录里的其他 Markdown 文件也可以通过相对路径引用这些图片。阅读页里直接插入的图片可以点击放大。
