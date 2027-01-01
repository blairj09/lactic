// A Hyrox session on Apple Watch: today's planned one, step by step, a split each time you tap Done
// (or double-tap your fingers, on a Watch that has Double Tap), with heart rate from a workout. The
// iPhone sends the steps beforehand, in the "hyrox" field of the lift kit (src/phone/watch-lift.ts), so
// it works with the phone in a bag. The splits go back to the phone like a finished lift does, and
// Lactic saves them there (web/app/hyrox/actions.ts). Nothing is worked out here.
//
// Not in the app while running and Hyrox are hidden (RUNNING_OFFERED in web/lib/sports.ts): Apple wants
// no hidden features, so this compiles only with -D RUNNING_OFFERED, which ios.yml checks still works.

#if RUNNING_OFFERED
import HealthKit
import SwiftUI
import WatchConnectivity
import WatchKit

struct HyroxKit: Codable, Equatable {
  struct Step: Codable, Equatable {
    let label: String
    /// "run", "station", "warmup", "cooldown" or "rest".
    let kind: String
    /// What the goal time asks of it, seconds.
    let target: Double?
  }
  let day: String
  let extraId: String
  let name: String
  let steps: [Step]
  /// Sent back untouched with the splits.
  let record: String
}

private struct KitWrap: Decodable {
  let hyrox: HyroxKit?
}

private struct HyroxDone: Encodable {
  let type = "hyrox"
  let id: String
  let extraId: String
  let healthId: String?
  let startedAt: String
  let seconds: [Double]
  let effort: Int
  let averageHr: Int?
  let record: String
}

struct HyroxSummary: Equatable {
  let name: String
  let seconds: Double
  let averageHeartRate: Int?
}

private let hyroxIso: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return f
}()

final class HyroxSession: NSObject, ObservableObject {
  static let shared = HyroxSession()

  @Published private(set) var kit: HyroxKit?
  @Published private(set) var active = false
  @Published private(set) var splits: [Double] = []
  @Published private(set) var stepStart = Date()
  @Published private(set) var heartRate: Int?
  @Published var finishing = false
  @Published var summary: HyroxSummary?

  private var id = ""
  private var startedAt = Date()
  private let store = HKHealthStore()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?

  override init() {
    super.init()
    if let data = try? Data(contentsOf: Self.kitFile), let kit = try? JSONDecoder().decode(HyroxKit.self, from: data) { self.kit = kit }
  }

  private static var kitFile: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("hyrox-kit.json")
  }

  /// Today's planned session, when the kit is from today.
  var planned: HyroxKit? {
    guard let kit, kit.day == Self.today else { return nil }
    return kit
  }

  private static var today: String {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: Date())
  }

  /// The lift kit came: keep its Hyrox session, if it has one.
  func takeKit(_ json: String) {
    guard let data = json.data(using: .utf8), let wrap = try? JSONDecoder().decode(KitWrap.self, from: data) else { return }
    kit = wrap.hyrox
    if let hyrox = wrap.hyrox, let saved = try? JSONEncoder().encode(hyrox) {
      try? saved.write(to: Self.kitFile, options: .atomic)
    } else {
      try? FileManager.default.removeItem(at: Self.kitFile)
    }
  }

  var steps: [HyroxKit.Step] { kit?.steps ?? [] }
  var at: Int { splits.count }

  func start() async {
    guard !active, planned != nil else { return }
    id = UUID().uuidString.lowercased()
    startedAt = Date()
    splits = []
    stepStart = startedAt
    heartRate = nil
    summary = nil
    finishing = false
    active = true
    await startWorkout(at: startedAt)
  }

  /// The step under way is done: its split, and on to the next (or how hard it was, after the last).
  func next() {
    guard active else { return }
    WKInterfaceDevice.current().play(.click)
    let now = Date()
    splits.append(now.timeIntervalSince(stepStart))
    stepStart = now
    if splits.count >= steps.count { finishing = true }
  }

  func undo() {
    guard active, let last = splits.last else { return }
    splits.removeLast()
    stepStart = stepStart.addingTimeInterval(-last)
    finishing = false
  }

  /// Ends now: the step under way counts as done.
  func finishNow() {
    guard active, !finishing else { return }
    splits.append(Date().timeIntervalSince(stepStart))
    finishing = true
  }

  private func startWorkout(at start: Date) async {
    guard HKHealthStore.isHealthDataAvailable() else { return }
    var share: Set<HKSampleType> = [HKObjectType.workoutType()]
    if #available(watchOS 11.0, *) { share.insert(HKQuantityType(.workoutEffortScore)) }
    try? await store.requestAuthorization(toShare: share, read: [HKQuantityType(.heartRate)])
    let configuration = HKWorkoutConfiguration()
    configuration.activityType = .crossTraining
    configuration.locationType = .indoor
    do {
      let s = try HKWorkoutSession(healthStore: store, configuration: configuration)
      let b = s.associatedWorkoutBuilder()
      b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
      s.delegate = self
      b.delegate = self
      session = s
      builder = b
      s.startActivity(with: start)
      try await b.beginCollection(at: start)
    } catch {
      // No workout (Health turned off for Lactic): the splits still time, without heart rate.
      session = nil
      builder = nil
    }
  }

  func finish(effort: Int) async { await stop(save: true, effort: effort) }
  func discard() async { await stop(save: false, effort: nil) }

  private func stop(save: Bool, effort: Int?) async {
    guard active, let kit else { return }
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
    if save, !splits.isEmpty {
      let done = HyroxDone(id: id, extraId: kit.extraId, healthId: workout?.uuid.uuidString, startedAt: hyroxIso.string(from: startedAt), seconds: splits, effort: effort ?? 8, averageHr: average, record: kit.record)
      // The same queue as a finished lift: the phone tells them apart by type.
      if let data = try? JSONEncoder().encode(done), let json = String(data: data, encoding: .utf8),
         WCSession.isSupported(), WCSession.default.activationState == .activated {
        WCSession.default.transferUserInfo(["liftDone": json])
      }
      summary = HyroxSummary(name: kit.name, seconds: splits.reduce(0, +), averageHeartRate: average)
    }
    splits = []
  }

  fileprivate func took(_ bpm: Int) {
    guard active else { return }
    heartRate = bpm
  }
}

extension HyroxSession: HKWorkoutSessionDelegate {
  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
    if toState == .ended { Task { @MainActor in if HyroxSession.shared.active { HyroxSession.shared.finishing = true } } }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {}
}

extension HyroxSession: HKLiveWorkoutBuilderDelegate {
  nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

  nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
    let type = HKQuantityType(.heartRate)
    guard collectedTypes.contains(type), let q = workoutBuilder.statistics(for: type)?.mostRecentQuantity() else { return }
    let bpm = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
    Task { @MainActor in HyroxSession.shared.took(bpm) }
  }
}

// MARK: - Screens

private let stationOrange = Color(red: 0xF0 / 255, green: 0xA2 / 255, blue: 0x4A / 255)
private let runGreen = Color(red: 0x3F / 255, green: 0xC4 / 255, blue: 0x7A / 255)
private let hyroxHeart = Color(red: 1, green: 0x4D / 255, blue: 0x5E / 255)

private func hyroxClock(_ seconds: Double) -> String {
  let s = max(0, Int(seconds.rounded()))
  return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
}

/// Today's planned Hyrox session on the app's first screen.
struct HyroxStartCard: View {
  @ObservedObject var hyrox: HyroxSession

  var body: some View {
    if let planned = hyrox.planned {
      VStack(alignment: .leading, spacing: 4) {
        Text("HYROX").font(.caption2.weight(.semibold)).foregroundStyle(stationOrange)
        Text(planned.name).font(.headline)
        Text("\(planned.steps.filter { $0.kind == "run" || $0.kind == "station" }.count) splits").font(.caption2).foregroundStyle(.secondary)
        Button("Start") { Task { await hyrox.start() } }.tint(Palette.accent).padding(.top, 2)
      }
    }
  }
}

struct HyroxView: View {
  @ObservedObject var hyrox: HyroxSession

  var body: some View {
    if let summary = hyrox.summary, !hyrox.active {
      ScrollView {
        VStack(alignment: .leading, spacing: 6) {
          Text("Saved").font(.caption2).foregroundStyle(.secondary)
          Text(summary.name).font(.headline)
          Text(hyroxClock(summary.seconds)).font(.title2.monospacedDigit())
          if let hr = summary.averageHeartRate { Text("Average \(hr) bpm").font(.footnote).foregroundStyle(.secondary) }
          Text("Splits are on your iPhone.").font(.footnote).foregroundStyle(.secondary)
          Button("Done") { hyrox.summary = nil }.padding(.top, 4)
        }
      }
    } else if hyrox.finishing {
      HyroxEffortView(hyrox: hyrox)
    } else {
      TabView {
        HyroxControlsView(hyrox: hyrox)
        HyroxNowView(hyrox: hyrox)
      }
      .tabViewStyle(.page)
    }
  }
}

struct HyroxNowView: View {
  @ObservedObject var hyrox: HyroxSession

  var body: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let at = hyrox.at
      let steps = hyrox.steps
      if at < steps.count {
        let step = steps[at]
        VStack(alignment: .leading, spacing: 2) {
          Text("\(step.label.uppercased()) · \(at + 1)/\(steps.count)")
            .font(.caption2.weight(.semibold))
            .foregroundStyle(step.kind == "station" ? stationOrange : step.kind == "run" ? runGreen : .secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
          Text(hyroxClock(context.date.timeIntervalSince(hyrox.stepStart)))
            .font(.system(size: 40, weight: .semibold).monospacedDigit())
          HStack {
            if let hr = hyrox.heartRate { Text("♥ \(hr)").foregroundStyle(hyroxHeart) }
            if let target = step.target { Text("target \(hyroxClock(target))").foregroundStyle(.secondary) }
          }
          .font(.footnote)
          doneButton(next: at + 1 < steps.count ? steps[at + 1].label : nil)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }

  @ViewBuilder private func doneButton(next: String?) -> some View {
    let button = Button(next.map { "Done → \($0)" } ?? "Done") { hyrox.next() }
      .tint(Palette.accent)
      .lineLimit(1)
      .minimumScaleFactor(0.6)
    if #available(watchOS 11.0, *) {
      button.handGestureShortcut(.primaryAction)
    } else {
      button
    }
  }
}

struct HyroxControlsView: View {
  @ObservedObject var hyrox: HyroxSession
  @State private var discarding = false

  var body: some View {
    VStack(spacing: 8) {
      if hyrox.at > 0 { Button("Undo last split") { hyrox.undo() } }
      Button("Finish now") { hyrox.finishNow() }
      Button("Discard", role: .destructive) { discarding = true }
    }
    .confirmationDialog("Discard this session?", isPresented: $discarding) {
      Button("Discard", role: .destructive) { Task { await hyrox.discard() } }
    }
  }
}

struct HyroxEffortView: View {
  @ObservedObject var hyrox: HyroxSession
  @State private var effort = 8.0

  var body: some View {
    VStack(spacing: 6) {
      Text("How hard was it?").font(.footnote)
      Text("\(Int(effort))").font(.system(size: 44, weight: .semibold).monospacedDigit())
        .focusable()
        .digitalCrownRotation($effort, from: 1, through: 10, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
      Button("Save") { Task { await hyrox.finish(effort: Int(effort)) } }.tint(Palette.accent)
      if hyrox.at > 0 { Button("Undo last split") { hyrox.undo() }.font(.footnote).buttonStyle(.plain).foregroundStyle(.secondary) }
    }
  }
}
#endif
