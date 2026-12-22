import SwiftUI

// The muscle map on the Watch's Saved screen: Lactic's own front and back figure, each muscle shaded by
// how many sets worked it. Same paths as web/lib/muscle-figure.ts (muscle-figure.test.ts checks), in a
// 140 × 420 box starting at x 30.

struct MuscleCount: Equatable {
  let muscle: String
  let sets: Int
}

enum MuscleFigure {
  static let box = CGRect(x: 30, y: 0, width: 140, height: 420)

  static let silhouette: [String] = [
    "M100 6 C113 6, 121 16, 121 31 C121 46, 113 58, 100 58 C87 58, 79 46, 79 31 C79 16, 87 6, 100 6 Z",
    "M88 50 L112 50 L114 76 L86 76 Z",
    "M100 70 C92 70, 86 74, 78 77 C66 80, 58 82, 54 88 C50 96, 56 112, 64 122 C68 150, 71 172, 70 192 C68 206, 63 220, 62 236 C70 250, 88 256, 100 256 C112 256, 130 250, 138 236 C137 220, 132 206, 130 192 C129 172, 132 150, 136 122 C144 112, 150 96, 146 88 C142 82, 134 80, 122 77 C114 74, 108 70, 100 70 Z",
    "M54 86 C44 88, 40 102, 40 120 C38 140, 36 156, 36 168 C33 186, 30 206, 30 228 C30 236, 31 242, 33 246 L45 246 C46 238, 48 230, 50 220 C54 200, 56 186, 56 170 C60 150, 62 136, 63 120 C62 104, 60 92, 54 86 Z",
    "M146 86 C156 88, 160 102, 160 120 C162 140, 164 156, 164 168 C167 186, 170 206, 170 228 C170 236, 169 242, 167 246 L155 246 C154 238, 152 230, 150 220 C146 200, 144 186, 144 170 C140 150, 138 136, 137 120 C138 104, 140 92, 146 86 Z",
    "M33 244 C28 252, 27 262, 30 272 C33 278, 40 278, 43 272 C46 264, 46 254, 45 244 Z",
    "M167 244 C172 252, 173 262, 170 272 C167 278, 160 278, 157 272 C154 264, 154 254, 155 244 Z",
    "M62 230 C58 256, 58 284, 62 312 C64 326, 64 338, 63 352 C62 370, 64 386, 68 398 L66 408 C66 413, 72 415, 82 414 C88 413, 90 410, 88 404 L86 396 C90 380, 92 362, 92 346 C92 332, 94 320, 96 306 C99 286, 100 268, 100 252 C90 250, 72 244, 62 230 Z",
    "M138 230 C142 256, 142 284, 138 312 C136 326, 136 338, 137 352 C138 370, 136 386, 132 398 L134 408 C134 413, 128 415, 118 414 C112 413, 110 410, 112 404 L114 396 C110 380, 108 362, 108 346 C108 332, 106 320, 104 306 C101 286, 100 268, 100 252 C110 250, 128 244, 138 230 Z",
  ]
  static let front: [String: [String]] = [
    "Quads": [
      "M66 252 C62 270, 62 292, 66 314 C70 320, 74 318, 75 312 C74 292, 74 274, 72 258 Z",
      "M134 252 C138 270, 138 292, 134 314 C130 320, 126 318, 125 312 C126 292, 126 274, 128 258 Z",
      "M76 258 C78 278, 80 298, 80 314 C83 318, 86 316, 87 310 C89 294, 89 276, 86 262 C83 258, 79 256, 76 258 Z",
      "M124 258 C122 278, 120 298, 120 314 C117 318, 114 316, 113 310 C111 294, 111 276, 114 262 C117 258, 121 256, 124 258 Z",
      "M92 294 C95 304, 95 316, 91 324 C88 329, 84 329, 83 325 C85 316, 89 304, 92 294 Z",
      "M108 294 C105 304, 105 316, 109 324 C112 329, 116 329, 117 325 C115 316, 111 304, 108 294 Z",
    ],
    "Calves": [
      "M65 344 C62 358, 63 372, 67 384 C70 380, 72 368, 72 356 C71 348, 68 342, 65 344 Z",
      "M135 344 C138 358, 137 372, 133 384 C130 380, 128 368, 128 356 C129 348, 132 342, 135 344 Z",
      "M88 344 C90 356, 90 368, 87 380 C85 374, 84 362, 84 352 C85 346, 86 343, 88 344 Z",
      "M112 344 C110 356, 110 368, 113 380 C115 374, 116 362, 116 352 C115 346, 114 343, 112 344 Z",
    ],
    "Chest": [
      "M98 86 C90 84, 80 84, 70 90 C64 96, 63 108, 66 118 C72 128, 86 132, 98 128 Z",
      "M102 86 C110 84, 120 84, 130 90 C136 96, 137 108, 134 118 C128 128, 114 132, 102 128 Z",
    ],
    "Back": [
      "M89 62 C87 70, 82 75, 72 79 C80 81, 88 80, 93 76 C92 72, 90 67, 89 62 Z",
      "M111 62 C113 70, 118 75, 128 79 C120 81, 112 80, 107 76 C108 72, 110 67, 111 62 Z",
    ],
    "Shoulders": [
      "M78 79 C66 80, 56 83, 52 92 C49 102, 50 112, 54 120 C58 116, 62 110, 64 104 C66 94, 72 86, 78 79 Z",
      "M122 79 C134 80, 144 83, 148 92 C151 102, 150 112, 146 120 C142 116, 138 110, 136 104 C134 94, 128 86, 122 79 Z",
    ],
    "Biceps": [
      "M54 122 C48 130, 44 142, 43 156 C43 162, 46 166, 50 166 C54 158, 58 146, 60 132 C60 126, 58 122, 54 122 Z",
      "M146 122 C152 130, 156 142, 157 156 C157 162, 154 166, 150 166 C146 158, 142 146, 140 132 C140 126, 142 122, 146 122 Z",
    ],
    "Forearms": [
      "M42 176 C38 190, 35 206, 34 224 C36 230, 40 230, 42 228 C45 212, 49 196, 51 182 C49 176, 45 174, 42 176 Z",
      "M158 176 C162 190, 165 206, 166 224 C164 230, 160 230, 158 228 C155 212, 151 196, 149 182 C151 176, 155 174, 158 176 Z",
    ],
    "Core": [
      "M98 136 C91 136, 86 138, 85 142 L85 156 C90 158, 95 158, 98 157 Z",
      "M102 136 C109 136, 114 138, 115 142 L115 156 C110 158, 105 158, 102 157 Z",
      "M98 161 C93 162, 89 162, 85 161 L85 177 C90 179, 95 179, 98 178 Z",
      "M102 161 C107 162, 111 162, 115 161 L115 177 C110 179, 105 179, 102 178 Z",
      "M98 182 C93 183, 89 183, 85 182 L86 200 C90 204, 95 206, 98 206 Z",
      "M102 182 C107 183, 111 183, 115 182 L114 200 C110 204, 105 206, 102 206 Z",
      "M98 210 C94 210, 90 208, 87 206 C88 222, 93 234, 98 240 Z",
      "M102 210 C106 210, 110 208, 113 206 C112 222, 107 234, 102 240 Z",
      "M82 140 C76 140, 72 142, 70 146 C71 164, 72 184, 72 196 C76 202, 80 206, 83 206 L82 176 Z",
      "M118 140 C124 140, 128 142, 130 146 C129 164, 128 184, 128 196 C124 202, 120 206, 117 206 L118 176 Z",
    ],
  ]
  static let back: [String: [String]] = [
    "Hamstrings": [
      "M66 268 C62 284, 63 302, 68 318 C72 322, 76 320, 78 314 C78 298, 77 284, 75 272 C72 268, 69 266, 66 268 Z",
      "M134 268 C138 284, 137 302, 132 318 C128 322, 124 320, 122 314 C122 298, 123 284, 125 272 C128 268, 131 266, 134 268 Z",
      "M80 272 C82 288, 84 304, 84 318 C88 322, 92 318, 93 312 C95 296, 96 282, 96 270 C90 270, 85 270, 80 272 Z",
      "M120 272 C118 288, 116 304, 116 318 C112 322, 108 318, 107 312 C105 296, 104 282, 104 270 C110 270, 115 270, 120 272 Z",
    ],
    "Glutes": [
      "M98 224 C88 222, 74 222, 66 230 C62 240, 62 252, 66 262 C74 272, 90 272, 98 264 Z",
      "M102 224 C112 222, 126 222, 134 230 C138 240, 138 252, 134 262 C126 272, 110 272, 102 264 Z",
    ],
    "Calves": [
      "M64 340 C60 354, 62 370, 68 380 C74 378, 77 366, 77 352 C76 344, 72 338, 64 340 Z",
      "M136 340 C140 354, 138 370, 132 380 C126 378, 123 366, 123 352 C124 344, 128 338, 136 340 Z",
      "M80 342 C80 354, 82 368, 86 378 C90 372, 92 360, 91 350 C90 344, 86 340, 80 342 Z",
      "M120 342 C120 354, 118 368, 114 378 C110 372, 108 360, 109 350 C110 344, 114 340, 120 342 Z",
    ],
    "Back": [
      "M100 66 C94 72, 86 76, 78 79 C82 90, 90 104, 96 120 L100 132 L104 120 C110 104, 118 90, 122 79 C114 76, 106 72, 100 66 Z",
      "M66 116 C64 128, 65 140, 67 150 C70 166, 76 178, 84 190 C88 176, 92 158, 94 138 C88 126, 80 118, 70 112 Z",
      "M134 116 C136 128, 135 140, 133 150 C130 166, 124 178, 116 190 C112 176, 108 158, 106 138 C112 126, 120 118, 130 112 Z",
      "M98 146 C94 160, 90 180, 88 200 C88 212, 92 220, 98 222 Z",
      "M102 146 C106 160, 110 180, 112 200 C112 212, 108 220, 102 222 Z",
    ],
    "Shoulders": [
      "M78 79 C66 80, 56 83, 52 92 C49 102, 50 112, 54 120 C58 116, 62 110, 64 104 C66 94, 72 86, 78 79 Z",
      "M122 79 C134 80, 144 83, 148 92 C151 102, 150 112, 146 120 C142 116, 138 110, 136 104 C134 94, 128 86, 122 79 Z",
    ],
    "Triceps": [
      "M54 122 C48 130, 44 142, 43 156 C43 162, 46 166, 50 166 C54 158, 58 146, 60 132 C60 126, 58 122, 54 122 Z",
      "M146 122 C152 130, 156 142, 157 156 C157 162, 154 166, 150 166 C146 158, 142 146, 140 132 C140 126, 142 122, 146 122 Z",
    ],
    "Forearms": [
      "M42 176 C38 190, 35 206, 34 224 C36 230, 40 230, 42 228 C45 212, 49 196, 51 182 C49 176, 45 174, 42 176 Z",
      "M158 176 C162 190, 165 206, 166 224 C164 230, 160 230, 158 228 C155 212, 151 196, 149 182 C151 176, 155 174, 158 176 Z",
    ],
  ]

  /// Reads the absolute M, L, C and Z commands the figure uses.
  static func path(_ d: String) -> Path {
    var p = Path()
    var nums: [CGFloat] = []
    var command: Character = "M"
    var token = ""
    func flushNumber() {
      if let v = Double(token) { nums.append(CGFloat(v)) }
      token = ""
    }
    func run() {
      switch command {
      case "M" where nums.count >= 2: p.move(to: CGPoint(x: nums[0], y: nums[1]))
      case "L" where nums.count >= 2: p.addLine(to: CGPoint(x: nums[0], y: nums[1]))
      case "C" where nums.count >= 6:
        p.addCurve(to: CGPoint(x: nums[4], y: nums[5]), control1: CGPoint(x: nums[0], y: nums[1]), control2: CGPoint(x: nums[2], y: nums[3]))
      default: break
      }
      nums = []
    }
    for ch in d {
      if ch.isLetter {
        flushNumber()
        run()
        command = ch
        if ch == "Z" { p.closeSubpath() }
      } else if ch == " " || ch == "," {
        flushNumber()
        // A curve can't take more than its six numbers; a line or move its two.
        if (command == "C" && nums.count == 6) || ((command == "L" || command == "M") && nums.count == 2) { run() }
      } else {
        token.append(ch)
      }
    }
    flushNumber()
    run()
    return p
  }

  /// Full accent for the most-worked muscle (or 4+ sets), never fainter than 40% for one set.
  static func strength(_ sets: Int, most: Int) -> Double {
    sets > 0 ? 0.4 + 0.6 * min(1, Double(sets) / Double(max(4, most))) : 0
  }
}

struct MuscleSideView: View {
  let side: [String: [String]]
  let counts: [String: Int]
  let most: Int

  var body: some View {
    Canvas { ctx, size in
      let scale = min(size.width / MuscleFigure.box.width, size.height / MuscleFigure.box.height)
      let dx = (size.width - MuscleFigure.box.width * scale) / 2 - MuscleFigure.box.minX * scale
      ctx.translateBy(x: dx, y: 0)
      ctx.scaleBy(x: scale, y: scale)
      let bodyColor = Color.white.opacity(0.1)
      let idle = Color.white.opacity(0.18)
      for d in MuscleFigure.silhouette { ctx.fill(MuscleFigure.path(d), with: .color(bodyColor)) }
      for (muscle, paths) in side {
        let t = MuscleFigure.strength(counts[muscle] ?? 0, most: most)
        for d in paths {
          let shape = MuscleFigure.path(d)
          ctx.fill(shape, with: .color(idle))
          if t > 0 { ctx.fill(shape, with: .color(Palette.accent.opacity(t))) }
        }
      }
    }
    .aspectRatio(MuscleFigure.box.width / MuscleFigure.box.height, contentMode: .fit)
  }
}

/// Front and back, side by side.
struct MuscleMapView: View {
  let muscles: [MuscleCount]

  var body: some View {
    let counts = Dictionary(muscles.map { ($0.muscle, $0.sets) }, uniquingKeysWith: +)
    let most = muscles.map(\.sets).max() ?? 0
    HStack(spacing: 6) {
      MuscleSideView(side: MuscleFigure.front, counts: counts, most: most)
      MuscleSideView(side: MuscleFigure.back, counts: counts, most: most)
    }
    .frame(height: 96)
    .frame(maxWidth: .infinity)
    .accessibilityElement()
    .accessibilityLabel("Muscles worked: " + muscles.map { "\($0.muscle) \($0.sets) sets" }.joined(separator: ", "))
  }
}
