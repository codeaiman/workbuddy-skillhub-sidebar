---
name: skillhub-search
description: 通过本机 skillhub CLI 检索、查看并安装 skillhub.cn（SkillHub）上的技能。当用户说“搜一下 skillhub”“在 SkillHub 找技能”“用 skillhub 搜索/安装 XX”“找个能处理 XX 的技能”时触发。
---

# SkillHub 检索与安装

本机已安装 skillhub.cn 官方 CLI（`~/.local/bin/skillhub`，数据目录 `~/.skillhub`）。用户已将其设为**优先技能检索源**。

## 执行步骤

1. **确认 CLI 可用**：执行 `export PATH="$HOME/.local/bin:$PATH"; skillhub --version`。
   - 若未安装，用官方脚本安装：`TMPDIR=/tmp TMP=/tmp TEMP=/tmp bash <(curl -fsSL https://skillhub-1388575217.cos.ap-guangzhou.myqcloud.com/install/install.sh)`（Git Bash 下必须覆盖 TEMP，否则 GNU tar 会把 `C:\...` 误判为远程主机）。
2. **检索**：`skillhub search "<关键词>"`（英文关键词命中率通常更高；可同时用中文试一次）。
   - 结果多时取前 8 条，用表格输出：技能名、`@命名空间/slug`、版本、下载量、一句话说明。
3. **安装前先确认**：向用户汇总「来源、版本、说明、安装目录」，得到同意后再执行：
   ```bash
   skillhub install <slug> --namespace <handle> --dir "$HOME/.workbuddy/skills/"
   ```
   - `--namespace` 取检索结果中的安装命令里的值（不是显示名）；
   - 装到 WorkBuddy 必须带 `--dir "$HOME/.workbuddy/skills/"`，否则默认落到 `./skills/` 不会被识别。
4. **安装后提示**：重启 WorkBuddy（或重开会话）后技能生效；可在对话输入 `/` 或直接描述任务触发。
5. **浏览榜单**（用户没给关键词时）：`skillhub search` 不带词会展示本地索引；也可直接推荐用户打开本地检索台（`E:/workbuddy/skillhub-search/start-skillhub.bat`，地址 http://127.0.0.1:18760/）。

## 安全纪律

- 第三方技能可能包含脚本、提示词注入或数据外发，安装前提醒用户核对来源与权限，不要未经确认批量安装。
- 不把用户的个人 token 写进任何文件；`skillhub login` 仅在用户明确要发布/评论/企业功能时使用。
