import SwiftUI
import WebKit

/// 由浏览器持有的弱引用收件人，限制消息来源为当前工作区主框架。
@MainActor
private final class DirectoryInbox: NSObject, WKScriptMessageHandler {
    weak var owner: Workspace?

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let owner, message.frameInfo.isMainFrame, owner.portal.accepts(message.frameInfo.request.url),
              let body = message.body as? String, body.utf8.count < 65536 else { return }
        owner.receive(Data(body.utf8))
    }
}

/// 一个工作区维护一个 WebKit 实例，切换入口保留原有界面、会话和筛选条件。
@MainActor
final class Workspace: NSObject, ObservableObject, WKNavigationDelegate {
    let portal: Portal
    @Published private(set) var directory: Directory?
    @Published private(set) var busy = false
    @Published private(set) var loading = true
    @Published private(set) var failure: String?
    @Published private(set) var pins: [String]
    @Published var notice: String?
    @Published var export: ExportedFile?
    private var pendingDownloads: [ObjectIdentifier: URL] = [:]
    private var watchdog: Task<Void, Never>?
    private(set) lazy var browser = makeBrowser()

    init(_ portal: Portal) {
        self.portal = portal
        pins = UserDefaults.standard.stringArray(forKey: "pins.\(portal.id)") ?? portal.defaults
        super.init()
    }

    /// 只保存目录标识，超出固定栏容量时提示先移除已有入口。
    func togglePin(_ page: Destination) {
        guard let directory, directory.pages.contains(page) else { return }
        var ids = directory.pinned(pins).map(\.id)
        if ids.contains(page.id) {
            ids.removeAll { $0 == page.id }
        } else {
            guard ids.count < Directory.limit else { return }
            ids.append(page.id)
        }
        pins = ids
        UserDefaults.standard.set(ids, forKey: "pins.\(portal.id)")
    }

    /// 仅在首次呈现该端时创建浏览器和独立持久化分区。
    private func makeBrowser() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = WKWebsiteDataStore(forIdentifier: portal.dataStoreID)
        let controller = configuration.userContentController
        if let file = Bundle.main.url(forResource: "Navigation", withExtension: "js"),
           let source = try? String(contentsOf: file, encoding: .utf8) {
            let inbox = DirectoryInbox()
            inbox.owner = self
            controller.add(inbox, contentWorld: .defaultClient, name: "directory")
            controller.addUserScript(WKUserScript(
                source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient
            ))
        }
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = self
        #if os(iOS)
        view.scrollView.contentInsetAdjustmentBehavior = .never
        #endif
        return view
    }

    /// 切回已经加载过的页面时不刷新或重新提交。
    func start() {
        if browser.url == nil && !browser.isLoading && failure == nil {
            browser.load(URLRequest(url: portal.home))
        }
    }

    /// 重载始终重新 GET 当前入口，避免回放表单。
    func reload() {
        clearDirectory()
        failure = nil
        loading = true
        browser.load(URLRequest(url: portal.home, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    private func clearDirectory() {
        watchdog?.cancel()
        directory = nil
        busy = false
    }

    /// 收到菜单前保留原移动导航。空根节点持续存在时允许用户主动重载。
    fileprivate func receive(_ data: Data) {
        struct State: Decodable { let busy: Bool; let empty: Bool }
        let decoder = JSONDecoder()
        guard let state = try? decoder.decode(State.self, from: data) else { return }
        busy = state.busy
        watchdog?.cancel()
        if state.empty {
            watchForBlankScreen()
            return
        }
        let incoming = try? decoder.decode(Directory.self, from: data)
        let valid = incoming?.valid(for: portal) == true
        if state.busy && !valid { return }
        directory = valid ? incoming : nil
        browser.callAsyncJavaScript("globalThis.setConsoleDock(visible)", arguments: ["visible": valid],
                                    in: nil, in: .defaultClient, completionHandler: nil)
    }

    /// 页面首次挂载或脚本异常时等待异步内容完成，保留系统登录和网络错误的恢复入口。
    private func watchForBlankScreen() {
        watchdog?.cancel()
        watchdog = Task { [weak self] in
            do {
                try await Task.sleep(for: .seconds(8))
                guard let self else { return }
                let empty = try await browser.evaluateJavaScript("!document.body?.innerText.trim()") as? Bool
                if empty == true { fail("控制台没有返回可显示的内容，请重新加载。") }
            } catch is CancellationError {
                return
            } catch {
                if !Task.isCancelled { self?.fail("无法读取页面，请重新加载。") }
            }
        }
    }

    /// 使用参数绑定传递页面编号，禁止在确认操作过程中跳转。
    func open(_ page: Destination) {
        guard !busy, directory?.pages.contains(page) == true else { return }
        browser.callAsyncJavaScript("return globalThis.openConsolePage(id)", arguments: ["id": page.id],
                                    in: nil, in: .defaultClient) { [weak self] result in
            guard (try? result.get()) as? Bool == true else {
                self?.notice = "页面暂时不可切换，请先关闭弹窗或展开左上方菜单。"
                return
            }
        }
    }

    private func fail(_ message: String) {
        clearDirectory()
        loading = false
        failure = message
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading = false
        watchForBlankScreen()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as? URLError)?.code != .cancelled { fail("页面加载中断，请检查网络。") }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as? URLError)?.code != .cancelled { fail("暂时无法连接\(portal.title)，请检查网络。") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("页面进程已退出。如刚提交过操作，请重新加载后先核对结果。")
    }

    /// 禁止应用内跨站跳转，授权的导出请求仅交给下载代理。
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        let url = action.request.url
        if portal.permitsDownload(url), action.request.httpMethod == "GET" { return .download }
        guard action.targetFrame?.isMainFrame == true, portal.accepts(url) else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard portal.accepts(response.response.url), response.canShowMIMEType else { return .cancel }
        if let http = response.response as? HTTPURLResponse, http.statusCode >= 400 {
            fail("服务暂时不可用（HTTP \(http.statusCode)）。")
            return .cancel
        }
        return .allow
    }
}

/// 下载成功后仅通过系统分享面板交由用户保存，每次下载独立命名。
struct ExportedFile: Identifiable {
    let url: URL
    var id: URL { url }
}

extension Workspace: WKDownloadDelegate {
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String) async -> URL? {
        guard pendingDownloads.isEmpty, export == nil, portal.permitsDownload(response.url) else { return nil }
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) { return nil }
        let suffix = portal == .desk ? "csv" : "parquet"
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("ArbitrageOS-\(UUID().uuidString).\(suffix)")
        pendingDownloads[ObjectIdentifier(download)] = file
        return file
    }

    func download(_ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, decisionHandler: @escaping @MainActor (WKDownload.RedirectPolicy) -> Void) {
        decisionHandler(.cancel)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let file = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        export = ExportedFile(url: file)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) { removeTemporaryFile(file) }
        notice = "下载未完成，请稍后重新导出。"
    }

    func removeTemporaryFile(_ url: URL) {
        do {
            try FileManager.default.removeItem(at: url)
        } catch {
            if FileManager.default.fileExists(atPath: url.path) { notice = "无法清理临时导出文件。" }
        }
    }
}
