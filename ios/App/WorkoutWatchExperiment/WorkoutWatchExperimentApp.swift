import SwiftUI
import HealthKit
import WatchKit

@main
struct WorkoutWatchExperimentApp: App {
    @WKExtensionDelegateAdaptor(WorkoutWatchAppDelegate.self) private var extensionDelegate
    @StateObject private var workoutManager = WorkoutExperimentManager.shared

    var body: some Scene {
        WindowGroup {
            WorkoutExperimentView(workoutManager: workoutManager)
        }
    }
}

private final class WorkoutWatchAppDelegate: NSObject, WKExtensionDelegate {
    func handle(_ workoutConfiguration: HKWorkoutConfiguration) {
        WorkoutExperimentManager.shared.startFromCompanion(configuration: workoutConfiguration)
    }
}

private struct WorkoutExperimentView: View {
    @ObservedObject var workoutManager: WorkoutExperimentManager

    var body: some View {
        VStack(spacing: 12) {
            Text("Workout HR Test")
                .font(.headline)

            Text("PHONE DEPLOYMENT CHECK")
                .font(.caption2.weight(.bold))
                .foregroundStyle(.green)

            Text(workoutManager.heartRateText)
                .font(.system(size: 34, weight: .semibold, design: .rounded))
                .monospacedDigit()

            Text(workoutManager.statusMessage)
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)

            if workoutManager.isRunning {
                Button("Stop & save", role: .destructive) {
                    workoutManager.stopAndSave()
                }
            } else {
                Button("Start test") {
                    workoutManager.start()
                }
                .buttonStyle(.borderedProminent)
            }

            Text("Workouts started from the companion iPhone app collect heart rate and save a Health workout when they end.")
                .font(.caption2)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
        }
        .padding()
        .onAppear {
            workoutManager.requestAuthorizationIfNeeded()
        }
    }
}

private final class WorkoutExperimentManager: NSObject, ObservableObject {
    static let shared = WorkoutExperimentManager()

    @Published private(set) var heartRateText = "-- bpm"
    @Published private(set) var statusMessage = "Preparing Health access…"
    @Published private(set) var isRunning = false

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var isFinishing = false
    private var isMirroring = false

    func requestAuthorizationIfNeeded(completion: @escaping (Bool) -> Void = { _ in }) {
        guard HKHealthStore.isHealthDataAvailable(),
              let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            statusMessage = "Health data is unavailable on this Apple Watch."
            completion(false)
            return
        }

        healthStore.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [heartRate]) { [weak self] success, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.statusMessage = "Health access error: \(error.localizedDescription)"
                    completion(false)
                } else if success {
                    self.statusMessage = "Ready for a short test."
                    completion(true)
                } else {
                    self.statusMessage = "Allow Health access, then try again."
                    completion(false)
                }
            }
        }
    }

    func start() {
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .other
        configuration.locationType = .indoor
        start(configuration: configuration)
    }

    func startFromCompanion(configuration: HKWorkoutConfiguration) {
        requestAuthorizationIfNeeded { [weak self] success in
            guard success else {
                DispatchQueue.main.async {
                    self?.statusMessage = "Allow Health access on this Watch before starting a cardio workout."
                }
                return
            }
            self?.start(configuration: configuration)
        }
    }

    private func start(configuration: HKWorkoutConfiguration) {
        guard HKHealthStore.isHealthDataAvailable() else {
            statusMessage = "Health data is unavailable on this Apple Watch."
            return
        }

        do {
            let workoutSession = try HKWorkoutSession(healthStore: healthStore, configuration: configuration)
            let workoutBuilder = workoutSession.associatedWorkoutBuilder()
            workoutBuilder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: configuration)
            workoutSession.delegate = self
            workoutBuilder.delegate = self

            session = workoutSession
            builder = workoutBuilder
            isFinishing = false
            isMirroring = false
            heartRateText = "-- bpm"
            statusMessage = "Starting live heart-rate test…"

            let startDate = Date()
            workoutSession.startActivity(with: startDate)
            workoutBuilder.beginCollection(withStart: startDate) { [weak self] success, error in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if let error {
                        self.reset(after: "Unable to start: \(error.localizedDescription)")
                    } else if success {
                        self.isRunning = true
                        self.statusMessage = "Reading live heart rate…"
                    } else {
                        self.reset(after: "The test could not start.")
                    }
                }
            }
        } catch {
            statusMessage = "Unable to create the test session: \(error.localizedDescription)"
        }
    }

    func stopAndSave() {
        guard !isFinishing else { return }
        guard let workoutBuilder = builder else {
            reset(after: "No workout is running.")
            return
        }

        isFinishing = true
        statusMessage = "Stopping and saving workout…"
        session?.end()
        workoutBuilder.endCollection(withEnd: Date()) { [weak self] _, error in
            guard error == nil else {
                workoutBuilder.discardWorkout()
                DispatchQueue.main.async {
                    self?.reset(after: "Workout could not be saved.")
                }
                return
            }
            workoutBuilder.finishWorkout { _, finishError in
                DispatchQueue.main.async {
                    self?.reset(after: finishError == nil ? "Workout saved to Health." : "Workout ended but could not be saved.")
                }
            }
        }
    }

    private func reset(after message: String) {
        session = nil
        builder = nil
        isFinishing = false
        isMirroring = false
        isRunning = false
        statusMessage = message
    }
}

extension WorkoutExperimentManager: HKWorkoutSessionDelegate {
    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        if toState == .ended, isRunning {
            DispatchQueue.main.async {
                self.stopAndSave()
            }
        } else if toState == .running {
            startMirroringIfNeeded(workoutSession)
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async {
            self.builder?.discardWorkout()
            self.reset(after: "Test ended: \(error.localizedDescription)")
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {
        for packet in data {
            guard
                let message = try? JSONSerialization.jsonObject(with: packet) as? [String: String],
                message["command"] == "stop"
            else {
                continue
            }
            DispatchQueue.main.async {
                self.stopAndSave()
            }
        }
    }

    private func startMirroringIfNeeded(_ workoutSession: HKWorkoutSession) {
        guard !isMirroring else { return }
        isMirroring = true
        workoutSession.startMirroringToCompanionDevice { [weak self] success, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if !success {
                    self.isMirroring = false
                    if let error {
                        self.statusMessage = "Watch workout is running, but phone connection failed: \(error.localizedDescription)"
                    }
                }
            }
        }
    }
}

extension WorkoutExperimentManager: HKLiveWorkoutBuilderDelegate {
    func workoutBuilderDidCollectEvent(_ workoutBuilder: HKLiveWorkoutBuilder) {}

    func workoutBuilder(_ workoutBuilder: HKLiveWorkoutBuilder, didCollectDataOf collectedTypes: Set<HKSampleType>) {
        guard let heartRateType = HKObjectType.quantityType(forIdentifier: .heartRate),
              collectedTypes.contains(heartRateType),
              let statistics = workoutBuilder.statistics(for: heartRateType),
              let heartRate = statistics.mostRecentQuantity() else {
            return
        }

        let beatsPerMinute = heartRate.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))
        DispatchQueue.main.async {
            self.heartRateText = "\(Int(beatsPerMinute.rounded())) bpm"
        }
    }
}
