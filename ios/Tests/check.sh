#!/bin/bash
# 离线验证工程、工作区边界及 WebKit 桥接。完整 Xcode 环境继续编译 iPhone 模拟器版本。
set -euo pipefail
cd "$(dirname "$0")/.."
build="$(mktemp -d)"
trap 'rm -rf -- "$build"' EXIT
plutil -lint ArbitrageOS.xcodeproj/project.pbxproj ArbitrageOS/ArbitrageOS.entitlements
xmllint --noout ArbitrageOS.xcodeproj/xcshareddata/xcschemes/ArbitrageOS.xcscheme
node --test Tests/*.test.mjs
flags=(-swift-version 6 -target "$(uname -m)-apple-macosx14.0" -parse-as-library)
swiftc "${flags[@]}" ArbitrageOS/*.swift -o "$build/Console"
swiftc "${flags[@]}" ArbitrageOS/Portal.swift Tests/PortalChecks.swift -o "$build/CheckPortal"
"$build/CheckPortal"
cp ArbitrageOS/Navigation.js "$build/"
swiftc "${flags[@]}" ArbitrageOS/Portal.swift ArbitrageOS/Workspace.swift Tests/WebKitChecks.swift -o "$build/CheckWebKit"
"$build/CheckWebKit"
if xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1; then
  xcodebuild -project ArbitrageOS.xcodeproj -scheme ArbitrageOS -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$build/DerivedData" CODE_SIGNING_ALLOWED=NO build
else
  echo "缺少 iOS 模拟器 SDK。仅完成 macOS 侧验证。"
fi
