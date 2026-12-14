# agent-doctor

[English](README.md) · [贡献指南](CONTRIBUTING.md) · [MIT](LICENSE)

在本地检查 Codex、Claude Code、Cursor、GitHub Copilot、Windsurf 和 Gemini CLI 的项目配置，并同步指令文件。需要 Node.js 20 或更高版本，无需安装依赖。

## 快速开始

源码目录下直接运行 `node bin/agent-doctor.mjs check .`。npm 版本发布后可通过 `npx agent-doctor check .` 运行，或使用 `npm install -g agent-doctor` 全局安装。

```sh
agent-doctor list . --format json
agent-doctor check . --strict
agent-doctor check . --format sarif
agent-doctor init .
agent-doctor sync . --targets claude,copilot --dry-run
agent-doctor sync . --targets claude,copilot --check
```

`init` 创建 `.agent-doctor.json`，加 `--force` 可重置。`ignoreRules` 按规则编号过滤，`ignorePaths` 按相对路径过滤检查范围。`sync.from` 和 `sync.targets` 指定同步来源与目标，命令行的 `--from` 和 `--targets` 优先。

**同步会覆盖目标文件的全部内容。** 默认读取 `AGENTS.md`，添加托管注释后写入 `CLAUDE.md`、`.cursorrules`、`.github/copilot-instructions.md`、`GEMINI.md` 和 `.windsurfrules`。`--dry-run` 仅预览，`--check` 仅检查差异。

## 检查规则

| 编号 | 级别 | 内容 |
| --- | --- | --- |
| AD001 | 错误 | MCP 的 JSON、TOML 语法及服务配置 |
| AD002 | 警告 | 磁盘或 PATH 中找不到命令 |
| AD003 | 警告 | 系统环境和 `.env` 中均未定义的变量 |
| AD004 | 错误 | 指令、MCP 或技能文件中疑似硬编码的密钥，输出脱敏 |
| AD005 | 警告 | 多份指令内容不一致或存在空文件 |
| AD006 | 错误或警告 | 技能元数据缺失、名称格式或目录名不匹配 |
| AD007 | 警告 | 本地敏感文件未被 `.gitignore` 覆盖 |

检查支持 `text`、`json`、`sarif`。成功返回 0，发现错误或 `sync --check` 发现差异返回 1，参数或运行异常返回 2。`--strict` 会将警告也计入失败。可在 CI 中运行 `npm test` 和 `npm run self-check`。

内置解析器覆盖常用 TOML、YAML 文件头和 Git 忽略模式。复杂语法与密钥检测可能出现误报或漏报。详见[英文说明及 GitHub Actions 示例](README.md)。
