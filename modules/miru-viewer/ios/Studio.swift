import RealityKit
import UIKit

/// The light: soft panels all around, one key light from the upper left, and the gray of the app's cards behind.
@MainActor
enum Studio {
  static let backdrop = UIColor(red: 200 / 255, green: 200 / 255, blue: 200 / 255, alpha: 1)
  static let exposure: Float = 0.5

  /// A drawing of the room, wrapped around the scene. Its bright areas light the person from every side.
  static func surroundings() -> CGImage {
    let size = CGSize(width: 512, height: 256)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      let draw = context.cgContext
      let space = CGColorSpaceCreateDeviceRGB()
      let gray = { (white: CGFloat, alpha: CGFloat) in UIColor(white: white, alpha: alpha).cgColor }
      // Brighter above than below.
      let room = CGGradient(colorsSpace: space, colors: [gray(0.92, 1), gray(0.68, 1), gray(0.5, 1)] as CFArray, locations: [0, 0.55, 1])!
      draw.drawLinearGradient(room, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
      // Large soft panels: left, right and behind.
      let panel = CGGradient(colorsSpace: space, colors: [gray(1, 1), gray(1, 0)] as CFArray, locations: [0.25, 1])!
      for x in [0.12, 0.38, 0.62, 0.88] {
        let middle = CGPoint(x: size.width * x, y: size.height * 0.32)
        draw.drawRadialGradient(panel, startCenter: middle, startRadius: 0, endCenter: middle, endRadius: 58, options: [])
      }
    }.cgImage!
  }

  static func keyLight() -> Entity {
    let light = DirectionalLight()
    light.light.color = UIColor(red: 1, green: 0.985, blue: 0.96, alpha: 1)
    light.light.intensity = 1700
    light.shadow = .init(shadowProjection: .automatic(maximumDistance: 8), depthBias: 2)
    light.look(at: [0, 0.9, 0], from: [-1.6, 3.2, 2.6], relativeTo: nil)
    return light
  }

  /// A soft pool of shadow under the feet, so the person stands on the floor instead of floating.
  static func floorShadow() -> Entity? {
    let side = 256.0
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { context in
      let colors = [0.34, 0.2, 0.06, 0].map { UIColor(white: 0.12, alpha: $0).cgColor }
      let fade = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: [0, 0.35, 0.7, 1])!
      let middle = CGPoint(x: side / 2, y: side / 2)
      context.cgContext.drawRadialGradient(fade, startCenter: middle, startRadius: 0, endCenter: middle, endRadius: side / 2, options: [])
    }.cgImage!
    guard let texture = try? TextureResource(image: image, options: .init(semantic: .color)) else { return nil }
    var material = UnlitMaterial()
    material.color = .init(tint: .white, texture: .init(texture))
    material.blending = .transparent(opacity: .init(floatLiteral: 1))
    let floor = ModelEntity(mesh: .generatePlane(width: 1.15, depth: 0.85), materials: [material])
    floor.position.y = 0.001
    return floor
  }
}
