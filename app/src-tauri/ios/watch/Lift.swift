// Strength on the Apple Watch: a lift logged set by set from the wrist, with the phone in reach or
// not. The iPhone sends what's needed beforehand (the "lift" entry of the app context, from
// src/phone/watch-lift.ts): today's planned lift, last time's sets and, for each rep count, the
// weight that beats each exercise's best (engine/lifts.ts prWeights), so nothing is worked out here.
//
// The lift runs as a Strength workout, which keeps the app going wrist down, measures heart rate and
// closes the rings; it's saved to Health with the effort given at the end. While the iPhone is in
// reach the draft goes both ways (web/lib/lift-draft.ts has the same shape), so either can carry on;
// the finished lift goes back as a queued transfer and is saved in Lactic when the two meet.

import HealthKit
import SwiftUI
import WatchConnectivity
import WatchKit

// MARK: - What goes between the phone and the Watch

struct LiftKit: Codable, Equatable {
  struct Planned: Codable, Equatable {
    let id: String
    let name: String
    let minutes: Double
  }

  struct Exercise: Codable, Equatable {
    struct KitSet: Codable, Equatable {
      let kg: Double
      let reps: Int
      /// A hold's seconds or a carry's metres (reps 0).
      let seconds: Double?
      let metres: Double?
    }

    let name: String
    /// "reps", "time" or "distance". Older kits have none: reps.
    let measure: String?
    let last: [KitSet]
    let best: Double?
    /// The weight that beats the best, for 1 to 12 reps.
    let pr: [Double?]
    /// The muscles it works, for the muscle map. Older kits have none.
    let muscles: [String]?
  }

  let day: String
  let planned: Planned?
  let start: [String]
  let exercises: [Exercise]
  let rest: Double
  /// "lb" when the phone's Units is Imperial. Older kits have none: kg.
  let units: String?
  /// True when the rider doesn't train strength (Settings → What you train): no Start a lift card. Older kits have none.
  let off: Bool?

  var inLb: Bool { units == "lb" }

  func exercise(_ name: String) -> Exercise? {
    let key = name.lowercased()
    return exercises.first { $0.name.lowercased() == key }
  }
}

struct LiftDraft: Codable, Equatable {
  struct DraftSet: Codable, Equatable {
    var kg: String
    var reps: String
    var done: Bool
    /// A hold's seconds, for an exercise logged by time.
    var seconds: String? = nil
    /// A carry's metres, for an exercise logged by distance.
    var metres: String? = nil
  }

  struct DraftExercise: Codable, Equatable {
    var name: String
    var sets: [DraftSet]
    /// "reps", "time" or "distance"; reps when missing.
    var measure: String? = nil
  }

  var id: String
  var startedAt: String
  var name: String
  var extraId: String?
  var exercises: [DraftExercise]
  var rest: Double
  /// When the running rest ends, in ms.
  var restEnds: Double?
  /// When it last changed, in ms.
  var updatedAt: Double
}

/// A finished lift, for Lactic on the iPhone to save (src/phone/plugin.ts WatchLiftDone).
private struct LiftDone: Encodable {
  struct DoneSet: Encodable {
    let exercise: String
    let kg: Double
    let reps: Int
    var seconds: Double? = nil
    var metres: Double? = nil
  }

  let id: String
  let healthId: String?
  let name: String
  let extraId: String?
  let startedAt: String
  let seconds: Double
  let effort: Int
  let sets: [DoneSet]
}

struct LiftSummary: Equatable {
  let name: String
  let seconds: Double
  let sets: Int
  let averageHeartRate: Int?
  let prs: Int
  /// Sets per muscle, most first.
  let muscles: [MuscleCount]
}

struct PrFlash: Equatable {
  let exercise: String
  let kg: Double
  let reps: Int
  let was: Double
}

enum LiftField {
  case kg, reps
}

private let iso: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return f
}()

private func parseDate(_ s: String) -> Date? {
  iso.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}

private func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

func kgText(_ kg: Double) -> String {
  kg == kg.rounded() ? String(Int(kg)) : String(format: kg * 10 == (kg * 10).rounded() ? "%.1f" : "%.2f", kg)
}

let lbPerKg = 2.20462

/// m:ss for a hold.
func holdText(_ seconds: Double) -> String {
  let s = max(0, Int(seconds.rounded()))
  return String(format: "%d:%02d", s / 60, s % 60)
}

/// A weight as shown: kg, or lb to 0.1. Sets always keep kg.
func weightText(_ kg: Double, lb: Bool) -> String {
  lb ? kgText((kg * lbPerKg * 10).rounded() / 10) : kgText(kg)
}

// MARK: - The lift

@MainActor
final class LiftSession: NSObject, ObservableObject {
  static let shared = LiftSession()

  @Published private(set) var kit: LiftKit?
  @Published private(set) var draft: LiftDraft?
  @Published private(set) var active = false
  @Published private(set) var paused = false
  @Published private(set) var heartRate: Int?
  /// The exercise being done.
  @Published var current = 0
  @Published var flash: PrFlash?
  @Published var finishing = false
  @Published var summary: LiftSummary?

  /// A draft the phone sent before this was started from there.
  private var waiting: LiftDraft?
  /// Started from the phone before its draft arrived: take the phone's when it comes.
  private var adoptable = false
  private var flashed: Set<String> = []
  private var prs = 0
  private var taps: [DispatchWorkItem] = []

  private let store = HKHealthStore()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?

  override init() {
    super.init()
    if let data = try? Data(contentsOf: Self.kitFile), let kit = try? JSONDecoder().decode(LiftKit.self, from: data) { self.kit = kit }
  }

  private static var kitFile: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("lift-kit.json")
  }

  /// Today's planned lift, when the kit is from today.
  var planned: LiftKit.Planned? {
    guard let kit, kit.day == Self.today else { return nil }
    return kit.planned
  }

  private static var today: String {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: Date())
  }

  // MARK: From the phone

  func takeKit(_ json: String) {
    guard let data = json.data(using: .utf8), let kit = try? JSONDecoder().decode(LiftKit.self, from: data) else { return }
    try? data.write(to: Self.kitFile, options: .atomic)
    self.kit = kit
  }

  func received(_ body: [String: Any]) {
    if let json = body["liftDraft"] as? String, let data = json.data(using: .utf8), let incoming = try? JSONDecoder().decode(LiftDraft.self, from: data) {
      if active, let draft {
        let adopt = adoptable && incoming.id != draft.id && doneSets == 0
        guard adopt || (incoming.id == draft.id && incoming.updatedAt > draft.updatedAt) else { return }
        adoptable = false
        self.draft = incoming
        if current >= incoming.exercises.count { current = max(0, incoming.exercises.count - 1) }
        scheduleTaps()
      } else {
        waiting = incoming
      }
    }
    if let json = body["liftEnd"] as? String, let data = json.data(using: .utf8),
       let end = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let id = end["id"] as? String {
      if waiting?.id == id { waiting = nil }
      guard active, draft?.id == id else { return }
      let saved = end["saved"] as? Bool ?? false
      let effort = (end["effort"] as? NSNumber)?.intValue
      Task { await stop(save: saved, effort: effort, tellPhone: false) }
    }
  }

  // MARK: Starting

  /// The iPhone opened this app for its lift: carry on with the draft it sent.
  func startFromPhone() async {
    let draft = waiting ?? newDraft(planned: planned, exercises: true)
    let early = waiting == nil
    waiting = nil
    await begin(draft)
    adoptable = early
  }

  /// Started here: today's planned lift (with last time's exercises), or an empty one.
  func start(empty: Bool) async {
    adoptable = false
    await begin(newDraft(planned: empty ? nil : planned, exercises: !empty))
  }

  private func newDraft(planned: LiftKit.Planned?, exercises: Bool) -> LiftDraft {
    let list = exercises ? (kit?.start ?? []).map { name in
      LiftDraft.DraftExercise(name: name, sets: Self.setsFromLast(kit?.exercise(name)), measure: kit?.exercise(name)?.measure)
    } : []
    return LiftDraft(
      id: UUID().uuidString.lowercased(),
      startedAt: iso.string(from: Date()),
      name: planned?.name ?? "Strength",
      extraId: planned?.id,
      exercises: list,
      rest: kit?.rest ?? 120,
      restEnds: nil,
      updatedAt: nowMs()
    )
  }

  private static func setsFromLast(_ exercise: LiftKit.Exercise?) -> [LiftDraft.DraftSet] {
    let last = exercise?.last ?? []
    if last.isEmpty { return [LiftDraft.DraftSet(kg: "", reps: "", done: false)] }
    let measure = exercise?.measure ?? "reps"
    let fits = last.filter { measure == "time" ? ($0.seconds ?? 0) > 0 : measure == "distance" ? ($0.metres ?? 0) > 0 : $0.reps > 0 }
    if fits.isEmpty { return [LiftDraft.DraftSet(kg: "", reps: "", done: false)] }
    return fits.map {
      LiftDraft.DraftSet(kg: kgText($0.kg), reps: $0.reps > 0 ? String($0.reps) : "", done: false, seconds: $0.seconds.map { String(Int($0)) }, metres: $0.metres.map { kgText($0) })
    }
  }

  private func begin(_ draft: LiftDraft) async {
    guard !active else { return }
    self.draft = draft
    current = draft.exercises.firstIndex { $0.sets.contains { !$0.done } } ?? 0
    flash = nil
    flashed = []
    prs = 0
    finishing = false
    summary = nil
    heartRate = nil
    paused = false
    active = true
    send()
    await startWorkout(at: parseDate(draft.startedAt) ?? Date())
  }

  private func startWorkout(at start: Date) async {
    guard HKHealthStore.isHealthDataAvailable() else { return }
    var share: Set<HKSampleType> = [HKObjectType.workoutType()]
    if #available(watchOS 11.0, *) { share.insert(HKQuantityType(.workoutEffortScore)) }
    try? await store.requestAuthorization(toShare: share, read: [HKQuantityType(.heartRate)])
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = .traditionalStrengthTraining
    configuration.locationType = .indoor
    do {
      let s = try HKWorkoutSession(healthStore: store, configuration: configuration)
      let b = s.associatedWorkoutBuilder()
      b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
      s.delegate = self
      b.delegate = self
      session = s
      builder = b
      let begun = min(start, Date())
      s.startActivity(with: begun)
      try await b.beginCollection(at: begun)
    } catch {
      // No workout (Health turned off for Lactic): the lift still logs, without heart rate.
      session = nil
      builder = nil
    }
  }

  // MARK: Logging

  func change(_ edit: (inout LiftDraft) -> Void) {
    guard var d = draft else { return }
    edit(&d)
    d.updatedAt = nowMs()
    draft = d
    send()
  }

  /// The set being done in the current exercise: the first not done, else the last.
  var setIndex: Int? {
    guard let d = draft, d.exercises.indices.contains(current) else { return nil }
    let sets = d.exercises[current].sets
    return sets.firstIndex { !$0.done } ?? (sets.isEmpty ? nil : sets.count - 1)
  }

  func value(_ field: LiftField) -> Double {
    guard let d = draft, let si = setIndex else { return 0 }
    let s = d.exercises[current].sets[si]
    if field == .kg {
      let v = Double(s.kg) ?? 0
      return inLb ? (v * lbPerKg * 2).rounded() / 2 : v
    }
    switch measure(d.exercises[current]) {
    case "time": return Double(s.seconds ?? "") ?? 0
    case "distance": return Double(s.metres ?? "") ?? 0
    default: return Double(s.reps) ?? 0
    }
  }

  /// How an exercise is logged: "reps", "time" or "distance".
  func measure(_ ex: LiftDraft.DraftExercise) -> String { ex.measure ?? kit?.exercise(ex.name)?.measure ?? "reps" }

  /// The hold being timed on the Watch, if any.
  @Published private(set) var holdStart: Date?

  /// Starts timing the current set's hold, with a tap when it reaches its target.
  func startHold() {
    guard holdStart == nil, let d = draft, let si = setIndex else { return }
    let start = Date()
    holdStart = start
    change { d in d.restEnds = nil }
    if let target = Double(d.exercises[current].sets[si].seconds ?? ""), target > 0 {
      DispatchQueue.main.asyncAfter(deadline: .now() + target) { [weak self] in
        if self?.holdStart == start { WKInterfaceDevice.current().play(.notification) }
      }
    }
  }

  /// Ends the hold: the set gets the time held and is done.
  func stopHold() {
    guard let start = holdStart, let si = setIndex else { return }
    holdStart = nil
    let i = current
    let held = max(1, Int(Date().timeIntervalSince(start).rounded()))
    change { d in d.exercises[i].sets[si].seconds = String(held) }
    done()
  }

  /// Weights show and step in lb when the phone says so.
  var inLb: Bool { kit?.inLb ?? false }

  func set(_ field: LiftField, _ value: Double) {
    guard let si = setIndex else { return }
    let i = current
    let lb = inLb
    guard let d0 = draft, d0.exercises.indices.contains(i) else { return }
    let m = measure(d0.exercises[i])
    change { d in
      if field == .kg {
        let kg = lb ? ((value * 2).rounded() / 2) / lbPerKg : value
        d.exercises[i].sets[si].kg = kgText(max(0, min(1000, kg)))
      } else if m == "time" {
        d.exercises[i].sets[si].seconds = String(Int(max(0, min(3600, value.rounded()))))
      } else if m == "distance" {
        d.exercises[i].sets[si].metres = kgText(max(0, min(10000, value.rounded())))
      } else {
        d.exercises[i].sets[si].reps = String(Int(max(0, min(200, value.rounded()))))
      }
    }
  }

  /// Done with this set: rest starts, and a new best shows for a moment.
  func done() {
    guard let d = draft, let si = setIndex else { return }
    let ex = d.exercises[current]
    let s = ex.sets[si]
    let m = measure(ex)
    guard !s.done, Self.complete(s, m) else { return }
    let reps = m == "reps" ? Int(s.reps) ?? 0 : 0
    let kg = Double(s.kg) ?? 0
    let i = current
    let restEnds = nowMs() + d.rest * 1000
    change { d in
      d.exercises[i].sets[si].kg = kgText(kg)
      d.exercises[i].sets[si].done = true
      d.restEnds = restEnds
    }
    WKInterfaceDevice.current().play(.click)
    let key = ex.name.lowercased()
    if m == "reps", !flashed.contains(key), let k = kit?.exercise(ex.name), let was = k.best, reps <= k.pr.count, let beat = k.pr[reps - 1], kg >= beat {
      flashed.insert(key)
      prs += 1
      flash = PrFlash(exercise: ex.name, kg: kg, reps: reps, was: was)
      WKInterfaceDevice.current().play(.success)
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
        if self?.flash?.exercise == ex.name { self?.flash = nil }
      }
    }
    // The last set of this exercise: the next one with sets left comes up.
    if !(draft?.exercises[i].sets.contains { !$0.done } ?? true), let next = draft?.exercises.indices.first(where: { j in j > i && draft!.exercises[j].sets.contains { !$0.done } }) {
      current = next
    }
    scheduleTaps()
  }

  /// A set with what its measure needs: reps, a hold's seconds or a carry's metres.
  static func complete(_ s: LiftDraft.DraftSet, _ measure: String) -> Bool {
    switch measure {
    case "time": return (Double(s.seconds ?? "") ?? 0) >= 1
    case "distance": return (Double(s.metres ?? "") ?? 0) >= 1
    default: return (Int(s.reps) ?? 0) >= 1
    }
  }

  func addSet(to i: Int) {
    guard let d = draft, d.exercises.indices.contains(i) else { return }
    let last = d.exercises[i].sets.last
    change { d in d.exercises[i].sets.append(LiftDraft.DraftSet(kg: last?.kg ?? "", reps: last?.reps ?? "", done: false, seconds: last?.seconds, metres: last?.metres)) }
    current = i
  }

  func addExercise(_ name: String) {
    change { d in d.exercises.append(LiftDraft.DraftExercise(name: name, sets: Self.setsFromLast(kit?.exercise(name)), measure: kit?.exercise(name)?.measure)) }
    current = (draft?.exercises.count ?? 1) - 1
  }

  /// On to the next exercise (round to the first).
  func skip() {
    guard let n = draft?.exercises.count, n > 0 else { return }
    current = (current + 1) % n
  }

  func moveRest(by seconds: Double) {
    guard let ends = draft?.restEnds else { return }
    change { d in
      d.rest = max(15, d.rest + seconds)
      d.restEnds = ends + seconds * 1000
    }
    scheduleTaps()
  }

  func endRest() {
    change { d in d.restEnds = nil }
    scheduleTaps()
  }

  /// A tap 10 seconds before the rest is up, and another when it is.
  private func scheduleTaps() {
    taps.forEach { $0.cancel() }
    taps = []
    guard let ends = draft?.restEnds else { return }
    let left = (ends - nowMs()) / 1000
    if left > 10 {
      let warn = DispatchWorkItem { WKInterfaceDevice.current().play(.click) }
      DispatchQueue.main.asyncAfter(deadline: .now() + left - 10, execute: warn)
      taps.append(warn)
    }
    if left > 0 {
      let up = DispatchWorkItem { [weak self] in
        WKInterfaceDevice.current().play(.notification)
        guard let self, self.draft?.restEnds == ends else { return }
        self.draft?.restEnds = nil
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + left, execute: up)
      taps.append(up)
    }
  }

  func togglePause() {
    guard let session else {
      paused.toggle()
      return
    }
    if paused { session.resume() } else { session.pause() }
    paused.toggle()
  }

  var doneSets: Int { draft?.exercises.reduce(0) { $0 + $1.sets.filter(\.done).count } ?? 0 }
  var totalSets: Int { draft?.exercises.reduce(0) { $0 + $1.sets.count } ?? 0 }

  var elapsed: Double {
    guard let d = draft, let start = parseDate(d.startedAt) else { return 0 }
    return max(0, Date().timeIntervalSince(start))
  }

  // MARK: Finishing

  func finish(effort: Int) async {
    await stop(save: true, effort: effort, tellPhone: true)
  }

  func discard() async {
    await stop(save: false, effort: nil, tellPhone: true)
  }

  /// Ends the workout: saved to Health with its effort when kept. `tellPhone`: finished here, so the
  /// phone saves the sets (or drops its draft); not when the phone finished it.
  private func stop(save: Bool, effort: Int?, tellPhone: Bool) async {
    guard active, let d = draft else { return }
    taps.forEach { $0.cancel() }
    taps = []
    let end = Date()
    var average: Int?
    if let stats = builder?.statistics(for: HKQuantityType(.heartRate)), let q = stats.averageQuantity() {
      average = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
    }
    let (s, b) = (session, builder)
    session = nil
    builder = nil
    active = false
    finishing = false
    flash = nil
    s?.end()
    var workout: HKWorkout?
    if let b {
      _ = try? await b.endCollection(at: end)
      if save { workout = try? await b.finishWorkout() } else { b.discardWorkout() }
    }
    if #available(watchOS 11.0, *), let workout, let effort {
      let sample = HKQuantitySample(type: HKQuantityType(.workoutEffortScore), quantity: HKQuantity(unit: .appleEffortScore(), doubleValue: Double(effort)), start: workout.startDate, end: workout.endDate)
      try? await store.relateWorkoutEffortSample(sample, with: workout, activity: nil)
    }
    let sets = d.exercises.flatMap { e in
      e.sets.compactMap { s -> LiftDone.DoneSet? in
        let m = measure(e)
        guard s.done, Self.complete(s, m) else { return nil }
        let kg = Double(s.kg) ?? 0
        if m == "time" { return LiftDone.DoneSet(exercise: e.name, kg: kg, reps: 0, seconds: Double(s.seconds ?? "")) }
        if m == "distance" { return LiftDone.DoneSet(exercise: e.name, kg: kg, reps: 0, metres: Double(s.metres ?? "")) }
        return LiftDone.DoneSet(exercise: e.name, kg: kg, reps: Int(s.reps) ?? 0)
      }
    }
    let seconds = max(60, end.timeIntervalSince(parseDate(d.startedAt) ?? end))
    if tellPhone {
      if save, !sets.isEmpty {
        let done = LiftDone(id: d.id, healthId: workout?.uuid.uuidString, name: d.name, extraId: d.extraId, startedAt: d.startedAt, seconds: seconds, effort: effort ?? 7, sets: sets)
        if let data = try? JSONEncoder().encode(done), let json = String(data: data, encoding: .utf8) { Self.queue(["liftDone": json]) }
      } else {
        Self.queue(["liftGone": d.id])
      }
    }
    draft = nil
    if save { summary = LiftSummary(name: d.name, seconds: seconds, sets: sets.count, averageHeartRate: average, prs: prs, muscles: muscleCounts(sets.map(\.exercise))) }
  }

  /// Each set counts once toward every muscle its exercise works, as the phone's setsByMuscle does.
  private func muscleCounts(_ exercises: [String]) -> [MuscleCount] {
    var count: [String: Int] = [:]
    var order: [String] = []
    for name in exercises {
      for m in kit?.exercise(name)?.muscles ?? [] {
        if count[m] == nil { order.append(m) }
        count[m, default: 0] += 1
      }
    }
    return order.enumerated()
      .sorted { (count[$0.element]!, -$0.offset) > (count[$1.element]!, -$1.offset) }
      .map { MuscleCount(muscle: $0.element, sets: count[$0.element]!) }
  }

  // MARK: To the phone

  /// The draft, when the phone is in reach.
  private func send() {
    guard let draft, WCSession.isSupported(), WCSession.default.activationState == .activated, WCSession.default.isReachable,
          let data = try? JSONEncoder().encode(draft), let json = String(data: data, encoding: .utf8) else { return }
    WCSession.default.sendMessage(["liftDraft": json], replyHandler: nil, errorHandler: nil)
  }

  /// Arrives on the phone whenever the two next meet.
  private static func queue(_ body: [String: Any]) {
    guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
    WCSession.default.transferUserInfo(body)
  }

  fileprivate func took(_ bpm: Int) {
    guard active else { return }
    heartRate = bpm
  }

  fileprivate func ended() {
    // Ended from the Watch's own controls: keep what was logged.
    guard active, session != nil else { return }
    finishing = true
  }
}

extension LiftSession: HKWorkoutSessionDelegate {
  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
    if toState == .ended { Task { @MainActor in LiftSession.shared.ended() } }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {}
}

extension LiftSession: HKLiveWorkoutBuilderDelegate {
  nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

  nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
    let type = HKQuantityType(.heartRate)
    guard collectedTypes.contains(type), let q = workoutBuilder.statistics(for: type)?.mostRecentQuantity() else { return }
    let bpm = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
    Task { @MainActor in LiftSession.shared.took(bpm) }
  }
}

// MARK: - Screens

private let good = Color(red: 0x3F / 255, green: 0xC4 / 255, blue: 0x7A / 255)
private let heartRed = Color(red: 1, green: 0x4D / 255, blue: 0x5E / 255)

private func clock(_ seconds: Double) -> String {
  let s = max(0, Int(seconds.rounded()))
  return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
}

/// Today's planned lift on the app's first screen, or a way to start one.
struct LiftStartCard: View {
  @ObservedObject var lift: LiftSession

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      if let planned = lift.planned {
        Text(planned.name).font(.headline)
        Text(lift.kit?.start.isEmpty == false ? "Planned · \(lift.kit!.start.count) exercises" : "Planned · \(Int(planned.minutes)) min").font(.caption2).foregroundStyle(.secondary)
        Button("Start lift") { Task { await lift.start(empty: false) } }.tint(Palette.accent).padding(.top, 2)
        Button("Empty lift") { Task { await lift.start(empty: true) } }.buttonStyle(.plain).font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity)
      } else {
        Button {
          Task { await lift.start(empty: lift.kit?.start.isEmpty ?? true) }
        } label: {
          Label("Start a lift", systemImage: "dumbbell.fill")
        }
      }
    }
  }
}

struct LiftView: View {
  @ObservedObject var lift: LiftSession
  @State private var page = 1

  var body: some View {
    if let summary = lift.summary, !lift.active {
      LiftSummaryView(summary: summary) { lift.summary = nil }
    } else if lift.finishing {
      LiftEffortView(lift: lift)
    } else {
      TabView(selection: $page) {
        LiftControlsView(lift: lift).tag(0)
        LiftNowView(lift: lift).tag(1)
        LiftExercisesView(lift: lift) { page = 1 }.tag(2)
      }
      .tabViewStyle(.page)
      .overlay {
        if let flash = lift.flash { LiftPrView(flash: flash, lb: lift.inLb).onTapGesture { lift.flash = nil } }
      }
    }
  }
}

/// The set to do, or the rest before it.
struct LiftNowView: View {
  @ObservedObject var lift: LiftSession

  var body: some View {
    if let ends = lift.draft?.restEnds, ends > Date().timeIntervalSince1970 * 1000 {
      LiftRestView(lift: lift, ends: Date(timeIntervalSince1970: ends / 1000))
    } else {
      LiftSetView(lift: lift)
    }
  }
}

struct LiftSetView: View {
  @ObservedObject var lift: LiftSession
  @State private var field: LiftField = .kg
  @State private var picking = false

  var body: some View {
    if let d = lift.draft, d.exercises.indices.contains(lift.current), let si = lift.setIndex {
      let ex = d.exercises[lift.current]
      let m = lift.measure(ex)
      let last = lift.kit?.exercise(ex.name)?.last.filter { m == "time" ? ($0.seconds ?? 0) > 0 : m == "distance" ? ($0.metres ?? 0) > 0 : $0.reps > 0 }
      if let start = lift.holdStart {
        LiftHoldView(name: ex.name, set: si, target: Double(ex.sets[si].seconds ?? "") ?? 0, start: start) { lift.stopHold() }
      } else {
        VStack(alignment: .leading, spacing: 5) {
          Text(ex.name).font(.footnote.weight(.semibold)).foregroundStyle(Palette.accent).lineLimit(1)
          Text(lastLine(set: si, of: ex.sets.count, measure: m, last: last.flatMap { si < $0.count ? $0[si] : nil })).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
          HStack(spacing: 6) {
            box(lift.inLb ? "lb" : "kg", ex.sets[si].kg.isEmpty ? "0" : weightText(Double(ex.sets[si].kg) ?? 0, lb: lift.inLb), .kg)
            box(m == "time" ? "Time" : m == "distance" ? "m" : "Reps", secondText(ex.sets[si], m), .reps)
          }
          .crown(lift: lift, field: field, measure: m)
          if m == "time" && !ex.sets[si].done {
            Button {
              lift.startHold()
              field = .kg
            } label: {
              Label("Start", systemImage: "play.fill").frame(maxWidth: .infinity)
            }
            .tint(Palette.accent)
          } else {
            Button {
              lift.done()
              field = .kg
            } label: {
              Label("Done", systemImage: "checkmark").frame(maxWidth: .infinity)
            }
            .tint(good)
            .disabled(ex.sets[si].done || !LiftSession.complete(ex.sets[si], m))
          }
          HStack(spacing: 3) {
            ForEach(Array(ex.sets.enumerated()), id: \.offset) { i, s in
              Capsule().fill(s.done ? good : i == si ? Palette.accent : Color.white.opacity(0.2)).frame(height: 4)
            }
          }
        }
      }
    } else {
      VStack(spacing: 8) {
        Text(lift.draft?.exercises.isEmpty ?? true ? "No exercises yet" : "All sets done").font(.footnote).foregroundStyle(.secondary)
        Button("Add exercise") { picking = true }
        if !(lift.draft?.exercises.isEmpty ?? true) { Button("Add set") { lift.addSet(to: lift.current) } }
      }
      .sheet(isPresented: $picking) { LiftPickerView(lift: lift) { picking = false } }
    }
  }

  private func lastLine(set si: Int, of n: Int, measure: String, last: LiftKit.Exercise.KitSet?) -> String {
    let base = "Set \(si + 1) of \(n)"
    guard let last else { return base }
    let w = last.kg == 0 ? "BW" : weightText(last.kg, lb: lift.inLb)
    if measure == "time" { return "\(base) · last \(holdText(last.seconds ?? 0))" }
    if measure == "distance" { return "\(base) · last \(w) × \(kgText(last.metres ?? 0)) m" }
    return "\(base) · last \(w) × \(last.reps)"
  }

  private func secondText(_ s: LiftDraft.DraftSet, _ measure: String) -> String {
    switch measure {
    case "time": return holdText(Double(s.seconds ?? "") ?? 0)
    case "distance": return (s.metres ?? "").isEmpty ? "–" : s.metres!
    default: return s.reps.isEmpty ? "–" : s.reps
    }
  }

  private func box(_ label: String, _ value: String, _ f: LiftField) -> some View {
    Button {
      field = f
    } label: {
      VStack(alignment: .leading, spacing: 0) {
        Text(label).font(.caption2).foregroundStyle(.secondary)
        Text(value).font(.system(size: 26, weight: .bold, design: .rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 8)
      .padding(.vertical, 4)
      .background(RoundedRectangle(cornerRadius: 12).fill(field == f ? Palette.accentSoft : Color.white.opacity(0.12)))
      .overlay(RoundedRectangle(cornerRadius: 12).stroke(field == f ? Palette.accent : .clear, lineWidth: 2))
    }
    .buttonStyle(.plain)
  }
}

/// The Digital Crown sets the picked field: weight in 2.5 kg (or 5 lb) steps, reps one at a time,
/// a hold in 5 seconds, a carry in 5 metres.
private struct Crown: ViewModifier {
  @ObservedObject var lift: LiftSession
  let field: LiftField
  let measure: String

  @ViewBuilder
  func body(content: Content) -> some View {
    let binding = Binding<Double>(get: { lift.value(field) }, set: { lift.set(field, $0) })
    if field == .kg {
      content.focusable().digitalCrownRotation(binding, from: 0, through: lift.inLb ? 1100 : 500, by: lift.inLb ? 5 : 2.5, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
    } else if measure == "time" {
      content.focusable().digitalCrownRotation(binding, from: 0, through: 600, by: 5, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
    } else if measure == "distance" {
      content.focusable().digitalCrownRotation(binding, from: 0, through: 1000, by: 5, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
    } else {
      content.focusable().digitalCrownRotation(binding, from: 0, through: 50, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
    }
  }
}

private extension View {
  func crown(lift: LiftSession, field: LiftField, measure: String) -> some View { modifier(Crown(lift: lift, field: field, measure: measure)) }
}

struct LiftRestView: View {
  @ObservedObject var lift: LiftSession
  let ends: Date
  @Environment(\.isLuminanceReduced) private var dim

  var body: some View {
    VStack(spacing: 4) {
      ZStack {
        if !dim {
          TimelineView(.periodic(from: .now, by: 1)) { context in
            let total = max(lift.draft?.rest ?? 120, 1)
            let left = max(0, ends.timeIntervalSince(context.date))
            Circle().stroke(Color.white.opacity(0.15), lineWidth: 8)
            Circle().trim(from: 0, to: left / total).stroke(Palette.accent, style: StrokeStyle(lineWidth: 8, lineCap: .round)).rotationEffect(.degrees(-90))
          }
        }
        VStack(spacing: 0) {
          Text(timerInterval: Date()...max(ends, Date()), countsDown: true).font(.system(size: 28, weight: .bold, design: .rounded)).monospacedDigit().multilineTextAlignment(.center)
          HStack(spacing: 3) {
            Text("Rest")
            if let hr = lift.heartRate {
              Image(systemName: "heart.fill").foregroundStyle(heartRed)
              Text("\(hr)").monospacedDigit()
            }
          }
          .font(.caption2)
          .foregroundStyle(.secondary)
        }
      }
      .frame(width: 104, height: 104)
      .opacity(dim ? 0.7 : 1)
      if let next = nextLine { Text(next).font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8) }
      if !dim {
        HStack(spacing: 4) {
          Button("−15") { lift.moveRest(by: -15) }
          Button("+15") { lift.moveRest(by: 15) }
          Button("Skip") { lift.endRest() }
        }
        .font(.footnote)
        .buttonStyle(.bordered)
      }
    }
  }

  private var nextLine: String? {
    guard let d = lift.draft, d.exercises.indices.contains(lift.current), let si = lift.setIndex else { return nil }
    let ex = d.exercises[lift.current]
    let s = ex.sets[si]
    guard !s.done else { return nil }
    switch lift.measure(ex) {
    case "time": return "Next: \(ex.name) \(holdText(Double(s.seconds ?? "") ?? 0))"
    case "distance": return "Next: \(ex.name) \(s.metres ?? "") m"
    default: return "Next: \(ex.name) \(s.kg.isEmpty ? "" : "\(weightText(Double(s.kg) ?? 0, lb: lift.inLb)) × ")\(s.reps)"
    }
  }
}

/// A hold being timed: a ring counting down to the target, then up while you hold on.
struct LiftHoldView: View {
  let name: String
  let set: Int
  let target: Double
  let start: Date
  let stop: () -> Void

  var body: some View {
    VStack(spacing: 4) {
      Text("\(name) · set \(set + 1)").font(.footnote.weight(.semibold)).foregroundStyle(Palette.accent).lineLimit(1)
      TimelineView(.periodic(from: start, by: 1)) { context in
        let held = max(0, context.date.timeIntervalSince(start))
        let left = target - held
        ZStack {
          Circle().stroke(Color.white.opacity(0.15), lineWidth: 8)
          if target > 0 {
            Circle().trim(from: 0, to: min(1, held / target)).stroke(Palette.accent, style: StrokeStyle(lineWidth: 8, lineCap: .round)).rotationEffect(.degrees(-90))
          }
          VStack(spacing: 0) {
            Text(holdText(target > 0 && left > 0 ? left : held)).font(.system(size: 30, weight: .bold, design: .rounded)).monospacedDigit()
            if target > 0 { Text("of \(holdText(target))").font(.caption2).foregroundStyle(.secondary) }
          }
        }
        .frame(width: 100, height: 100)
      }
      Button(action: stop) { Text("Stop").frame(maxWidth: .infinity) }
    }
  }
}

struct LiftPrView: View {
  let flash: PrFlash
  let lb: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      Text(flash.exercise).font(.footnote.weight(.semibold)).foregroundStyle(Palette.accent).lineLimit(1)
      Text("PR").font(.caption.weight(.bold)).padding(.horizontal, 6).padding(.vertical, 1).background(Capsule().fill(Palette.accent))
      Text("\(weightText(flash.kg, lb: lb)) × \(flash.reps)").font(.system(size: 26, weight: .bold, design: .rounded)).monospacedDigit()
      Text("Beats your best estimated 1 rep, \(weightText(flash.was, lb: lb)) \(lb ? "lb" : "kg")").font(.caption2).foregroundStyle(.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(Color.black)
  }
}

struct LiftExercisesView: View {
  @ObservedObject var lift: LiftSession
  let open: () -> Void
  @State private var picking = false

  var body: some View {
    List {
      if let d = lift.draft {
        Section {
          ForEach(Array(d.exercises.enumerated()), id: \.offset) { i, ex in
            Button {
              lift.current = i
              open()
            } label: {
              HStack {
                Text(ex.name).font(.footnote).lineLimit(1)
                Spacer()
                let done = ex.sets.filter(\.done).count
                Text(done == ex.sets.count && done > 0 ? "\(done)/\(ex.sets.count) ✓" : "\(done)/\(ex.sets.count)")
                  .font(.footnote)
                  .monospacedDigit()
                  .foregroundStyle(done == ex.sets.count && done > 0 ? good : i == lift.current ? Palette.accent : .secondary)
              }
            }
          }
        } header: {
          Text("\(clock(lift.elapsed)) · \(lift.doneSets) of \(lift.totalSets) sets")
        }
        if !d.exercises.isEmpty { Button("Add set") { lift.addSet(to: lift.current) } }
        Button("Add exercise") { picking = true }
      }
    }
    .sheet(isPresented: $picking) { LiftPickerView(lift: lift) { picking = false; open() } }
  }
}

/// Exercises from the rider's own lifts and Lactic's list; new names are added on the phone.
struct LiftPickerView: View {
  @ObservedObject var lift: LiftSession
  let close: () -> Void

  var body: some View {
    let taken = Set((lift.draft?.exercises ?? []).map { $0.name.lowercased() })
    List((lift.kit?.exercises ?? []).filter { !taken.contains($0.name.lowercased()) }, id: \.name) { ex in
      Button(ex.name) {
        lift.addExercise(ex.name)
        close()
      }
    }
  }
}

struct LiftControlsView: View {
  @ObservedObject var lift: LiftSession
  @State private var discarding = false

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 8) {
        Button(lift.paused ? "Resume" : "Pause") { lift.togglePause() }
          .tint(lift.paused ? good : Palette.warning)
        Button("Skip") { lift.skip() }
      }
      Button("Finish") { lift.finishing = true }
        .tint(.white)
        .disabled(lift.doneSets == 0)
      Button("Discard", role: .destructive) { discarding = true }
        .tint(heartRed)
    }
    .buttonStyle(.bordered)
    .confirmationDialog("Discard this lift?", isPresented: $discarding) {
      Button("Discard", role: .destructive) { Task { await lift.discard() } }
      Button("Keep going", role: .cancel) {}
    }
  }
}

struct LiftEffortView: View {
  @ObservedObject var lift: LiftSession
  @State private var effort = 7.0
  @State private var saving = false

  var body: some View {
    let n = Int(effort.rounded())
    VStack(spacing: 4) {
      Text("Effort").font(.headline)
      Text("\(n)").font(.system(size: 44, weight: .bold, design: .rounded)).monospacedDigit().foregroundStyle(n >= 7 ? Palette.warning : n >= 4 ? .primary : good)
      Text(word(n)).font(.footnote).foregroundStyle(.secondary)
      HStack(spacing: 2) {
        ForEach(1...10, id: \.self) { i in
          Capsule().fill(i <= n ? (i >= 7 ? Palette.warning : good) : Color.white.opacity(0.2)).frame(height: 5)
        }
      }
      HStack {
        Button("Back") { lift.finishing = false }
        Button(saving ? "Saving" : "Save") {
          saving = true
          Task { await lift.finish(effort: n) }
        }
        .tint(Palette.accent)
        .disabled(saving)
      }
      .padding(.top, 4)
    }
    .focusable()
    .digitalCrownRotation($effort, from: 1, through: 10, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
  }

  private func word(_ n: Int) -> String {
    switch n {
    case ...3: return "Easy"
    case 4...6: return "Moderate"
    case 7...8: return "Hard"
    default: return "All out"
    }
  }
}

struct LiftSummaryView: View {
  let summary: LiftSummary
  let done: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        Text("Lift saved").font(.headline)
        Text("\(summary.name) · in Lactic").font(.footnote).foregroundStyle(.secondary).lineLimit(2)
        if !summary.muscles.isEmpty {
          MuscleMapView(muscles: summary.muscles).padding(.vertical, 4)
          Text(summary.muscles.prefix(3).map { "\($0.muscle) \($0.sets)" }.joined(separator: " · "))
            .font(.caption2).foregroundStyle(.secondary).frame(maxWidth: .infinity)
        }
        row("Time", clock(summary.seconds))
        row("Sets", "\(summary.sets)")
        if let hr = summary.averageHeartRate { row("Avg HR", "\(hr)") }
        if summary.prs > 0 { row("PRs", "\(summary.prs)") }
        Button("Done", action: done).padding(.top, 6)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func row(_ label: String, _ value: String) -> some View {
    HStack {
      Text(label).foregroundStyle(.secondary)
      Spacer()
      Text(value).monospacedDigit()
    }
    .font(.footnote)
  }
}
