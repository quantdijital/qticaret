import Capacitor
import UIKit

/// The app's web view (Capacitor's bridge) with the plugins that live in this target rather than
/// in an npm package. Capacitor finds npm plugins by itself; these are registered here.
class PanelBridgeViewController: CAPBridgeViewController {
    /// The launch screen, kept over the web view until the page's opening is on screen
    /// (`features/native/intro`): the opening's first frame is the same picture, so the swap is
    /// invisible and there is no blank page between them.
    private var launchCover: UIView?

    override func capacitorDidLoad() {
        // Barcodes on iPhone (adr/0094 §9): AVFoundation, not Google ML Kit, so the app also runs
        // on the Apple Silicon simulator. Android keeps ML Kit's Google code scanner.
        bridge?.registerPluginInstance(CameraBarcodePlugin())
        let intro = AppIntroPlugin()
        intro.onShown = { [weak self] in self?.dropLaunchCover() }
        bridge?.registerPluginInstance(intro)
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // As LaunchScreen.storyboard draws it: the Splash image, aspect fill, the whole screen
        let cover = UIImageView(image: UIImage(named: "Splash"))
        cover.contentMode = .scaleAspectFill
        cover.backgroundColor = .white
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.isUserInteractionEnabled = false
        view.addSubview(cover)
        launchCover = cover
        // A page that never says so (an old bundle, a failed load) is not hidden for long
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            self?.dropLaunchCover()
        }
    }

    private func dropLaunchCover() {
        launchCover?.removeFromSuperview()
        launchCover = nil
    }
}

/// The page's opening tells the shell it is on screen (JS name `AppIntro`, `shown()`), so the
/// launch screen kept over the web view can go.
@objc(AppIntroPlugin)
public class AppIntroPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIntroPlugin"
    public let jsName = "AppIntro"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "shown", returnType: CAPPluginReturnPromise)
    ]
    var onShown: (() -> Void)?

    @objc func shown(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.onShown?() }
        call.resolve()
    }
}
