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
        CAPPluginMethod(name: "getHeartRateSamples", returnType: CAPPluginReturnPromise)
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
