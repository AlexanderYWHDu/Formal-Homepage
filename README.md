# 正式主页

Alexander Du 的正式主页，用于学术和求职。一页纸的 CV，加上页边的批注。网址是 <https://alexanderywhdu.github.io/Formal-Homepage/>。纯静态网页，没有构建步骤：双击 `site/index.html` 就能看。

只有 `site/` 会发布。`mockups/` 是选方案时的样稿，`docs/design.md` 记着为什么做成这样。

## 改内容

文字全在 `site/index.html`。

- **黑字**是 CV，会打印出来。**`<aside>`** 是蓝色批注，不打印；不想写就整个删掉。**`<mark>`** 是批注说的那几个字。
- **`class="personal"`** 的整段是蓝色的，也不打印：属于个人兴趣，不算 CV，现在是 Writings in Philosophy。
- **邮箱**：在 `mailto:` 那一行，网址和显示的字两处都要改。
- **GPA**：在 Education 那一条里，不想公开就删掉那一句。

加一条经历，复制一整块 `<div class="row">`。想让它出现在时间线上，就在 `entry` 那一层写上：

| 属性 | 写什么 |
| --- | --- |
| `id` | 英文短名，不能重复，时间线点了会跳到这里 |
| `data-row` | 放在哪一行：`Robotics`、`Machine learning`、`Research`、`Philosophy` |
| `data-label` | 图上显示的名字，越短越好 |
| `data-start` | 开始时间，`2026-09` 或 `2026-09-27` |
| `data-end` | 结束时间，写法一样；还在做就写 `now`；当天就结束的不用写 |

一件事做完以后，把 `now` 改成结束的月份，线就会慢慢平下来。要加一行或者换顺序，改 `id="chart"` 上的 `data-rows`。

改完按一下 Print the CV，看看是不是还在一页里。推送到 `main` 以后会自动发布。

## 文件

| 文件 | 内容 |
| --- | --- |
| `site/index.html` | 全部文字 |
| `site/style.css` | 样式，最后一段是打印 |
| `site/car.js` | 开头的小车：雷达、地图、Hybrid A* |
| `site/timeline.js` | 时间线，从网页里的 `data-` 属性读 |

字体是 STIX Two Text，许可见 `site/fonts/OFL.txt`。
