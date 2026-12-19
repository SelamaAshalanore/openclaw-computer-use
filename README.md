# OpenClaw + Computer Use

在一个 Linux 容器里运行 OpenClaw Gateway 和独立的 XFCE 桌面。使用官方 OpenClaw `2026.12.15` 镜像和内置 `cua-computer` 插件，提供有界面的 Chromium、Mousepad 和中文字体。GitHub Actions 为 Linux amd64 构建镜像，适用于 x86-64 主机上的 Portainer Docker Standalone。

## 是否适合用 cua-computer

适合需要看屏幕、操作桌面应用、跨窗口输入，或希望在浏览器里接管同一张桌面的场景。OpenClaw 的 `computer` 工具和 Control UI 的 **Desktop** 面板共用一个按需启动的 TigerVNC/XFCE 会话。无需额外的 MCP 服务或节点配对，也不用发布 5900、6080。容器不连接宿主机桌面或现有浏览器。

- Linux 支持仍处于实验阶段。智能体需要支持图片输入和工具调用的模型。更换窗口、分辨率或页面后要重新截图。建议先在无敏感数据的页面测试。
- 网页优先使用 `browser` 工具的 `openclaw` 配置。用 `text` 提取局部正文，用精简 `snapshot` 找到元素并执行 `act`。遇到画布、系统弹窗或需要确认视觉布局时，用 `focus` 激活目标标签页，再由 `computer` 核对标题并接管。切回时复用原 `targetId`，刷新元素引用。详见[操作规则](browser-policy.md)。
- 先用 `openclaw browser start` 或 Browser 工具启动浏览器。启动器按需拉起托管桌面并读取当前 X11 会话。Desktop 面板能看到同一窗口。直接运行系统的 `/usr/bin/chromium` 可能打开其他配置目录。无需使用 CUA 的 `browser_prepare`，也无需映射 CDP 端口。
- 网关、应用和驱动共用容器账号。桌面程序可能接触网关凭据、模型密钥和工作区，屏幕内容可能发送给模型。只给受信任的操作者访问权限，避免在桌面登录高权限账号。需要停用控制时禁用 `cua-computer` 并收回 `computer` 工具授权，关闭查看面板不会终止正在执行的操作。

参考 [Computer Use](https://docs.openclaw.ai/nodes/computer-use)、[托管桌面](https://docs.openclaw.ai/gateway/config-browser-ui-desktop#desktop) 和 [官方 Docker 部署](https://docs.openclaw.ai/install/docker)。

## GitHub 自动构建

将提交推送到 `main` 或 `master` 后，[工作流](.github/workflows/image.yml) 构建镜像并在断网的临时容器中检查网关、配置、驱动、桌面截图、Mousepad 点击输入及读回，另用本地表单验证 Browser 输入、CUA 读取窗口标题及追加输入、Browser 从同一标签读回，最后申请交互式桌面连接。只有测试通过后才向 GHCR 发布同一份镜像。Pull Request 只做验证。在 Actions 页面也能手动运行。仅本地 `git commit` 不会触发 GitHub。

- 只有默认分支会更新滚动标签 `ghcr.io/selamaashalanore/openclaw-computer-use:latest`。
- 提交标签为 `ghcr.io/selamaashalanore/openclaw-computer-use:sha-<完整提交 SHA>`。重跑同一提交时 Debian 软件包可能更新。若要精确锁定镜像，建议从成功运行的 Summary 复制带 `@sha256:` 的地址作为 `OPENCLAW_IMAGE`。
- 使用仓库自带的 `GITHUB_TOKEN` 写入 Packages。工作流无需配置个人令牌、网关令牌或模型密钥。若发布报权限错误，检查仓库的 Actions 策略和同名包的 Actions 访问权限。
- [GHCR 包](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry) 的可见性独立于源码仓库。私有包请先在 Portainer 的 **Registries** 添加 `ghcr.io`，用有权读取该包的 GitHub 用户名及带 `read:packages` 的 PAT (classic) 登录。公开包可以匿名拉取。

## 单个 Stack 运行 OpenClaw 和 SearXNG

[compose.yaml](compose.yaml) 在项目默认网络上运行两个服务。OpenClaw 等待 SearXNG 健康检查通过，使用 `http://searxng:8080`。无需创建外部网络或发布搜索端口。健康检查只验证本地服务可用，上游引擎仍可能限流。

### 从现有两个 Stack 迁移

1. 备份 OpenClaw 状态卷和凭据卷，以及 `searxng_searxng_config`。本配置默认引用该外部卷，保留原有 settings.yml、搜索引擎配置及密钥。新模板仅在没有 settings.yml 时生效。
2. 停止旧的独立 SearXNG Stack，避免两个实例同时使用同一个配置卷。保留旧 Stack 和卷，便于回退。
3. 使用下面的部署说明更新原 OpenClaw Stack，保留原项目名、环境变量和卷。已有 SearXNG 插件和搜索配置继续生效。原 Firefox 用户还需要执行下方的 Chromium 迁移。
4. 确认两个服务均健康，要求 OpenClaw 用 `web_search` 搜索新的关键词，确认返回的提供商是 `searxng`。确认正常后可移除旧 Stack，保留配置卷。回退时先停止合并版，再恢复原 OpenClaw Stack 并启动旧搜索 Stack。

### 全新部署

没有旧卷时，设置 `SEARXNG_CONFIG_EXTERNAL=false` 和独立的 `SEARXNG_CONFIG_VOLUME`（例如 `myopenclaw_search_config`）。新卷自动启用 JSON 搜索。使用 OpenClaw 2026.12.15 的新状态卷时，在 OpenClaw 容器 Console 中安装一次配套插件并指定提供商：

```bash
openclaw plugins install npm:@openclaw/searxng-plugin@2026.12.15 --pin
openclaw config set tools.web.search.provider searxng
```

## 用 Portainer 部署

1. 按下方说明选择迁移旧卷或全新部署。在 Portainer 的 **Stacks → Add stack → Repository** 选择包含本次修改的仓库版本和 [compose.yaml](compose.yaml)。Compose 需要能读取同目录的 [chromium-seccomp.json](chromium-seccomp.json)，仅向 Web editor 粘贴 YAML 会缺少此文件。本地构建可在本目录用 Docker Compose 部署。升级已有实例时沿用原项目名和卷。
2. 在 **Environment variables** 中填写下表。用 `openssl rand -hex 32` 单独生成网关令牌，妥善保管。实际密钥不要写进仓库或镜像。若同一 Docker 主机已构建本地镜像，请填写 `OPENCLAW_IMAGE=openclaw-computer-use:chromium` 并关闭强制拉取，此时无需等待 GHCR 发布。
3. 点击 **Deploy the stack**，等待容器健康检查通过。若连接远程服务器，在自己电脑上建立 SSH 隧道，打开 [控制台](http://127.0.0.1:18789/)。在 Docker 主机本地可直接访问。

```bash
ssh -N -L 18789:127.0.0.1:18789 user@docker-host
```

| 变量 | 用途 |
| --- | --- |
| `OPENCLAW_GATEWAY_TOKEN` | 必填。用于 Gateway secret，留空会阻止 Stack 启动 |
| `OPENCLAW_IMAGE` | 可选。默认 GHCR 的 `latest`，可替换为固定标签或本地镜像 |
| `OPENCLAW_HOST_PORT` | 默认 `18789`，只监听宿主机回环地址。修改后将 SSH 命令中的两个端口和浏览器地址一起改成新值 |
| `SEARXNG_IMAGE` | 默认为 `searxng/searxng:latest`，可指定固定镜像版本 |
| `SEARXNG_CONFIG_EXTERNAL` | 默认 `true`，沿用现有卷。全新部署设为 `false` |
| `SEARXNG_CONFIG_VOLUME` | 默认 `searxng_searxng_config`。多个项目请指定不同卷名 |
| `TZ` | 默认 `Asia/Shanghai` |
| `OPENAI_API_KEY`、`ANTHROPIC_API_KEY` | 可选，按所选服务商填写，也可部署后在 OpenClaw 中配置模型 |

首次登录时输入网关令牌。若提示 `pairing required`，进入 **Containers → openclaw 对应容器 → Console**，以 `node` 用户运行下面的命令。核实浏览器请求后只批准对应的 ID。

```bash
openclaw devices list
openclaw devices approve <requestId>
```

在控制台选择已配置凭据的视觉模型，或在容器 Console 里执行 `openclaw configure` 配置。进入 **Desktop** 面板选择 Gateway 主机，等待桌面启动。新开对话测试“用 computer 工具打开 Mousepad，输入 Hello，然后读回你看到的文字”。需要人工操作时先停止智能体任务，再接管桌面。

## Chromium 沙箱和旧卷迁移

在 Linux amd64 上保留非 root 用户、`cap_drop: ALL` 和 `no-new-privileges`。容器使用基于 [Moby 默认策略](https://github.com/moby/profiles/blob/8c7b0d245fcc96dcb12ded02e1c2a976933cda90/seccomp/default.json) 的 [seccomp 文件](chromium-seccomp.json)（[Apache 2.0](LICENSE.moby-profiles)）。末尾增加 Chromium 沙箱初始化所需的三种 clone 命名空间组合、unshare(NEWUSER) 和 chroot 系统调用。规则适用于整个容器，未授予容器 SYS_ADMIN 或 SYS_CHROOT 能力。宿主机还须支持非特权用户命名空间。若浏览器启动失败，先核对 seccomp 文件和主机策略。

空状态卷使用镜像内的配置及工作区模板。原 Firefox 镜像的默认 JSON 配置和工作区可以在备份后用新版容器 Console 执行一次迁移：

```bash
configure-chromium
openclaw config validate
openclaw browser start --timeout 65000
```

脚本通过 OpenClaw CLI 合并 Browser 设置和工具列表，向已有的默认工作区 AGENTS.md 追加规则并备份原文件。已有自定义 Browser 配置、JSON5 或非默认工作区时，请对照 [openclaw.json](openclaw.json) 和 [browser-policy.md](browser-policy.md) 手动合并。CLI 如提示重启网关，先重启再测试。新对话中可请求“用 Browser 读取网页正文，只在必要时使用 Computer Use”。

## 验证和更新

在容器 Console 中可独立验证驱动和桌面，无需模型密钥。健康检查只反映网关状态。

```bash
openclaw doctor --lint --only cua-computer/driver-artifacts
openclaw gateway call computer.status --params '{"probe":true}' --timeout 65000
```

预期 `configured` 和 `available` 均为 `true`，且 `computerUse.provider.id` 为 `cua-computer`。如果未启用，检查实际配置中的 `desktop.host.enabled`、`desktop.host.managed`、插件和工具策略。不要设置 `desktop.host.port`，它会让 OpenClaw 改为连接外部 VNC。

- Stack 的 `state` 卷保存 OpenClaw 配置、工作区和会话，`credentials` 卷保存认证相关文件。重要文件请保存到 `/home/node/.openclaw/workspace`。托管 Chromium 的用户数据在 `~/.openclaw/browser/openclaw/user-data` 中，随状态卷保留。Firefox 登录态不会自动迁移。桌面和默认下载目录不随容器重建保留。
- 新的空命名卷会从镜像复制 [初始配置](openclaw.json)，重建时保留原配置。请勿把空宿主机目录直接覆盖到该位置。已有状态卷需要手动合并配置，切勿让多个网关同时写入同一份状态。
- Actions 发布后，现有 Stack 仍运行原来的镜像。升级前备份三个配置和数据卷，更新 `OPENCLAW_IMAGE` 并重新部署。如果使用 `latest`，重新部署时开启重新拉取。跨版本回退时使用原镜像和升级前的匹配备份。

## 本地构建

```bash
docker build -t openclaw-computer-use:chromium .
bash tests/smoke.sh openclaw-computer-use:chromium
```

如果 Debian 软件源下载缓慢，可在构建时加上 `--build-arg DEBIAN_MIRROR=mirrors.ustc.edu.cn`。本机 Portainer 可直接设置 `OPENCLAW_IMAGE=openclaw-computer-use:chromium`，关闭强制拉取。使用命令行时将 [.env.example](.env.example) 复制为 `.env`，填入令牌和本地镜像名，然后运行 `docker compose up -d --pull never`。
