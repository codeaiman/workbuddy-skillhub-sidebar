# WorkBuddy × SkillHub 侧边栏检索入口

把 [skillhub.cn](https://skillhub.cn) 的技能搜索面板直接装进 WorkBuddy 左侧列表栏目：关键词搜索、热门 / 飙升 / 新上架 / 精选榜单、一键复制官方安装命令。

**只对接 skillhub.cn 官方接口**（`https://api.skillhub.cn/api/v1` + 官方 CLI），不需要任何第三方站的 API Key，不配置 MCP，不上传用户数据。

## 效果

左侧栏出现「SkillHub」入口，点击后打开检索面板：

- 搜索框即时搜索（320ms 防抖，按 `/` 快速聚焦）
- 四个榜单标签：热门、飙升、新上架、精选
- 每张卡片显示名称、命名空间、版本、下载 / 安装量、简介与 `skillhub install ...` 命令
- 深浅色跟随宿主主题变量

## 目录结构

```text
.
├── extension/                     # WorkBuddy builtin 侧边栏扩展（module-federation）
│   ├── extension.json             # 入口声明：title = "SkillHub"
│   ├── distribution.json          # builtin 分发清单
│   ├── assets/icon.svg
│   └── ui/assets/
│       ├── remoteEntry.js         # 宿主契约：get / init / dynamicLoadingCss，暴露 ./Main
│       └── Main.js                # 原生 DOM 渲染检索面板，不引入裸依赖
├── server.py                      # 本地检索台服务：127.0.0.1:18760，同源代理 skillhub.cn API
├── index.html                     # 浏览器版检索台页面
├── install.ps1                    # 把扩展装进 WorkBuddy / WorkBuddyAI 的 bundled 扩展目录
├── install-sidebar-entry.bat      # install.ps1 的双击入口
├── start-skillhub.bat             # 启动本地检索台（前台，带浏览器）
├── run-skillhub-silent.vbs        # 无窗口启动本地检索台（适合开机自启）
└── skill/skillhub-search/SKILL.md # 对话内触发的 skillhub 检索技能
```

## 安装

### 1. 安装 skillhub.cn 官方 CLI（可选，用于实际安装技能）

```bash
curl -fsSL https://skillhub-1388575217.cos.ap-guangzhou.myqcloud.com/install/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
skillhub --version
```

Windows Git Bash 下若 tar 报把 `C:\...` 误判为远程主机，先覆盖临时目录：

```bash
TMPDIR=/tmp TMP=/tmp TEMP=/tmp bash <(curl -fsSL https://skillhub-1388575217.cos.ap-guangzhou.myqcloud.com/install/install.sh)
```

### 2. 启动本地检索台

双击 `start-skillhub.bat`，或命令行运行：

```bash
python server.py --no-browser --port 18760
```

验证：`curl http://127.0.0.1:18760/api/health` 返回 `{"ok": true, "service": "skillhub-desk"}`。

服务只监听 `127.0.0.1`，端口被占用时自动顺延到 18761–18779。也可双击 `run-skillhub-silent.vbs` 无窗口启动，或把它放进「启动」文件夹实现开机自启。

### 3. 安装侧边栏入口

双击 `install-sidebar-entry.bat`，或：

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

脚本会把 `extension/` 复制到所有已安装的 WorkBuddy / WorkBuddyAI 版本中：

```text
%LOCALAPPDATA%\Programs\WorkBuddy\versions\<ver>\resources\app.asar.unpacked\resources\extensions\skillhub-search
%LOCALAPPDATA%\Programs\WorkBuddyAI\versions\<ver>\resources\app.asar.unpacked\resources\extensions\skillhub-search
```

**完全退出并重新打开客户端**，左侧列表栏目即出现「SkillHub」。

### 4.（可选）对话内技能

把 `skill/skillhub-search/` 复制到对应客户端的 skills 目录，重启后可直接说「用 skillhub 搜 xxx」：

| 客户端 | skills 目录 | CLI 安装参数 |
| --- | --- | --- |
| WorkBuddy 5.14.x | `~/.workbuddy/skills/` | `--dir "$HOME/.workbuddy/skills/"` |
| WorkBuddyAI 5.13.x | `~/.workbuddy-ai/skills/` | `--dir "$HOME/.workbuddy-ai/skills/"` |

## 工作原理

1. **宿主扩展机制**：WorkBuddy 启动时扫描 bundled 目录下的 builtin 扩展，读取 `extension.json` 的 `ui.entry`，在左侧栏生成入口，并通过 `wb-extension://<id>/ui/assets/remoteEntry.js?v=<version>&wbs=bundled` 加载。
2. **module-federation 契约**：`remoteEntry.js` 导出 `get(module)` / `init(shareScope)` / `dynamicLoadingCss(...)`，`get('./Main')` 返回一个导出 `default` 函数组件的工厂。宿主用 `React.createElement(default, props)` 渲染，因此 `Main.js` 不引入任何裸模块，只返回 `null`，UI 以原生 DOM 幂等挂载到宿主创建的 `.wb-ext-route-slot[data-extension-id="skillhub-search"].wb-ext-route-slot--active` 容器中，不触碰宿主 React 管理的节点。
3. **跨域处理**：扩展页面与 skillhub.cn 不同源，直接 fetch 会被浏览器拦截。`server.py` 提供同源只读代理（`/api/search`、`/api/showcase`），响应带 `Access-Control-Allow-Origin: *` 和 `Access-Control-Allow-Private-Network: true`，并把 Windows 系统根证书并入 SSL 上下文以兼容本机代理环境。
4. **主题跟随**：样式全部使用宿主 `--wb-*` 变量并带兜底值，自动适配深浅色。

> `extension.json` 的 `hostCompatibility.minVersion` 为 `5.13.0`，已在 WorkBuddy 5.13.4 与 5.14.2 的结构上验证。修改 `Main.js` 后需同步更新 `extension.json`、`distribution.json` 的版本号和 `remoteEntry.js` 的 `BUILD_STAMP`，避免宿主缓存旧文件。

## 升级恢复与卸载

WorkBuddy 升级后会新增 `versions\<新版本>` 目录，重跑 `install.ps1` 即可把入口恢复到新版本：

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

卸载：

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall
```

完全退出并重启客户端后生效。

## 安全说明

- 本工具只向 `api.skillhub.cn` 发起只读检索请求；本地服务不落盘、不记录查询词、不读取用户文件。
- 安装脚本会向 WorkBuddy 的应用安装目录新增一个扩展目录（不改动宿主核心文件），需要对该目录有写权限。
- 搜索结果中的第三方 Skill 可能包含脚本或提示词注入；执行 `skillhub install` 前请核对来源、版本与权限，不要批量安装未经验证的技能。
- 本项目与 skillhub.cn 官方无隶属关系，仅做本地入口集成。

## License

MIT
