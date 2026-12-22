// The home and lock screen widgets' data (the widgets themselves are an app extension built from
// app/src-tauri/ios/widgets). The app writes the snapshot it worded (web/lib/widget-snapshot.ts)
// into the App Group both share, then asks iOS to redraw them, and sends it on to the Lactic app on
// a paired Apple Watch (app/src-tauri/ios/watch) for its Smart Stack widget and complications.

import Foundation
import Tauri
import WatchConnectivity
import WidgetKit

enum WidgetShare {
  static var group: String { Identity.group }
  static let file = "widget.json"

  static func save(_ json: String) throws {
    guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
      throw WidgetError.noGroup
    }
    try Data(json.utf8).write(to: dir.appendingPathComponent(file), options: .atomic)
    WidgetCenter.shared.reloadAllTimelines()
    WatchLink.shared.send(json)
  }
}

/// The snapshot to the Watch: as the app context (the Watch app reads the latest when it opens) and,
/// while a Lactic complication is on the watch face, as a complication transfer, which wakes the Watch
/// app to redraw it (iOS allows a limited number a day). The app context also carries what the Watch
/// needs to log a lift (WatchLift.swift); each update replaces the whole context, so both go every time.
final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()
  private let lock = NSLock()
  private var context: [String: Any] = [:]
  private var lastTransferred: String?

  func start() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  func send(_ json: String) {
    let changed = put("widget", json)
    guard changed, WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    if session.isComplicationEnabled, session.remainingComplicationUserInfoTransfers > 0, json != lastTransferred {
      session.transferCurrentComplicationUserInfo(["widget": json])
      lastTransferred = json
    }
  }

  /// Puts one entry in the app context and sends the whole of it (once the session is up). False when nothing changed.
  @discardableResult
  func put(_ key: String, _ value: String) -> Bool {
    lock.lock()
    let changed = context[key] as? String != value
    context[key] = value
    let all = context
    lock.unlock()
    if changed { flush(all) }
    return changed
  }

  private func flush(_ all: [String: Any]) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    try? session.updateApplicationContext(all)
  }

  /// A message for the Watch now if it's in reach; `queued` also leaves it to arrive later if not.
  func message(_ body: [String: Any], queued: Bool = false) {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
    if session.isReachable {
      session.sendMessage(body, replyHandler: nil) { _ in
        if queued { session.transferUserInfo(body) }
      }
    } else if queued {
      session.transferUserInfo(body)
    }
  }

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    guard state == .activated else { return }
    lock.lock()
    let all = context
    lock.unlock()
    if !all.isEmpty { flush(all) }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    WatchLift.shared.received(message)
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
    WatchLift.shared.received(userInfo)
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // Switched to another Watch: listen to the new one.
    session.activate()
  }
}

enum WidgetError: LocalizedError {
  case noGroup
  var errorDescription: String? { "This build can't reach the widgets' shared space (App Group)" }
}

struct WidgetArgs: Decodable {
  var json: String
}

extension LacticPhonePlugin {
  @objc public func saveWidget(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WidgetArgs.self)
    do {
      try WidgetShare.save(args.json)
      invoke.resolve()
    } catch {
      invoke.reject(error.localizedDescription)
    }
  }
}
