// The iCloud fallback, for when the iPhone can't reach the computer directly (away from home, or
// the Mac asleep). A sync request goes, sealed, into Lactic's iCloud container at
// Documents/Link/<device>/to-computer/<name>.bin; Lactic on the Mac answers into
// to-phone/<name>.bin (phone.rs `mailbox`). iCloud only carries bytes only the two devices can open.

import Foundation

enum Mailbox {
  static var container: String { Identity.container }

  /// This pairing's folder in iCloud, or nil when iCloud is off (or not signed in). Blocks: never
  /// call it on the main thread.
  static func folder(device: String) -> URL? {
    guard let root = FileManager.default.url(forUbiquityContainerIdentifier: container) else { return nil }
    return root.appendingPathComponent("Documents/Link", isDirectory: true).appendingPathComponent(device, isDirectory: true)
  }

  /// Leaves `sealed` for the computer and waits up to `wait` seconds for its answer. Nil when it
  /// didn't come in time: the request stays for the computer. iCloud often takes longer than one
  /// wait to carry a request there and the answer back, so the next try asking the same thing
  /// (`fingerprint`: what's asked, not when) keeps waiting on the same request rather than
  /// replacing it, and an answer that arrived in between is picked up.
  static func exchange(device: String, sealed: Data, fingerprint: String, wait: Double) async throws -> Data? {
    guard let dir = folder(device: device) else { return nil }
    let fm = FileManager.default
    let inbox = dir.appendingPathComponent("to-computer", isDirectory: true)
    let outbox = dir.appendingPathComponent("to-phone", isDirectory: true)
    try fm.createDirectory(at: inbox, withIntermediateDirectories: true)
    try fm.createDirectory(at: outbox, withIntermediateDirectories: true)

    let key = "lactic.mailbox.pending.\(device)"
    var name: String? = nil
    if let pending = UserDefaults.standard.dictionary(forKey: key) as? [String: String], pending["fingerprint"] == fingerprint, let earlier = pending["name"] {
      // Still there on one side or the other (iCloud shows files not downloaded yet as ".<name>.icloud").
      let there = [inbox, outbox].contains { folder in
        fm.fileExists(atPath: folder.appendingPathComponent(earlier).path) || fm.fileExists(atPath: folder.appendingPathComponent(".\(earlier).icloud").path)
      }
      if there { name = earlier }
    }
    if name == nil {
      // A different request carries everything an older unanswered one did: replace it, and drop
      // answers nobody waited for.
      for old in (try? fm.contentsOfDirectory(at: inbox, includingPropertiesForKeys: nil)) ?? [] {
        try? fm.removeItem(at: old)
      }
      for old in (try? fm.contentsOfDirectory(at: outbox, includingPropertiesForKeys: nil)) ?? [] {
        try? fm.removeItem(at: old)
      }
      let fresh = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(8)).bin"
      try sealed.write(to: inbox.appendingPathComponent(fresh), options: .atomic)
      UserDefaults.standard.set(["fingerprint": fingerprint, "name": fresh], forKey: key)
      name = fresh
    }

    let answer = outbox.appendingPathComponent(name!)
    let until = Date().addingTimeInterval(wait)
    repeat {
      // Files from the Mac arrive as placeholders until asked for.
      try? fm.startDownloadingUbiquitousItem(at: answer)
      if let data = try? Data(contentsOf: answer), !data.isEmpty {
        try? fm.removeItem(at: answer)
        UserDefaults.standard.removeObject(forKey: key)
        return data
      }
      try await Task.sleep(nanoseconds: 2_000_000_000)
    } while Date() < until
    return nil
  }
}
