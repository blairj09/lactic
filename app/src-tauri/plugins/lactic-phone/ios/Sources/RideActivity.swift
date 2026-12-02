// Starts, updates and ends the ride's Live Activity (lock screen and Dynamic Island). The app hands
// over what to show (web/lib/ride/live-activity.ts) for its own ride or the computer's; the widget
// extension lays it out (app/src-tauri/ios/widgets/RideActivity.swift). iOS only lets an app start
// one while it's open on screen, so a start that fails in the background is simply tried again on
// the next update. One at a time: any others are ended.

import Foundation
import Tauri
import UIKit

#if canImport(ActivityKit) && os(iOS)
import ActivityKit
#endif

struct RideActivityArgs: Decodable {
  let json: String
}

struct EndRideActivityArgs: Decodable {
  /// Leave the last view up for a couple of minutes (the workout was done), or take it away now.
  let linger: Bool?
}

enum RideActivity {
  /// Without an update for this long, the activity counts as stale: the computer's ride went quiet
  /// (phone locked), so live numbers step aside and only the countdowns show.
  static let staleAfter: TimeInterval = 25

  static func show(_ json: String) async throws {
    // A ride with the Watch's heart rate: the Watch shows the same.
    WatchRide.shared.show(json)
    #if canImport(ActivityKit) && os(iOS)
    // The floating window shows the same ride (and opens by itself once Lactic is left), whether
    // the web view or the computer's ride beacon sent it.
    RidePip.shared.update(json)
    guard #available(iOS 16.2, *) else { return }
    var state = try JSONDecoder().decode(LacticRideAttributes.ContentState.self, from: Data(json.utf8))
    let running = Activity<LacticRideAttributes>.activities
    if let first = running.first { state = steady(state, after: first.content.state) }
    let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(staleAfter))
    if let first = running.first {
      await first.update(content)
      for extra in running.dropFirst() { await extra.end(nil, dismissalPolicy: .immediate) }
      return
    }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    _ = try Activity.request(attributes: LacticRideAttributes(), content: content, pushType: nil)
    #endif
  }

  #if canImport(ActivityKit) && os(iOS)
  /// The countdowns' end moments are worked out afresh with each update and drift by a second or so
  /// (rounding, timing). Each drift makes the island's timer jump, so keep the moment it already has
  /// unless it really moved (a new interval, a pause, a skip).
  static func steady(_ next: LacticRideAttributes.ContentState, after last: LacticRideAttributes.ContentState) -> LacticRideAttributes.ContentState {
    func keep(_ a: Double?, _ b: Double?) -> Double? {
      guard let a, let b, abs(a - b) <= 2 else { return b }
      return a
    }
    var state = next
    state.intervalEnd = keep(last.intervalEnd, next.intervalEnd)
    state.rideEnd = keep(last.rideEnd, next.rideEnd)
    state.started = keep(last.started, next.started)
    return state
  }
  #endif

  /// Force-quitting Lactic kills the ride but not its Live Activity, which iOS would otherwise keep
  /// on the lock screen for hours. So: end it as the app is being closed (iOS says so when Lactic was
  /// running, e.g. connected to the trainer), and tidy up whatever is left when Lactic next starts.
  static func watchForQuit() {
    #if canImport(ActivityKit) && os(iOS)
    guard #available(iOS 16.2, *) else { return }
    NotificationCenter.default.addObserver(forName: UIApplication.willTerminateNotification, object: nil, queue: nil) { _ in
      // iOS gives no time once this returns, so wait (briefly) for the end to go through.
      let done = DispatchSemaphore(value: 0)
      Task.detached {
        await end(linger: false)
        done.signal()
      }
      _ = done.wait(timeout: .now() + 1.5)
    }
    DispatchQueue.main.async {
      // A Bluetooth relaunch in the background is the beacon catching up with the computer's ride:
      // that one is still live, leave it to the beacon.
      let background = UIApplication.shared.applicationState == .background
      Task { await endLeftovers(keepComputer: background) }
    }
    #endif
  }

  /// A fresh start means no ride is running here yet. The phone's own ride died with the old app;
  /// a computer ride still going is shown again by the remote within seconds once Lactic is open.
  static func endLeftovers(keepComputer: Bool) async {
    #if canImport(ActivityKit) && os(iOS)
    guard #available(iOS 16.2, *) else { return }
    for activity in Activity<LacticRideAttributes>.activities {
      if keepComputer && activity.content.state.place != nil { continue }
      await activity.end(nil, dismissalPolicy: .immediate)
    }
    #endif
  }

  static func end(linger: Bool) async {
    // The ride is over: so is the Watch's workout (a lingering end was a ride kept).
    WatchRide.shared.finish(saved: linger)
    #if canImport(ActivityKit) && os(iOS)
    RidePip.shared.stop()
    guard #available(iOS 16.2, *) else { return }
    for activity in Activity<LacticRideAttributes>.activities {
      await activity.end(nil, dismissalPolicy: linger ? .after(Date().addingTimeInterval(120)) : .immediate)
    }
    #endif
  }
}

extension LacticPhonePlugin {
  @objc public func rideActivity(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(RideActivityArgs.self)
    // The computer's ride showing here: from now on, keep it current while locked too.
    if args.json.contains("\"place\":\"") { RideBeacon.shared.start(askingAllowed: true) }
    Task {
      do {
        try await RideActivity.show(args.json)
        invoke.resolve()
      } catch {
        invoke.reject(error.localizedDescription)
      }
    }
  }

  @objc public func endRideActivity(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(EndRideActivityArgs.self)
    Task {
      await RideActivity.end(linger: args.linger ?? false)
      invoke.resolve()
    }
  }
}
