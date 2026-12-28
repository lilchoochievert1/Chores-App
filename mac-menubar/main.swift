// Home chores: a menu bar view of the Today list, with check-offs. Built with swiftc (no Xcode needed).
import SwiftUI
import AppKit
import Combine
import Security

let env = ProcessInfo.processInfo.environment
let FEED = URL(string: env["CHORES_FEED"] ?? "https://us-central1-chorey-9000a.cloudfunctions.net/widget")!
let SITE = "https://lilchoochievert1.github.io/Chores-App/"
let SERVICE = "com.homechores.mac"

// The key lives in the Keychain: anyone holding it can read and check off your chores.
func readKey() -> String {
    if let k = env["CHORES_KEY"] { return k }
    let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: SERVICE,
                            kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
    var out: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return "" }
    return String(data: d, encoding: .utf8) ?? ""
}
func saveKey(_ key: String) {
    let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: SERVICE]
    SecItemDelete(base as CFDictionary)
    SecItemAdd(base.merging([kSecValueData as String: Data(key.utf8)]) { $1 } as CFDictionary, nil)
}

struct Item: Codable, Identifiable {
    let id: String; let priv: Bool; let title: String; let meta: String; let pri: Int; let overdue: Bool
    var check: String; var busy: Bool?
    var uid: String { id + (priv ? "-p" : "") }
}
struct Sect: Codable, Identifiable { let title: String; var items: [Item]; var id: String { title } }
struct Feed: Codable { let sections: [Sect] }

@MainActor final class Store: ObservableObject {
    @Published var sections: [Sect] = []
    @Published var note = ""
    @Published var at = ""
    @Published var adding = false
    @Published var draft = ""
    var connected: Bool { !readKey().isEmpty }
    var count: Int { sections.filter { $0.title == "Overdue" || $0.title == "Today" }.flatMap { $0.items }.filter { $0.check != "done" }.count }

    func load(post: [String: Any]? = nil, fallback: [Sect]? = nil) async {
        let key = readKey()
        guard !key.isEmpty else { note = "Not connected."; return }
        var r = URLRequest(url: FEED); r.timeoutInterval = 12
        r.setValue(key, forHTTPHeaderField: "x-widget-key")
        if let post { r.httpMethod = "POST"; r.setValue("application/json", forHTTPHeaderField: "content-type"); r.httpBody = try? JSONSerialization.data(withJSONObject: post) }
        do {
            let (data, resp) = try await URLSession.shared.data(for: r)
            let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
            if code == 200 {
                sections = try JSONDecoder().decode(Feed.self, from: data).sections
                note = ""
                at = Date().formatted(date: .omitted, time: .shortened)
            } else if code == 401 { sections = []; note = "Connection expired. Connect again from the app’s Settings." }
            else {
                if let fallback { sections = fallback }
                note = post == nil ? "Couldn’t update." : "Couldn’t save. Try ↻."
            }
        } catch {
            if let fallback { sections = fallback }
            note = post == nil ? "Offline." : "Offline, so that wasn’t saved."
        }
    }

    func toggle(_ it: Item) {
        let before = sections
        let want = it.check == "done" ? "uncheck" : "check"
        for s in sections.indices { for i in sections[s].items.indices where sections[s].items[i].uid == it.uid {
            sections[s].items[i].check = want == "check" ? "done" : "open"; sections[s].items[i].busy = true } }
        Task { await load(post: ["id": it.id, "priv": it.priv, "action": want], fallback: before) }
    }

    func add(_ title: String) async -> Bool {
        let clean = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, !adding else { return false }
        adding = true
        await load(post: ["action": "add", "title": clean, "priv": false])
        adding = false
        return note.isEmpty
    }
}

struct Row: View {
    let it: Item; let s: Store
    var body: some View {
        HStack(spacing: 10) {
            Button { s.toggle(it) } label: {
                Image(systemName: it.check == "done" ? "checkmark.circle.fill" : it.check == "part" ? "circle.lefthalf.filled" : "circle")
                    .font(.system(size: 22)).foregroundStyle(it.check == "open" ? Color.secondary : Color.primary)
            }.buttonStyle(.plain).disabled(it.busy == true).help(it.check == "done" ? "Mark not done" : "Mark done")
            VStack(alignment: .leading, spacing: 1) {
                Text(it.title).fontWeight(.semibold).strikethrough(it.check == "done").lineLimit(2)
                if !it.meta.isEmpty { Text(it.meta).font(.caption).foregroundStyle(it.overdue ? Color.red : Color.secondary).lineLimit(1) }
            }
            Spacer(minLength: 4)
            if it.pri > 2 {
                Text(it.pri == 4 ? "!!" : "!").font(.footnote.bold())
                    .foregroundStyle(Color(nsColor: .init(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(srgbRed: 0.99, green: 0.88, blue: 0.28, alpha: 1) : NSColor(srgbRed: 0.57, green: 0.25, blue: 0.05, alpha: 1) }))
                    .frame(minWidth: 24).padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Capsule().fill(Color.orange.opacity(it.pri == 4 ? 0.28 : 0.16)))
                    .overlay(Capsule().stroke(Color.orange.opacity(it.pri == 4 ? 0.75 : 0.45), lineWidth: 1.2))
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(RoundedRectangle(cornerRadius: 10).fill(Color(nsColor: .controlBackgroundColor)))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.primary.opacity(0.08)))
        .contentShape(Rectangle())
        .onTapGesture { NSWorkspace.shared.open(URL(string: SITE + "#task=" + it.id)!) }
    }
}

struct TodayView: View {
    @ObservedObject var s: Store
    var flat = false // only for the PNG test render, which can't draw scroll views
    private func submit() {
        let text = s.draft
        Task { if await s.add(text) { s.draft = "" } }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text("Today").font(.title3.bold())
                Text(Date().formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())).font(.caption).foregroundStyle(.secondary)
                Spacer()
                Text(s.at).font(.caption).foregroundStyle(.secondary)
                Button { Task { await s.load() } } label: { Image(systemName: "arrow.clockwise") }.buttonStyle(.plain).help("Refresh")
            }.padding(12)
            if !flat && s.connected {
                HStack(spacing: 6) {
                    TextField("Add a chore for today…", text: $s.draft)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit { submit() }
                    Button("Add") { submit() }
                        .disabled(s.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || s.adding)
                }.padding(.horizontal, 12).padding(.bottom, 8)
            }
            if !s.note.isEmpty { Text(s.note).font(.callout).foregroundStyle(.secondary).padding(.horizontal, 12).padding(.bottom, 6) }
            let list = Group {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(s.sections) { sec in
                        if !sec.items.isEmpty || sec.title == "Today" {
                            Text("\(sec.title)  \(sec.items.count)").font(.subheadline.bold()).padding(.top, 8).padding(.leading, 2)
                            if sec.items.isEmpty { Text("Nothing due today. Nice.").font(.callout).foregroundStyle(.secondary).padding(.leading, 2) }
                            ForEach(sec.items) { Row(it: $0, s: s) }
                        }
                    }
                }.padding(.horizontal, 12).padding(.bottom, 12)
            }
            if flat { list } else { ScrollView { list } }
            Divider()
            HStack {
                Button("Open app") { NSWorkspace.shared.open(URL(string: SITE + "#chores")!) }.buttonStyle(.link)
                Spacer()
                Button("Quit") { NSApp.terminate(nil) }.buttonStyle(.link)
            }.padding(10)
        }
        .frame(width: flat ? 380 : nil, height: flat ? 540 : nil)
        .frame(maxWidth: flat ? nil : .infinity, maxHeight: flat ? nil : .infinity)
    }
}

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    let store = Store()
    let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    let pop = NSPopover()
    var bag = Set<AnyCancellable>()

    func applicationWillFinishLaunching(_ n: Notification) {
        NSAppleEventManager.shared().setEventHandler(self, andSelector: #selector(url(_:reply:)), forEventClass: 0x4755524C, andEventID: 0x4755524C)
    }
    func applicationDidFinishLaunching(_ n: Notification) {
        let hc = NSHostingController(rootView: TodayView(s: store))
        hc.sizingOptions = []
        let initialSize = NSSize(width: 380, height: 540)
        hc.preferredContentSize = initialSize
        pop.contentSize = initialSize
        pop.contentViewController = hc
        pop.behavior = .transient
        item.button?.target = self; item.button?.action = #selector(toggle)
        item.button?.title = "✓"
        store.$sections.sink { [weak self] _ in DispatchQueue.main.async { self?.refreshTitle() } }.store(in: &bag)
        Task { await store.load() }
        Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [store] _ in Task { @MainActor in await store.load() } }
        // Test hook: draw the popover to a PNG without needing a screen.
        if let i = CommandLine.arguments.firstIndex(of: "--render"), i + 1 < CommandLine.arguments.count {
            let path = CommandLine.arguments[i + 1]
            Task { @MainActor in
                await store.load()
                if let j = CommandLine.arguments.firstIndex(of: "--check"), j + 1 < CommandLine.arguments.count {
                    await store.load(post: ["id": CommandLine.arguments[j + 1], "priv": false, "action": "check"])
                }
                let r = ImageRenderer(content: TodayView(s: store, flat: true).environment(\.colorScheme, CommandLine.arguments.contains("--dark") ? .dark : .light))
                r.scale = 2
                if let img = r.nsImage, let t = img.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: path)) }
                exit(0)
            }
        }
        if CommandLine.arguments.contains("--show") { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.toggle() } }
    }
    @MainActor func refreshTitle() { item.button?.title = store.connected ? "✓ \(store.count)" : "✓" }
    @objc func toggle() {
        guard let b = item.button else { return }
        if pop.isShown { pop.performClose(nil); return }
        let screenH = (b.window?.screen ?? NSScreen.main)?.visibleFrame.height ?? 600
        let size = NSSize(width: 380, height: min(540, max(240, screenH - 24)))
        pop.contentSize = size
        pop.contentViewController?.preferredContentSize = size
        Task { await store.load() }
        pop.show(relativeTo: b.bounds, of: b, preferredEdge: .minY)
        pop.contentViewController?.view.window?.makeKey()
        NSApp.activate(ignoringOtherApps: true)
    }
    @objc func url(_ e: NSAppleEventDescriptor, reply: NSAppleEventDescriptor) {
        guard let s = e.paramDescriptor(forKeyword: AEKeyword(keyDirectObject))?.stringValue, let u = URLComponents(string: s),
              let key = u.queryItems?.first(where: { $0.name == "key" })?.value, key.count > 20 else { return }
        saveKey(key)
        Task { @MainActor in await store.load(); toggle() }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = AppDelegate()
    app.delegate = delegate
    app.setActivationPolicy(.accessory)
    app.run()
}
