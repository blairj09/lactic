// Planned runs in Apple Watch's own Workout app, through WorkoutKit (iOS 17 and later). The web view
// sends the coming week's runs (src/phone/runs.ts) after each sync and change; this makes the Watch's
// list match them. Each keeps its planned session's id, which the finished workout carries back
// through Health, so Lactic knows which planned run it was.

import Foundation
import HealthKit
import Tauri
import WorkoutKit

struct WatchStepArgs: Codable {
  let seconds: Double
  /// Heart rate range in beats a minute; none runs by feel.
  let low: Double?
  let high: Double?
  let name: String?
  /// Only inside blocks: a recovery between efforts.
  let rest: Bool?
}

struct WatchBlockArgs: Codable {
  let `repeat`: Int
  let steps: [WatchStepArgs]
}

struct WatchRunArgs: Codable {
  let id: String
  /// YYYY-MM-DD.
  let day: String
  let name: String
  let warmup: WatchStepArgs?
  let blocks: [WatchBlockArgs]
  let cooldown: WatchStepArgs?
}

struct ScheduleRunsArgs: Decodable {
  let runs: [WatchRunArgs]
  /// Show Apple's permission prompt if the rider hasn't answered it.
  let ask: Bool
}

struct WatchRunsStatus: Encodable {
  let state: String
  let scheduled: [String]
}

enum WatchRuns {
  /// What each scheduled run looked like when it was sent, so an unchanged one is left alone.
  static let sentKey = "lactic.watchRuns.sent"

  static func planId(of workout: HKWorkout) async -> String? {
    guard #available(iOS 17.0, *) else { return nil }
    guard let plan = try? await workout.workoutPlan else { return nil }
    return plan.id.uuidString.lowercased()
  }

  static func replace(_ args: ScheduleRunsArgs) async -> WatchRunsStatus {
    guard #available(iOS 17.0, *), WorkoutScheduler.isSupported else { return WatchRunsStatus(state: "unsupported", scheduled: []) }
    return await WatchRunSchedule.shared.replace(args)
  }
}

/// One replace at a time: two side by side would both see a run as missing and add it twice.
@available(iOS 17.0, *)
actor WatchRunSchedule {
  static let shared = WatchRunSchedule()
  private var last: Task<WatchRunsStatus, Never>?

  func replace(_ args: ScheduleRunsArgs) async -> WatchRunsStatus {
    let before = last
    let task = Task { () -> WatchRunsStatus in
      _ = await before?.value
      return await Self.run(args)
    }
    last = task
    return await task.value
  }

  private static func run(_ args: ScheduleRunsArgs) async -> WatchRunsStatus {
    let scheduler = WorkoutScheduler.shared
    var allowed = await scheduler.authorizationState
    if allowed == .notDetermined && args.ask { allowed = await scheduler.requestAuthorization() }
    if allowed == .notDetermined { return WatchRunsStatus(state: "ask", scheduled: []) }
    guard allowed == .authorized else { return WatchRunsStatus(state: "denied", scheduled: []) }

    let wanted = Array(args.runs.sorted { $0.day < $1.day }.prefix(WorkoutScheduler.maxAllowedScheduledWorkoutCount))
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    var sending: [String: String] = [:]
    for r in wanted { if let data = try? encoder.encode(r) { sending[r.id.lowercased()] = String(decoding: data, as: UTF8.self) } }
    let sent = UserDefaults.standard.dictionary(forKey: WatchRuns.sentKey) as? [String: String] ?? [:]

    // Off the Watch: runs no longer planned, already done, or changed since they were sent.
    var kept = Set<String>()
    for s in await scheduler.scheduledWorkouts {
      let id = s.plan.id.uuidString.lowercased()
      if let now = sending[id], now == sent[id], !kept.contains(id) {
        kept.insert(id)
      } else {
        await scheduler.remove(s.plan, at: s.date)
      }
    }
    for r in wanted where !kept.contains(r.id.lowercased()) {
      guard let id = UUID(uuidString: r.id), let day = date(r.day), let workout = workout(r) else { continue }
      await scheduler.schedule(WorkoutPlan(.custom(workout), id: id), at: day)
    }
    let there = Set(await scheduler.scheduledWorkouts.map { $0.plan.id.uuidString.lowercased() })
    UserDefaults.standard.set(sending.filter { there.contains($0.key) }, forKey: WatchRuns.sentKey)
    return WatchRunsStatus(state: "on", scheduled: wanted.map(\.id).filter { there.contains($0.lowercased()) })
  }

  private static func date(_ day: String) -> DateComponents? {
    let parts = day.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return DateComponents(calendar: Calendar(identifier: .gregorian), year: parts[0], month: parts[1], day: parts[2])
  }

  private static func workout(_ r: WatchRunArgs) -> CustomWorkout? {
    let blocks = r.blocks.compactMap { b -> IntervalBlock? in
      let steps = b.steps.map { IntervalStep($0.rest == true ? .recovery : .work, step: step($0)) }
      return steps.isEmpty ? nil : IntervalBlock(steps: steps, iterations: max(1, b.repeat))
    }
    guard !blocks.isEmpty else { return nil }
    return CustomWorkout(activity: .running, location: .outdoor, displayName: r.name, warmup: r.warmup.map(step), blocks: blocks, cooldown: r.cooldown.map(step))
  }

  private static func step(_ s: WatchStepArgs) -> WorkoutStep {
    let goal = WorkoutGoal.time(s.seconds, .seconds)
    var alert: (any WorkoutAlert)?
    if let low = s.low, let high = s.high, low < high {
      let range = HeartRateRangeAlert.heartRate(low...high)
      if CustomWorkout.supportsAlert(range, activity: .running, location: .outdoor) { alert = range }
    }
    if #available(iOS 18.0, *) { return WorkoutStep(goal: goal, alert: alert, displayName: s.name) }
    return WorkoutStep(goal: goal, alert: alert)
  }
}

extension LacticPhonePlugin {
  @objc public func scheduleRuns(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ScheduleRunsArgs.self)
    Task { invoke.resolve(await WatchRuns.replace(args)) }
  }
}
