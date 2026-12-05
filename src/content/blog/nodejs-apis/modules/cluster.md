---
title: "多进程服务模块 node:cluster"
label: "node:cluster"
description: "多进程服务"
order: 17
---

## 学习要点

用 `isPrimary` 和 `fork()` 启动多个服务进程，观察它们如何共享监听端口以及各自如何退出。
