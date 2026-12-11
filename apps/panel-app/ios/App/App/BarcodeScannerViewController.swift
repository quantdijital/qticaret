import AVFoundation
import UIKit

/// The scanner's texts, from the panel's translations (the plugin falls back to Turkish).
struct BarcodeScannerLabels {
    let cancel: String
    let torch: String
    let hint: String
}

/// A full-screen camera that closes on the first readable barcode (`CameraBarcodePlugin`).
final class BarcodeScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    enum Outcome {
        case code(String, String)
        case cancelled
        case failed(String)
    }

    /// Products carry EAN/UPC, shelves and labels Code 128/39 or ITF; a QR now and then. A UPC-A
    /// arrives as an EAN-13 with a leading 0: the panel's code turns it back into 12 digits.
    private static let formats: [AVMetadataObject.ObjectType: String] = [
        .ean13: "ean13",
        .ean8: "ean8",
        .upce: "upce",
        .code128: "code128",
        .code39: "code39",
        .itf14: "itf",
        .interleaved2of5: "itf",
        .qr: "qr"
    ]

    private let device: AVCaptureDevice
    private let labels: BarcodeScannerLabels
    private var onFinish: ((Outcome) -> Void)?
    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.quantdijital.panel.barcode")
    private lazy var preview = AVCaptureVideoPreviewLayer(session: session)
    private let torchButton = UIButton(type: .system)
    private var started = false

    init(device: AVCaptureDevice, labels: BarcodeScannerLabels, onFinish: @escaping (Outcome) -> Void) {
        self.device = device
        self.labels = labels
        self.onFinish = onFinish
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        addOverlay()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Once the screen is up, so a camera that fails to start can close it again
        guard !started else {
            return
        }
        started = true
        sessionQueue.async { [weak self] in
            self?.startSession()
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
    }

    // MARK: Camera

    private func startSession() {
        do {
            let input = try AVCaptureDeviceInput(device: device)
            let output = AVCaptureMetadataOutput()
            session.beginConfiguration()
            guard session.canAddInput(input), session.canAddOutput(output) else {
                session.commitConfiguration()
                DispatchQueue.main.async { self.finish(.failed("The camera could not be started")) }
                return
            }
            session.addInput(input)
            session.addOutput(output)
            // Types can be set only once the output is in the session
            let available = output.availableMetadataObjectTypes
            output.metadataObjectTypes = Self.formats.keys.filter { available.contains($0) }
            output.setMetadataObjectsDelegate(self, queue: .main)
            session.commitConfiguration()
            session.startRunning()
        } catch {
            DispatchQueue.main.async { self.finish(.failed("The camera could not be started")) }
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        for object in metadataObjects {
            guard let code = object as? AVMetadataMachineReadableCodeObject,
                  let value = code.stringValue, !value.isEmpty,
                  let format = Self.formats[code.type] else {
                continue
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            finish(.code(value, format))
            return
        }
    }

    /// Stops the camera, closes the screen and answers once, whatever happens first.
    private func finish(_ outcome: Outcome) {
        guard let onFinish else {
            return
        }
        self.onFinish = nil
        sessionQueue.async { [session] in
            if session.isRunning {
                session.stopRunning()
            }
        }
        if presentingViewController != nil {
            dismiss(animated: true) { onFinish(outcome) }
        } else {
            onFinish(outcome)
        }
    }

    // MARK: Overlay

    private func addOverlay() {
        let frame = UIView()
        frame.translatesAutoresizingMaskIntoConstraints = false
        frame.layer.borderColor = UIColor.white.withAlphaComponent(0.9).cgColor
        frame.layer.borderWidth = 2
        frame.layer.cornerRadius = 16
        frame.isUserInteractionEnabled = false
        view.addSubview(frame)

        let hint = UILabel()
        hint.translatesAutoresizingMaskIntoConstraints = false
        hint.text = labels.hint
        hint.isHidden = labels.hint.isEmpty
        hint.textColor = .white
        hint.font = .preferredFont(forTextStyle: .body)
        hint.adjustsFontForContentSizeCategory = true
        hint.textAlignment = .center
        hint.numberOfLines = 0
        hint.layer.shadowColor = UIColor.black.cgColor
        hint.layer.shadowOpacity = 0.6
        hint.layer.shadowRadius = 4
        hint.layer.shadowOffset = .zero
        view.addSubview(hint)

        // Every Cancel in the panel is red (text), here on a dark capsule over the camera
        var cancelStyle = UIButton.Configuration.filled()
        cancelStyle.title = labels.cancel
        cancelStyle.baseBackgroundColor = UIColor.black.withAlphaComponent(0.6)
        cancelStyle.baseForegroundColor = .systemRed
        cancelStyle.cornerStyle = .capsule
        cancelStyle.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 28, bottom: 12, trailing: 28)
        let cancel = UIButton(configuration: cancelStyle)
        cancel.translatesAutoresizingMaskIntoConstraints = false
        cancel.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        view.addSubview(cancel)

        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            frame.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            frame.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            frame.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.8),
            frame.heightAnchor.constraint(equalTo: frame.widthAnchor, multiplier: 0.6),
            hint.leadingAnchor.constraint(equalTo: guide.leadingAnchor, constant: 24),
            hint.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -24),
            hint.bottomAnchor.constraint(equalTo: frame.topAnchor, constant: -24),
            cancel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            cancel.bottomAnchor.constraint(equalTo: guide.bottomAnchor, constant: -24)
        ])

        guard device.hasTorch else {
            return
        }
        var torchStyle = UIButton.Configuration.filled()
        torchStyle.image = UIImage(systemName: "flashlight.off.fill")
        torchStyle.baseBackgroundColor = UIColor.black.withAlphaComponent(0.6)
        torchStyle.baseForegroundColor = .white
        torchStyle.cornerStyle = .capsule
        torchStyle.contentInsets = NSDirectionalEdgeInsets(top: 14, leading: 14, bottom: 14, trailing: 14)
        torchButton.configuration = torchStyle
        torchButton.translatesAutoresizingMaskIntoConstraints = false
        torchButton.accessibilityLabel = labels.torch
        torchButton.addTarget(self, action: #selector(torchTapped), for: .touchUpInside)
        view.addSubview(torchButton)
        NSLayoutConstraint.activate([
            torchButton.trailingAnchor.constraint(equalTo: guide.trailingAnchor, constant: -24),
            torchButton.centerYAnchor.constraint(equalTo: cancel.centerYAnchor)
        ])
    }

    @objc private func cancelTapped() {
        finish(.cancelled)
    }

    @objc private func torchTapped() {
        guard device.hasTorch, device.isTorchAvailable else {
            return
        }
        do {
            try device.lockForConfiguration()
            device.torchMode = device.torchMode == .on ? .off : .on
            device.unlockForConfiguration()
        } catch {
            return
        }
        let on = device.torchMode == .on
        torchButton.configuration?.image = UIImage(systemName: on ? "flashlight.on.fill" : "flashlight.off.fill")
        torchButton.accessibilityTraits = on ? [.button, .selected] : .button
    }
}
