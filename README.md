![SHOW](./SHOW.png)

## 游戏规则
参见 [rule.md](./rule.md)

## 多人游戏
如果需要多人游戏请运行`pnpm run server`来简易后端服务器

## 美术资源来源（svg-pk）

本项目卡牌 SVG 资源来自子项目 `svg-pk`：

- 子项目地址：`https://github.com/AnNingUI/svg-pk`
- 本地路径：`./svg-pk`
- 生成目录：`./svg-pk/output`
- 游戏读取目录：`./src/assets`

## 拉取子项目

首次克隆本项目后，先初始化并拉取子项目：

```bash
git submodule update --init --recursive
```

如果只想更新 `svg-pk` 到远端最新：

```bash
git submodule update --remote svg-pk
```

## 生成卡牌 SVG

`svg-pk` 是 Rust 项目，进入子项目目录执行：

```bash
cd svg-pk
cargo run --release
```

执行后会在 `svg-pk/output` 下生成全部卡牌 SVG（如 `spade_ace.svg`、`joker_1.svg` 等）。

## 同步到游戏资源目录

在仓库根目录执行以下 PowerShell 命令，把 `svg-pk/output` 复制到 `src/assets`：

```powershell
Copy-Item -Path ".\svg-pk\output\*.svg" -Destination ".\src\assets\" -Force
```

如果需要先清理旧资源再全量覆盖：

```powershell
Remove-Item ".\src\assets\*.svg" -Force -ErrorAction SilentlyContinue
Copy-Item -Path ".\svg-pk\output\*.svg" -Destination ".\src\assets\" -Force
```

## 版本管理说明

`.gitignore` 已包含规则：

```gitignore
src/assets/*.svg
```

这意味着：

- `src/assets` 下复制进去的 SVG 默认不参与 Git 提交。
- 资源应通过 `svg-pk` 子项目生成并在本地同步，而不是直接提交到本仓库。
