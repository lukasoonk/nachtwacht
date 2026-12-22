// Verbinding met de band. iOS wekt de app bij elk bericht van de band, ook op de achtergrond.
import CoreBluetooth
import UIKit

private func id(_ n: Int) -> CBUUID { CBUUID(string: "6108000\(n)-8d6d-82b8-614a-1c8cb0f8dcc6") }

final class BandLink: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
    static let shared = BandLink()
    typealias Done = (String?) -> Void // nil is gelukt, anders een melding
    var emit: (String, Any) -> Void = { _, _ in }
    let inbox: Inbox
    private let prefs = UserDefaults.standard, syncer = Syncer()
    private var central: CBCentralManager?, band: CBPeripheral?, tx: CBCharacteristic?
    private var parsers: [CBUUID: Reassembler] = [:]
    private var queue: [([UInt8], ((Error?) -> Void)?)] = [], writing = false, seq: UInt8 = 0, epoch = 0
    private var connectWaiters: [Done] = [], syncWaiters: [(Result<Int, SyncError>) -> Void] = []
    private var found: [UUID: (CBPeripheral, Int)] = [:], scanning = false, ready = false, clockTries = 0, liveOn = false, lastTry = Date.distantPast
    private var wake = LightSleep(), waking = false, lastArm = Date.distantPast
    private(set) var state: [String: Any] = ["connected": false]

    private var savedId: UUID? { get { prefs.string(forKey: "band").flatMap(UUID.init) } set { prefs.set(newValue?.uuidString, forKey: "band") } }
    private var lastSync: Date { get { prefs.object(forKey: "lastSync") as? Date ?? .distantPast } set { prefs.set(newValue, forKey: "lastSync") } }
    private var autoSync: Bool { get { prefs.bool(forKey: "auto") } set { prefs.set(newValue, forKey: "auto") } }

    override init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        inbox = try! Inbox(base.appendingPathComponent("pending"))
        super.init()
        syncer.send = { [weak self] op, p in self?.send(op, p) { e in if e != nil { self?.syncer.fail(SyncError(message: "De band reageerde niet. Probeer het opnieuw.", retry: true)) } } }
        syncer.save = { [inbox] f, id in try inbox.save(f, id) }
        syncer.after = { s, f in DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }
        syncer.onBatch = { [weak self] n in self?.emit("batch", ["saved": n]) }
        syncer.onEnd = { [weak self] r in
            guard let s = self else { return }
            if case .success(let n) = r { s.lastSync = Date(); s.note(n) }
            let w = s.syncWaiters; s.syncWaiters = []; w.forEach { $0(r) }
            if s.liveOn || s.waking { s.send(Cmd.liveHr, [1]) }
        }
    }
    // Alleen starten als er al een band is; anders verschijnt de Bluetooth-vraag te vroeg.
    func resume() { if savedId != nil { startCentral() } }
    private func startCentral() { if central == nil { central = CBCentralManager(delegate: self, queue: .main, options: [CBCentralManagerOptionRestoreIdentifierKey: "nachtwacht.band"]) } }
    private func set(_ p: [String: Any]) { state.merge(p) { $1 }; emit("state", status) }
    var status: [String: Any] {
        var s = state; s["wanted"] = savedId != nil; s["log"] = prefs.array(forKey: "log") ?? []
        if let e = Planner.expires { s["expires"] = e.timeIntervalSince1970 }
        let at = prefs.double(forKey: "armed"); if at > 0 { s["alarmAt"] = at; s["alarmOk"] = prefs.bool(forKey: "armedOk") }
        return s
    }
    // Logboek, zodat je kunt zien dat bijwerken op de achtergrond echt gebeurt.
    private func note(_ n: Int) {
        let row: [String: Any] = ["t": Int(Date().timeIntervalSince1970), "n": n, "bg": UIApplication.shared.applicationState != .active]
        prefs.set(Array(([row] + (prefs.array(forKey: "log") as? [[String: Any]] ?? [])).prefix(12)), forKey: "log"); set([:])
    }

    // MARK: Wekker
    // De band bewaart één wektijd en trilt dan zelf. Hier wordt steeds de eerstvolgende klaargezet.
    func arm() {
        guard ready else { return }
        let at = Planner.alarm.next(after: Date())?.timeIntervalSince1970 ?? 0, was = prefs.double(forKey: "armed")
        // Net afgegaan: de band trilt misschien nog, dus even afblijven. De volgende komt vanzelf.
        if was > 0, (0..<120).contains(Date().timeIntervalSince1970 - was) { return }
        // Geen bevestiging gekregen: hooguit elke tien minuten opnieuw proberen.
        if at == was, at == 0 || prefs.bool(forKey: "armedOk") || Date().timeIntervalSince(lastArm) < 600 { return }
        lastArm = Date()
        if at > 0 { prefs.set(at, forKey: "armed"); prefs.set(false, forKey: "armedOk"); send(Cmd.setAlarm, alarmPayload(UInt32(at))) }
        else if was > 0 { send(Cmd.disableAlarm, [1]) { [prefs] e in if e == nil { prefs.set(0, forKey: "armed") } } }
        set([:])
    }
    // Loopt mee met elk bericht van de band, dus ook als de telefoon vergrendeld is.
    private func watchWindow() {
        let a = Planner.alarm, now = Date()
        guard ready, a.window > 0, let at = a.next(after: now), at.timeIntervalSince(now) <= Double(a.window * 60), prefs.double(forKey: "woken") != at.timeIntervalSince1970 else {
            if waking { waking = false; if !liveOn && !syncer.active { send(Cmd.liveHr, [0]) } }
            return
        }
        if !waking, !syncer.active { waking = true; wake = LightSleep(); send(Cmd.liveHr, [1]) }
    }
    private func wakeNow() {
        guard let at = Planner.alarm.next(after: Date()) else { return }
        prefs.set(at.timeIntervalSince1970, forKey: "woken")
        for i in 0..<4 { DispatchQueue.main.asyncAfter(deadline: .now() + Double(i) * 2) { [weak self] in self?.buzz() } }
        Planner.awake() // De wektijd op de band blijft staan als vangnet, voor als je hier doorheen slaapt.
        watchWindow()
    }

    // MARK: Opdrachten vanuit de interface
    func connect(_ done: @escaping Done) {
        if ready { return done(nil) }
        connectWaiters.append(done)
        if connectWaiters.count > 1 { return }
        startCentral()
        let mine = epoch
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { [weak self] in guard let s = self, !s.ready, s.epoch == mine else { return }; s.stopScan(); s.settle("De band is niet bereikbaar. Zet hem in koppelmodus en houd hem dichtbij.") }
        if central?.state == .poweredOn { begin(manual: true) } else if let s = central?.state, s != .unknown, s != .resetting { settle(problem(s)) }
    }
    func disconnect() {
        savedId = nil; autoSync = false; liveOn = false; stopScan()
        if let b = band { central?.cancelPeripheralConnection(b) }
        band = nil; down()
    }
    func live(_ on: Bool) { liveOn = on; if ready && !syncer.active { send(Cmd.liveHr, [on || waking ? 1 : 0]) } }
    func buzz() { if ready { send(Cmd.buzz, [2, 0, 0, 0, 0]) } }
    func sync(_ done: @escaping (Result<Int, SyncError>) -> Void) {
        guard ready else { return done(.failure(SyncError(message: "De band is niet verbonden."))) }
        syncWaiters.append(done); autoSync = true; lastTry = Date(); syncer.start()
    }
    // De band meldt zich ongeveer elke minuut; dat is het moment om op de achtergrond bij te werken.
    private func syncIfDue() {
        guard ready, autoSync, !syncer.active, !waking, Date().timeIntervalSince(lastSync) > 900, Date().timeIntervalSince(lastTry) > 300 else { return }
        lastTry = Date(); syncer.start()
    }

    // MARK: Verbinden
    private func problem(_ s: CBManagerState) -> String {
        switch s {
        case .unauthorized: return "Nachtwacht mag geen Bluetooth gebruiken. Zet dat aan bij Instellingen > Apps > Nachtwacht."
        case .unsupported: return "Dit toestel ondersteunt geen Bluetooth."
        default: return "Bluetooth staat uit. Zet het aan en probeer het opnieuw."
        }
    }
    private func settle(_ e: String?) { epoch += 1; let w = connectWaiters; connectWaiters = []; w.forEach { $0(e) } }
    private func begin(manual: Bool) {
        if let b = band, b.state == .connected { b.delegate = self; b.discoverServices([id(1)]); return }
        if let u = savedId, let b = central?.retrievePeripherals(withIdentifiers: [u]).first { return attach(b) }
        guard manual, !scanning else { return }
        found = [:]; scanning = true
        for b in central?.retrieveConnectedPeripherals(withServices: [id(1)]) ?? [] { found[b.identifier] = (b, 0) }
        central?.scanForPeripherals(withServices: [id(1)])
        look(1)
    }
    private func look(_ n: Int) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            guard let s = self, s.scanning else { return }
            if s.found.isEmpty { return s.look(n + 1) }
            s.stopScan()
            let list = s.found.values.sorted { $0.1 > $1.1 }.map { $0.0 }
            if list.count == 1 { s.attach(list[0]) } else { s.choose(list) }
        }
    }
    private func stopScan() { if scanning { scanning = false; central?.stopScan() } }
    private func choose(_ list: [CBPeripheral]) {
        guard let top = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.windows.first?.rootViewController }).first else { return settle("Open de app en probeer het opnieuw.") }
        let a = UIAlertController(title: "Welke band is van jou?", message: nil, preferredStyle: .alert)
        for b in list { a.addAction(UIAlertAction(title: b.name ?? "WHOOP", style: .default) { [weak self] _ in self?.attach(b) }) }
        a.addAction(UIAlertAction(title: "Annuleren", style: .cancel) { [weak self] _ in self?.settle("Geen band gekozen.") })
        top.present(a, animated: true)
    }
    private func attach(_ b: CBPeripheral) { band = b; b.delegate = self; central?.connect(b) } // Zonder tijdslimiet: iOS verbindt zodra de band in de buurt is.
    private func down() {
        ready = false; waking = false; tx = nil; writing = false; let q = queue; queue = []
        parsers = [:]; syncer.linkLost() // Eerst stoppen, anders vraagt een afgemelde opdracht om een nieuwe poging.
        q.forEach { $0.1?(CBError(.peripheralDisconnected)) }
        set(["connected": false])
    }

    func centralManager(_ c: CBCentralManager, willRestoreState d: [String: Any]) {
        if let b = (d[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral])?.first(where: { $0.identifier == savedId }) { band = b; b.delegate = self }
    }
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        if c.state == .poweredOn { begin(manual: !connectWaiters.isEmpty) } else if c.state != .unknown && c.state != .resetting { stopScan(); down(); settle(problem(c.state)) } else { down() }
    }
    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) { found[p.identifier] = (p, rssi.intValue) }
    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) { p.discoverServices([id(1)]) }
    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { again(p) }
    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) { guard p == band else { return }; down(); again(p) }
    private func again(_ p: CBPeripheral) {
        guard p == band else { return }
        if savedId == p.identifier { central?.connect(p) } else { band = nil; settle("pairing") }
    }
    func peripheral(_ p: CBPeripheral, didDiscoverServices e: Error?) {
        guard let s = p.services?.first(where: { $0.uuid == id(1) }) else { central?.cancelPeripheralConnection(p); return }
        p.discoverCharacteristics([id(2), id(3), id(4), id(5)], for: s)
    }
    func peripheral(_ p: CBPeripheral, didModifyServices s: [CBService]) { p.discoverServices([id(1)]) }
    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        guard tx == nil else { return }
        for c in s.characteristics ?? [] { if c.uuid == id(2) { tx = c } else { parsers[c.uuid] = Reassembler(); p.setNotifyValue(true, for: c) } }
        pair(1)
    }
    // De eerste schrijfopdracht start zo nodig de versleutelde koppeling; iOS vraagt dan om toestemming.
    private func pair(_ n: Int) {
        send(Cmd.battery, []) { [weak self] e in
            guard let s = self, let b = s.band, b.state == .connected else { return }
            if e == nil { s.savedId = b.identifier; s.clockTries = 0; s.send(Cmd.hello, [0]); s.send(Cmd.getClock, [])
                DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.becomeReady() }
            } else if n < 3 { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if s.tx != nil { s.pair(n + 1) } } }
            else { s.savedId = nil; s.settle("pairing"); s.central?.cancelPeripheralConnection(b) }
        }
    }
    private func becomeReady() {
        guard !ready, tx != nil, let b = band else { return }
        ready = true; set(["connected": true, "name": b.name ?? "WHOOP"]); settle(nil)
        if liveOn { send(Cmd.liveHr, [1]) }
        arm(); watchWindow(); syncIfDue()
    }

    // MARK: Berichten
    private func send(_ op: UInt8, _ payload: [UInt8], _ done: ((Error?) -> Void)? = nil) { queue.append((buildFrame([Pkt.cmd, seq, op] + payload), done)); seq &+= 1; pump() }
    private func pump() {
        guard !writing, let f = queue.first, let b = band, let t = tx, b.state == .connected else { return }
        writing = true; b.writeValue(Data(f.0), for: t, type: .withResponse)
    }
    func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
        guard writing, !queue.isEmpty else { return }
        let f = queue.removeFirst(); writing = false; f.1?(error); pump()
    }
    func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        guard let v = c.value, let r = parsers[c.uuid] else { return }
        let before = r.lost, frames = r.feed([UInt8](v))
        if r.lost != before { syncer.markDamaged() }
        frames.forEach(receive)
    }
    private func receive(_ b: [UInt8]) {
        syncer.receive(b)
        switch b.first {
        case Pkt.live:
            emit("live", b.map(Int.init))
            if waking { if b.count > 8, wake.feed(Int(b[8]), at: Date().timeIntervalSince1970) { wakeNow() } else { watchWindow() } }
        case Pkt.resp where b.count >= 5: response(b)
        case Pkt.event where b.count >= 4: event(b); arm(); watchWindow(); syncIfDue()
        default: break
        }
    }
    private func response(_ b: [UInt8]) {
        if b[2] == Cmd.battery, b.count >= 7 { let p = Double(Int(b[5]) | Int(b[6]) << 8) / 10; if p <= 100 { set(["battery": p]); Planner.battery(p, charging: state["charging"] as? Bool ?? false) } }
        if b[2] == Cmd.getClock, b.count >= 9 {
            let now = Date().timeIntervalSince1970, off = abs(Double(u32(b, 5)) - now)
            if off < 30 || clockTries > 0 { set(["clockProblem": off >= 30]); becomeReady(); return }
            clockTries += 1 // Zonder goede klok geeft de band zijn geschiedenis niet vrij.
            send(Cmd.setClock, le32(UInt32(now)) + le32(UInt32(now.truncatingRemainder(dividingBy: 1) * 32768))); send(Cmd.getClock, [])
        }
    }
    private func event(_ b: [UInt8]) {
        switch Int(b[2]) | Int(b[3]) << 8 {
        case 3 where b.count >= 24: let p = Double(u32(b, 13)) / 10; if p <= 100 { set(["battery": p, "charging": b[21] != 0]); Planner.battery(p, charging: b[21] != 0) }
        case 7: set(["charging": true])
        case 8: set(["charging": false])
        case 9: set(["worn": true])
        case 10: set(["worn": false])
        case 56: if prefs.double(forKey: "armed") > 0 { prefs.set(true, forKey: "armedOk"); set([:]) }
        default: break
        }
    }
}
