// Runs and Apple Watch's own Workout app. Which planned run a finished workout was, when Lactic sent it
// there; and, only while running is offered, sending them (WatchRunSchedule.swift).

import Foundation
import HealthKit
import Tauri
import WorkoutKit

enum WatchRuns {
  static func planId(of workout: HKWorkout) async -> String? {
    guard #available(iOS 17.0, *) else { return nil }
    guard let plan = try? await workout.workoutPlan else { return nil }
    return plan.id.uuidString.lowercased()
  }
}

#if RUNNING_OFFERED
extension LacticPhonePlugin {
  @objc public func scheduleRuns(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ScheduleRunsArgs.self)
    Task {
      guard #available(iOS 17.0, *), WorkoutScheduler.isSupported else { return invoke.resolve(WatchRunsStatus(state: "unsupported", scheduled: [])) }
      invoke.resolve(await WatchRunSchedule.shared.replace(args))
    }
  }
}
#endif
