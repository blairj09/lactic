// The floating ride window: picture in picture that stays on top of any app, a show playing full
// screen included. It starts by itself when the rider leaves Lactic mid-ride, and shows what the
// Live Activity does (the interval, its countdown, power against target, the workout bar and
// what's next), drawn here frame by frame from the same state (web/lib/ride/live-activity.ts).
// Countdowns tick from their end moments every second, so the window keeps time even while the
// web view is quiet. iOS shows picture in picture only for something "playing": a sample buffer
// layer fed these frames, under a mix-with-others audio session that plays nothing, so a show's
// sound carries on.

#if canImport(ActivityKit) && os(iOS)
import AVFoundation
import AVKit
import CoreMedia
import UIKit

final class RidePip: NSObject, AVPictureInPictureSampleBufferPlaybackDelegate, AVPictureInPictureControllerDelegate {
  static let shared = RidePip()

  /// Pixels of each frame; picture in picture keeps this 2:1 shape.
  static let size = CGSize(width: 640, height: 320)
  typealias State = LacticRideAttributes.ContentState

  private var state: State?
  private var updatedAt = Date()
  private var host: UIView?
  private var layer: AVSampleBufferDisplayLayer?
  private var timebase: CMTimebase?
  private var controller: AVPictureInPictureController?
  private var timer: Timer?

  /// The ride as it is now, from the web view (the phone's ride or the computer's seen from here).
  func update(_ json: String) {
    guard let next = try? JSONDecoder().decode(State.self, from: Data(json.utf8)) else { return }
    DispatchQueue.main.async {
      self.state = next
      self.updatedAt = Date()
      self.setUp()
      self.render()
    }
  }

  /// The ride's gone: close the window and let the audio session go.
  func stop() {
    DispatchQueue.main.async {
      self.timer?.invalidate()
      self.timer = nil
      self.controller?.stopPictureInPicture()
      self.controller = nil
      self.layer?.flush()
      self.layer = nil
      self.host?.removeFromSuperview()
      self.host = nil
      self.state = nil
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }

  private func setUp() {
    guard controller == nil, AVPictureInPictureController.isPictureInPictureSupported() else { return }
    guard let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows).first(where: \.isKeyWindow)
      ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows).first else { return }
    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try? session.setActive(true)

    // In the window (iOS wants the layer on screen) but too small to see.
    let host = UIView(frame: CGRect(x: 0, y: 0, width: 2, height: 1))
    host.isUserInteractionEnabled = false
    let layer = AVSampleBufferDisplayLayer()
    layer.frame = host.bounds
    layer.videoGravity = .resizeAspect
    var tb: CMTimebase?
    CMTimebaseCreateWithSourceClock(allocator: kCFAllocatorDefault, sourceClock: CMClockGetHostTimeClock(), timebaseOut: &tb)
    if let tb {
      CMTimebaseSetTime(tb, time: CMClockGetTime(CMClockGetHostTimeClock()))
      CMTimebaseSetRate(tb, rate: 1)
      layer.controlTimebase = tb
    }
    host.layer.addSublayer(layer)
    window.addSubview(host)

    let source = AVPictureInPictureController.ContentSource(sampleBufferDisplayLayer: layer, playbackDelegate: self)
    let controller = AVPictureInPictureController(contentSource: source)
    controller.delegate = self
    controller.canStartPictureInPictureAutomaticallyFromInline = true
    controller.requiresLinearPlayback = true
    self.host = host
    self.layer = layer
    self.timebase = tb
    self.controller = controller
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.render() }
  }

  // MARK: Frames

  private func render() {
    guard let layer, let state, let buffer = Self.frame(state, now: Date(), stale: Date().timeIntervalSince(updatedAt) > RideActivity.staleAfter) else { return }
    if layer.status == .failed { layer.flush() }
    layer.enqueue(buffer)
  }

  private static func frame(_ s: State, now: Date, stale: Bool) -> CMSampleBuffer? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in draw(s, now: now, stale: stale) }
    guard let cg = image.cgImage else { return nil }

    var pixels: CVPixelBuffer?
    let attrs = [kCVPixelBufferIOSurfacePropertiesKey: [:], kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary
    CVPixelBufferCreate(kCFAllocatorDefault, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, attrs, &pixels)
    guard let pixels else { return nil }
    CVPixelBufferLockBaseAddress(pixels, [])
    let ctx = CGContext(
      data: CVPixelBufferGetBaseAddress(pixels), width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    ctx?.draw(cg, in: CGRect(origin: .zero, size: size))
    CVPixelBufferUnlockBaseAddress(pixels, [])

    var description: CMVideoFormatDescription?
    CMVideoFormatDescriptionCreateForImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pixels, formatDescriptionOut: &description)
    guard let description else { return nil }
    var timing = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid)
    var buffer: CMSampleBuffer?
    CMSampleBufferCreateReadyWithImageBuffer(allocator: kCFAllocatorDefault, imageBuffer: pixels, formatDescription: description, sampleTiming: &timing, sampleBufferOut: &buffer)
    if let buffer, let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: true) as? [NSMutableDictionary] {
      attachments.first?[kCMSampleAttachmentKey_DisplayImmediately as String] = true
    }
    return buffer
  }

  // MARK: Drawing (the floating window mock: interval, countdown, power against target, bar, next)

  private static let dim = UIColor(white: 1, alpha: 0.62)
  private static let good = UIColor(red: 0x7E / 255, green: 0xE0 / 255, blue: 0xA0 / 255, alpha: 1)
  private static let amber = UIColor(red: 0xE5 / 255, green: 0xA9 / 255, blue: 0x3B / 255, alpha: 1)
  private static let over = UIColor(red: 0xFF / 255, green: 0x8A / 255, blue: 0x80 / 255, alpha: 1)
  private static let zones: [UInt32] = [0xD5DAE6, 0xB2C0EA, 0x8AA2E6, 0x6283E2, 0x3F66DB, 0x2B55D6, 0x1B3593]

  static func zone(_ step: Int?) -> UIColor {
    guard let step, step >= 1, step <= zones.count else { return UIColor(white: 0.5, alpha: 1) }
    let v = zones[step - 1]
    return UIColor(red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255, alpha: 1)
  }

  static func toneColor(_ tone: String?) -> UIColor {
    switch tone {
    case "on": return good
    case "under": return amber
    case "over": return over
    default: return .white
    }
  }

  static func arrow(_ tone: String?) -> String {
    switch tone {
    case "under": return " ▲"
    case "over": return " ▼"
    case "on": return " ✓"
    default: return ""
    }
  }

  private static func font(_ size: CGFloat, _ weight: UIFont.Weight) -> UIFont {
    UIFont.monospacedDigitSystemFont(ofSize: size, weight: weight)
  }

  private static func text(_ s: String, _ font: UIFont, _ color: UIColor, at point: CGPoint, right: Bool = false, maxWidth: CGFloat = 600) {
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
    let string = NSAttributedString(string: s, attributes: attrs)
    let width = min(string.size().width, maxWidth)
    let origin = right ? CGPoint(x: point.x - width, y: point.y) : point
    string.draw(with: CGRect(x: origin.x, y: origin.y, width: width, height: font.lineHeight + 4), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
  }

  private static func draw(_ s: State, now: Date, stale: Bool) {
    let w = size.width
    let pad: CGFloat = 32
    UIColor(white: 0.06, alpha: 1).setFill()
    UIRectFill(CGRect(origin: .zero, size: size))
    let riding = s.phase == "riding"
    let nowS = now.timeIntervalSince1970

    // Top row: zone and interval name, "5 of 9".
    zone(s.step).setFill()
    UIBezierPath(roundedRect: CGRect(x: pad, y: 34, width: 20, height: 20), cornerRadius: 4).fill()
    text(s.interval ?? s.title, font(30, .semibold), .white, at: CGPoint(x: pad + 32, y: 24), maxWidth: 400)
    if let counter = s.counter {
      text(counter.replacingOccurrences(of: "Interval ", with: ""), font(26, .regular), dim, at: CGPoint(x: w - pad, y: 26), right: true)
    } else if let place = s.place {
      text(place, font(24, .regular), dim, at: CGPoint(x: w - pad, y: 28), right: true)
    }

    if s.phase == "ready" || s.phase == "done" {
      text(s.phase == "done" ? "Workout done" : "Pedal to start", font(56, .bold), .white, at: CGPoint(x: pad, y: 96))
      if let note = s.note { text(note, font(26, .regular), dim, at: CGPoint(x: pad, y: 176)) }
      return
    }

    // The big number: the interval's countdown (free ERG: its target), and what it is.
    let free = s.interval == nil && s.counter == nil
    let big: String
    if free {
      // Free ERG: its target. Another app on the trainer: the ride's clock.
      big = s.target ?? clock(riding ? s.started.map { nowS - $0 } ?? s.elapsed : s.elapsed)
    } else if riding, let end = s.intervalEnd {
      big = clock(end - nowS)
    } else {
      big = clock(s.intervalLeft)
    }
    text(big, font(88, .bold), .white, at: CGPoint(x: pad, y: 66))
    let caption = s.phase == "paused" ? "Paused" : free ? (s.target == nil ? "ride time" : "target") : "left in interval"
    text(caption, font(24, .medium), s.phase == "paused" ? amber : dim, at: CGPoint(x: pad, y: 170))

    // Power against the target, with which way to go.
    if riding, !stale, let power = s.power {
      text("\(power)\(arrow(s.tone))", font(64, .bold), toneColor(s.tone), at: CGPoint(x: w - pad, y: 84), right: true)
    }
    if !free, let target = s.target {
      text(target.hasSuffix("W") ? "target \(target)" : target, font(24, .medium), dim, at: CGPoint(x: w - pad, y: 170), right: true)
    }

    // The workout bar with where the ride is.
    let barY: CGFloat = 222
    let barW = w - pad * 2
    var x = pad
    for b in s.bar {
      let segment = max(1, barW * CGFloat(b.share) - 3)
      (b.step == 0 ? UIColor(white: 0.45, alpha: 1) : zone(b.step)).setFill()
      UIRectFill(CGRect(x: x, y: barY, width: segment, height: 12))
      x += barW * CGFloat(b.share)
    }
    if !s.bar.isEmpty {
      UIColor.white.setFill()
      UIRectFill(CGRect(x: pad + barW * CGFloat(s.at) - 2, y: barY - 4, width: 4, height: 20))
    }

    // What's next, and the workout's time left. In the last seconds before a change the edge
    // lights up and Next stands out.
    let soon = riding && !free && s.next != nil && (s.intervalEnd.map { $0 - nowS <= 10 } ?? false)
    if soon {
      amber.setStroke()
      let edge = UIBezierPath(rect: CGRect(origin: .zero, size: size).insetBy(dx: 5, dy: 5))
      edge.lineWidth = 10
      edge.stroke()
    }
    text(s.next.map { "Next: \($0)" } ?? (free ? "" : "Last interval"), font(24, soon ? .bold : .medium), soon ? .white : UIColor(white: 1, alpha: 0.85), at: CGPoint(x: pad, y: 258), maxWidth: 440)
    if !free {
      let left = riding ? (s.rideEnd.map { $0 - nowS } ?? s.rideLeft) : s.rideLeft
      text(clock(left), font(24, .medium), dim, at: CGPoint(x: w - pad, y: 258), right: true)
    }
  }

  private static func clock(_ seconds: Double) -> String {
    let s = max(0, Int(seconds.rounded(.up)))
    return s >= 3600 ? String(format: "%d:%02d:%02d", s / 3600, (s % 3600) / 60, s % 60) : String(format: "%d:%02d", s / 60, s % 60)
  }

  // MARK: Playback: live, never paused, no skipping

  func pictureInPictureController(_ c: AVPictureInPictureController, setPlaying playing: Bool) {}
  func pictureInPictureControllerTimeRangeForPlayback(_ c: AVPictureInPictureController) -> CMTimeRange {
    CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
  }
  func pictureInPictureControllerIsPlaybackPaused(_ c: AVPictureInPictureController) -> Bool { false }
  func pictureInPictureController(_ c: AVPictureInPictureController, didTransitionToRenderSize newRenderSize: CMVideoDimensions) {}
  func pictureInPictureController(_ c: AVPictureInPictureController, skipByInterval skipInterval: CMTime, completion: @escaping () -> Void) { completion() }

  // Tapping the window's open button brings Lactic back as it was.
  func pictureInPictureController(_ c: AVPictureInPictureController, restoreUserInterfaceForPictureInPictureStopWithCompletionHandler done: @escaping (Bool) -> Void) {
    done(true)
  }
}
#endif
