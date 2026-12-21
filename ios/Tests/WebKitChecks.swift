import AppKit
import WebKit

/// 在本机 WebKit 加载内存页面，验证隔离世界、工作区切换和文件导出。禁止测试页面发起网络请求。
@main
@MainActor
enum WebKitChecks {
    static func main() async throws {
        _ = NSApplication.shared
        let admin = Workspace(.admin)
        let desk = Workspace(.desk)
        for workspace in [admin, desk] {
            let portal = workspace.portal
            let first = portal.defaults[0]
            let second = portal.defaults[1]
            let html = """
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
            <div id="root"><div class="app-shell"><aside class="sidebar"><nav class="nav-sections">
              <div class="nav-group">
                <button class="nav-group-label">监控</button>
                <button class="nav-item-btn" data-view="\(first)" aria-current="page">总览</button>
                <button class="nav-item-btn" data-view="\(second)">策略</button>
              </div>
            </nav></aside></div></div>
            """
            workspace.browser.loadHTMLString(html, baseURL: portal.home)
            try await wait("读取工作区目录") { workspace.directory?.current == first }
            let check = try await workspace.browser.evaluateJavaScript("""
            const [a,b] = document.querySelectorAll('[data-view]');
            b.onclick = () => { a.removeAttribute('aria-current'); b.setAttribute('aria-current','page'); };
            typeof globalThis.openConsolePage === 'undefined' && document.documentElement.hasAttribute('data-app-dock')
            """)
            precondition(check as? Bool == true)
            guard let page = workspace.directory?.pages.last else { throw Failure(reason: "缺少页面") }
            workspace.open(page)
            try await wait("页面切换") { workspace.directory?.current == second }
            print(portal.title + "目录和隔离导航通过")
        }
        _ = try await desk.browser.evaluateJavaScript("""
        const url = URL.createObjectURL(new Blob(['example'], {type:'text/csv'}));
        const link = document.createElement('a');
        link.href = url; link.download = 'example.csv'; link.click(); URL.revokeObjectURL(url);
        true
        """)
        try await wait("导出 CSV") { desk.export != nil }
        guard let file = desk.export else { throw Failure(reason: "未收到文件") }
        defer { desk.removeTemporaryFile(file.url) }
        let body = try String(contentsOf: file.url, encoding: .utf8)
        precondition(body == "example")
        print("CSV 文件内容验证通过")
    }

    struct Failure: Error { let reason: String }

    /// 在有限期限内等候异步导航或下载事件。
    static func wait(_ stage: String, until ready: () -> Bool) async throws {
        for _ in 0..<100 {
            if ready() { return }
            try await Task.sleep(for: .milliseconds(50))
        }
        throw Failure(reason: stage)
    }
}
