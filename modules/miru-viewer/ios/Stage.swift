import RealityKit
import UIKit

enum Garment: String, CaseIterable { case shirt, pants }

enum Side: String {
  case front, side, back
  /// How far the person turns to show it. The side view shows their left.
  var turn: Float { self == .front ? 0 : self == .side ? -.pi / 2 : .pi }
}

/// Files on this phone: one for the avatar, and one per size of each garment.
struct Look: Equatable {
  var avatar: URL?
  var garments: [Garment: [String: URL]] = [:]
  var sizes: [Garment: String] = [:]
}

/// The 3D scene. It owns the camera, the gestures and the light, so nothing here waits for React Native.
/// It knows nothing about Expo, so it can be built and tested on its own.
final class Stage: UIView, UIGestureRecognizerDelegate {
  /// The empty scene is on screen.
  var onReady: () -> Void = {}
  /// Everything asked for is on screen, in these sizes. Also called after a size switch.
  var onLoaded: ([Garment: String]) -> Void = { _ in }
  /// The part that couldn't be shown. What was on screen stays.
  var onError: (_ part: String, _ size: String?) -> Void = { _, _ in }

  private struct Key: Hashable { var garment: Garment?; var size: String? } // no garment means the avatar

  private let view = ARView(frame: .zero, cameraMode: .nonAR, automaticallyConfigureSession: false)
  private let root = AnchorEntity(world: .zero)
  private let person = Entity()
  private let camera = PerspectiveCamera()
  private var parts: [Key: (url: URL, entity: Entity)] = [:]
  private var wanted = Look()
  private var current = Look()
  private var loading: Task<Void, Never>?
  private var ready = false

  // Where the camera is. Only gestures and camera commands change these, so a size switch can't.
  private var turn: Float = 0
  private var tilt: Float = 0
  private var zoom: Float = 1
  private var height = Stage.middle
  private var move: (link: CADisplayLink, start: CFTimeInterval, turn: Float, by: Float, tilt: Float)?

  private static let middle: Float = 0.97
  private static let field: Float = 28 // degrees, top to bottom
  private static let room = (tall: Float(2.58), wide: Float(1.2)) // metres that fit on screen at zoom 1, with room for the words above and below

  override init(frame: CGRect) {
    super.init(frame: frame)
    view.environment.background = .color(Studio.backdrop)
    if let light = try? EnvironmentResource(equirectangular: Studio.surroundings()) {
      view.environment.lighting.resource = light
      view.environment.lighting.intensityExponent = Studio.exposure
    }
    addSubview(view)
    camera.camera.fieldOfViewInDegrees = Self.field
    root.addChild(camera)
    root.addChild(Studio.keyLight())
    if let shadow = Studio.floorShadow() { root.addChild(shadow) }
    root.addChild(person)
    view.scene.addAnchor(root)

    let drag = UIPanGestureRecognizer(target: self, action: #selector(dragged))
    drag.maximumNumberOfTouches = 1
    let slide = UIPanGestureRecognizer(target: self, action: #selector(slid))
    slide.minimumNumberOfTouches = 2
    let pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched))
    for gesture in [drag, slide, pinch] {
      gesture.delegate = self
      addGestureRecognizer(gesture)
    }
  }

  required init?(coder: NSCoder) { fatalError("Not used") }

  override func layoutSubviews() {
    super.layoutSubviews()
    view.frame = bounds
    aim()
    if !ready, window != nil, !bounds.isEmpty {
      ready = true
      onReady()
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { stopMoving() } else { setNeedsLayout() }
  }

  // MARK: What is shown

  /// Every size is opened up front, so switching size later is instant.
  func show(_ look: Look) {
    guard look != wanted else { return }
    wanted = look
    loading?.cancel()
    guard let avatar = look.avatar else { return }
    var files = [Key(): avatar]
    for (garment, sizes) in look.garments { for (size, url) in sizes { files[Key(garment: garment, size: size)] = url } }

    let missing = files.filter { parts[$0.key]?.url != $0.value }
    if missing.isEmpty { return finish(look, files, [:]) }
    loading = Task { [weak self] in
      var opened: [Key: (url: URL, entity: Entity)] = [:]
      for (key, url) in missing {
        // Only files on this phone. The viewer never goes online.
        guard url.isFileURL, let entity = try? await Entity(contentsOf: url) else {
          if !Task.isCancelled { self?.fail(key.garment?.rawValue ?? "avatar", key.size) }
          return
        }
        if Task.isCancelled { return }
        opened[key] = (url, entity)
      }
      self?.finish(look, files, opened)
    }
  }

  /// Swaps everything in at once. The camera, light and other parts aren't touched.
  private func finish(_ look: Look, _ files: [Key: URL], _ opened: [Key: (url: URL, entity: Entity)]) {
    for (garment, sizes) in look.garments where !sizes.isEmpty {
      guard let size = look.sizes[garment], sizes[size] != nil else { return fail(garment.rawValue, look.sizes[garment]) }
    }
    for (key, part) in parts where files[key] == nil || opened[key] != nil {
      part.entity.removeFromParent()
      parts[key] = nil
    }
    for (key, part) in opened {
      part.entity.components.set(GroundingShadowComponent(castsShadow: true))
      person.addChild(part.entity)
      parts[key] = part
    }
    for (key, part) in parts { part.entity.isEnabled = key.garment.map { look.sizes[$0] == key.size } ?? true }
    current = look
    onLoaded(look.sizes.filter { look.garments[$0.key]?[$0.value] != nil })
  }

  private func fail(_ part: String, _ size: String?) {
    wanted = current // so asking again tries again
    onError(part, size)
  }

  // MARK: Camera

  func look(at side: Side) {
    stopMoving()
    let by = remainder(side.turn - turn, 2 * .pi) // the short way round
    if UIAccessibility.isReduceMotionEnabled || window == nil {
      (turn, tilt) = (turn + by, 0)
      return aim()
    }
    let link = CADisplayLink(target: self, selector: #selector(step))
    move = (link, CACurrentMediaTime(), turn, by, tilt)
    link.add(to: .main, forMode: .common)
  }

  @objc private func step() {
    guard let move else { return }
    let part = Float(min((CACurrentMediaTime() - move.start) / 0.5, 1))
    let eased = part * part * (3 - 2 * part)
    (turn, tilt) = (move.turn + move.by * eased, move.tilt * (1 - eased))
    aim()
    if part == 1 { stopMoving() }
  }

  private func stopMoving() {
    move?.link.invalidate()
    move = nil
  }

  private func aim() {
    guard !bounds.isEmpty else { return }
    let half = tan(Self.field * .pi / 360)
    let shape = Float(bounds.width / bounds.height)
    let distance = max(Self.room.tall, Self.room.wide / shape) / (2 * half) / zoom
    person.orientation = simd_quatf(angle: turn, axis: [0, 1, 0])
    let target = SIMD3<Float>(0, height, 0)
    camera.look(at: target, from: target + distance * [0, sin(tilt), cos(tilt)], relativeTo: nil)
  }

  @objc private func dragged(_ gesture: UIPanGestureRecognizer) {
    stopMoving()
    let by = gesture.translation(in: self)
    gesture.setTranslation(.zero, in: self)
    turn += Float(by.x) * 0.01
    tilt = min(max(tilt + Float(by.y) * 0.005, -0.1), 0.7) // never under the floor
    aim()
  }

  /// Two fingers move the view up and down, to look closely at a collar or a hem.
  @objc private func slid(_ gesture: UIPanGestureRecognizer) {
    let by = gesture.translation(in: self)
    gesture.setTranslation(.zero, in: self)
    height = min(max(height + Float(by.y / max(bounds.height, 1)) * Self.room.tall / zoom, 0.1), 1.7)
    aim()
  }

  @objc private func pinched(_ gesture: UIPinchGestureRecognizer) {
    zoom = min(max(zoom * Float(gesture.scale), 1), 4)
    gesture.scale = 1
    if zoom == 1 { height = Self.middle }
    aim()
  }

  func gestureRecognizer(_ one: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    one.view === self && other.view === self
  }
}
