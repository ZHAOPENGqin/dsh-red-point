# dsh-red-point

DeepSeek Harness 插件「任务栏小红点」：会话处理完成，或等待你授权/回答时，在 Windows 任务栏的 DeepSeek Harness 图标上显示红色未读数量；打开会话后清除，归零消失。应用内不新增任何 UI，沿用 DSH 原有的完成提示和授权/提问卡片。

## 安装

在 DSH Desktop 的「插件 → 添加插件」中搜索 `dsh-red-point` 并安装。

使用 CLI 或在插件市场中安装时，执行：

```sh
dsh plugin --profile <你的 profile> add dsh-red-point
```

## 环境

- Windows 上的 DSH Desktop（本插件在 `0.2.2-rc.5` 和 `0.3.0-rc.2` 上验证）
- Windows PowerShell 5.1+

## 行为

- 完成但未查看：计数 +1
- 等待授权 / 等待回答 / 计划待审：计数 +1；回答或授权后清除
- 打开会话：清除该会话的未读；重新运行该会话：清除完成未读
- 同一会话同时有「完成未读」和「待回答」时只算 **1** 个会话
- 归零：任务栏徽标清除
- 刷新 / 重启：计数从 0 开始
- 不含 subagent、归档、空白会话
- 任务栏数字由插件自带的 PowerShell 助手调用 Win32 `SetOverlayIcon` 绘制；停用插件会清除徽标并退出助手

## English

Shows a red unread count on the Windows taskbar icon for DSH sessions that finished or are waiting for your approval or answer. Opening a session clears its mark, and the count disappears at zero. The in-app indicators are unchanged.

- Windows DSH Desktop only (verified on `0.2.2-rc.5` and `0.3.0-rc.2`)
- Counts ordinary, unarchived, non-blank sessions; not subagents
- One session counts once, even with both a finished turn and a pending question
- In-memory only: a refresh or restart starts from zero
- A bundled PowerShell helper draws the taskbar overlay with Win32 `SetOverlayIcon` and exits when the plugin is disabled
