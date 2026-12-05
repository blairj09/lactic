// The morning and evening notifications: worded by the web view (web/lib/daily-notices.ts) from
// the latest synced data and scheduled here as local notifications, at most a day ahead. Each list
// replaces the waiting ones. A reminder only matters while the workout is still to ride, so on a
// background wake (new Health data, see LacticPhonePlugin.woke) shortly before one, the phone asks
// the computer whether the day's ride was done there and drops the reminder if it was.

import Foundation
import Tauri
import UserNotifications

struct DailyNoticeArgs: Codable {
  let id: String
  let kind: String
  let day: String
  /// Seconds since 1970.
  let at: Double
  let title: String
  let body: String
  let unridden: Bool
}

struct DailyNoticesArgs: Decodable {
  let notices: [DailyNoticeArgs]
}

struct NoticesAllowed: Encodable {
  let allowed: Bool
}

struct NoticeTapped: Encodable {
  let tapped: Bool
}

enum DailyNotices {
  static let prefix = "lactic.daily."
  static let savedKey = "lactic.daily.waiting"
  static let tappedKey = "lactic.daily.tapped"
  /// How long before a reminder a background wake asks the computer.
  static let checkWithin: Double = 3 * 3600

  static func replace(_ notices: [DailyNoticeArgs]) async {
    let center = UNUserNotificationCenter.current()
    let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
    let keep = Set(notices.map { prefix + $0.id })
    center.removePendingNotificationRequests(withIdentifiers: pending.filter { !keep.contains($0) })
    save(notices)
    // Never asks here: Settings asks when one is turned on (notices_permission).
    guard !notices.isEmpty, await authorized() else { return }
    let now = Date().timeIntervalSince1970
    for n in notices {
      let wait = n.at - now
      guard wait >= 1 else { continue }
      let content = UNMutableNotificationContent()
      content.title = n.title
      content.body = n.body
      content.sound = .default
      content.threadIdentifier = "lactic.daily"
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)
      try? await center.add(UNNotificationRequest(identifier: prefix + n.id, content: content, trigger: trigger))
    }
  }

  static func authorized() async -> Bool {
    let s = await UNUserNotificationCenter.current().notificationSettings()
    return [.authorized, .provisional, .ephemeral].contains(s.authorizationStatus)
  }

  static func save(_ notices: [DailyNoticeArgs]) {
    UserDefaults.standard.set(try? JSONEncoder().encode(notices), forKey: savedKey)
  }

  static func saved() -> [DailyNoticeArgs] {
    guard let data = UserDefaults.standard.data(forKey: savedKey) else { return [] }
    return (try? JSONDecoder().decode([DailyNoticeArgs].self, from: data)) ?? []
  }

  /// On a background wake: a reminder due soon for a day the computer says was ridden is dropped.
  static func checkRidden() async {
    let now = Date().timeIntervalSince1970
    let soon = saved().filter { $0.unridden && $0.at > now && $0.at - now <= checkWithin }
    guard !soon.isEmpty, var pairing = PairingStore.load() else { return }
    for day in Set(soon.map(\.day)) {
      guard let reply = try? await Link.send(&pairing, kind: "rode", body: .object(["day": .string(day)]), timeout: 10),
            case .bool(true) = reply["rode"] ?? .null else { continue }
      let gone = saved().filter { $0.unridden && $0.day == day }
      UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: gone.map { prefix + $0.id })
      save(saved().filter { !($0.unridden && $0.day == day) })
    }
    PairingStore.save(pairing)
  }
}

extension LacticPhonePlugin {
  @objc public func dailyNotices(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(DailyNoticesArgs.self)
    Task {
      await DailyNotices.replace(args.notices)
      invoke.resolve()
    }
  }

  @objc public func noticesPermission(_ invoke: Invoke) throws {
    Task {
      invoke.resolve(NoticesAllowed(allowed: await RideEnd.shared.allowed()))
    }
  }

  @objc public func dailyTapped(_ invoke: Invoke) throws {
    let tapped = UserDefaults.standard.bool(forKey: DailyNotices.tappedKey)
    UserDefaults.standard.set(false, forKey: DailyNotices.tappedKey)
    invoke.resolve(NoticeTapped(tapped: tapped))
  }
}
