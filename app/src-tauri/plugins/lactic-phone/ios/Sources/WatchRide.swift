// The Apple Watch as the heart rate for a ride, on this iPhone or on the paired computer.
//
// Starting: for the phone's own ride the web view asks (watch_start); for the computer's, its ride
// answer says `watch: true` (src/ride/remote.ts), whether the web view's remote or the ride beacon
// asked. Either way this opens the Watch app with a cycling workout (HKHealthStore.startWatchApp).
// The Watch (ios/watch/Ride.swift) runs it and mirrors it here, which also keeps Lactic running on
// the iPhone while it's locked, for as long as the workout lasts.
//
// During the ride each heart rate the Watch sends goes to the web view's ride (event
// "watchHeartRate"), or for the computer's ride straight to the computer over the sealed link
// ("heartRate", answered in src/phone/computer.ts with the ride as it is now). The Watch is shown
// the same ride as the Live Activity (RideActivity.show), and its Pause, Skip and End come back as
// ride controls: to the web view ("rideControl", as Android's notification buttons do) or to the
// computer. The ride ending ends the workout on the Watch, which saves nothing itself: Lactic
// saves the ride to Health.
//
// Mirroring needs iOS 17; before that the Watch isn't offered (watch_status).

import Foundation
import HealthKit
import Tauri
import WatchConnectivity

struct WatchHeartEvent: Encodable {
  let bpm: Int
}

struct WatchControlEvent: Encodable {
  let name: String
  let args: [Int]
}

struct WatchStatus: Encodable {
  /// iOS 17 or later, with a paired Watch that has Lactic on it.
  let available: Bool
  /// The Watch is sending heart rate for a ride now.
  let live: Bool
}

final class WatchRide {
  static let shared = WatchRide()
  weak var plugin: Plugin?

  enum Mode: Equatable {
    case phone
    case computer
  }

  private let queue = DispatchQueue(label: "fit.lactic.watch-ride")
  private var mode: Mode?
  /// The mirrored workout (HKWorkoutSession, iOS 17).
  private var session: AnyObject?
  private var delegate: AnyObject?
  /// When the Watch was last asked to start, so the computer's every answer doesn't ask again.
  private var askedAt: Date?
  /// One heart rate on its way to the computer at a time; the newest waits for it.
  private var sending = false
  private var nextBpm: Int?
  private var lastSentAt = Date.distantPast

  /// At launch: iOS starts Lactic (in the background, if it must) when the Watch mirrors a workout.
  func setUp(_ plugin: Plugin) {
    self.plugin = plugin
    guard #available(iOS 17.0, *), HKHealthStore.isHealthDataAvailable() else { return }
    Health.store.workoutSessionMirroringStartHandler = { session in
      WatchRide.shared.adopt(session)
    }
  }

  var available: Bool {
    guard #available(iOS 17.0, *), HKHealthStore.isHealthDataAvailable(), WCSession.isSupported() else { return false }
    let s = WCSession.default
    return s.activationState == .activated && s.isPaired && s.isWatchAppInstalled
  }

  var live: Bool { queue.sync { session != nil } }

  /// Opens the Watch app with a cycling workout for this ride.
  func start(_ mode: Mode) async throws {
    guard #available(iOS 17.0, *) else { throw LacticError("Apple Watch heart rate needs iOS 17 or later") }
    let already = queue.sync { () -> Bool in
      self.mode = mode
      if session != nil { return true }
      askedAt = Date()
      return false
    }
    if already { return }
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = .cycling
    configuration.locationType = .indoor
    try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
      Health.store.startWatchApp(with: configuration) { ok, error in
        if let error { done.resume(throwing: error) }
        else if !ok { done.resume(throwing: LacticError("Couldn't open Lactic on your Apple Watch")) }
        else { done.resume() }
      }
    }
  }

  /// What the computer answered about its ride: start the Watch when it wants Watch heart rate.
  func fromComputer(_ reply: JSONValue) {
    guard reply["watch"]?.flag == true else { return }
    let due = queue.sync { () -> Bool in
      guard session == nil else { return false }
      if let askedAt, Date().timeIntervalSince(askedAt) < 30 { return false }
      return true
    }
    guard due else { return }
    Task { try? await start(.computer) }
  }

  /// The ride as the Live Activity shows it: the Watch shows it too.
  func show(_ json: String) {
    guard let state = try? JSONDecoder().decode(JSONValue.self, from: Data(json.utf8)) else { return }
    send(.object(["state": state]))
  }

  /// The ride is over: the Watch ends its workout (with a summary when the ride was kept).
  func finish(saved: Bool) {
    send(.object(["end": .object(["saved": .bool(saved)])]))
    queue.sync {
      mode = nil
      askedAt = nil
    }
  }

  private func send(_ message: JSONValue) {
    guard #available(iOS 17.0, *) else { return }
    guard let session = queue.sync(execute: { self.session }) as? HKWorkoutSession,
          let data = try? JSONEncoder().encode(message) else { return }
    session.sendToRemoteWorkoutSession(data: data) { _, _ in }
  }

  @available(iOS 17.0, *)
  private func adopt(_ session: HKWorkoutSession) {
    let delegate = MirroredWorkout()
    session.delegate = delegate
    queue.sync {
      self.session = session
      self.delegate = delegate
      // Lactic was started for this (a relaunch): only the computer's ride can still be going.
      if mode == nil { mode = PairingStore.load() != nil ? .computer : .phone }
    }
  }

  fileprivate func gone() {
    queue.sync {
      session = nil
      delegate = nil
    }
  }

  fileprivate func received(_ data: Data) {
    guard let message = try? JSONDecoder().decode(JSONValue.self, from: data) else { return }
    let mode = queue.sync { self.mode }
    if let bpm = message["hr"]?.number {
      let n = Int(bpm.rounded())
      if mode == .computer { heartToComputer(n) }
      else { try? plugin?.trigger("watchHeartRate", data: WatchHeartEvent(bpm: n)) }
    }
    if let control = message["control"]?.text, ["onPlayPause", "onSkip", "onEnd"].contains(control) {
      if mode == .computer { controlOnComputer(control) }
      else { try? plugin?.trigger("rideControl", data: WatchControlEvent(name: control, args: [])) }
    }
  }

  // MARK: The computer's ride

  /// Sends the newest heart rate to the computer, at most about once a second, and shows its answer.
  private func heartToComputer(_ bpm: Int) {
    let go = queue.sync { () -> Bool in
      nextBpm = bpm
      if sending || Date().timeIntervalSince(lastSentAt) < 0.9 { return false }
      sending = true
      return true
    }
    guard go else { return }
    Task {
      while let bpm = queue.sync(execute: { () -> Int? in
        let b = nextBpm
        nextBpm = nil
        return b
      }) {
        await ask(kind: "heartRate", body: .object(["bpm": .number(Double(bpm))]))
        queue.sync { lastSentAt = Date() }
        try? await Task.sleep(nanoseconds: 900_000_000)
      }
      queue.sync { sending = false }
    }
  }

  private func controlOnComputer(_ name: String) {
    Task { await ask(kind: "ride", body: .object(["control": .object(["name": .string(name), "args": .array([])])])) }
  }

  /// One request to the computer; its answer updates the lock screen and the Watch.
  private func ask(kind: String, body: JSONValue) async {
    guard var pairing = PairingStore.load() else { return }
    guard let reply = try? await Link.send(&pairing, kind: kind, body: body, timeout: 4) else { return }
    PairingStore.save(pairing)
    guard case .object(var activity)? = reply["activity"] else {
      // The ride page closed, or Watch heart rate was turned off there.
      if reply["watch"]?.flag != true {
        var kept = false
        if case .object? = reply["ride"] { kept = true }
        // Ends the Watch's workout too.
        await RideActivity.end(linger: kept)
      }
      return
    }
    activity["place"] = .string("On \(pairing.computer)")
    guard let data = try? JSONEncoder().encode(JSONValue.object(activity)), let json = String(data: data, encoding: .utf8) else { return }
    try? await RideActivity.show(json)
    if reply["watch"]?.flag == false, activity["phase"]?.text != "done" { finish(saved: false) }
  }
}

@available(iOS 17.0, *)
private final class MirroredWorkout: NSObject, HKWorkoutSessionDelegate {
  func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
    if toState == .ended || toState == .stopped { WatchRide.shared.gone() }
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    WatchRide.shared.gone()
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
    data.forEach { WatchRide.shared.received($0) }
  }

  func workoutSession(_ workoutSession: HKWorkoutSession, didDisconnectFromRemoteDeviceWithError error: Error?) {
    WatchRide.shared.gone()
  }
}

extension LacticPhonePlugin {
  @objc public func watchStatus(_ invoke: Invoke) throws {
    invoke.resolve(WatchStatus(available: WatchRide.shared.available, live: WatchRide.shared.live))
  }

  /// The phone's own ride started with Watch heart rate.
  @objc public func watchStart(_ invoke: Invoke) throws {
    Task {
      do {
        try await WatchRide.shared.start(.phone)
        invoke.resolve()
      } catch {
        invoke.reject(error.localizedDescription)
      }
    }
  }
}
