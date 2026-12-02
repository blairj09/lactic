// The ride's interval alerts: a notification a few seconds before each change of target, worked
// out by the web view (web/lib/ride/interval-alerts.ts) and scheduled here ahead of time, so they
// go off on time with Lactic in the background, a show playing full screen or the phone locked,
// even if the web view isn't running then. Each list replaces the waiting ones.

import Foundation
import Tauri
import UIKit
import UserNotifications

struct IntervalAlertArgs: Decodable {
  let id: String
  /// Seconds since 1970.
  let at: Double
  let title: String
  let body: String
}

struct RideAlertsArgs: Decodable {
  let alerts: [IntervalAlertArgs]
  /// "sound", "vibrate" (iOS can't buzz without a sound: a quiet banner) or "off".
  let mode: String
}

enum IntervalAlerts {
  static let prefix = "lactic.interval."

  static func replace(_ args: RideAlertsArgs) async {
    let center = UNUserNotificationCenter.current()
    let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
    let wanted = args.mode == "off" ? [] : args.alerts
    let keep = Set(wanted.map { prefix + $0.id })
    center.removePendingNotificationRequests(withIdentifiers: pending.filter { !keep.contains($0) })
    guard !wanted.isEmpty, await RideEnd.shared.allowed() else { return }
    let now = Date().timeIntervalSince1970
    for alert in wanted {
      let wait = alert.at - now
      // Gone by (or going off right now): leave it be.
      guard wait >= 1 else { continue }
      let content = UNMutableNotificationContent()
      content.title = alert.title
      content.body = alert.body
      content.sound = args.mode == "sound" ? .default : nil
      content.interruptionLevel = .active
      content.threadIdentifier = "lactic.interval"
      // Same id again replaces the waiting one, so a moved moment just moves it.
      let trigger = UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)
      try? await center.add(UNNotificationRequest(identifier: prefix + alert.id, content: content, trigger: trigger))
    }
  }

  /// No ride any more (the app quit, or a fresh launch): nothing to warn about.
  static func clear() {
    let center = UNUserNotificationCenter.current()
    center.getPendingNotificationRequests { requests in
      center.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix(prefix) })
    }
  }

  /// Delivered ones gone from the lock screen too once they've done their job.
  static func clearDelivered() {
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      center.removeDeliveredNotifications(withIdentifiers: delivered.map(\.request.identifier).filter { $0.hasPrefix(prefix) })
    }
  }

  static func watchForQuit() {
    NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
      UNUserNotificationCenter.current().removeAllPendingNotificationRequests(matching: prefix)
    }
    DispatchQueue.main.async {
      // A Bluetooth relaunch in the background may be a computer ride still going: keep its alerts.
      if UIApplication.shared.applicationState != .background { clear() }
    }
  }
}

private extension UNUserNotificationCenter {
  /// Synchronous enough for willTerminate: ask for the ids, then remove, waiting briefly.
  func removeAllPendingNotificationRequests(matching prefix: String) {
    let done = DispatchSemaphore(value: 0)
    getPendingNotificationRequests { requests in
      self.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix(prefix) })
      done.signal()
    }
    _ = done.wait(timeout: .now() + 1)
  }
}

extension LacticPhonePlugin {
  @objc public func rideAlerts(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(RideAlertsArgs.self)
    Task {
      await IntervalAlerts.replace(args)
      if args.alerts.isEmpty { IntervalAlerts.clearDelivered() }
      invoke.resolve()
    }
  }
}
