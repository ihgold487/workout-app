import Capacitor
import AVFoundation
import UIKit

@objc(PickerHapticsPlugin)
public class PickerHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PickerHapticsPlugin"
    public let jsName = "PickerHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "actionTriggered", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selectionChanged", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setCompleted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "intervalBoundary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "success", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "workoutCompleted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "warning", returnType: CAPPluginReturnPromise)
    ]
    private let actionImpactFeedbackGenerator = UIImpactFeedbackGenerator(style: .heavy)
    private let pickerImpactFeedbackGenerator = UIImpactFeedbackGenerator(style: .rigid)
    private let setCompletionFeedbackGenerator = UIImpactFeedbackGenerator(style: .medium)
    private let notificationFeedbackGenerator = UINotificationFeedbackGenerator()
    private var intervalWhistlePlayer: AVAudioPlayer?

    override public func load() {
        actionImpactFeedbackGenerator.prepare()
        pickerImpactFeedbackGenerator.prepare()
        setCompletionFeedbackGenerator.prepare()
        notificationFeedbackGenerator.prepare()
    }

    @objc func actionTriggered(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.actionImpactFeedbackGenerator.impactOccurred(intensity: 1.0)
            self.actionImpactFeedbackGenerator.prepare()
            call.resolve()
        }
    }

    @objc func setCompleted(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.setCompletionFeedbackGenerator.impactOccurred(intensity: 0.9)
            self.setCompletionFeedbackGenerator.prepare()
            call.resolve()
        }
    }

    @objc func intervalBoundary(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.warning)
            self.notificationFeedbackGenerator.prepare()

            guard let soundURL = Bundle.main.url(
                forResource: "coach-whistle",
                withExtension: "wav"
            ) else {
                call.reject("The interval whistle sound is unavailable.")
                return
            }

            do {
                let audioSession = AVAudioSession.sharedInstance()
                try audioSession.setCategory(.playback, options: [.duckOthers])
                try audioSession.setActive(true)

                let player = try AVAudioPlayer(contentsOf: soundURL)
                player.prepareToPlay()
                player.play()
                self.intervalWhistlePlayer = player
                call.resolve()
            } catch {
                call.reject("Unable to play the interval whistle.", nil, error)
            }
        }
    }

    @objc func workoutCompleted(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.success)
            self.notificationFeedbackGenerator.prepare()
            call.resolve()
        }
    }

    @objc func success(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.success)
            self.notificationFeedbackGenerator.prepare()
            call.resolve()
        }
    }

    @objc func selectionChanged(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.pickerImpactFeedbackGenerator.impactOccurred(intensity: 0.75)
            self.pickerImpactFeedbackGenerator.prepare()
            call.resolve()
        }
    }

    @objc func warning(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.warning)
            self.notificationFeedbackGenerator.prepare()
            call.resolve()
        }
    }
}
