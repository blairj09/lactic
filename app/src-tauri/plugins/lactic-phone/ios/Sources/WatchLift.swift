// Strength on Apple Watch: the iPhone's half. The web view (src/phone/watch-lift.ts) hands over what
// the Watch needs to log a lift on its own (last time's sets, what beats each best), which rides in
// the Watch's app context beside the widget snapshot (WatchLink). While the two are in reach the lift
// being logged goes both ways as a draft, so either can carry on. A lift finished on the Watch comes
// back as a queued transfer, and waits here until the web view saves it: iOS may wake Lactic in the
// background to take it, when the web view isn't running.
//
// The Watch saves its own Strength workout to Health (heart rate, rings, effort); Lactic doesn't save
// lifts to Health, so it's one workout, not two.

import Foundation
import HealthKit
import Tauri
import WatchConnectivity

struct WatchLiftEvent: Encodable {}

struct WatchLiftTaken: Encodable {
  let draft: String?
  let done: [String]
  /// Lifts thrown away on the Watch.
  let gone: [String]
}

final class WatchLift {
  static let shared = WatchLift()
  weak var plugin: Plugin?

  private let lock = NSLock()
  private static let draftKey = "lactic.watchLift.draft"
  private static let doneKey = "lactic.watchLift.done"
  private static let goneKey = "lactic.watchLift.gone"

  func setUp(_ plugin: Plugin) {
    self.plugin = plugin
  }

  /// From the Watch: its draft as it changes, or a lift it finished.
  func received(_ body: [String: Any]) {
    var news = false
    lock.lock()
    if let draft = body["liftDraft"] as? String {
      UserDefaults.standard.set(draft, forKey: Self.draftKey)
      news = true
    }
    if let done = body["liftDone"] as? String, let id = Self.id(of: done) {
      var all = UserDefaults.standard.dictionary(forKey: Self.doneKey) as? [String: String] ?? [:]
      all[id] = done
      UserDefaults.standard.set(all, forKey: Self.doneKey)
      news = true
    }
    if let gone = body["liftGone"] as? String {
      let all = (UserDefaults.standard.stringArray(forKey: Self.goneKey) ?? []) + [gone]
      UserDefaults.standard.set(Array(all.suffix(20)), forKey: Self.goneKey)
      news = true
    }
    lock.unlock()
    if news { try? plugin?.trigger("watchLift", data: WatchLiftEvent()) }
  }

  func take() -> WatchLiftTaken {
    lock.lock()
    defer { lock.unlock() }
    let draft = UserDefaults.standard.string(forKey: Self.draftKey)
    UserDefaults.standard.removeObject(forKey: Self.draftKey)
    let done = (UserDefaults.standard.dictionary(forKey: Self.doneKey) as? [String: String] ?? [:]).map(\.value)
    let gone = UserDefaults.standard.stringArray(forKey: Self.goneKey) ?? []
    UserDefaults.standard.removeObject(forKey: Self.goneKey)
    return WatchLiftTaken(draft: draft, done: done, gone: gone)
  }

  /// Saved in Lactic: no need to keep them.
  func ack(_ ids: [String]) {
    lock.lock()
    defer { lock.unlock() }
    var all = UserDefaults.standard.dictionary(forKey: Self.doneKey) as? [String: String] ?? [:]
    ids.forEach { all.removeValue(forKey: $0) }
    UserDefaults.standard.set(all, forKey: Self.doneKey)
  }

  private static func id(of json: String) -> String? {
    guard let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { return nil }
    return object["id"] as? String
  }

  /// Opens Lactic on the Watch with a Strength workout (the Watch takes the draft it was just sent).
  func start() async throws {
    guard HKHealthStore.isHealthDataAvailable(), WCSession.isSupported() else { throw LacticError("No Apple Watch") }
    let s = WCSession.default
    guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { throw LacticError("Lactic isn't on an Apple Watch") }
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = .traditionalStrengthTraining
    configuration.locationType = .indoor
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
      Health.store.startWatchApp(with: configuration) { ok, error in
        if let error { done.resume(throwing: error) }
        else if !ok { done.resume(throwing: LacticError("Couldn't open Lactic on your Apple Watch")) }
        else { done.resume() }
      }
    }
  }
}

struct WatchLiftJsonArgs: Decodable {
  let json: String
}

struct WatchLiftEndArgs: Decodable {
  let id: String
  let saved: Bool
  let effort: Double?
}

struct WatchLiftAckArgs: Decodable {
  let ids: [String]
}

extension LacticPhonePlugin {
  @objc public func watchLiftKit(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WatchLiftJsonArgs.self)
    WatchLink.shared.put("lift", args.json)
    invoke.resolve()
  }

  @objc public func watchLiftDraft(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WatchLiftJsonArgs.self)
    WatchLink.shared.message(["liftDraft": args.json])
    invoke.resolve()
  }

  @objc public func watchLiftStart(_ invoke: Invoke) throws {
    Task {
      do {
        try await WatchLift.shared.start()
        invoke.resolve()
      } catch {
        invoke.reject(error.localizedDescription)
      }
    }
  }

  @objc public func watchLiftEnd(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WatchLiftEndArgs.self)
    var end: [String: Any] = ["id": args.id, "saved": args.saved]
    if let effort = args.effort { end["effort"] = effort }
    guard let data = try? JSONSerialization.data(withJSONObject: end), let json = String(data: data, encoding: .utf8) else {
      invoke.resolve()
      return
    }
    WatchLink.shared.message(["liftEnd": json], queued: true)
    invoke.resolve()
  }

  @objc public func takeWatchLifts(_ invoke: Invoke) throws {
    invoke.resolve(WatchLift.shared.take())
  }

  @objc public func ackWatchLifts(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WatchLiftAckArgs.self)
    WatchLift.shared.ack(args.ids)
    invoke.resolve()
  }
}
