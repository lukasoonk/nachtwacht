import UIKit
import WebKit

@main final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool { Planner.start(); BandLink.shared.resume(); return true }
    func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let c = UISceneConfiguration(name: nil, sessionRole: s.role); c.delegateClass = SceneDelegate.self; return c
    }
}
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let s = scene as? UIWindowScene else { return }
        window = UIWindow(windowScene: s); window?.rootViewController = WebController(); window?.makeKeyAndVisible()
    }
}

// Levert de meegebakken interface en de wachtende metingen aan de webweergave.
final class Files: NSObject, WKURLSchemeHandler {
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        guard let u = t.request.url else { return }
        let path = u.path.isEmpty || u.path == "/" ? "/index.html" : u.path
        let web = Bundle.main.bundleURL.appendingPathComponent("web").standardizedFileURL
        let file = path.hasPrefix("/pending/") ? BandLink.shared.inbox.file(path) : web.appendingPathComponent(path).standardizedFileURL
        let allowed = path.hasPrefix("/pending/") || file.path.hasPrefix(web.path + "/")
        guard allowed, let d = try? Data(contentsOf: file) else {
            t.didReceive(HTTPURLResponse(url: u, statusCode: 404, httpVersion: nil, headerFields: nil)!); t.didFinish(); return
        }
        let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "svg": "image/svg+xml", "webmanifest": "application/manifest+json"]
        t.didReceive(HTTPURLResponse(url: u, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": types[file.pathExtension] ?? "application/octet-stream", "Content-Length": "\(d.count)", "Cache-Control": "no-store"])!)
        t.didReceive(d); t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}

final class WebController: UIViewController, WKScriptMessageHandlerWithReply, WKUIDelegate, WKNavigationDelegate {
    private let tapper = UISelectionFeedbackGenerator()
    private var web: WKWebView!, share: FileHandle?, shareURL: URL?
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override func viewDidLoad() {
        super.viewDidLoad()
        let ground = UIColor(red: 14 / 255, green: 21 / 255, blue: 19 / 255, alpha: 1), c = WKWebViewConfiguration()
        c.setURLSchemeHandler(Files(), forURLScheme: "nachtwacht")
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "band")
        web = WKWebView(frame: view.bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]; web.uiDelegate = self; web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never; web.isOpaque = false
        view.backgroundColor = ground; web.backgroundColor = ground; web.scrollView.backgroundColor = ground
        view.addSubview(web)
        BandLink.shared.emit = { [weak self] type, value in
            guard let d = try? JSONSerialization.data(withJSONObject: value), let s = String(data: d, encoding: .utf8) else { return }
            self?.web.evaluateJavaScript("window.nachtwachtNative?.('\(type)',\(s))")
        }
        web.load(URLRequest(url: URL(string: "nachtwacht://app/" + (ProcessInfo.processInfo.arguments.contains("voorbeeld") ? "?voorbeeld" : "") + (ProcessInfo.processInfo.arguments.first { $0.hasPrefix("#") } ?? ""))!))
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard let b = m.body as? [String: Any], let op = b["op"] as? String else { return reply(nil, "Onbekende opdracht") }
        let link = BandLink.shared
        switch op {
        case "status": reply(link.status, nil)
        case "connect": link.connect { e in if let e { reply(nil, e) } else { reply(link.status, nil) } }
        case "disconnect": link.disconnect(); reply(true, nil)
        case "live": link.live(b["on"] as? Bool ?? false); reply(true, nil)
        case "buzz": link.buzz(); reply(true, nil)
        case "sync": link.sync { r in switch r { case .success(let n): reply(n, nil); case .failure(let e): reply(nil, e.message) } }
        case "plan": Planner.set(b["plan"] as? [String: Any] ?? [:]); link.arm(); reply(true, nil)
        case "notify": Planner.ask { reply($0, nil) }
        case "tap": tapper.selectionChanged(); reply(true, nil)
        case "awake": UIApplication.shared.isIdleTimerDisabled = b["on"] as? Bool ?? false; reply(true, nil)
        case "pending": reply(link.inbox.list(), nil)
        case "drop": link.inbox.drop(b["names"] as? [String] ?? []); reply(true, nil)
        case "share": do { try shareStep(b); reply(true, nil) } catch { reply(nil, "Back-up maken lukte niet.") }
        default: reply(nil, "Onbekende opdracht")
        }
    }
    // De back-up komt in stukken binnen, zodat ook maanden aan metingen passen.
    private func shareStep(_ b: [String: Any]) throws {
        if let name = b["start"] as? String {
            let u = FileManager.default.temporaryDirectory.appendingPathComponent((name as NSString).lastPathComponent)
            try Data().write(to: u); share = try FileHandle(forWritingTo: u); shareURL = u
        }
        if let part = b["part"] as? String { try share?.write(contentsOf: Data(part.utf8)) }
        if b["end"] != nil, let u = shareURL {
            try share?.close(); share = nil
            let v = UIActivityViewController(activityItems: [u], applicationActivities: nil)
            v.popoverPresentationController?.sourceView = view
            v.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            present(v, animated: true)
        }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: t, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Annuleren", style: .cancel) { _ in done(false) })
        a.addAction(UIAlertAction(title: "Verwijderen", style: .destructive) { _ in done(true) })
        present(a, animated: true)
    }
}
