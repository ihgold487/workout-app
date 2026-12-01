import Capacitor
import HealthKit

@objc(AppleHealthPlugin)
public class AppleHealthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleHealthPlugin"
    public let jsName = "AppleHealth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getHeartRateAuthorizationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestHeartRateAuthorization", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getLatestHeartRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getHeartRateSamples", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startWatchWorkout", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopWatchWorkout", returnType: CAPPluginReturnPromise)
    ]

    private let healthStore = HKHealthStore()

    @objc func getHeartRateAuthorizationStatus(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.resolve([
                "available": false,
                "requestStatus": "unavailable"
            ])
            return
        }

        guard let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            call.reject("Heart-rate data is unavailable on this device.")
            return
        }

        healthStore.getRequestStatusForAuthorization(toShare: [], read: [heartRate]) { status, error in
            if let error {
                call.reject("Unable to check Apple Health access.", nil, error)
                return
            }

            call.resolve([
                "available": true,
                "requestStatus": self.requestStatusName(status)
            ])
        }
    }

    @objc func requestHeartRateAuthorization(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health is unavailable on this device.")
            return
        }

        guard let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            call.reject("Heart-rate data is unavailable on this device.")
            return
        }

        healthStore.requestAuthorization(toShare: [], read: [heartRate]) { success, error in
            if let error {
                call.reject("Apple Health authorization could not be requested.", nil, error)
                return
            }

            call.resolve(["requestCompleted": success])
        }
    }

    @objc func getLatestHeartRate(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health is unavailable on this iPhone.")
            return
        }

        guard let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            call.reject("Heart-rate data is unavailable on this device.")
            return
        }

        let query = HKSampleQuery(
            sampleType: heartRate,
            predicate: nil,
            limit: 1,
            sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)]
        ) { _, samples, error in
            if let error {
                call.reject("Unable to read the latest heart-rate sample.", nil, error)
                return
            }

            guard let sample = samples?.first as? HKQuantitySample else {
                call.resolve(["hasSample": false])
                return
            }

            let beatsPerMinute = sample.quantity.doubleValue(
                for: HKUnit.count().unitDivided(by: .minute())
            )
            let formatter = ISO8601DateFormatter()
            call.resolve([
                "hasSample": true,
                "beatsPerMinute": beatsPerMinute,
                "sampledAt": formatter.string(from: sample.endDate)
            ])
        }

        healthStore.execute(query)
    }

    @objc func getHeartRateSamples(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else {
            call.reject("Apple Health is unavailable on this iPhone.")
            return
        }

        guard let heartRate = HKObjectType.quantityType(forIdentifier: .heartRate) else {
            call.reject("Heart-rate data is unavailable on this device.")
            return
        }

        guard
            let startDateString = call.getString("startDate"),
            let endDateString = call.getString("endDate"),
            let startDate = parseISO8601Date(startDateString),
            let endDate = parseISO8601Date(endDateString),
            endDate >= startDate
        else {
            call.reject("A valid heart-rate sample window is required.")
            return
        }

        let predicate = HKQuery.predicateForSamples(
            withStart: startDate,
            end: endDate,
            options: [.strictStartDate, .strictEndDate]
        )
        let query = HKSampleQuery(
            sampleType: heartRate,
            predicate: predicate,
            limit: HKObjectQueryNoLimit,
            sortDescriptors: [NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: true)]
        ) { _, samples, error in
            if let error {
                call.reject("Unable to read heart-rate samples.", nil, error)
                return
            }

            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let records = (samples ?? []).compactMap { sample -> [String: Any]? in
                guard let quantitySample = sample as? HKQuantitySample else {
                    return nil
                }

                let source = quantitySample.sourceRevision.source
                return [
                    "beatsPerMinute": quantitySample.quantity.doubleValue(
                        for: HKUnit.count().unitDivided(by: .minute())
                    ),
                    "sampleStartAt": formatter.string(from: quantitySample.startDate),
                    "sampledAt": formatter.string(from: quantitySample.endDate),
                    "sourceBundleIdentifier": source.bundleIdentifier,
                    "sourceName": source.name
                ]
            }

            call.resolve([
                "queriedAt": formatter.string(from: Date()),
                "samples": records
            ])
        }

        healthStore.execute(query)
    }

    @objc func startWatchWorkout(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else {
            call.reject("This iPhone does not support mirrored Apple Watch workouts.")
            return
        }

        WatchWorkoutSessionCoordinator.shared.startWorkout(
            activity: call.getString("activity") ?? "other"
        ) { result in
            DispatchQueue.main.async {
                switch result {
                case .success:
                    call.resolve(["requested": true])
                case .failure(let error):
                    call.reject("Unable to start the Apple Watch workout.", nil, error)
                }
            }
        }
    }

    @objc func stopWatchWorkout(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else {
            call.reject("This iPhone does not support mirrored Apple Watch workouts.")
            return
        }

        WatchWorkoutSessionCoordinator.shared.stopWorkout { result in
            DispatchQueue.main.async {
                switch result {
                case .success(let pending):
                    call.resolve(["stopRequested": true, "pending": pending])
                case .failure(let error):
                    call.reject("Unable to stop the Apple Watch workout.", nil, error)
                }
            }
        }
    }

    private func parseISO8601Date(_ value: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: value) {
            return date
        }

        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: value)
    }

    private func requestStatusName(_ status: HKAuthorizationRequestStatus) -> String {
        switch status {
        case .shouldRequest:
            return "shouldRequest"
        case .unnecessary:
            return "unnecessary"
        case .unknown:
            return "unknown"
        @unknown default:
            return "unknown"
        }
    }
}

@available(iOS 17.0, *)
final class WatchWorkoutSessionCoordinator: NSObject, HKWorkoutSessionDelegate {
    static let shared = WatchWorkoutSessionCoordinator()

    private let healthStore = HKHealthStore()
    private var mirroredSession: HKWorkoutSession?
    private var pendingStop = false

    func configure() {
        guard HKHealthStore.isHealthDataAvailable() else { return }

        healthStore.workoutSessionMirroringStartHandler = { [weak self] session in
            self?.acceptMirroredSession(session)
        }
    }

    func startWorkout(activity: String, completion: @escaping (Result<Void, Error>) -> Void) {
        guard HKHealthStore.isHealthDataAvailable() else {
            completion(.failure(WatchWorkoutError.unavailable))
            return
        }

        pendingStop = false
        let configuration = HKWorkoutConfiguration()
        switch activity {
        case "treadmill":
            configuration.activityType = .running
            configuration.locationType = .indoor
        case "cyclingIndoor":
            configuration.activityType = .cycling
            configuration.locationType = .indoor
        case "runningOutdoor":
            configuration.activityType = .running
            configuration.locationType = .outdoor
        default:
            configuration.activityType = .other
            configuration.locationType = .unknown
        }

        healthStore.startWatchApp(with: configuration) { success, error in
            if let error {
                completion(.failure(error))
            } else if success {
                completion(.success(()))
            } else {
                completion(.failure(WatchWorkoutError.startFailed))
            }
        }
    }

    func stopWorkout(completion: @escaping (Result<Bool, Error>) -> Void) {
        pendingStop = true
        guard let mirroredSession else {
            completion(.success(true))
            return
        }

        sendStop(to: mirroredSession, completion: completion)
    }

    private func acceptMirroredSession(_ session: HKWorkoutSession) {
        session.delegate = self
        mirroredSession = session

        if pendingStop {
            sendStop(to: session) { _ in }
        }
    }

    private func sendStop(
        to session: HKWorkoutSession,
        completion: @escaping (Result<Bool, Error>) -> Void
    ) {
        do {
            let data = try JSONSerialization.data(withJSONObject: ["command": "stop"])
            session.sendToRemoteWorkoutSession(data: data) { success, error in
                if let error {
                    completion(.failure(error))
                } else if success {
                    completion(.success(false))
                } else {
                    completion(.failure(WatchWorkoutError.stopFailed))
                }
            }
        } catch {
            completion(.failure(error))
        }
    }

    func workoutSession(
        _ workoutSession: HKWorkoutSession,
        didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState,
        date: Date
    ) {
        if toState == .ended {
            mirroredSession = nil
        }
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        mirroredSession = nil
    }

    func workoutSession(_ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]) {}
}

private enum WatchWorkoutError: LocalizedError {
    case startFailed
    case stopFailed
    case unavailable

    var errorDescription: String? {
        switch self {
        case .startFailed:
            return "The Apple Watch workout could not start."
        case .stopFailed:
            return "The Apple Watch workout could not stop."
        case .unavailable:
            return "Apple Health is unavailable on this device."
        }
    }
}
