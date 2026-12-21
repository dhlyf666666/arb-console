# ArbitrageOS for iPhone

一个安装包提供管理端和观测端。SwiftUI 负责切换、搜索、固定页面、隐私遮罩和文件分享。两个 WKWebView 分别加载现有业务应用。使用时需要联网，网页更新后无需重新制作业务页面。

## 在自己的 iPhone 上运行

1. 在装有 Xcode 16 或以上版本和 iOS SDK 的 Mac 上，打开 [ArbitrageOS.xcodeproj](ArbitrageOS.xcodeproj)。
2. 选择 ArbitrageOS target 的 Signing & Capabilities，选择自己的 Team。若默认 Bundle Identifier 已被占用，改为自己名下的唯一标识。
3. 选择 iOS 17 或以上的 iPhone 或模拟器并运行。Debug 无需关联域名。首次使用建议先登录观测端。
4. 登录使用各自站点的账号和验证方式。使用正式站点时，管理端的操作会直接作用于线上系统。

| 工作区 | 加载站点 | 默认固定页 |
| --- | --- | --- |
| 管理端 | https://arb-admin-virid.vercel.app | 实盘、策略、账户 |
| 观测端 | https://arb-desk-cyan.vercel.app | 收益、实盘、账本 |

## 使用

- 登录前点顶部分段切换。登录后点左下角工作区名称切换，保留两个实例的页面和筛选条件。退出登录需分别执行，关闭应用后的登录状态以站点会话为准。
- 底栏的“全部”可搜索分组和页面。点星标取消固定后即可添加其他入口，每端最多三个。Web 原有菜单保留了标签页搜索和系统状态。
- 在工作区菜单可开启“返回时验证身份”。使用设备密码或生物识别解锁，不替代站点登录和二次确认。
- 导出成功后点“保存到文件或分享”。关闭后临时文件会清理。如果刚提交操作就失联，先重新核对服务端结果。
- 双端使用独立 WebKit 数据分区。导航桥只获取菜单标识、标题、分组与页面状态，不读取密码和交易内容。若站点结构改变导致目录不可识别，会保留 Web 自带的导航。

## 正式签名与通行密钥

Release 使用 [关联域名配置](ArbitrageOS/ArbitrageOS.entitlements)。

参考 Apple 的 [WebKit 通行密钥说明](https://developer.apple.com/documentation/authenticationservices/supporting-passkeys) 和
[关联域名说明](https://developer.apple.com/documentation/xcode/supporting-associated-domains)。

1. 在签名团队为本应用启用 Associated Domains。确认最终签名的完整 application-identifier，由 App ID Prefix 和 Bundle Identifier 组成。
2. 在两个 Web 项目的生产构建环境分别配置 `ARB_IOS_APP_ID` 为上述完整值。先部署 `@arb/admin` 与 `@arb/desk`，两者无先后依赖。未设置时，构建不会写入站点关联文件。
3. 在两个域名分别检查 `/.well-known/apple-app-site-association`，须直接返回 HTTP 200、JSON 和匹配的 webcredentials.apps。再安装正式签名的 App 验证通行密钥。
4. 若更换站点，同时更新 [Portal.swift](ArbitrageOS/Portal.swift)、关联域名与部署配置。管理端 Parquet 下载仅接受代码中核定的网关和路径。

## 验证

在仓库根目录安装好 Web 工作区依赖后，从 ios 目录运行 `bash Tests/check.sh`。脚本检查工程、导航、工作区边界、站点关联文件和 macOS WebKit 内存页面的 CSV 导出。若已安装模拟器 SDK，还会构建 iOS 模拟器版本。

真机验收应另行覆盖登录与动态码、弱网下重新进入、后台隐私保护、文件分享、通行密钥和横竖屏。仅在隔离环境中验收会写入状态的操作。
