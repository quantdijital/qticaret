import AVFoundation
import Capacitor
import UIKit

/// Reads a product's barcode with the iPhone's camera (adr/0094 §9), for the panel's
/// `features/native/barcode.ts` (JS name `CameraBarcode`).
///
/// - `checkPermissions` / `requestPermissions` → `{ camera: "granted" | "denied" | "prompt" }`
/// - `scan({ cancelText?, torchText?, hintText? })` → `{ code, format }`; rejects with the code
///   `CANCELED` when the person closes the scanner, `PERMISSION` without camera access and
///   `UNAVAILABLE` when there is no camera (the simulator) or it cannot start.
/// - `openSettings()` opens the app's page in the Settings app.
@objc(CameraBarcodePlugin)
public class CameraBarcodePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CameraBarcodePlugin"
    public let jsName = "CameraBarcode"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]

    @objc override public func checkPermissions(_ call: CAPPluginCall) {
        call.resolve(["camera": Self.cameraState()])
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        // iOS asks once; after a refusal only the Settings app can allow the camera
        guard AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined else {
            checkPermissions(call)
            return
        }
        AVCaptureDevice.requestAccess(for: .video) { _ in
            DispatchQueue.main.async {
                self.checkPermissions(call)
            }
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            call.reject("Camera access is not allowed", "PERMISSION")
            return
        }
        guard let device = AVCaptureDevice.default(for: .video) else {
            call.reject("This device has no camera", "UNAVAILABLE")
            return
        }
        let labels = BarcodeScannerLabels(
            cancel: call.getString("cancelText") ?? "Vazgeç",
            torch: call.getString("torchText") ?? "Fener",
            hint: call.getString("hintText") ?? ""
        )
        DispatchQueue.main.async {
            guard var presenter = self.bridge?.viewController else {
                call.reject("The scanner has no screen to open on", "UNAVAILABLE")
                return
            }
            while let presented = presenter.presentedViewController {
                presenter = presented
            }
            let scanner = BarcodeScannerViewController(device: device, labels: labels) { outcome in
                switch outcome {
                case let .code(value, format):
                    call.resolve(["code": value, "format": format])
                case .cancelled:
                    call.reject("scan canceled.", "CANCELED")
                case let .failed(message):
                    call.reject(message, "UNAVAILABLE")
                }
            }
            presenter.present(scanner, animated: true)
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("Settings could not be opened")
                return
            }
            UIApplication.shared.open(url) { opened in
                if opened {
                    call.resolve()
                } else {
                    call.reject("Settings could not be opened")
                }
            }
        }
    }

    private static func cameraState() -> String {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            return "granted"
        case .notDetermined:
            return "prompt"
        default:
            // .denied, or .restricted by Screen Time / a device profile
            return "denied"
        }
    }
}
