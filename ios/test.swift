// Test van de Swift-kern: swiftc Core.swift main.swift
import Foundation
var failed = 0
func check(_ ok: Bool, _ name: String) { print(ok ? "ok   \(name)" : "FOUT \(name)"); if !ok { failed += 1 } }
func bytes(_ h: String) -> [UInt8] { stride(from: 0, to: h.count, by: 2).map { UInt8(h.dropFirst($0).prefix(2), radix: 16)! } }
func meta(_ k: UInt8, _ n: Int = 0, _ t: UInt8 = 0) -> [UInt8] { var b = [UInt8](repeating: 0, count: 24); b[0] = Pkt.meta; b[2] = k; b[9] = UInt8(n); b[13] = t; return b }
let rec = [Pkt.hist, 24] + [UInt8](repeating: 1, count: 90)

check(hexString(buildFrame([0x23, 0x46, 0x16, 0])) == "aa0800a823461600699b4cfb", "commando gelijk aan opname")
let raw = bytes("aa1c00ab311802f65c70668040430000002e470100040000000000007f873cf3"), r = Reassembler()
var got: [[UInt8]] = []; for x in [1, 0xaa, 2] + raw + raw { got += r.feed([x]) }
check(got.count == 2 && u32(got[0], 9) == 0x43, "frames uit losse bytes met ruis")

final class Rig {
    let s = Syncer(); var sent: [(UInt8, [UInt8])] = [], log: [String] = [], timers: [(Double, () -> Void)] = [], end: Result<Int, SyncError>?, broken = false
    init() { s.send = { [unowned self] in sent.append(($0, $1)); if $0 == Cmd.historyResult { log.append("ack") } }
        s.save = { [unowned self] _, _ in if broken { throw CocoaError(.fileWriteOutOfSpace) }; log.append("save") }
        s.after = { [unowned self] in timers.append(($0, $1)) }; s.onEnd = { [unowned self] in end = $0 } }
    var acks: Int { sent.filter { $0.0 == Cmd.historyResult }.count }
    func fire(_ d: Double) { let t = timers.filter { $0.0 == d }; timers.removeAll { $0.0 == d }; t.forEach { $0.1() } }
    func burst(_ n: Int, _ t: UInt8, expect: Int? = nil) { s.receive(meta(1)); for _ in 0..<n { s.receive(rec) }; s.receive(meta(2, expect ?? n, t)) }
}
do { let g = Rig(); g.s.start(); g.burst(5, 1); g.burst(3, 2); g.s.receive(meta(2, 3, 2)); g.s.receive(meta(3))
    var n = 0; if case .success(let x)? = g.end { n = x }
    check(n == 8 && g.log == ["save", "ack", "save", "ack"], "eerst opslaan, dan bevestigen; herhaald einde genegeerd")
    check(g.sent[1].1 == [1, 1, 0, 0, 0, 0, 0, 0, 0], "bevestigt met de juiste code") }
do { let g = Rig(); g.broken = true; g.s.start(); g.burst(5, 1); var bad = false; if case .failure? = g.end { bad = true }; check(bad && g.acks == 0, "geen bevestiging als opslaan mislukt") }
do { let g = Rig(); g.s.start(); g.s.receive(meta(1)); g.s.receive(rec); g.s.markDamaged(); g.s.receive(meta(2, 1, 1)); let none = g.acks == 0; g.fire(0.8); g.burst(1, 1); g.s.receive(meta(3)); check(none && g.acks == 1 && g.end != nil, "beschadigde reeks opnieuw gevraagd") }
do { let g = Rig(); g.s.start(); g.burst(4, 1, expect: 5); let none = g.acks == 0; g.fire(0.8); g.burst(4, 1, expect: 5); check(none && g.acks == 1, "zelfde tekort na herhaling geaccepteerd") }
do { let g = Rig(); g.s.start(); for _ in 0..<4 { g.fire(15); g.fire(0.8) }; var bad = false; if case .failure? = g.end { bad = true }; check(bad && !g.s.active, "stopt na vier keer stilte") }
do { let g = Rig(); g.s.start(); g.burst(2, 1); g.s.linkLost(); g.burst(2, 2); check(g.acks == 1 && !g.s.active, "wegvallende verbinding stopt") }
check(hexString(buildFrame([0x23, 0x6d, Cmd.setAlarm] + alarmPayload(0x666536d0))) == "aa100057236d4201d036656600000000f62deb81", "wekker gelijk aan opname")
do { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "Europe/Amsterdam")!
    func at(_ d: Int, _ h: Int) -> Date { c.date(from: DateComponents(year: 2026, month: 12, day: d, hour: h))! }
    let a = Alarm(on: true, minute: 420, window: 30, days: [1, 2, 3, 4, 5])
    check(a.next(after: at(18, 8), c) == at(21, 7) && a.next(after: at(18, 6), c) == at(18, 7) && Alarm(on: false, minute: 420, window: 0, days: [1]).next(after: at(18, 6), c) == nil, "volgende wektijd slaat weekend over") }
do { var deep = LightSleep(), light = LightSleep(), early = false, woke = -1
    for s in 0..<1800 { if deep.feed(50 + s % 3, at: Double(s)) { early = true } }
    for s in 0..<1800 where woke < 0 { if light.feed(s < 900 ? 50 : 57, at: Double(s)) { woke = s } }
    check(!early && woke >= 900 && woke < 1080, "slim wekken wacht op lichte slaap") }
do { let d = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString), i = try Inbox(d); try i.save([rec, rec], "ab"); try i.save([rec], "cd"); let l = i.list()
    let size = try Data(contentsOf: i.file(l[0])).count; i.drop([l[0]]); check(l.count == 2 && size == 2 * (rec.count + 2) && i.list() == [l[1]], "wachtrij op schijf") }
exit(failed == 0 ? 0 : 1)
