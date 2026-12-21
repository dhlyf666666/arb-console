import SwiftUI
import WebKit
import LocalAuthentication

/// 同一个安装包内的两个独立工作区。只记忆上次选择的入口。
@main
struct ArbitrageApp: App {
    var body: some Scene {
        WindowGroup { RootView() }
    }
}

/// 为不同窗口独立持有页面，进入后台时遮盖交易信息。
struct RootView: View {
    @AppStorage("workspace") private var selected = Portal.admin
    @AppStorage("protectOnReturn") private var protect = false
    @Environment(\.scenePhase) private var phase
    @StateObject private var admin = Workspace(.admin)
    @StateObject private var desk = Workspace(.desk)
    @State private var locked = false
    @State private var checking = false
    @State private var lockError: String?

    var body: some View {
        ZStack {
            ConsoleView(workspace: selected == .admin ? admin : desk, selection: $selected, protect: $protect)
                .id(selected)
                .privacySensitive()
                .accessibilityHidden(locked || phase != .active)
            if locked || phase != .active {
                VStack(spacing: 18) {
                    BrandMark()
                    Text("ArbitrageOS").font(.title2.bold())
                    if locked {
                        Button("解锁工作区") { Task { await unlock() } }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.large)
                            .disabled(checking)
                        if let lockError { Text(lockError).font(.footnote).foregroundStyle(.secondary) }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(.background, ignoresSafeAreaEdges: .all)
            }
        }
        .onChange(of: phase, initial: true) { previous, next in
            if protect && (previous == next || next == .background) { locked = true }
        }
    }

    /// 用系统设备认证解除本地遮罩，服务端会话仍由对应控制台验证。
    private func unlock() async {
        guard !checking else { return }
        checking = true
        defer { checking = false }
        do {
            let context = LAContext()
            if try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "查看 ArbitrageOS 工作区") {
                locked = false
                lockError = nil
            }
        } catch {
            lockError = "验证未完成，请重试。"
        }
    }
}

/// 应用标记与控制台的双向箭头一致。
struct BrandMark: View {
    var body: some View {
        Image(systemName: "arrow.left.arrow.right")
            .font(.title.bold())
            .foregroundStyle(.white)
            .frame(width: 58, height: 58)
            .background(.blue.gradient, in: RoundedRectangle(cornerRadius: 15))
            .accessibilityHidden(true)
    }
}

/// 承载当前工作区，页面错误只影响当前入口。
struct ConsoleView: View {
    @ObservedObject var workspace: Workspace
    @Binding var selection: Portal
    @Binding var protect: Bool
    @State private var showingDirectory = false
    @State private var confirmReload = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        VStack(spacing: 0) {
            if workspace.directory == nil { switcher.disabled(workspace.busy) }
            ZStack {
                Browser(view: workspace.browser)
                if workspace.loading { loading }
                if let failure = workspace.failure { recovery(failure) }
            }
            if let directory = workspace.directory {
                Divider()
                dock(directory)
            }
        }
        .onAppear { workspace.start() }
        .sheet(isPresented: $showingDirectory) {
            PagePicker(workspace: workspace)
                .presentationDragIndicator(.visible)
        }
        .sheet(item: $workspace.export) { file in
            VStack(spacing: 18) {
                Image(systemName: "doc.badge.arrow.up").font(.largeTitle).foregroundStyle(.blue)
                Text("导出完成").font(.title3.bold())
                ShareLink(item: file.url) { Label("保存到文件或分享", systemImage: "square.and.arrow.up") }
                    .buttonStyle(.borderedProminent).controlSize(.large)
                Button("关闭") { workspace.export = nil }
            }
            .presentationDetents([.medium])
            .onDisappear { workspace.removeTemporaryFile(file.url) }
        }
        .confirmationDialog("重新加载会丢失未保存的编辑", isPresented: $confirmReload, titleVisibility: .visible) {
            Button("重新加载", role: .destructive) { workspace.reload() }
            Button("取消", role: .cancel) {}
        }
        .alert("工作区提示", isPresented: Binding(
            get: { workspace.notice != nil }, set: { if !$0 { workspace.notice = nil } }
        )) { Button("好") { workspace.notice = nil } } message: { Text(workspace.notice ?? "") }
        .onChange(of: phase) { _, next in
            if next == .background {
                showingDirectory = false
                confirmReload = false
            }
        }
        .onChange(of: workspace.directory == nil) { _, absent in
            if absent { showingDirectory = false }
        }
    }

    private var switcher: some View {
        HStack {
            Picker("工作区", selection: $selection) {
                ForEach(Portal.allCases) { portal in Text(portal.title).tag(portal) }
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 340)
            Menu { options } label: {
                Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
            }
            .accessibilityLabel("工作区设置")
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
    }

    private var loading: some View {
        VStack(spacing: 16) {
            BrandMark()
            Text("ArbitrageOS").font(.title2.bold())
            ProgressView("正在连接\(selection.title)…")
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(.background)
    }

    private func recovery(_ message: String) -> some View {
        ContentUnavailableView {
            Label("无法打开\(selection.title)", systemImage: "wifi.exclamationmark")
        } description: {
            Text(message)
        } actions: {
            Button("重新加载") { workspace.reload() }.buttonStyle(.borderedProminent)
        }
        .background(.background)
    }

    /// 登录后以一条底栏替代重复的移动快捷栏，编辑与确认期间禁止切换。
    private func dock(_ directory: Directory) -> some View {
        HStack(spacing: 0) {
            Menu {
                Picker("切换工作区", selection: $selection) {
                    ForEach(Portal.allCases) { portal in Label(portal.title, systemImage: portal.icon).tag(portal) }
                }
                Divider()
                options
            } label: {
                DockItem(title: selection.title, symbol: selection.icon)
            }
            .accessibilityHint("切换工作区或设置隐私锁")
            Divider().frame(height: 24)
            ForEach(directory.pinned(workspace.pins)) { page in
                let selected = directory.current == page.id
                Button { workspace.open(page) } label: {
                    DockItem(title: page.shortTitle, symbol: page.symbol, selected: selected)
                }
                .accessibilityLabel(page.title)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
            Button { showingDirectory = true } label: {
                DockItem(title: "全部", symbol: "square.grid.2x2")
            }
        }
        .buttonStyle(.plain)
        .disabled(workspace.busy)
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .background(.bar)
    }

    @ViewBuilder private var options: some View {
        Button {
            if protect {
                protect = false
            } else if LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) {
                protect = true
            } else {
                workspace.notice = "请先在设备上设置解锁密码。"
            }
        } label: {
            Label(protect ? "关闭返回时验证" : "返回时验证身份", systemImage: protect ? "lock.fill" : "lock.open")
        }
        Button { confirmReload = true } label: { Label("重新加载", systemImage: "arrow.clockwise") }
    }
}

/// 快捷入口使用等宽布局，文本和选中背景共同标识当前位置。
struct DockItem: View {
    let title: String
    let symbol: String
    var selected = false

    var body: some View {
        VStack(spacing: 3) {
            Image(systemName: symbol).font(.body.weight(.medium))
            Text(title).font(.caption2.weight(.medium)).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, minHeight: 48)
        .foregroundStyle(selected ? Color.accentColor : Color.primary)
        .background(selected ? Color.accentColor.opacity(0.11) : .clear, in: RoundedRectangle(cornerRadius: 14))
        .contentShape(Rectangle())
    }
}

/// 使用已有实例保留各工作区的滚动位置与登录上下文。
#if os(iOS)
struct Browser: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
#elseif os(macOS)
struct Browser: NSViewRepresentable {
    let view: WKWebView
    func makeNSView(context: Context) -> WKWebView { view }
    func updateNSView(_ nsView: WKWebView, context: Context) {}
}
#endif
