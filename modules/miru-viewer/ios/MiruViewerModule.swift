import ExpoModulesCore

struct CameraCommand: Record {
  @Field var view: String = Side.front.rawValue
  /// A new number each time, so the same view can be asked for twice.
  @Field var id: Int = 0
}

public class MiruViewerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MiruViewer")

    View(MiruViewerView.self) {
      Events("onReady", "onLoaded", "onError")

      Prop("avatarAsset") { (view: MiruViewerView, file: URL?) in view.look.avatar = file }
      Prop("shirtAsset") { (view: MiruViewerView, files: [String: URL]?) in view.look.garments[.shirt] = files }
      Prop("pantsAsset") { (view: MiruViewerView, files: [String: URL]?) in view.look.garments[.pants] = files }
      Prop("selectedSize") { (view: MiruViewerView, sizes: [String: String]?) in
        view.look.sizes = [:]
        for garment in Garment.allCases { view.look.sizes[garment] = sizes?[garment.rawValue] }
      }
      Prop("cameraCommand") { (view: MiruViewerView, command: CameraCommand?) in view.follow(command) }

      // Props arrive one by one. The scene changes once, when they are all in.
      OnViewDidUpdateProps { (view: MiruViewerView) in view.stage.show(view.look) }
    }
  }
}
