import SwiftUI

/// 按服务器当前可见的目录展示分组，搜索结果与固定入口共用导航。
struct PagePicker: View {
    @ObservedObject var workspace: Workspace
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List {
                if let directory = workspace.directory {
                    let match = query.trimmingCharacters(in: .whitespacesAndNewlines)
                    let visible = directory.pages.filter {
                        match.isEmpty || $0.title.localizedStandardContains(match) || $0.group.localizedStandardContains(match)
                    }
                    let pinned = directory.pinned(workspace.pins)
                    if match.isEmpty {
                        Section {
                            ForEach(pinned) { page in row(page, directory, pinned) }
                        } header: {
                            Text("底部快捷栏 · \(pinned.count)/\(Directory.limit)")
                        } footer: {
                            Text(pinned.count == Directory.limit ? "点亮的星标可移除，腾出位置后再添加。" : "点击星标，将常用页固定到底部。")
                        }
                    }
                    if visible.isEmpty { ContentUnavailableView.search(text: match) }
                    ForEach(visible.map(\.group).reduce(into: [String]()) { groups, group in
                        if !groups.contains(group) { groups.append(group) }
                    }, id: \.self) { group in
                        Section(group) {
                            ForEach(visible.filter { $0.group == group }) { page in row(page, directory, pinned) }
                        }
                    }
                }
            }
            .navigationTitle(workspace.portal.title + " · 全部页面")
            .searchable(text: $query, prompt: "搜索页面或分组")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("完成") { dismiss() } }
            }
        }
    }

    private func row(_ page: Destination, _ directory: Directory, _ pinned: [Destination]) -> some View {
        let starred = pinned.contains(page)
        let selected = directory.current == page.id
        return HStack {
            Button {
                dismiss()
                workspace.open(page)
            } label: {
                HStack {
                    Text(page.title).fontWeight(selected ? .semibold : .regular)
                    Spacer()
                    if selected { Image(systemName: "checkmark").accessibilityLabel("当前页") }
                }
                .foregroundStyle(selected ? Color.accentColor : .primary)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            Button { workspace.togglePin(page) } label: {
                Image(systemName: starred ? "star.fill" : "star")
                    .foregroundStyle(starred ? Color.orange : .secondary)
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel((starred ? "取消固定" : "固定") + page.title)
            .disabled(!starred && pinned.count == Directory.limit)
        }
        .buttonStyle(.plain)
        .listRowInsets(EdgeInsets(top: 2, leading: 18, bottom: 2, trailing: 6))
    }
}
