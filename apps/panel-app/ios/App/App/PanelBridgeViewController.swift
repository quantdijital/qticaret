import Capacitor
import UIKit

/// The app's web view (Capacitor's bridge) with the plugins that live in this target rather than
/// in an npm package. Capacitor finds npm plugins by itself; these are registered here.
class PanelBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        // Barcodes on iPhone (adr/0094 §9): AVFoundation, not Google ML Kit, so the app also runs
        // on the Apple Silicon simulator. Android keeps ML Kit's Google code scanner.
        bridge?.registerPluginInstance(CameraBarcodePlugin())
    }
}
