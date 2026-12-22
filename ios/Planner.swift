// Wekker, meldingen en geldigheid van de app. Alles lokaal, zonder server.
import UserNotifications
import Foundation

enum Planner {
    private static let prefs = UserDefaults.standard, center = UNUserNotificationCenter.current()
    private static let show = Foreground()
    private(set) static var alarm = Alarm()
    private static var notify: [String: Any] = [:]

    // Staat in het profiel waarmee Sideloadly de app ondertekent.
    static let expires: Date? = {
        guard let u = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"), let d = try? Data(contentsOf: u),
              let a = d.range(of: Data("<?xml".utf8)), let b = d.range(of: Data("</plist>".utf8), in: a.lowerBound..<d.endIndex),
              let p = try? PropertyListSerialization.propertyList(from: d[a.lowerBound..<b.upperBound], format: nil) as? [String: Any] else { return nil }
        return p["ExpirationDate"] as? Date
    }()

    static func start() { center.delegate = show; read(prefs.dictionary(forKey: "plan") ?? [:]); schedule() }
    static func set(_ p: [String: Any]) {
        let clean = strip(p); guard !NSDictionary(dictionary: clean).isEqual(to: prefs.dictionary(forKey: "plan") ?? [:]) else { return }
        prefs.set(clean, forKey: "plan"); read(clean); schedule()
    }
    private static func strip(_ d: [String: Any]) -> [String: Any] { // UserDefaults kan geen lege JSON-waarden bewaren.
        d.compactMapValues { $0 is NSNull ? nil : ($0 as? [String: Any]).map(strip) ?? $0 }
    }
    private static func read(_ p: [String: Any]) {
        let a = p["alarm"] as? [String: Any] ?? [:]; notify = p["notify"] as? [String: Any] ?? [:]
        alarm = Alarm(on: a["on"] as? Bool ?? false, minute: a["minute"] as? Int ?? 420, window: a["window"] as? Int ?? 0, days: Set(a["days"] as? [Int] ?? []))
    }
    static func ask(_ done: @escaping (Bool) -> Void) { center.requestAuthorization(options: [.alert, .sound]) { ok, _ in DispatchQueue.main.async { done(ok) } } }

    private static func add(_ id: String, _ title: String, _ body: String, _ trigger: UNNotificationTrigger?) {
        let c = UNMutableNotificationContent(); c.title = title; c.body = body; c.sound = .default
        center.add(UNNotificationRequest(identifier: id, content: c, trigger: trigger))
    }
    private static func daily(_ minute: Int, weekday: Int? = nil) -> UNCalendarNotificationTrigger {
        var d = DateComponents(); d.hour = minute / 60; d.minute = minute % 60; d.weekday = weekday.map { $0 + 1 }
        return UNCalendarNotificationTrigger(dateMatching: d, repeats: true)
    }
    private static func schedule() {
        center.removePendingNotificationRequests(withIdentifiers: ["morning", "bed", "expiry"] + (0..<7).map { "alarm\($0)" })
        func on(_ k: String) -> Bool { notify[k] as? Bool ?? false }
        if on("morning") { add("morning", "Goedemorgen", "Bekijk hoe je bent hersteld.", daily(notify["morningMinute"] as? Int ?? 480)) }
        if on("bed"), let m = notify["bedMinute"] as? Int { add("bed", "Bijna bedtijd", "Over een half uur is het tijd om te gaan slapen.", daily(m)) }
        if on("expiry"), let e = expires { let left = e.timeIntervalSinceNow - 86400; if left > 60 { add("expiry", "Nachtwacht verloopt morgen", "Verbind je iPhone met je pc, dan vernieuwt Sideloadly de app.", UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)) } }
        // Vangnet naast het trillen, voor als de band leeg is of af lag.
        if alarm.on { for d in alarm.days { add("alarm\(d)", "Wakker worden", "Het is tijd om op te staan.", daily(alarm.minute, weekday: d)) } }
    }
    static func awake() { add("woke", "Goedemorgen", "Je slaapt licht, een goed moment om op te staan.", nil) }
    static func battery(_ p: Double, charging: Bool) {
        if charging || p > 30 { prefs.set(false, forKey: "low"); return }
        guard p < 20, notify["battery"] as? Bool ?? false, !prefs.bool(forKey: "low") else { return }
        prefs.set(true, forKey: "low"); add("battery", "Je band is bijna leeg", "Nog \(Int(p))%. Leg hem even op de lader.", nil)
    }
}
private final class Foreground: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .sound]) }
}
