# agent-doctor

[English](README.md) · [贡献指南](CONTRIBUTING.md) · [MIT](LICENSE)

在本地检查 Codex、Claude Code、Cursor、GitHub Copilot、Windsurf 和 Gemini CLI 的项目配置，并同步指令文件。需要 Node.js 20 或更高版本，无需安装依赖。

## 快速开始

无需全局安装，直接从 GitHub 运行。

```sh
npx github:maqinag/agent-doctor check .
```

源码目录下可运行 `node bin/agent-doctor.mjs check .`。全局安装后可使用以下命令。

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

## 安全修复

运行 `agent-doctor check . --fix`，或调用 `checkWorkspace('.', { fix: true })`。修复后会重新检查，退出码取决于剩余问题。JSON 的 `fixed` 数组列出已修改的规则编号和文件路径。建议检查 Git 差异。

- **AD007** 将已发现但未忽略的本地敏感文件追加到根目录的 `.gitignore`，文件不存在时自动创建。
- **AD005** 仅重新同步已配置且带有 agent-doctor 托管头的现有目标文件。手写文件保持原样，缺失的目标不会自动创建。
- **AD006** 根据合法的短横线分隔小写目录名，修改或补充 YAML 文件头中的简单 `name` 字段。缺失的描述、损坏或含义不明确的文件头需手动处理。

AD001 至 AD004 均需手动处理。修复时会跳过检测到密钥的文件，也不会从指令源复制检测到的密钥。

## GitHub Actions

在 Ubuntu 或 Windows 上使用组合 Action，无需安装 npm 包。以下示例在检查失败时仍会上传 SARIF。上传步骤需要启用 GitHub Code Scanning，并允许工作流写入安全事件。

```yaml
name: Agent audit
on: [push, pull_request]
permissions:
  contents: read
  security-events: write
  actions: read
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: maqinag/agent-doctor@v0.2.0
        id: doctor
        with:
          path: '.'
          strict: 'true'
          format: text
          sarif-file: agent-doctor.sarif
          sync-check: 'false'
          node-version: '22'
      - uses: github/codeql-action/upload-sarif@v3
        if: ${{ !cancelled() && steps.doctor.outputs.sarif-file != '' }}
        with:
          sarif_file: ${{ steps.doctor.outputs.sarif-file }}
```

默认检查当前目录，使用 Node.js 22 和 `text` 格式，也支持 `json` 和 `sarif`。两个开关默认关闭。启用 `strict` 后警告也会导致失败，启用 `sync-check` 后会额外执行 `sync --check`。输出 `errors` 和 `warnings` 分别为检查发现的错误数和警告数。指定 `sarif-file` 后会以仓库根目录为基准写入 SARIF 2.1.0 文件，并输出同名路径。只需控制台结果时可省略该参数和上传步骤。
