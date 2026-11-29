# Tempo · 练琴节拍器

无需构建或安装依赖的静态网站。直接打开 `dist/index.html` 即可使用，也可在此目录执行 `python -m http.server 4173 --directory dist`，访问 http://localhost:4173。

功能：30–240 BPM、拍号、每拍 1/2/3/4 次细分、首拍重音、三种音色、音量与静音、点按测速、快捷速度、练习计时与目标自动停止、专注模式、键盘快捷键、本地保存设置、移动端布局。

空格开始/暂停，方向键调整速度（Shift 加方向键每次 5 BPM），T 点按测速，F 专注模式。编辑输入框或使用表单控件时保留原生键盘行为。

普通模式使用 Web Audio 时钟提前 100 毫秒调度声音，每 25 毫秒补充一次；动画独立更新。6/8、7/8 的 BPM 以八分音符为一拍。普通模式支持时会申请屏幕常亮。

## iPhone 熄屏播放

在 Safari 打开网站，打开「熄屏播放」，设好速度、拍号、细分和练习目标，点击「开始练习」，听到节拍后锁屏。支持 Media Session 的系统可在锁屏界面播放/暂停。音量请使用手机音量键；修改页面设置需要先暂停。模式会记住，下次仍需点击播放。

此模式预生成包含真实节拍的单声道 16 kHz / 16-bit PCM WAV，交由 HTML audio 元素播放，不依赖后台 JavaScript 定时器，也不播放静音保活音轨。定时练习生成剩余目标时长的完整音轨，文件结尾即停止出声，即使后台 JavaScript 被挂起也不会超时继续播放。最长 30 分钟约 58 MB，生成和载入会占用一定内存。自由练习生成约 10 分钟、完整小节数的音轨并循环；媒体循环接缝可能存在短暂停顿。

系统来电、其他媒体抢占、关闭网页、浏览器回收进程仍可能中断播放。没有承诺所有 iOS 版本或应用内浏览器都能持续熄屏播放；开发环境无法替代 iPhone 真机验证。不要在应用内预览中判断 Safari 的后台表现。

实现依据：[WebKit Web Audio 后台限制](https://bugs.webkit.org/show_bug.cgi?id=220879)、[WebKit HTML audio 后台播放案例](https://bugs.webkit.org/show_bug.cgi?id=198277)、[W3C Media Session](https://www.w3.org/TR/mediasession/)、[W3C Audio Session](https://www.w3.org/TR/audio-session/)。

验证：`node check.cjs`，`node check-track.cjs`。发布前还应在真实 iPhone Safari 检查：锁屏 1 分钟持续出声、锁屏暂停/继续、5 分钟目标自动结束，以及解锁后的计时和设置状态。

设置仅保存在当前浏览器的 localStorage。无需账户或网络服务即可运行。
