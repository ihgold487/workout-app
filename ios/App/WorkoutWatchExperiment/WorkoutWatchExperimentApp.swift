import SwiftUI
import HealthKit

@main
struct WorkoutWatchExperimentApp: App {
    @StateObject private var workoutManager = WorkoutExperimentManager()

    var body: some Scene {
        WindowGroup {
            WorkoutExperimentView(workoutManager: workoutManager)
        }
    }
}

private struct WorkoutExperimentView: View {
    @ObservedObject var workoutManager: WorkoutExperimentManager

    var body: some View {
        VStack(spacing: 12) {
            Text("Heart Rate")
                .font(.headline)

            Text(workoutManager.heartRateText)
                .font(.system(size: 34, weight: .semibold, design: .rounded))
                .monospacedDigit()

            Text(workoutManager.statusMessage)
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)

            if workoutManager.isRunning {
                Button("Stop & discard", role: .destructive) {
                    workoutManager.stopAndDiscard()
                }
            } else {
                Button("Start test") {
                    workoutManager.start()
                }
                .buttonStyle(.borderedProminent)
            }

            Text("This experiment displays live heart rate only. It does not save a workout or send data to your iPhone.")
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
    @Published private(set) var heartRateText = "-- bpm"
    @Published private(set) var statusMessage = "Preparing Health access…"
    @Published private(set) var isRunning = false

    private let healthStore = HKHealthStore()
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?

    func requestAuthorizationIfNeeded() {
        guard HKHealthStore.isHealthDataAvailable(),
              let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            statusMessage = "Health data is unavailable on this Apple Watch."
            return
        }

        healthStore.requestAuthorization(toShare: [HKObjectType.workoutType()], read: [heartRate]) { [weak self] success, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.statusMessage = "Health access error: \(error.localizedDescription)"
                } else if success {
                    self.statusMessage = "Ready for a short test."
                } else {
                    self.statusMessage = "Allow Health access, then try again."
                }
            }
        }
    }

    func start() {
        guard HKHealthStore.isHealthDataAvailable() else {
            statusMessage = "Health data is unavailable on this Apple Watch."
            return
        }

        let configuration = HKWorkoutConfiguration()
        configuration.activityType = .other
        configuration.locationType = .indoor

        do {
            let workoutSession = try HKWorkoutSession(healthStore: healthStore, configuration: configuration)
            let workoutBuilder = workoutSession.associatedWorkoutBuilder()
            workoutBuilder.dataSource = HKLiveWorkoutDataSource(healthStore: healthStore, workoutConfiguration: configuration)
            workoutSession.delegate = self
            workoutBuilder.delegate = self

            session = workoutSession
            builder = workoutBuilder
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

    func stopAndDiscard() {
        guard let workoutBuilder = builder else {
            reset(after: "No test is running.")
            return
        }

        statusMessage = "Stopping and discarding test…"
        session?.end()
        workoutBuilder.endCollection(withEnd: Date()) { [weak self] _, error in
            workoutBuilder.discardWorkout()
            DispatchQueue.main.async {
                self?.reset(after: error == nil ? "Test discarded. No workout was saved." : "Test discarded after an end error.")
            }
        }
    }

    private func reset(after message: String) {
        session = nil
        builder = nil
        isRunning = false
        statusMessage = message
    }
}

extension WorkoutExperimentManager: HKWorkoutSessionDelegate {
    func workoutSession(_ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState, from fromState: HKWorkoutSessionState, date: Date) {
        if toState == .ended, isRunning {
            DispatchQueue.main.async {
                self.stopAndDiscard()
            }
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        DispatchQueue.main.async {
            self.builder?.discardWorkout()
            self.reset(after: "Test ended: \(error.localizedDescription)")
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
