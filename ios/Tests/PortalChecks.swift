import Foundation

/// 离线检查工作区隔离、导出路径和恶意目录输入。
@main
enum PortalChecks {
    static func main() {
        precondition(Portal.admin.dataStoreID != Portal.desk.dataStoreID)
        for portal in Portal.allCases {
            let other: Portal = portal == .admin ? .desk : .admin
            precondition(portal.accepts(portal.home))
            precondition(!portal.accepts(other.home))
            for bad in ["http://HOST", "https://HOST.invalid", "https://HOST@invalid.com",
                        "https://name@HOST", "https://HOST:8080", "javascript:void(0)", "file:///HOST"] {
                precondition(!portal.accepts(URL(string: bad.replacingOccurrences(of: "HOST", with: portal.host))))
            }
            let pages = portal.defaults.map { Destination(id: $0, group: "监控", title: "标题") }
            let menu = Directory(current: pages[0].id, pages: pages)
            precondition(menu.valid(for: portal))
            precondition(!menu.valid(for: other))
            precondition(!Directory(current: pages[0].id, pages: pages + pages).valid(for: portal))
            precondition(!Directory(current: "", pages: pages).valid(for: portal))
            precondition(menu.pinned(other.defaults).isEmpty)
            precondition(menu.pinned(portal.defaults) == pages)
            for suffix in ["'", "💡", "<script>", "/", " ", String(repeating: "x", count: 1000)] {
                let page = Destination(id: portal.prefix + suffix, group: "监控", title: "标题")
                precondition(!Directory(current: page.id, pages: [page]).valid(for: portal))
            }
        }
        let file = URL(string: "https://admin.43-106-70-81.sslip.io/api/admin/quant/feature-store/download/example.parquet")
        let csv = URL(string: "blob:https://arb-desk-cyan.vercel.app/report")
        precondition(Portal.admin.permitsDownload(file))
        precondition(!Portal.desk.permitsDownload(file))
        precondition(Portal.desk.permitsDownload(csv))
        precondition(!Portal.admin.permitsDownload(csv))
        precondition(!Portal.desk.permitsDownload(URL(string: "blob:https://arb-desk-cyan.vercel.app.invalid/report")))
        print("入口、下载与目录边界检查通过")
    }
}
