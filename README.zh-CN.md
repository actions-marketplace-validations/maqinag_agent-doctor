# agent-doctor

[![CI](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/maqinag/agent-doctor/actions/workflows/ci.yml)
![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-43853d)
![Zero Dependencies](https://img.shields.io/badge/dependencies-0-2ea043)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[English](README.md) · [贡献指南](CONTRIBUTING.md) · [更新日志](CHANGELOG.md)

**一行命令体检 MCP 配置、拦截硬编码密钥、同步多工具规则文件**，覆盖 Codex、Claude Code、Cursor、GitHub Copilot、Windsurf 与 Gemini CLI。基于 Node.js 20+ 本地运行，**零第三方依赖**，且不会启动任何 MCP 服务。

<p align="center">
  <img src="assets/demo.svg" alt="agent-doctor 终端运行效果" width="840">
</p>

## 快速开始

无需安装，立刻给你的本机全局 AI Agent 配置（`~/.codex`、`~/.claude`、`~/.cursor`、Windsurf、Copilot、Gemini）或当前仓库做一次只读体检：

```sh
# 1. 一键体检本机全局 MCP 与 Skill 配置（只读）
npx github:maqinag/agent-doctor check --global

# 2. 检查当前项目仓库
npx github:maqinag/agent-doctor check .
```

源码目录下可运行 `node bin/agent-doctor.mjs check .`。全局安装后可使用以下命令：

```sh
npm install -g github:maqinag/agent-doctor
agent-doctor check --global
agent-doctor check . --strict
agent-doctor check . --fix
agent-doctor sync . --targets claude,copilot --diff
```

`init` 创建 `.agent-doctor.json`，加 `--force` 可重置。`ignoreRules` 按规则编号过滤，`ignorePaths` 按相对路径过滤检查范围。`sync.from` 和 `sync.targets` 指定同步来源与目标，命令行的 `--from` 和 `--targets` 优先。

**默认的 full 模式会覆盖目标文件的全部内容。** 默认读取 `AGENTS.md`，添加托管注释后写入 `CLAUDE.md`、`.cursorrules`、`.github/copilot-instructions.md`、`GEMINI.md` 和 `.windsurfrules`。`--dry-run` 仅列出受影响的文件，`--diff` 只读预览删除行（`-`）与新增行（`+`）。配合 `--check` 使用时，存在差异会返回退出码 1。检测到疑似凭据时会隐藏对应文件的差异。检测可能漏报，请避免将预览输出到公开日志。

两种同步模式都会保留目标文件已有的 UTF-8 BOM。源文件为空或只有空白字符时，仍可使用 `--diff`、`--dry-run` 或 `--check` 预览，即使指定 `--force` 也无法写入。源文件包含 NUL 或 Unicode 替换字符（U+FFFD）时，同步和预览都会停止，请先检查文件编码。

项目命令 `check`、`list` 和 `sync` 均可通过 `--config path` 指定相对于工作区的 JSON 配置文件。例如，使用 `agent-doctor list . --config team.json` 查看文件清单，使用 `agent-doctor sync . --config team.json --plan` 预览同步计划。

在 CI 中运行 `agent-doctor sync . --check --format json`，标准输出只包含一个 JSON 对象。`from` 是来源路径，`drift` 和 `protectedFiles` 分别列出写入前有差异和受保护的目标。`status` 为 `in-sync`（已一致）、`drift`（待更新）或 `updated`（已写入）。实际写入时返回备份编号 `backup`。加上 `--diff` 可在 `diffs` 中按文件路径读取经过脱敏处理的预览。`--check` 发现差异时返回 1，运行异常时返回 2 并将错误写入标准错误流。**单独指定 JSON 格式仍会执行同步。**

运行 `agent-doctor sync . --plan` 可逐个查看所有选定目标的状态：`create`（新建）、`update`（更新）、`unchanged`（不变）或 `protected`（受保护）。它不会输出文件正文；即使指定 `--force`，也不会写文件或创建备份。如需查看内容改动，请改用 `--diff`，两者不能同时使用。

加上 `--format json` 后，原报告增加 `plan: { mode, sourceState, targets }`。每个目标包含 `target`（代理名称）、仓库相对路径 `file`、`status`；受保护目标还有 `reason`：`unmanaged`（未托管）、`other-source`（由其他来源托管）或 `shared-section`（目标已有公共区）。`sourceState` 为 `blank` 时，正式同步会拒绝写入。需要在 CI 中因差异报错时，配合 `--check` 使用。JS API 对应 `syncInstructions(dir, { plan: true })`。

### 公共规则分区与多层级检查

```sh
agent-doctor sync . --targets claude --mode section --diff
agent-doctor sync . --targets claude --mode section
agent-doctor check . --nested
agent-doctor list . --nested
```

可在 `.agent-doctor.json` 中设置 `"sync": { "mode": "section", "targets": ["claude"] }`，命令行参数优先。首次同步会在手写内容后追加公共区。以后只更新独占一行的 `<!-- agent-doctor:shared:start -->` 与 `<!-- agent-doctor:shared:end -->` 之间的内容。自定义来源会附带来源注释，请保留。与源文件一致的旧版整文件副本可直接转换，已编辑的副本需先人工核对。标记残缺、重复或位于 Markdown 代码块中会中止整批操作。切换来源需要 `--force`。AD005 只比较公共区，自动修复仅更新来源匹配的已有分区。预览、备份和回滚继续可用。

项目检查加 `--nested`（API 使用 `nested: true`）可发现子目录的 `AGENTS.md`。扫描遵循 `ignorePaths`，跳过符号链接、嵌套 Git 仓库、版本管理元数据、node_modules、.venv 和 __pycache__。子目录规则各自检查凭据和空内容，不要求与根规则一致，也不自动成为同步目标。全局 Codex 配置未声明 MCP 时不再报 AD001，语法错误和无效 MCP 定义仍会报错。

### 备份和回滚

整文件同步前会检查所有目标。缺失的文件可以创建，托管来源一致的文件可以更新。已有文件缺少托管头、内容为空或来源不同时，整批同步会停止。先查看差异，确认可以覆盖后再单独执行带 `--force` 的命令。

```sh
agent-doctor sync . --targets claude --diff
agent-doctor sync . --targets claude --force
agent-doctor backup list .
agent-doctor rollback . --latest
```

每次有变更时，同步会先把原始字节和原先缺失的文件清单保存到用户目录下的 `~/.agent-doctor/backups/<工作区路径哈希>/`。备份未加密，需自行保管和清理。预览、只读检查和无变更同步不创建备份。写入中途失败会自动回滚。如果回滚未完成，请保留备份并检查报错中列出的文件。

`--latest` 恢复当前工作区最近一批可用备份（active 或 pending），并移除该批次新建的文件。检测到后续编辑会停止整批恢复。再次执行可继续回退更早的批次。`check --fix` 的 AD005 指令修复也使用此机制，Skill 和忽略文件修复不在同步备份范围内。请避免并发写入。

## 全局配置检查

运行 `agent-doctor list --global` 查看文件清单，运行 `agent-doctor check --global` 检查当前用户的主目录。两条命令都可加 `--home ./sample-home` 指定其他目录。

全局模式检查 `.codex/config.toml`、`.cursor/mcp.json`、`.codeium/windsurf/mcp_config.json`、`.copilot/mcp-config.json`、`.gemini/antigravity/mcp_config.json` 以及 `.agents`、`.claude`、`.codex`、`.cursor`、`.gemini`、`.copilot` 下的 `skills/*/SKILL.md`。仅当顶层含有 `mcpServers` 或 `servers` 时，才纳入 `.claude/settings.json`、`.claude.json` 和 `.gemini/settings.json`。项目模式下同样支持上述 Windsurf、Copilot MCP 配置、条件性 `.claude/settings.json` / `.gemini/settings.json` 以及 `.cursor`、`.gemini`、`.github` 下的技能目录。

全局模式只运行 AD001 至 AD004 和 AD006，跳过 AD005、AD007、AD008、AD009。全局检查只读，与 `--fix` 同用时返回 2。JavaScript 可调用 `checkGlobal({ homeDir })` 或 `checkWorkspace('.', { global: true, homeDir })`。

## 检查规则

| 编号 | 级别 | 内容 |
| --- | --- | --- |
| AD001 | 错误 | MCP 的 JSON、TOML 语法及服务配置，每个服务须提供非空的 `command`、`url`、`serverUrl`（Windsurf / Antigravity）或 `httpUrl`（Gemini CLI） |
| AD002 | 警告 | 磁盘或 PATH 中找不到命令 |
| AD003 | 警告 | URL、参数、请求头或环境变量配置中引用但在系统环境和 `.env` 中均未定义的变量（含 Codex `bearer_token_env_var`、`env_http_headers`、`env_vars`） |
| AD004 | 错误 | 检测 OpenAI、Anthropic、GitHub（`ghp_`、`gho_`、`ghu_`、`ghs_`、`ghr_`、`github_pat_`）、GitLab PAT、npm、Hugging Face、Google、Slack、AWS 和 Bearer 凭据及 PEM 私钥头，输出脱敏 |
| AD005 | 警告 | 多份指令内容不一致或存在空文件 |
| AD006 | 错误或警告 | 技能元数据缺失、名称格式或目录名不匹配 |
| AD007 | 警告 | 本地敏感文件未被 `.gitignore` 覆盖 |
| AD008 | 警告 | 项目 MCP 的 `command`、`args`、`cwd` 或 `env` 值使用了特定用户的主目录绝对路径 |
| AD009 | 警告 | 上下级 AGENTS.md 指令可能冲突，仅在 `check --nested` 时启用 |

设置 `enabled = false` 或 `disabled: true` 的 MCP 服务跳过 AD002 和 AD003，仍检查 AD001、AD004 和项目级 AD008。

运行 `agent-doctor check . --nested`，每条指令会与最近一层提到同一操作的上级规则比较。例如，根目录 `AGENTS.md` 写了“未经用户确认不得推送代码”，而 `app/AGENTS.md` 写了“完成开发后自动推送代码”，报告会标明两个文件及行号。请人工判断是否允许该目录例外。`--fix` 不会处理 AD009。使用 `--strict` 可让警告返回退出码 1，或将 `AD009` 加入 `ignoreRules` 忽略此规则。

AD009 识别 Git 推送、Git 提交和运行测试的常见中英文单行指令，检查“禁止”与“允许、必须、自动执行”以及“需要确认”与“自动执行”的冲突。跳过兄弟目录之间的比较、围栏代码块、引用和 HTML 注释。复杂条件、自由改写及同一文件内部的冲突不在本次检测范围内。JSON 的 `related` 和 SARIF 的 `relatedLocations` 提供上级规则位置。

遇到 AD008 时，可将 `C:\Users\name`、`/Users/name` 或 `/home/name` 下的路径改为工作区相对路径、PATH 中的命令或工具支持的环境变量（如 `${HOME}`）。如需忽略，在 `.agent-doctor.json` 中设置 `"ignoreRules": ["AD008"]`。

检查支持 `text`、`json`、`sarif`。成功返回 0，发现错误或 `sync --check` 发现差异返回 1，参数或运行异常返回 2。`--strict` 会将警告也计入失败。可在 CI 中运行 `npm test` 和 `npm run self-check`。

内置解析器覆盖常用 TOML、YAML 文件头和 Git 忽略模式。复杂语法与密钥检测可能出现误报或漏报。详见[英文说明及 GitHub Actions 示例](README.md)。

## 安全修复

运行 `agent-doctor check . --fix`，或调用 `checkWorkspace('.', { fix: true })`。修复后会重新检查，退出码取决于剩余问题。JSON 的 `fixed` 数组列出已修改的规则编号和文件路径。建议检查 Git 差异。

- **AD007** 将已发现但未忽略的本地敏感文件追加到根目录的 `.gitignore`，文件不存在时自动创建。
- **AD005** 仅重新同步已配置且托管头来源匹配的现有目标文件。手写文件保持原样，缺失的目标不会自动创建。
- **AD006** 根据合法的短横线分隔小写目录名，修改或补充 YAML 文件头中的简单 `name` 字段。缺失的描述、损坏或含义不明确的文件头需手动处理。

AD001 至 AD004、AD008 和 AD009 均需手动处理。修复时会跳过检测到密钥的文件，也不会从指令源复制检测到的密钥。

## GitHub Actions

运行 `agent-doctor init-ci [dir] [--force] [--sarif] [--strict] [--sync-check] [--nested]` 生成 `.github/workflows/agent-doctor.yml`，在推送和拉取请求时检查。使用 `--strict` 将警告计入失败，`--sync-check` 检查指令差异，`--sarif` 上传扫描结果。运行 `agent-doctor init-ci --nested` 可启用子目录 `AGENTS.md` 冲突检查（AD009）。覆盖已有文件需要 `--force`。也可调用 `initCiWorkflow('.', { sarif: true, strict: true, syncCheck: true, nested: true })`。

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
      - uses: maqinag/agent-doctor@v0.6.0
        id: doctor
        with:
          path: '.'
          strict: 'true'
          format: text
          sarif-file: agent-doctor.sarif
          sync-check: 'false'
          nested: 'true'
          node-version: '22'
      - uses: github/codeql-action/upload-sarif@v3
        if: ${{ !cancelled() && steps.doctor.outputs.sarif-file != '' }}
        with:
          sarif_file: ${{ steps.doctor.outputs.sarif-file }}
```

默认检查当前目录，使用 Node.js 22 和 `text` 格式，也支持 `json` 和 `sarif`。三个开关默认关闭。设置 `nested: 'true'` 可检查子目录的指令冲突，SARIF 中冲突双方的路径均相对于仓库根目录。启用 `strict` 后警告也会导致失败，启用 `sync-check` 后会额外执行 `sync --check`。输出 `errors` 和 `warnings` 分别为检查发现的错误数和警告数。指定 `sarif-file` 后会以仓库根目录为基准写入 SARIF 2.1.0 文件，并输出同名路径。只需控制台结果时可省略该参数和上传步骤。
