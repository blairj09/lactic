// A Lactic ride on the Apple Watch: the Watch's heart rate for a ride on the iPhone or on the
// computer. When a ride that takes its heart rate from the Watch starts, Lactic on the iPhone opens
// this app with a cycling workout (HKHealthStore.startWatchApp, plugins/lactic-phone WatchRide.swift).
// This runs the workout, mirrors it to the iPhone and sends each heart rate as it comes; the iPhone
// hands it to the ride on the phone, or passes it to the computer over the paired link. The iPhone
// sends back the ride as its Live Activity shows it (web/lib/ride/live-activity.ts), which this
// shows, and the Pause, Skip and End buttons go back the same way. Nothing is worked out here.
//
// The workout is never saved on the Watch: Lactic saves the ride to Apple Health itself, so Health
// gets one cycling workout, not two.

import HealthKit
import SwiftUI
import WatchKit

/// The ride as the iPhone's Live Activity has it: only the fields shown here.
struct WatchRideState: Decodable, Equatable {
  struct Bar: Decodable, Equatable {
    let share: Double
    let step: Int
  }

  let phase: String
  let title: String
  let interval: String?
  let counter: String?
  let intervalEnd: Double?
  let intervalLeft: Double
  let target: String?
  let power: Double?
  let tone: String?
  let bar: [Bar]
  let at: Double
  let note: String?
}

/// A finished ride, for the last screen.
struct WatchRideSummary: Equatable {
  let title: String
  let note: String?
  let averageHeartRate: Int?
}

/// What goes between the Watch and the iPhone, as JSON.
private struct ToPhone: Encodable {
  var hr: Int?
  var control: String?
}

private struct FromPhone: Decodable {
  struct End: Decodable {
    let saved: Bool
  }

  let state: WatchRideState?
  let end: End?
}

@MainActor
final class RideSession: NSObject, ObservableObject {
  static let shared = RideSession()

  /// A workout is running (or starting) for a ride.
  @Published private(set) var active = false
  @Published private(set) var heartRate: Int?
  @Published private(set) var ride: WatchRideState?
  @Published var summary: WatchRideSummary?

  private let store = HKHealthStore()
  private var session: HKWorkoutSession?
  private var builder: HKLiveWorkoutBuilder?
  private var mirrored = false

  /// The iPhone opened this app for a ride.
  func start(_ configuration: HKWorkoutConfiguration) async {
    guard session == nil, HKHealthStore.isHealthDataAvailable() else { return }
    try? await store.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [HKQuantityType(.heartRate)])
    do {
      let s = try HKWorkoutSession(healthStore: store, configuration: configuration)
      let b = s.associatedWorkoutBuilder()
      b.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
      s.delegate = self
      b.delegate = self
      session = s
      builder = b
      summary = nil
      ride = nil
      heartRate = nil
      active = true
      let now = Date()
      s.startActivity(with: now)
      try await b.beginCollection(at: now)
      try await mirror()
    } catch {
      await stop(saved: false)
    }
  }

  private func mirror() async throws {
    guard let session, !mirrored else { return }
    try await session.startMirroringToCompanionDevice()
    mirrored = true
  }

  /// A button on the ride's controls: the iPhone runs it on the ride.
  func press(_ control: String) {
    send(ToPhone(control: control))
  }

  /// Ends the workout without saving it (Lactic saves the ride). `saved`: the ride was kept, so
  /// show its summary.
  func stop(saved: Bool) async {
    let last = ride
    var average: Int?
    if let stats = builder?.statistics(for: HKQuantityType(.heartRate)), let q = stats.averageQuantity() {
      average = Int(q.doubleValue(for: Self.bpm).rounded())
    }
    // Cleared first: ending makes the session call back, which must find nothing left to stop.
    let (s, b) = (session, builder)
    session = nil
    builder = nil
    mirrored = false
    active = false
    heartRate = nil
    ride = nil
    s?.end()
    if let b {
      _ = try? await b.endCollection(at: Date())
      b.discardWorkout()
    }
    if saved, let last {
      summary = WatchRideSummary(title: last.title, note: last.note, averageHeartRate: average)
    }
  }

  private static let bpm = HKUnit.count().unitDivided(by: .minute())

  private func send(_ message: ToPhone) {
    guard let session, mirrored, let data = try? JSONEncoder().encode(message) else { return }
    Task { try? await session.sendToRemoteWorkoutSession(data: data) }
  }

  fileprivate func took(_ bpm: Int) {
    guard active else { return }
    heartRate = bpm
    send(ToPhone(hr: bpm))
  }

  fileprivate func received(_ data: Data) async {
    guard let message = try? JSONDecoder().decode(FromPhone.self, from: data) else { return }
    if let state = message.state {
      ride = state
      // The workout is done on the iPhone or computer: show how it went and stop.
      if state.phase == "done" { await stop(saved: true) }
    }
    if let end = message.end { await stop(saved: end.saved) }
  }

  fileprivate func lostPhone() {
    mirrored = false
    // The iPhone went out of reach (or Lactic there closed): offer the workout again, so it picks
    // the heart rate up when it comes back.
    Task {
      try? await Task.sleep(nanoseconds: 5_000_000_000)
      try? await mirror()
    }
  }

  fileprivate func ended() {
    guard session != nil else { return }
    Task { await stop(saved: false) }
  }
}

extension RideSession: HKWorkoutSessionDelegate {
  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
    // Ended from the Watch's own controls (the side button, say) rather than the ride.
    if toState == .ended { Task { @MainActor in RideSession.shared.ended() } }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
    Task { @MainActor in RideSession.shared.ended() }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
    Task { @MainActor in
      for d in data { await RideSession.shared.received(d) }
    }
  }

  nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didDisconnectFromRemoteDeviceWithError error: Error?) {
    Task { @MainActor in RideSession.shared.lostPhone() }
  }
}

extension RideSession: HKLiveWorkoutBuilderDelegate {
  nonisolated func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

  nonisolated func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
    let type = HKQuantityType(.heartRate)
    guard collectedTypes.contains(type), let q = workoutBuilder.statistics(for: type)?.mostRecentQuantity() else { return }
    let bpm = Int(q.doubleValue(for: HKUnit.count().unitDivided(by: .minute())).rounded())
    Task { @MainActor in RideSession.shared.took(bpm) }
  }
}

// MARK: - Screens

struct RideView: View {
  @ObservedObject var session: RideSession

  var body: some View {
    if let summary = session.summary, !session.active {
      RideSummaryView(summary: summary) { session.summary = nil }
    } else {
      TabView {
        RideNowView(heartRate: session.heartRate, ride: session.ride)
        RideControlsView(paused: session.ride?.phase == "paused") { session.press($0) }
      }
      .tabViewStyle(.page)
    }
  }
}

private let heartRed = Color(red: 1, green: 0x4D / 255, blue: 0x5E / 255)

struct RideNowView: View {
  let heartRate: Int?
  let ride: WatchRideState?

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Label("HR", systemImage: "heart.fill").font(.footnote.weight(.semibold)).foregroundStyle(heartRed)
      HStack(alignment: .firstTextBaseline, spacing: 3) {
        Text(heartRate.map(String.init) ?? "--").font(.system(size: 50, weight: .bold, design: .rounded)).monospacedDigit()
        Text("bpm").font(.footnote).foregroundStyle(.secondary)
      }
      if let ride {
        if ride.phase == "ready" {
          Text(ride.title).font(.footnote.weight(.semibold)).lineLimit(1)
          if let note = ride.note { Text(note).font(.caption2).foregroundStyle(.secondary).lineLimit(2) }
        } else {
          Row(label: ride.phase == "paused" ? "Paused" : "Interval") { IntervalClock(ride: ride) }
          if let target = ride.target {
            Row(label: "Power") {
              HStack(spacing: 0) {
                if let power = ride.power {
                  Text("\(Int(power.rounded()))").foregroundStyle(tone(ride.tone))
                  Text(" / ")
                }
                Text(target)
              }
            }
          } else if let power = ride.power {
            Row(label: "Power") { Text("\(Int(power.rounded())) W") }
          }
          if !ride.bar.isEmpty { RideBar(bar: ride.bar, at: ride.at).frame(height: 5).padding(.top, 4) }
        }
      } else {
        Text("Sending heart rate").font(.footnote).foregroundStyle(.secondary)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func tone(_ t: String?) -> Color {
    switch t {
    case "on": return Color(red: 0x3F / 255, green: 0xC4 / 255, blue: 0x7A / 255)
    case "under", "over": return Palette.warning
    default: return .primary
    }
  }
}

private struct Row<Value: View>: View {
  let label: String
  @ViewBuilder let value: () -> Value

  var body: some View {
    HStack {
      Text(label).foregroundStyle(.secondary)
      Spacer()
      value().font(.footnote.weight(.semibold)).monospacedDigit()
    }
    .font(.footnote)
  }
}

/// Counts down by itself while riding, so it keeps time between the iPhone's updates.
private struct IntervalClock: View {
  let ride: WatchRideState

  var body: some View {
    if ride.phase == "riding", let end = ride.intervalEnd, end > Date().timeIntervalSince1970 {
      Text(timerInterval: Date()...Date(timeIntervalSince1970: end), countsDown: true)
    } else {
      Text(clock(ride.intervalLeft))
    }
  }

  private func clock(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded()))
    return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
  }
}

private struct RideBar: View {
  let bar: [WatchRideState.Bar]
  let at: Double

  var body: some View {
    GeometryReader { geo in
      let spacing: CGFloat = 1.5
      let usable = max(geo.size.width - spacing * CGFloat(max(bar.count - 1, 0)), 1)
      HStack(spacing: spacing) {
        ForEach(Array(bar.enumerated()), id: \.offset) { _, b in
          Rectangle().fill(b.step == 0 ? Color.white.opacity(0.25) : ZoneColor.of(b.step)).frame(width: max(usable * b.share, 1))
        }
      }
      .overlay(alignment: .leading) {
        Rectangle().fill(Color.white).frame(width: 2).offset(x: geo.size.width * min(max(at, 0), 1) - 1)
      }
      .clipShape(Capsule())
    }
  }
}

struct RideControlsView: View {
  let paused: Bool
  let press: (String) -> Void
  @State private var confirming = false

  var body: some View {
    VStack(spacing: 8) {
      HStack(spacing: 8) {
        Button(paused ? "Resume" : "Pause") { press("onPlayPause") }
          .tint(paused ? Color(red: 0x3F / 255, green: 0xC4 / 255, blue: 0x7A / 255) : Palette.warning)
        Button("Skip") { press("onSkip") }
      }
      Button("End ride", role: .destructive) { confirming = true }
        .tint(heartRed)
      Text("Controls the ride in Lactic").font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center)
    }
    .buttonStyle(.bordered)
    .confirmationDialog("End the ride?", isPresented: $confirming) {
      Button("End ride", role: .destructive) { press("onEnd") }
      Button("Keep riding", role: .cancel) {}
    }
  }
}

struct RideSummaryView: View {
  let summary: WatchRideSummary
  let done: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        Text("Ride saved").font(.headline)
        Text(summary.title).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
        if let note = summary.note { Text(note).font(.footnote).monospacedDigit() }
        if let hr = summary.averageHeartRate {
          HStack {
            Text("Avg HR").foregroundStyle(.secondary)
            Spacer()
            Text("\(hr)").monospacedDigit()
          }
          .font(.footnote)
        }
        Button("Done", action: done).padding(.top, 6)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}
