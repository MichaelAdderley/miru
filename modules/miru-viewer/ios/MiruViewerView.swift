import ExpoModulesCore

/// Connects the 3D stage to React Native.
class MiruViewerView: ExpoView {
  let stage = Stage()
  var look = Look()
  private var lastCommand = 0

  let onReady = EventDispatcher()
  let onLoaded = EventDispatcher()
  let onError = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    stage.onReady = { [weak self] in self?.onReady() }
    stage.onLoaded = { [weak self] sizes in
      self?.onLoaded(["sizes": Dictionary(uniqueKeysWithValues: sizes.map { ($0.key.rawValue, $0.value) })])
    }
    stage.onError = { [weak self] part, size in self?.onError(["part": part, "size": size ?? NSNull()]) }
    addSubview(stage)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    stage.frame = bounds
  }

  func follow(_ command: CameraCommand?) {
    guard let command, command.id != lastCommand, let side = Side(rawValue: command.view) else { return }
    lastCommand = command.id
    stage.look(at: side)
  }
}
