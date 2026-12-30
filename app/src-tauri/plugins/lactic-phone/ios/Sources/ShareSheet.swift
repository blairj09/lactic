import UIKit

/// The system share sheet, opened from a window of its own.
///
/// Opened from the app's window, iOS 26 lays it out narrow and cuts it off (seen on an iPhone and in
/// the simulator, whatever the popover source). From a plain window it gets its full width.
enum ShareSheet {
  private static var window: ShareWindow?

  static func present(_ items: [Any], shown: @escaping () -> Void) -> Bool {
    let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
    close()
    guard let app = windows.first(where: { $0.isKeyWindow }) ?? windows.first, let scene = app.windowScene else { return false }

    let window = ShareWindow(windowScene: scene)
    window.overrideUserInterfaceStyle = app.overrideUserInterfaceStyle
    window.backgroundColor = .clear
    let root = UIViewController()
    root.view.backgroundColor = .clear
    window.rootViewController = root
    window.previous = app
    self.window = window
    window.makeKeyAndVisible()

    let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
    if UIDevice.current.userInterfaceIdiom == .pad {
      // An iPad shows it as a popover, which needs somewhere to point.
      sheet.popoverPresentationController?.sourceView = root.view
      sheet.popoverPresentationController?.sourceRect = CGRect(x: root.view.bounds.midX, y: root.view.bounds.midY, width: 1, height: 1)
      sheet.popoverPresentationController?.permittedArrowDirections = []
    }
    sheet.completionWithItemsHandler = { [weak window] _, _, _, _ in
      // Not a newer sheet's window.
      if let window, window === self.window { close() }
    }
    root.present(sheet, animated: true, completion: shown)
    return true
  }

  fileprivate static func close() {
    guard let old = window else { return }
    window = nil
    old.isHidden = true
    old.previous?.makeKey()
  }
}

/// Clear, over the app. iOS doesn't always say when the sheet was swiped away, so a touch that finds no
/// sheet closes the window and goes through to the app.
private final class ShareWindow: UIWindow {
  weak var previous: UIWindow?

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    if rootViewController?.presentedViewController == nil {
      DispatchQueue.main.async { if !self.isHidden, self.rootViewController?.presentedViewController == nil { ShareSheet.close() } }
      return nil
    }
    return super.hitTest(point, with: event)
  }
}
