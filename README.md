# MineAgent 26.2 一键部署器使用说明

这个程序会在当前文件夹里自动准备好 MineAgent 所需的基本运行环境：Minecraft 26.2、Fabric、Fabric API、MineAgent 模组、Baritone、standalone-mc-connect 源码，以及缺少的 Node.js、Java 和 Lua。

不需要单独安装 Node.js、Minecraft、Fabric、Java 或 Lua，也不需要执行 `npm install`。直接运行对应平台的部署脚本即可；如果系统里没有符合要求的 Node.js，脚本会自动下载 Node.js 24 到项目内，并让后续所有 JavaScript 程序都使用这个运行时。

部署时会跳过体积较大的 `.minecraft/assets` 游戏素材，以加快安装。程序会生成独立的 `update-assets` 脚本，用于补全声音、语言文件等素材，以后也可以单独用它更新素材。不运行这个脚本也能启动游戏，但只有英文且没有声音。

## 直接下载 Windows 运行包

[GitHub Releases](https://github.com/MineAgent/easy-deploy/releases) 中提供由 GitHub Actions 自动打包的 Windows x64 运行目录：

- 文件名：`MineAgent-26.2-Windows-x64.zip`
- 已包含下载并配置好的 Minecraft 26.2、Fabric、模组和启动脚本
- 已包含 Node.js 24、Java 25、Lua 运行时，解压后不需要重新运行部署脚本
- 不包含 `.minecraft/assets` 游戏素材；不补全也能启动，但只有英文且没有声音。需要声音和其他语言时，解压后运行 `update-assets.cmd`
- Release 说明和压缩包内的 `VERSIONS.md` 会列出各组件的版本，以及 standalone-mc-connect 的 Git 提交哈希
- 解压后直接双击 `start-minecraft.cmd`，进入世界后再双击 `start-mc-connect.cmd`

运行包不包含游戏存档和 Agent 设置/API Key。目前只提供 Windows x64 的运行包，其他系统请按下面的源码部署步骤操作。

## 快速开始

下面是从源码开始部署的方式；Windows 用户也可以直接使用上面的 Release 运行包。

1. 把 `deploy.js`、三个平台部署脚本和本说明放进同一个普通文件夹。
2. 运行当前平台的部署脚本：
   - Windows：`windows-deploy.cmd`
   - macOS：`macos-deploy.command`
   - Linux：`linux-deploy.sh`
3. 脚本会自动检测 Node.js；没有或低于 20 时会自动下载 Node.js 24 到 `runtime/node-24/`，然后开始部署。
4. （可选）需要声音和其他语言时，运行 `update-assets` 脚本；不运行也能启动，但只有英文且没有声音。
5. 部署完成后，先启动 Minecraft，进入一个世界，再启动 Agent。
6. 浏览器打开 `http://127.0.0.1:3423`。

---

## 1. 运行要求

| 项目 | 要求 |
|---|---|
| 操作系统 | Windows、macOS、Linux |
| Node.js | 无需手动安装；部署脚本会使用已有的 Node.js ≥ 20，没有或过低时自动下载 Node.js 24 |
| 磁盘空间 | 至少预留 2 GB，建议 3 GB |
| 网络 | 首次部署（包括需要时下载 Node.js）、补全游戏素材和更新时需要联网 |
| 游戏账号 | 不需要；Minecraft 以离线的固定身份启动 |
| 模型 API Key | 启动 Agent 不需要；使用对话功能前需要在 Agent 设置中填写 |

程序会自动处理 Node.js、Java 25 和 Lua。已经有可用版本（包括之前下载到 `runtime/` 的版本）时会直接使用，都没有时才会下载到当前文件夹内。

> 本程序只能下载和启动 Minecraft 客户端，不提供账号，也不能登录需要正版验证的服务器（online-mode）。Agent 使用离线身份 `MineAgent`。

---

## 2. Node.js 运行环境

### 2.1 自动检测与下载

三个平台部署脚本都会自动处理 Node.js，通常不需要手动安装：

1. 先检查项目内的 `runtime/node-24/`。如果这里的 Node.js 可用，直接使用。
2. 否则检查 PATH 中的系统 `node`。版本达到 20 就直接使用，不会下载。
3. 都没有可用版本时，从 `nodejs.org` 下载 Node.js **v24.24.0**，校验 SHA-256 后解压到 `runtime/node-24/`，并使用它执行部署。

下载和解压都在项目目录内完成，不需要管理员权限，也不会修改系统 PATH。Linux、macOS、Windows 都支持 x64 和 arm64。

一旦项目内安装了 Node.js 24，后续部署脚本、生成的 Minecraft/Agent 启动脚本和 assets 更新脚本都会继续使用这个运行时，Agent（`mc-connect`）也会使用同一个 Node.js。

自动下载需要访问 `nodejs.org`。如果网络不可用或下载失败，可以手动安装 Node.js 20 或更高版本；具体方法见下一节。

自动下载的 Node.js 固定为 v24.24.0，不会自动升级到更新的 24.x 版本。

### 2.2 手动安装 Node.js（可选）

直接运行部署脚本时不需要手动安装 Node.js。以下内容仅供需要自己管理 Node.js、或者自动下载失败时参考。

如果电脑上已经有 Node.js 20 或更高版本，可以跳过这一步。

打开终端，输入：

```bash
node -v
```

- 显示 `v20.x`、`v22.x`、`v24.x` 或更高版本：已经可以继续。
- 显示 `v18.x` 或更低，或者提示找不到 `node`：继续安装。

### 2.3 Windows（手动安装）

推荐使用官网安装包：

1. 打开 [Node.js 下载页面](https://nodejs.org/zh-cn/download)。
2. 下载 **LTS** 版本的 Windows 安装包（`.msi`）。
3. 双击安装，保持默认选项，确保勾选了 **Add to PATH**。
4. 安装完成后关闭原来的命令窗口，重新打开一个。

也可以使用 Windows 包管理器（打开 PowerShell）：

```powershell
winget install OpenJS.NodeJS.LTS
```

安装完成后重新打开 PowerShell。

### 2.4 macOS（手动安装）

推荐使用官网安装包：

1. 打开 [Node.js 下载页面](https://nodejs.org/zh-cn/download)。
2. 下载 **LTS** 版本的 macOS 安装包（`.pkg`）。
3. 双击安装。
4. 关闭原来的终端，重新打开一个。

如果已经安装 Homebrew，也可以运行：

```bash
brew install node
```

### 2.5 Linux（手动安装）

先检查系统自带的 Node.js：

```bash
node -v
```

如果已经不低于 20，可以直接使用。否则推荐使用 NodeSource 或 nvm 安装，**不要**依赖版本过旧、只提供 Node.js 18 的系统软件源。

**Ubuntu / Debian：**

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
```

**Fedora / RHEL 系：**

```bash
curl -fsSL https://rpm.nodesource.com/setup_24.x | sudo bash -
sudo dnf install -y nodejs
```

**没有 sudo 权限，或使用其他 Linux 发行版：**

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
# 关闭并重新打开终端
nvm install 24
nvm alias default 24
node -v
```

上面命令里的 `24` 是示例版本；可以使用任何不低于 20 的受支持版本。

### 2.6 验证安装

重新打开终端后运行：

```bash
node -v
```

显示 `v20` 或更高版本即可。看到 `v24...` 说明安装成功。

如果此时提示找不到命令，通常是因为还没有重新打开终端。Windows 还需要确认安装时勾选了 **Add to PATH**。

---

## 3. 准备文件夹

新建一个普通文件夹，用来存放程序及之后下载的游戏文件，例如：

- Windows：`D:\MineAgent`
- macOS：`~/MineAgent`
- Linux：`~/MineAgent`

把下面这些文件放在同一个文件夹里，不要只放其中一个：

- `deploy.js`
- `windows-deploy.cmd`
- `macos-deploy.command`
- `linux-deploy.sh`
- `README.md`（本说明，可选）

注意：

- 不要放在 `C:\Program Files`、Windows 系统目录、`/usr` 等需要管理员权限的系统目录。
- 不建议放到桌面、下载目录等可能被同步或自动清理的位置。
- 路径里有中文或空格没有问题。
- 后续所有运行数据都会保存在这个文件夹及其子目录内。
- 只需要运行当前系统的部署脚本；其他系统的脚本可以保留，不会影响运行。

---

## 4. 第一次部署

### 4.1 在文件夹中打开终端

- **Windows 11：** 在文件夹空白处右键，选择“在终端中打开”。Windows 10 可以按住 Shift 再右键，选择“在此处打开 PowerShell 窗口”。
- **macOS：** 打开“终端”，输入 `cd `（注意后面有空格），把文件夹拖进终端窗口，按回车。
- **Linux：** 在文件夹空白处右键，选择“在终端中打开”；或打开终端后使用 `cd` 进入该文件夹。

确认当前目录里有 `deploy.js` 和当前平台的部署脚本。Windows 可以用：

```powershell
cd D:\MineAgent
```

Linux / macOS 示例：

```bash
cd ~/MineAgent
```

路径包含空格时，在里面加上引号，例如：

```powershell
cd "D:\My Games\MineAgent"
```

### 4.2 运行部署程序

Windows（PowerShell 或命令提示符）：

```powershell
.\windows-deploy.cmd
```

macOS：

```bash
./macos-deploy.command
```

Linux：

```bash
./linux-deploy.sh
```

Windows 也可以直接双击 `windows-deploy.cmd`；macOS 可以直接双击 `macos-deploy.command`。Linux 如果没有执行权限，在终端运行 `sh linux-deploy.sh` 即可。

脚本会自动检测 Node.js：没有或低于 20 时，先下载 Node.js 24 到 `runtime/node-24/`，再用它运行 `deploy.js`。不需要运行 `npm install`，也不需要管理员权限。

如果已经手动安装了 Node.js 20 或更高版本，也可以直接运行 `node deploy.js`；但推荐使用上面的平台脚本，因为后续启动脚本也会通过它使用同一个 Node.js 运行时。

平台脚本会先检测 Node.js，没有可用版本时下载 Node.js 24。然后部署程序会做以下事情：

1. 下载 Minecraft 26.2 客户端和依赖库。
2. 安装 Fabric Loader 和 Fabric API。
3. 下载 MineAgent 模组和 Baritone 到 `.minecraft/mods/`。
4. 下载并解压 standalone-mc-connect 源码到 `mc-connect/`。
5. 如果系统没有 Java 25 或兼容的 Lua，就下载到 `runtime/`。
6. 生成适合当前系统的启动脚本，包括 `update-assets` 素材脚本。

部署本身**不会**下载 `.minecraft/assets` 里的游戏素材。客户端、依赖库、模组和运行时仍会下载，耗时取决于网络速度。终端会显示当前进行到哪一步。已完成且校验通过的文件会被复用；如果中途失败，直接重新运行即可。

如果系统没有可用的 Node.js，第一次运行会先下载 Node.js 24；这个下载也只在缺少运行时发生。

不运行 `update-assets` 也能启动游戏，只是会缺少声音和非英文语言文件。需要这些素材时，在终端运行一次 `update-assets` 脚本；它会下载几百 MB 的游戏素材。具体见第 5.1 节。

部署过程中看到 `BMCLAPI 速度过慢，本次运行其余游戏资源改用 Mojang 官方源` 是正常的自动回退，不是错误。

成功时终端最后会显示类似：

```text
部署完成
Minecraft：...
Agent 源码：...
Agent 源码提交：...
Node.js：v24.24.0（.../runtime/node-24/bin/node）
Java：...
Lua：...
Minecraft 启动脚本：start-minecraft.sh
Agent 启动脚本：start-mc-connect.sh
游戏素材补全/更新脚本：update-assets.sh
Minecraft 游戏素材：部署时已跳过（资源索引尚未下载）。不影响启动，但只有英文且没有声音；需要时运行 update-assets.sh 补全/更新。
启动顺序：Minecraft → 进入世界 → Agent。
```

上面最后几行是部署摘要。终端最开头还会由部署脚本打印实际使用的 Node.js 版本、来源和路径。生成的所有脚本都会通过平台部署脚本选择 Node，因此会继续使用同一个运行时。

不同系统上的启动脚本扩展名会不同：

| 系统 | Minecraft 启动脚本 | Agent 启动脚本 | 游戏素材脚本 |
|---|---|---|---|
| Windows | `start-minecraft.cmd` | `start-mc-connect.cmd` | `update-assets.cmd` |
| macOS | `start-minecraft.command` | `start-mc-connect.command` | `update-assets.command` |
| Linux | `start-minecraft.sh` | `start-mc-connect.sh` | `update-assets.sh` |

---

## 5. 启动 MineAgent

### 5.1 补全游戏素材（可选）

部署时跳过了 `.minecraft/assets`。不运行素材脚本也能启动 Minecraft，但会缺少声音和非英文语言文件（只有英文）。需要这些素材时，在程序文件夹中打开终端，运行素材脚本：

```bash
# Linux / macOS
./update-assets.sh        # Linux
./update-assets.command   # macOS，也可以直接双击
```

```powershell
# Windows PowerShell
.\update-assets.cmd
```

也可以用 `node deploy.js --assets`，效果相同。

脚本会先补全资源索引，再下载全部游戏素材。已经存在且校验通过的文件会跳过，因此第一次会下载几百 MB，之后再次运行会很快。成功时会显示：

```text
游戏素材补全完成（共 5059 个对象）。现在可以启动 Minecraft。
```

以后如果需要补全或更新素材，再运行一次这个脚本即可。是否运行不影响游戏启动。

### 5.2 先启动 Minecraft

在文件夹中双击对应的启动脚本，或者在终端运行。以下脚本内部都会调用对应平台的部署脚本，因此会自动复用项目内的 Node.js 运行时：

```bash
# Linux / macOS
./start-minecraft.sh        # Linux
./start-minecraft.command  # macOS，也可以直接双击
```

```powershell
# Windows PowerShell
.\start-minecraft.cmd
```

Windows 也可以直接双击 `start-minecraft.cmd`。

启动后请等待游戏进入主菜单，然后：

- 打开一个已有的单人存档，或者创建一个新世界；或者
- 加入一个允许离线身份进入的服务器。

建议进入游戏世界后再启动 Agent。游戏启动过程中出现下面这类信息属于离线启动的正常现象，不会阻止游戏运行：

```text
Failed to fetch user properties
Could not authorize you against Realms server
```

游戏运行期间请保持启动时打开的命令行窗口。关闭该窗口可能会同时结束游戏。

### 5.3 再启动 Agent

Minecraft 进入世界后，运行 Agent 启动脚本：

```bash
# Linux / macOS
./start-mc-connect.sh       # Linux
./start-mc-connect.command  # macOS
```

```powershell
# Windows PowerShell
.\start-mc-connect.cmd
```

Agent 启动后不要关闭它的命令行窗口。需要停止时，在该窗口按 `Ctrl+C`。

### 5.4 打开 Agent 页面

用浏览器打开：

```text
http://127.0.0.1:3423
```

请使用 `127.0.0.1`，不要使用 `localhost` 或其他主机名。

第一次使用需要配置模型：

1. 打开页面里的“设置”。
2. 添加一个模型。
3. 填写显示名称、接口地址、实际模型名和 API Key。
4. 模型服务需要支持 OpenAI 兼容的 Chat Completions 接口，并支持流式工具调用。
5. 模型配置完成后，新建会话即可开始使用。

Agent 的设置和会话保存在 `data/mc-connect/` 中，不会写到用户主目录。要使用对话功能，需要先填写 API Key，这是正常的。

Minecraft 的游戏内 HTTP 接口默认使用 `127.0.0.1:3420`，Agent 会自动连接，无需手动配置。

---

## 6. 更新程序

更新很简单：

1. 关闭 Minecraft。
2. 在 Agent 窗口按 `Ctrl+C` 停止 Agent。
3. 回到程序文件夹，重新运行当前平台的部署脚本：

```text
.\windows-deploy.cmd      Windows
./macos-deploy.command    macOS
./linux-deploy.sh         Linux
```

例如 Linux 上运行 `./linux-deploy.sh`。脚本会自动找到已有的 Node.js 运行时，然后更新程序。

程序会重新检查并更新：

- Fabric Loader 和 Fabric API；
- 各 MineAgent 模组的最新正式 Release；
- Baritone（固定 `v1.19.0`）；
- standalone-mc-connect 源码（使用 main 分支最新提交，并记录其 Git 提交哈希）；
- 启动脚本（包括 `update-assets`）和状态文件。

部署本身仍然会跳过 `.minecraft/assets`。已经下载过的素材会保留；如果需要补全或更新素材，部署完成后再运行 `update-assets` 脚本。

更新时会保留：

- 游戏存档（`.minecraft/saves/`）；
- Agent 的设置和会话（`data/mc-connect/`）；
- 已经下载的 `.minecraft/assets/` 游戏素材；
- 你手动放进 `.minecraft/mods/` 的其他模组。

被程序管理的模组会替换为新版本，旧版本文件会被清理。`mc-connect/` 源码会被更新覆盖，请不要直接修改它。

如果以后某个模组的最新正式版不再支持 Minecraft 26.2，游戏可能启动失败；届时需要等模组作者发布兼容版本，或更新部署程序。

---

## 7. 文件说明与备份

| 路径 | 用途 |
|---|---|
| `deploy.js` | 部署和启动程序 |
| `windows-deploy.cmd` | Windows 部署入口，负责选择或下载 Node.js |
| `macos-deploy.command` | macOS 部署入口，负责选择或下载 Node.js |
| `linux-deploy.sh` | Linux 部署入口，负责选择或下载 Node.js |
| `start-minecraft.*` | 启动 Minecraft 的脚本，内部调用平台部署脚本 |
| `start-mc-connect.*` | 启动 Agent 的脚本，内部调用平台部署脚本 |
| `update-assets.*` | 补全或更新 Minecraft 游戏素材的脚本 |
| `.minecraft/` | Minecraft 游戏目录：模组、依赖、资源、存档、日志 |
| `.minecraft/assets/` | Minecraft 游戏素材，由 `update-assets` 脚本补全 |
| `.minecraft/mods/` | 模组目录 |
| `.minecraft/saves/` | 游戏存档 |
| `.minecraft/logs/latest.log` | 最近一次游戏日志 |
| `mc-connect/` | standalone-mc-connect 源码 |
| `runtime/node-24/` | 自动准备的 Node.js 24 |
| `runtime/jre-25/` | 自动准备的 Java 25 |
| `runtime/lua/` | 自动准备的 Lua |
| `data/mc-connect/` | Agent 的设置、会话和图片 |
| `temp/` | 下载、Agent、Minecraft 的临时文件 |
| `.mineagent-state.json` | 部署状态记录（含模组版本和 standalone-mc-connect 的 Git 提交） |
| `README.md` | 本说明文档 |

需要备份时，关闭游戏和 Agent 后复制：

- `.minecraft/saves/`：游戏存档；
- `data/mc-connect/`：Agent 的设置、API Key 和会话。

`data/mc-connect/` 里的设置文件包含 API Key，请不要上传、发送或公开这个目录。

如果只是想清理临时文件，可以关闭游戏和 Agent 后删除 `temp/`，程序下次启动时会自动重建。

如果需要完全重新部署，请先备份存档和 `data/mc-connect/`，然后删除除 `deploy.js`、`windows-deploy.cmd`、`macos-deploy.command`、`linux-deploy.sh`、`README.md` 以外的所有生成文件，再重新运行当前平台的部署脚本；需要声音和其他语言时，最后再运行 `update-assets` 脚本补全游戏素材。删除 `.minecraft/` 会丢失存档，删除 `data/mc-connect/` 会丢失 Agent 设置和会话；删除 `runtime/node-24/` 后下次运行部署脚本会自动重新下载 Node.js 24。

---

## 8. 常用设置

### 8.1 调整 Minecraft 内存

默认情况下 Minecraft 使用 2 GB 内存。如果游戏卡顿或内存不足，可以在启动前设置环境变量 `MINECRAFT_MEMORY`。

Linux / macOS：

```bash
MINECRAFT_MEMORY=4G ./start-minecraft.sh
```

Windows PowerShell：

```powershell
$env:MINECRAFT_MEMORY = "4G"
.\start-minecraft.cmd
```

`4G` 可以改成 `3G`、`6G` 等。设置只在当前终端窗口内有效。

### 8.2 其他命令

平台部署脚本接受与 `deploy.js` 相同的参数。例如在 Linux 上：

```bash
./linux-deploy.sh --assets   # 只补全或更新 .minecraft/assets
./linux-deploy.sh --play     # 只启动 Minecraft，不检查更新
./linux-deploy.sh --agent    # 只启动 Agent，不检查更新
./linux-deploy.sh --help     # 查看全部用法
```

Windows 使用 `windows-deploy.cmd`，macOS 使用 `macos-deploy.command`，参数相同。已经安装 Node.js 20 或更高版本时，也可以把 `./linux-deploy.sh` 换成 `node deploy.js`。

### 8.3 GitHub 访问限额

部署程序每次会查询各模组仓库的最新 Release。如果遇到 GitHub API 访问限额错误，可以设置 `GITHUB_TOKEN` 后重试。

Linux / macOS：

```bash
GITHUB_TOKEN=你的令牌 ./linux-deploy.sh
```

macOS 把脚本名换成 `macos-deploy.command`。

Windows PowerShell：

```powershell
$env:GITHUB_TOKEN = "你的令牌"
.\windows-deploy.cmd
```

令牌只用于请求 GitHub API，不会写入部署状态文件。

### 8.4 Java 和 Lua

一般不需要手动设置。程序会优先使用可用的 Java/Lua（包括之前下载到 `runtime/` 的版本）；都找不到时才自动下载到 `runtime/`。

只有在需要指定自己的版本时，才设置下面两个环境变量：

- `JAVA_HOME`：Java 安装目录；
- `MINEAGENT_MC_LUA`：Lua 可执行文件的完整路径。

支持 Lua 5.1、5.4、5.5。

极少数平台或 CPU 架构没有对应的自动下载包。如果程序提示无法准备 Java 或 Lua，请先手动安装 Java 25 和 Lua 5.1/5.4/5.5，再通过 `JAVA_HOME`、`MINEAGENT_MC_LUA` 指向它们。

---

## 9. 常见问题

### 提示 `'node' 不是内部或外部命令` / `command not found: node`

运行三个平台部署脚本时不需要系统里已经安装 Node.js，脚本会自动下载。只有当你手动运行 `node deploy.js` 或 `node -v` 时才会遇到这个提示。

请改用当前平台的部署脚本；如果确实需要手动安装 Node.js，请参考第 2 节，并在安装后重新打开终端。

### 提示需要 Node.js 20 或更高版本

这通常发生在手动运行 `node deploy.js`、但系统 Node.js 低于 20 的时候。改用平台部署脚本即可，它会自动下载 Node.js 24；也可以参考第 2 节手动安装 Node.js 20 或更高版本。

### Windows 双击启动脚本窗口一闪而过

请打开终端，进入程序文件夹后运行：

```powershell
.\start-minecraft.cmd
```

或者：

```powershell
.\start-mc-connect.cmd
```

这样可以看到具体错误信息。

### 自动下载 Node.js 失败

自动下载使用 `nodejs.org`，需要网络连接和足够的磁盘空间。请检查：

- 是否能访问 `https://nodejs.org`；
- Windows 是否带有 PowerShell；
- Linux/macOS 是否安装了 `curl` 或 `wget`；
- 临时目录 `temp/` 是否可写。

如果网络受限，请参考第 2 节手动安装 Node.js 20 或更高版本，然后重新运行平台部署脚本。再次运行时会重新尝试下载。

### macOS / Linux 提示 `Permission denied` 或无法执行脚本

脚本可能没有执行权限。在程序文件夹中打开终端，给脚本加上执行权限：

```bash
chmod +x linux-deploy.sh start-minecraft.sh start-mc-connect.sh update-assets.sh
```

macOS 使用对应的 `.command` 文件名：

```bash
chmod +x macos-deploy.command start-minecraft.command start-mc-connect.command update-assets.command
```

也可以不添加权限，直接用 `sh linux-deploy.sh` 或 `sh macos-deploy.command` 启动。

### 游戏无法启动

先在终端运行启动脚本，查看错误信息，然后查看：

```text
.minecraft/logs/latest.log
```

常见原因：

- 首次部署没有完成：重新运行当前平台的部署脚本。
- 联网下载时中断：重新运行当前平台的部署脚本，已经完成的文件会被复用。
- 磁盘空间不足或内存不足。
- 网络环境无法访问 GitHub 或 Mojang/BMCLAPI 下载源。

### 游戏能启动，但没有声音或只有英文

这是没有补全游戏素材造成的，不影响游戏运行。需要声音和其他语言时，运行 `update-assets` 脚本：

```bash
./update-assets.sh        # Linux
./update-assets.command   # macOS
```

```powershell
.\update-assets.cmd
```

也可以运行 `node deploy.js --assets`。等它显示“游戏素材补全完成”后，重新启动 Minecraft 即可。

### 游戏日志里有 401、`Failed to fetch user properties` 或 Realms 报错

这是离线启动时的正常现象，不影响进入单人世界。离线身份无法登录正版验证服务器。

### 浏览器打不开 Agent 页面

确认：

- Agent 的终端窗口仍处于打开状态；
- 浏览器地址是 `http://127.0.0.1:3423`；
- 不要重复启动多个 Agent，否则会提示端口占用；
- 如果终端里已经出现这个地址，说明服务已经启动，可以直接刷新页面。

### Agent 能打开，但对话不能用

在 Agent 的“设置”中检查模型配置：

- 接口地址是否正确；
- 实际模型名是否正确；
- API Key 是否有效、账户是否有额度；
- 模型是否支持 Chat Completions 流式工具调用。

### 下载很慢或中途失败

重新运行对应的程序或脚本即可。部署时重新运行当前平台的部署脚本，下载游戏素材时重新运行 `update-assets` 脚本。程序会跳过已经下载且校验通过的文件，并会在 BMCLAPI 较慢或失败时自动回退到官方源。

### 程序会自动下载 Node.js、Java 和 Lua 吗

- Node.js：如果项目内 `runtime/node-24/` 已有可用版本，会优先使用；否则使用系统 PATH 中 ≥20 的版本；都没有时才下载 Node.js 24。
- Java 和 Lua：有可用版本（系统版本或之前下载到 `runtime/` 的版本）时会直接使用，都没有时才下载。

也可以手动设置 `JAVA_HOME` 或 `MINEAGENT_MC_LUA` 指定 Java 和 Lua。

---

## 10. 注意事项

- 本程序固定使用 Minecraft 26.2 和 Baritone v1.19.0，模组则取各仓库最新的正式 Release。
- 三个平台部署脚本会自动检测 Node.js；没有可用版本时会下载 Node.js 24 到 `runtime/node-24/`。生成的所有启动脚本都依赖对应的平台部署脚本，请保持这些文件在一起。
- 部署默认跳过 `.minecraft/assets`；不运行 `update-assets` 也能启动，但只有英文且没有声音。需要声音和其他语言时再运行这个脚本即可。
- 游戏使用固定的离线用户名和 UUID，不支持登录正版验证服务器。
- Agent 只应在本机使用。不要把 `3420`、`3423` 端口暴露到公网，也不要将 `data/mc-connect/` 目录发给其他人。
- 所有由部署程序生成的文件都在 `deploy.js` 所在目录内，不会安装到系统 PATH，也不会修改系统环境变量。
- 下载游戏、模组和运行时需要遵守 Minecraft、Fabric、各模组及运行时的许可与使用条款。

---

## 维护者：生成 Windows 运行包

Windows 运行包由 [`.github/workflows/windows-release.yml`](.github/workflows/windows-release.yml) 生成，不会在普通提交时自动发布。

1. 打开仓库的 **Actions** 页面，选择 **Build Windows Release**。
2. 点击 **Run workflow**。
3. 可以选择填写 Release 版本/tag，例如 `v1.0.0`。留空时会按 UTC 日期和本次运行编号生成新的 tag。
4. 工作流会部署 MineAgent，然后创建一个新的 GitHub Release，并上传 `MineAgent-26.2-Windows-x64.zip`。

工作流在 `windows-latest` 上运行，并在部署时设置 `MINEAGENT_FORCE_LOCAL_RUNTIMES=1`，因此压缩包会包含项目内的 Node.js 24、Java 25 和 Lua，而不是依赖 GitHub runner 预装的版本。工作流不会下载或打包 `.minecraft/assets`，需要游戏素材的用户在解压后运行 `update-assets.cmd`。

如果填入的 tag 已存在，工作流会在构建前失败，避免覆盖旧 Release；重新运行一次并使用新的版本号即可。Release 说明和包内 `VERSIONS.md` 会包含 Minecraft、Fabric Loader、Fabric API、各 MineAgent 模组、Baritone、Node.js、Java、Lua 的版本，以及 standalone-mc-connect 的 Git 提交哈希。

---

## 许可证

本项目使用 MIT 许可证，详见 [LICENSE](LICENSE)。部署流程中的部分做法参考了 MIT 许可的 [dsh-mcl](https://github.com/end876/dsh-mcl)。
