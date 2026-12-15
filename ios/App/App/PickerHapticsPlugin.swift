import Capacitor
import AVFoundation
import AudioToolbox
import UIKit

@objc(PickerHapticsPlugin)
public class PickerHapticsPlugin: CAPPlugin, CAPBridgedPlugin, AVAudioPlayerDelegate {
    public let identifier = "PickerHapticsPlugin"
    public let jsName = "PickerHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "actionTriggered", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "selectionChanged", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setCompleted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "intervalBoundary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stageBoundary", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "workoutCompletionAlert", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "success", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "workoutCompleted", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "warning", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "heartRateSignalLost", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "heartRateSignalRestored", returnType: CAPPluginReturnPromise)
    ]
    private let actionImpactFeedbackGenerator = UIImpactFeedbackGenerator(style: .heavy)
    private let pickerImpactFeedbackGenerator = UIImpactFeedbackGenerator(style: .rigid)
    private let setCompletionFeedbackGenerator = UIImpactFeedbackGenerator(style: .medium)
    private let notificationFeedbackGenerator = UINotificationFeedbackGenerator()
    private var intervalWhistlePlayer: AVAudioPlayer?

    private func endIntervalWhistle() {
        intervalWhistlePlayer?.stop()
        intervalWhistlePlayer?.delegate = nil
        intervalWhistlePlayer = nil

        do {
            try AVAudioSession.sharedInstance().setActive(
                false,
                options: [.notifyOthersOnDeactivation]
            )
        } catch {
            // The alert has already finished. Failing to deactivate should not affect haptics.
        }
    }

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

    private func playIntervalWhistle(_ call: CAPPluginCall, stopAfter: TimeInterval? = nil) {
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
                self.endIntervalWhistle()

                let audioSession = AVAudioSession.sharedInstance()
                try audioSession.setCategory(.playback, options: [.duckOthers])
                try audioSession.setActive(true)

                let player = try AVAudioPlayer(contentsOf: soundURL)
                player.delegate = self
                player.prepareToPlay()
                self.intervalWhistlePlayer = player
                guard player.play() else {
                    self.endIntervalWhistle()
                    call.reject("Unable to start the interval whistle.")
                    return
                }
                if let stopAfter {
                    DispatchQueue.main.asyncAfter(deadline: .now() + stopAfter) { [weak self, weak player] in
                        guard self?.intervalWhistlePlayer === player else { return }
                        self?.endIntervalWhistle()
                    }
                }
                call.resolve()
            } catch {
                self.endIntervalWhistle()
                call.reject("Unable to play the interval whistle.", nil, error)
            }
        }
    }

    @objc func intervalBoundary(_ call: CAPPluginCall) {
        playIntervalWhistle(call)
    }

    @objc func stageBoundary(_ call: CAPPluginCall) {
        // The first whistle finishes before 0.5 seconds; stop before the
        // second whistle in the shared two-whistle audio asset begins.
        playIntervalWhistle(call, stopAfter: 0.5)
    }

    @objc func workoutCompletionAlert(_ call: CAPPluginCall) {
        // The bundled alert has two whistles. Play it completely, then play
        // only its first whistle to make a distinct three-whistle completion cue.
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.success)
            self.notificationFeedbackGenerator.prepare()

            guard let soundURL = Bundle.main.url(
                forResource: "coach-whistle",
                withExtension: "wav"
            ) else {
                call.reject("The workout completion whistle sound is unavailable.")
                return
            }

            do {
                self.endIntervalWhistle()

                let audioSession = AVAudioSession.sharedInstance()
                try audioSession.setCategory(.playback, options: [.duckOthers])
                try audioSession.setActive(true)

                let firstPlayer = try AVAudioPlayer(contentsOf: soundURL)
                firstPlayer.prepareToPlay()
                self.intervalWhistlePlayer = firstPlayer
                guard firstPlayer.play() else {
                    self.endIntervalWhistle()
                    call.reject("Unable to start the workout completion whistle.")
                    return
                }

                DispatchQueue.main.asyncAfter(deadline: .now() + firstPlayer.duration) { [weak self, weak firstPlayer] in
                    guard let self, self.intervalWhistlePlayer === firstPlayer else { return }
                    do {
                        let finalPlayer = try AVAudioPlayer(contentsOf: soundURL)
                        finalPlayer.prepareToPlay()
                        self.intervalWhistlePlayer = finalPlayer
                        guard finalPlayer.play() else {
                            self.endIntervalWhistle()
                            return
                        }
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self, weak finalPlayer] in
                            guard self?.intervalWhistlePlayer === finalPlayer else { return }
                            self?.endIntervalWhistle()
                        }
                    } catch {
                        self.endIntervalWhistle()
                    }
                }
                call.resolve()
            } catch {
                self.endIntervalWhistle()
                call.reject("Unable to play the workout completion whistle.", nil, error)
            }
        }
    }

    public func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async {
            guard self.intervalWhistlePlayer === player else { return }
            self.endIntervalWhistle()
        }
    }

    public func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        DispatchQueue.main.async {
            guard self.intervalWhistlePlayer === player else { return }
            self.endIntervalWhistle()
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

    @objc func heartRateSignalLost(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.warning)
            AudioServicesPlaySystemSound(1053)
            call.resolve()
        }
    }

    @objc func heartRateSignalRestored(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.notificationFeedbackGenerator.notificationOccurred(.success)
            AudioServicesPlaySystemSound(1054)
            call.resolve()
        }
    }
}
