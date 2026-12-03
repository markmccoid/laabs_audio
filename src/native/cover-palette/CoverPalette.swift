internal import ExpoModulesCore
import ImageIO
import SwiftUI
import UIKit

/// Cover colors for backgrounds. Native code only samples pixels (and draws the
/// mesh); clustering and taming the colors happens in TypeScript where it is tested.
class CoverPalette: Module {
  func definition() -> ModuleDefinition {
    Name("CoverPalette")

    /// Decodes a cover (file://, absolute path, data: or http(s) URL), shrinks it to
    /// `size` x `size` and returns its opaque pixels as a flat [r, g, b, r, g, b, ...].
    AsyncFunction("samplePixels") { (uri: String, size: Int) async throws -> [Int] in
      let data = try await Self.loadData(uri)
      return try Self.sample(data: data, size: max(4, min(size, 64)))
    }

    View(CoverMeshGradientView.self) {
      Prop("colors") { (view, value: [UIColor]) in view.setColors(value) }
      Prop("animated") { (view, value: Bool) in view.setAnimated(value) }
    }
  }

  private static func loadData(_ value: String) async throws -> Data {
    if value.hasPrefix("data:") {
      guard let comma = value.firstIndex(of: ","),
            let data = Data(base64Encoded: String(value[value.index(after: comma)...])) else {
        throw CoverPaletteException("Unreadable data URI")
      }
      return data
    }

    if value.hasPrefix("/") {
      return try Data(contentsOf: URL(fileURLWithPath: value))
    }

    if value.hasPrefix("file://") {
      let url = URL(string: value)
        ?? URL(fileURLWithPath: String(value.dropFirst("file://".count)).removingPercentEncoding ?? "")
      return try Data(contentsOf: url)
    }

    guard let url = URL(string: value), let scheme = url.scheme?.lowercased(),
          scheme == "http" || scheme == "https" else {
      throw CoverPaletteException("Unsupported cover URI")
    }
    let request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 15)
    let (data, response) = try await URLSession.shared.data(for: request)
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      throw CoverPaletteException("Cover request failed (\(http.statusCode))")
    }
    return data
  }

  private static func sample(data: Data, size: Int) throws -> [Int] {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: size * 4,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          let space = CGColorSpace(name: CGColorSpace.sRGB) else {
      throw CoverPaletteException("Unreadable cover image")
    }

    var pixels = [UInt8](repeating: 0, count: size * size * 4)
    let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
      guard let context = CGContext(
        data: buffer.baseAddress,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: size * 4,
        space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
      ) else { return false }
      context.interpolationQuality = .medium
      context.draw(thumbnail, in: CGRect(x: 0, y: 0, width: size, height: size))
      return true
    }
    guard drawn else { throw CoverPaletteException("Could not sample cover image") }

    var rgb: [Int] = []
    rgb.reserveCapacity(size * size * 3)
    for index in stride(from: 0, to: pixels.count, by: 4) {
      let alpha = Int(pixels[index + 3])
      guard alpha >= 128 else { continue } // Transparent margins are not cover color.
      for channel in 0..<3 {
        rgb.append(min(255, Int(pixels[index + channel]) * 255 / alpha))
      }
    }
    return rgb
  }
}

private func CoverPaletteException(_ description: String) -> Exception {
  Exception(name: "CoverPaletteError", description: description)
}

// MARK: - Mesh gradient background

final class CoverMeshModel: ObservableObject {
  @Published var colors: [Color] = [.clear]
  @Published var animated = false
  @Published var isVisible = false
}

/// A full-bleed background view. iOS 18+ draws a 3x3 MeshGradient whose inner
/// points drift while `animated`; iOS 17 falls back to a linear gradient.
final class CoverMeshGradientView: ExpoView {
  private let model = CoverMeshModel()
  private var hostingController: UIHostingController<CoverMeshGradient>?
  private var receivedColors = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backgroundColor = .clear
    clipsToBounds = true
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    accessibilityElementsHidden = true

    let controller = UIHostingController(rootView: CoverMeshGradient(model: model))
    controller.view.backgroundColor = .clear
    controller.view.frame = bounds
    controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    controller.view.isUserInteractionEnabled = false
    addSubview(controller.view)
    hostingController = controller
  }

  func setColors(_ value: [UIColor]) {
    let next = value.isEmpty ? [Color.clear] : value.map { Color(uiColor: $0) }
    guard next != model.colors else { return }
    if receivedColors && !UIAccessibility.isReduceMotionEnabled {
      withAnimation(.easeInOut(duration: 0.9)) { model.colors = next }
    } else {
      model.colors = next
    }
    receivedColors = true
  }

  func setAnimated(_ value: Bool) {
    model.animated = value
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    // Off-screen players must not keep a 60/120 Hz timeline running.
    model.isVisible = window != nil
  }
}

struct CoverMeshGradient: View {
  @ObservedObject var model: CoverMeshModel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  private var isMoving: Bool { model.animated && model.isVisible && !reduceMotion }

  var body: some View {
    Group {
      if #available(iOS 18.0, *) {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: !isMoving)) { timeline in
          MeshGradient(
            width: 3,
            height: 3,
            points: Self.points(at: isMoving ? timeline.date.timeIntervalSinceReferenceDate : 0),
            colors: Self.meshColors(model.colors),
            smoothsColors: true
          )
        }
      } else {
        LinearGradient(colors: Self.linearColors(model.colors), startPoint: .top, endPoint: .bottom)
      }
    }
    .ignoresSafeArea()
  }

  /// Corners stay pinned so the gradient always fills the view; the edge midpoints
  /// slide along their edge and the centre wanders, each on its own slow period.
  @available(iOS 18.0, *)
  private static func points(at time: TimeInterval) -> [SIMD2<Float>] {
    func wave(_ period: Double, _ phase: Double, _ amplitude: Float) -> Float {
      guard time != 0 else { return 0 }
      return Float(sin(time * 2 * .pi / period + phase)) * amplitude
    }
    return [
      SIMD2(0, 0), SIMD2(0.5 + wave(17, 0, 0.18), 0), SIMD2(1, 0),
      SIMD2(0, 0.5 + wave(19, 1.3, 0.16)),
      SIMD2(0.5 + wave(23, 2.1, 0.16), 0.5 + wave(13, 0.7, 0.14)),
      SIMD2(1, 0.5 + wave(21, 3.4, 0.16)),
      SIMD2(0, 1), SIMD2(0.5 + wave(15, 4.2, 0.18), 1), SIMD2(1, 1),
    ]
  }

  /// Lays the palette (most prominent first) out top-to-bottom, matching the
  /// detail page: primary across the top, secondary through the middle with the
  /// accent as a centre glow, depth across the bottom. Each row is one color so
  /// the gradient reads vertical; the drifting points only bend the bands.
  private static func meshColors(_ palette: [Color]) -> [Color] {
    let c = (0..<4).map { palette[min($0, palette.count - 1)] }
    return [
      c[0], c[0], c[0],
      c[1], c[2], c[1],
      c[3], c[3], c[3],
    ]
  }

  private static func linearColors(_ palette: [Color]) -> [Color] {
    palette.count > 1 ? Array(palette.prefix(3)) : [palette[0], palette[0]]
  }
}
