// Protocol en synchronisatie, los van Bluetooth zodat het op een Mac te testen is.
import Foundation

enum Pkt { static let cmd: UInt8 = 0x23, resp: UInt8 = 0x24, live: UInt8 = 0x28, hist: UInt8 = 0x2f, event: UInt8 = 0x30, meta: UInt8 = 0x31, log: UInt8 = 0x32 }
enum Cmd { static let liveHr: UInt8 = 0x03, setClock: UInt8 = 0x0a, getClock: UInt8 = 0x0b, abort: UInt8 = 0x14, sendHistory: UInt8 = 0x16, setAlarm: UInt8 = 0x42, disableAlarm: UInt8 = 0x45, historyResult: UInt8 = 0x17, battery: UInt8 = 0x1a, hello: UInt8 = 0x23, buzz: UInt8 = 0x4f }

func crc8(_ b: ArraySlice<UInt8>) -> UInt8 {
    var c: UInt8 = 0
    for x in b { c ^= x; for _ in 0..<8 { c = c & 0x80 != 0 ? (c << 1) ^ 7 : c << 1 } }
    return c
}
private let table32: [UInt32] = (0..<256).map { n in var c = UInt32(n); for _ in 0..<8 { c = c & 1 != 0 ? 0xedb88320 ^ (c >> 1) : c >> 1 }; return c }
func crc32(_ b: ArraySlice<UInt8>) -> UInt32 {
    var c: UInt32 = 0xffffffff
    for x in b { c = table32[Int((c ^ UInt32(x)) & 255)] ^ (c >> 8) }
    return ~c
}
func le32(_ v: UInt32) -> [UInt8] { [UInt8(v & 255), UInt8((v >> 8) & 255), UInt8((v >> 16) & 255), UInt8(v >> 24)] }
func u32(_ b: [UInt8], _ i: Int) -> UInt32 { UInt32(b[i]) | UInt32(b[i + 1]) << 8 | UInt32(b[i + 2]) << 16 | UInt32(b[i + 3]) << 24 }
func hexString(_ b: [UInt8]) -> String { b.map { String(format: "%02x", $0) }.joined() }

func buildFrame(_ inner: [UInt8]) -> [UInt8] {
    let body = inner + [UInt8](repeating: 0, count: (4 - inner.count % 4) % 4), n = body.count + 4
    let len = [UInt8(n & 255), UInt8(n >> 8)]
    return [0xaa] + len + [crc8(len[...])] + body + le32(crc32(body[...]))
}

final class Reassembler {
    private var buf: [UInt8] = []
    private(set) var lost = 0
    func reset() { buf = [] }
    func feed(_ chunk: [UInt8]) -> [[UInt8]] {
        buf += chunk
        var at = 0, out: [[UInt8]] = []
        func skip() { lost += 1; at = buf[(at + 1)...].firstIndex(of: 0xaa) ?? buf.count }
        while buf.count - at >= 4 {
            let n = Int(buf[at + 1]) | Int(buf[at + 2]) << 8
            guard buf[at] == 0xaa, n >= 8, n <= 4096, crc8(buf[(at + 1)..<(at + 3)]) == buf[at + 3] else { skip(); continue }
            if buf.count - at < n + 4 { break }
            let inner = buf[(at + 4)..<(at + n)]
            if crc32(inner) == u32(buf, at + n) { out.append(Array(inner)); at += n + 4 } else { skip() }
        }
        buf.removeFirst(at)
        return out
    }
}

// Wektijd zoals de echte app hem stuurt: versie 1, tijd, geen fracties, standaard trilling.
func alarmPayload(_ ts: UInt32) -> [UInt8] { [1] + le32(ts) + [0, 0, 0, 0] }

struct Alarm: Equatable {
    var on = false, minute = 420, window = 0, days: Set<Int> = [] // 0 = zondag, net als in de interface
    func next(after now: Date, _ cal: Calendar = .current) -> Date? {
        guard on, !days.isEmpty else { return nil }
        for i in 0..<8 {
            guard let day = cal.date(byAdding: .day, value: i, to: cal.startOfDay(for: now)), let at = cal.date(bySettingHour: minute / 60, minute: minute % 60, second: 0, of: day) else { continue }
            if at > now, days.contains(cal.component(.weekday, from: at) - 1) { return at }
        }
        return nil
    }
}

// Slim wekken: diepe slaap herken je aan een lage, vlakke hartslag. Stijgt die, dan slaap je licht en word je makkelijker wakker.
struct LightSleep {
    private var minutes: [(Int, Double, Int)] = []
    mutating func feed(_ hr: Int, at t: TimeInterval) -> Bool {
        guard hr > 0 else { return false }
        let m = Int(t / 60)
        if minutes.last?.0 == m { minutes[minutes.count - 1].1 += Double(hr); minutes[minutes.count - 1].2 += 1 } else { minutes.append((m, Double(hr), 1)) }
        let full = minutes.dropLast().map { $0.1 / Double($0.2) }
        guard full.count >= 6 else { return false }
        return full.suffix(2).allSatisfy { $0 >= full.dropLast(2).min()! + 4 }
    }
}

struct SyncError: Error { let message: String; var retry = false }

// Haalt het geheugen van de band op. Bevestigen betekent dat de band wist, dus altijd eerst opslaan.
final class Syncer {
    var send: (UInt8, [UInt8]) -> Void = { _, _ in }
    var save: ([[UInt8]], String) throws -> Void = { _, _ in }
    var after: (Double, @escaping () -> Void) -> Void = { _, _ in }
    var onBatch: (Int) -> Void = { _ in }
    var onEnd: (Result<Int, SyncError>) -> Void = { _ in }
    private(set) var active = false
    private var frames: [[UInt8]] = [], count = 0, saved = 0, attempt = 0, turn = 0, open = false, damaged = false, paused = false
    private var shortfalls: [String: Int] = [:]

    func start() {
        guard !active else { return }
        active = true; saved = 0; attempt = 0; shortfalls = [:]; request()
    }
    private func request() { paused = false; open = false; damaged = false; frames = []; count = 0; touch(); send(Cmd.sendHistory, [0]) }
    private func touch() {
        turn += 1; let mine = turn
        after(15) { [weak self] in guard let s = self, s.active, s.turn == mine else { return }; s.fail(SyncError(message: "De band stuurt niets meer. Houd hem dichtbij en probeer het opnieuw.", retry: true)) }
    }
    func markDamaged() { if active { damaged = true } }
    func linkLost() { if active { finish(.failure(SyncError(message: "De verbinding viel weg. Wat al binnen was, is bewaard."))) } }
    private func finish(_ r: Result<Int, SyncError>) { active = false; turn += 1; frames = []; onEnd(r) }
    func fail(_ e: SyncError) {
        guard active else { return }
        guard e.retry, attempt < 3 else { return finish(.failure(e)) }
        attempt += 1; turn += 1; paused = true; let mine = turn
        send(Cmd.abort, [0])
        after(0.8) { [weak self] in guard let s = self, s.active, s.turn == mine else { return }; s.request() }
    }
    func receive(_ b: [UInt8]) {
        guard active, !paused, let kind = b.first else { return }
        switch kind {
        case Pkt.hist: touch(); count += 1; frames.append(b)
        case Pkt.event, Pkt.log: touch(); count += 1
        case Pkt.meta where b.count >= 3: touch(); marker(b)
        default: break
        }
    }
    private func marker(_ b: [UInt8]) {
        switch b[2] {
        case 1: open = true; damaged = false; frames = []; count = 0
        case 3: finish(.success(saved))
        case 2 where open && b.count >= 21:
            open = false
            let expected = Int(u32(b, 9)), token = Array(b[13..<21]), id = hexString(token)
            if damaged { return fail(SyncError(message: "Er ging onderweg data verloren. Leg de band dichter bij je telefoon.", retry: true)) }
            // Exact hetzelfde tekort na opnieuw vragen: de band telt anders, er is niets kwijt.
            if count < expected, shortfalls[id] != count { shortfalls[id] = count; return fail(SyncError(message: "Een reeks kwam onvolledig binnen. Probeer het opnieuw.", retry: true)) }
            do { if !frames.isEmpty { try save(frames, id) } }
            catch { return fail(SyncError(message: "Opslaan lukte niet. Maak ruimte vrij op je iPhone.")) }
            saved += frames.count; frames = []
            onBatch(saved)
            send(Cmd.historyResult, [1] + token)
        default: break
        }
    }
}

// Opgehaalde reeksen wachten hier tot de interface ze heeft verwerkt.
final class Inbox {
    let dir: URL
    private var n = 0
    init(_ dir: URL) throws { self.dir = dir; try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) }
    func save(_ frames: [[UInt8]], _ id: String) throws {
        var d = Data()
        for f in frames { d.append(UInt8(f.count & 255)); d.append(UInt8(f.count >> 8)); d.append(contentsOf: f) }
        n += 1
        let name = String(format: "%014.0f-%06d-", Date().timeIntervalSince1970 * 1000, n) + id, tmp = dir.appendingPathComponent(name + ".tmp")
        guard FileManager.default.createFile(atPath: tmp.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
        let h = try FileHandle(forWritingTo: tmp)
        try h.write(contentsOf: d); try h.synchronize(); try h.close() // Echt op schijf, niet alleen in het geheugen.
        try FileManager.default.moveItem(at: tmp, to: dir.appendingPathComponent(name + ".bin"))
    }
    func list() -> [String] { ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasSuffix(".bin") }.sorted() }
    func file(_ name: String) -> URL { dir.appendingPathComponent((name as NSString).lastPathComponent) }
    func drop(_ names: [String]) { for n in names where n.hasSuffix(".bin") { try? FileManager.default.removeItem(at: file(n)) } }
}
