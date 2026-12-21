import Foundation

/// 两个工作区各自绑定固定的 HTTPS 站点、浏览器存储和页面命名空间。
enum Portal: String, CaseIterable, Identifiable {
    case admin, desk

    var id: String { rawValue }
    var title: String { self == .admin ? "管理端" : "观测端" }
    var icon: String { self == .admin ? "slider.horizontal.3" : "eye" }
    var prefix: String { self == .admin ? "adm-" : "desk-" }
    var host: String { self == .admin ? "arb-admin-virid.vercel.app" : "arb-desk-cyan.vercel.app" }
    var home: URL { URL(string: "https://\(host)/")! }
    var dataStoreID: UUID {
        switch self {
        case .admin: UUID(uuidString: "983E957A-1DF6-420C-AEBE-11430DAD3DE9")!
        case .desk: UUID(uuidString: "C26E5A1F-90A4-49AC-ABF1-52CA1F603DA4")!
        }
    }

    var defaults: [String] {
        switch self {
        case .admin: ["adm-live-monitor", "adm-instances", "adm-accounts"]
        case .desk: ["desk-overview", "desk-live-monitor", "desk-exchange-ledger"]
        }
    }

    /// 精确匹配主框架来源，拒绝用户名、密码、非默认端口和跨站重定向。
    func accepts(_ url: URL?) -> Bool {
        guard let url, url.scheme == "https", url.host == host else { return false }
        return url.user == nil && url.password == nil && (url.port ?? 443) == 443
    }

    /// 仅允许观测端本地生成的 CSV 和管理端的特征分片下载。
    func permitsDownload(_ url: URL?) -> Bool {
        guard let url else { return false }
        if self == .desk {
            return url.scheme == "blob" && url.absoluteString.hasPrefix("blob:https://\(host)/")
        }
        guard url.scheme == "https", url.host == "admin.43-106-70-81.sslip.io",
              url.user == nil, url.password == nil, (url.port ?? 443) == 443 else { return false }
        return url.path.hasPrefix("/api/admin/quant/feature-store/download/") && url.pathExtension.lowercased() == "parquet"
    }
}

/// 只桥接页面编号、分组和标题，业务数据保留在各自的控制台中。
struct Destination: Codable, Identifiable, Equatable {
    let id: String
    let group: String
    let title: String

    var symbol: String {
        switch id {
        case "adm-overview", "desk-overview": "chart.line.uptrend.xyaxis"
        case "adm-live-monitor", "desk-live-monitor": "waveform.path.ecg"
        case "adm-instances": "square.stack.3d.up"
        case "adm-accounts": "person.crop.rectangle"
        case "desk-exchange-ledger", "adm-exchange-ledger": "book.closed"
        case "desk-shields", "adm-risk", "adm-global": "shield"
        case "adm-strategy-records", "desk-strategy-records": "list.bullet.rectangle"
        default: "square.grid.2x2"
        }
    }

    var shortTitle: String {
        switch id {
        case "adm-overview", "desk-overview": "收益"
        case "adm-live-monitor", "desk-live-monitor": "实盘"
        case "adm-instances": "策略"
        case "adm-accounts": "账户"
        case "desk-exchange-ledger", "adm-exchange-ledger": "账本"
        case "desk-shields", "adm-risk": "风险"
        case "adm-strategy-records", "desk-strategy-records": "明细"
        default: String(title.prefix(5))
        }
    }
}

/// 校验菜单来源与唯一性，快捷入口只显示当前会话仍有的页面。
struct Directory: Codable, Equatable {
    let current: String
    let pages: [Destination]
    static let limit = 3

    func valid(for portal: Portal) -> Bool {
        guard pages.count <= 128, Set(pages.map(\.id)).count == pages.count else { return false }
        guard pages.contains(where: { $0.id == current }) else { return false }
        return pages.allSatisfy {
            $0.id.hasPrefix(portal.prefix) && $0.id.wholeMatch(of: /[a-z0-9-]{1,64}/) != nil
                && !$0.title.isEmpty && $0.title.count <= 100 && $0.group.count <= 100
        }
    }

    func pinned(_ ids: [String]) -> [Destination] {
        ids.compactMap { id in pages.first { $0.id == id } }.prefix(Self.limit).map { $0 }
    }
}
