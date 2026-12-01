# Tempo · 练琴节拍器

适合日常练琴的在线节拍器，支持电脑和手机。

- 在线使用：[GitHub Pages](https://flsuser.github.io/tempo-metronome/)
- 源码：[flsuser/tempo-metronome](https://github.com/flsuser/tempo-metronome)
- 原站：[Tempo · 练琴节拍器](https://tempo-piano-room-nov29.feilaositelaisi.chatgpt.site)

无需构建或安装依赖的静态网站。直接打开 `dist/index.html` 即可使用，也可在此目录执行 `python -m http.server 4173 --directory dist`，访问 http://localhost:4173。

功能：30–240 BPM、23 个预设拍号与自定义拍号、16 种音符与节奏型、分组重音、三种音色、音量与静音、点按测速、快捷速度、练习计时与目标自动停止、专注模式、键盘快捷键、本地保存设置、移动端布局和 iPhone 熄屏音轨模式。

空格开始/暂停，方向键调整速度（Shift 加方向键每次 5 BPM），T 点按测速，F 专注模式。编辑输入框或使用表单控件时保留原生键盘行为。

普通模式使用 Web Audio 时钟提前 100 毫秒调度声音，每 25 毫秒补充一次；动画独立更新。6/8、7/8 的 BPM 以八分音符为一拍。普通模式支持时会申请屏幕常亮。

## iPhone 熄屏播放

在 Safari 打开网站，打开「熄屏播放」，设好速度、拍号、细分和练习目标，点击「开始练习」，听到节拍后锁屏。支持 Media Session 的系统可在锁屏界面播放/暂停。音量请使用手机音量键；修改页面设置需要先暂停。模式会记住，下次仍需点击播放。

此模式预生成包含真实节拍的单声道 16-bit PCM WAV，交由 HTML audio 元素播放，不依赖后台 JavaScript 定时器，也不播放静音保活音轨。定时练习生成剩余目标时长的完整音轨；自由练习在熄屏模式显示为「连续 60 分钟」。所有音轨均不循环、不拼接、不在中途换文件，消除原来约每 10 分钟循环重启产生的接缝。播完自动停止，即使后台 JavaScript 被挂起也不会超时继续播放；需再次点击开始才能继续下一段。暂停和继续保留音轨位置，计时跟随媒体实际播放进度。

30 分钟以内使用 16 kHz，超过 30 分钟使用 8 kHz，单个文件最大约 58 MB，与此前最长音轨相同；长音轨的高频细节有所减少。生成和载入仍会占用一定内存。普通模式的自由练习没有 60 分钟限制。

系统来电、其他媒体抢占、关闭网页、浏览器回收进程仍可能中断播放。没有承诺所有 iOS 版本或应用内浏览器都能持续熄屏播放；开发环境无法替代 iPhone 真机验证。不要在应用内预览中判断 Safari 的后台表现。

实现依据：[WebKit Web Audio 后台限制](https://bugs.webkit.org/show_bug.cgi?id=220879)、[WebKit HTML audio 后台播放案例](https://bugs.webkit.org/show_bug.cgi?id=198277)、[W3C Media Session](https://www.w3.org/TR/mediasession/)、[W3C Audio Session](https://www.w3.org/TR/audio-session/)。

验证：`node check.cjs`，`node check-track.cjs`。发布前还应在真实 iPhone Safari 检查：锁屏 1 分钟持续出声、锁屏暂停/继续、5 分钟目标自动结束，以及解锁后的计时和设置状态。

设置仅保存在当前浏览器的 localStorage。无需账户或网络服务即可运行。

## 音符、节奏型与拍号

提供 16 种节奏型：四分、二分、全音符、八分、三连音、十六分、五连音、六连音、前附点、后附点、摇摆、切分、前八后十六、前十六后八、反拍、十六分休止。显示音符谱形和起音说明。二分/全音符每 2/4 拍起音一次，节拍器不持续发出长音；休止位置无声，拍子指示仍继续。

23 个预设拍号，另可自定义每小节 1–16 拍，分母 2、4、8、16。BPM 始终按拍号分母对应的音符计数，例如 6/8 的 BPM 按八分音符，而不是附点四分音符。节奏卡片名称以四分音符为一拍标注，在其他分母下按每拍比例换算。

支持分组重音：6/8 默认 3+3，7/8 默认 2+2+3，9/8 默认 3+3+3，12/8 默认 3+3+3+3，也可输入其他正整数分组（总和必须等于每小节拍数）。分组起点有起音时加重，休止不会被重音填满。普通模式和熄屏音轨共用 `rhythm.js`；长音符在奇数拍号下连续计数。

额外验证：`node check-rhythm.cjs`。

## GitHub Pages 部署

主分支 `main` 推送后，GitHub Actions 会运行 `check.cjs`、`check-track.cjs`、`check-rhythm.cjs`。全部通过后，将 `dist/` 发布到 GitHub Pages。也可在 Actions 的 **Check and publish Tempo** 工作流中手动运行。

仓库的 **Settings → Pages → Build and deployment → Source** 应为 **GitHub Actions**。如果复制到其他仓库，需要在新仓库启用 Pages，并修改本说明里的网址。

网页静态文件位于 `dist/`，测试脚本位于仓库根目录。`.openai/hosting.json` 用于现有 Sites 托管，不参与 GitHub Pages 发布。
