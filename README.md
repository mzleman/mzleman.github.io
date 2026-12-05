# Astro Starter Kit: Minimal

```sh
pnpm create astro@latest -- --template minimal
```

> 🧑‍🚀 **Seasoned astronaut?** Delete this file. Have fun!

## 🚀 Project Structure

Inside of your Astro project, you'll see the following folders and files:

```text
/
├── public/
├── src/
│   └── pages/
│       └── index.astro
└── package.json
```

Astro looks for `.astro` or `.md` files in the `src/pages/` directory. Each page is exposed as a route based on its file name.

There's nothing special about `src/components/`, but that's where we like to put any Astro/React/Vue/Svelte/Preact components.

Any static assets, like images, can be placed in the `public/` directory.

## 带模块导航的博客文章

文章入口仍然是 `src/content/blog/<文章 slug>/index.md`。给入口加上 `layout: module-index`，首页的文章列表就会链接到模块导航页。模块的 Markdown 放在同级 `modules/` 目录。

```text
src/content/blog/nodejs-apis/
  index.md             # /blog/nodejs-apis
  modules/
    events.md          # /blog/nodejs-apis/modules/events
    path.md            # /blog/nodejs-apis/modules/path
```

每个模块填写 `title`（正文标题）、`label`（物体上的文字）、`description` 和 `order`（导航顺序）。可以用 `draft: true` 隐藏未发布的条目。正文从二级标题写起，二级和三级标题会进入大纲。模块页自动链接回所属的导航页。

模块图片可以放在 `modules/assets/<模块名>/`。例如，在 `events.md` 中用 `![事件触发流程](./assets/events/flow.png)` 引用 `modules/assets/events/flow.png`。图片路径相对于 Markdown 文件，Astro 会在构建时处理本地图片，阅读页支持点击放大。

## Topic 总页

在博客文章的 `index.md` 中使用 `layout: topic-page`，按页面顺序填写 `topics`。

```yaml
layout: topic-page
topics:
  - id: intro
    title: 简介
  - id: event-loop
    title: Event Loop
  - id: apis
    title: Node.js APIs
    post: nodejs-apis
```

总页只列出标题、摘要和链接。填写 `post` 时，链接指向对应的博客文章。省略 `post` 时，正文写在同级 `topics/<id>.md`，文件头填写 `description`，点击后会进入独立阅读页。`id` 也是总页的锚点，例如 `#event-loop`。

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                   | Action                                           |
| :------------------------ | :----------------------------------------------- |
| `pnpm install`             | Installs dependencies                            |
| `pnpm dev`             | Starts local dev server at `localhost:4321`      |
| `pnpm build`           | Build your production site to `./dist/`          |
| `pnpm preview`         | Preview your build locally, before deploying     |
| `pnpm astro ...`       | Run CLI commands like `astro add`, `astro check` |
| `pnpm astro -- --help` | Get help using the Astro CLI                     |

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).
