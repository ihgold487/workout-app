import Capacitor
import CoreBluetooth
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

@objc(ExternalHeartRatePlugin)
public class ExternalHeartRatePlugin: CAPPlugin, CAPBridgedPlugin, CBCentralManagerDelegate, CBPeripheralDelegate {
    public let identifier = "ExternalHeartRatePlugin"
    public let jsName = "ExternalHeartRate"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "scanForHeartRateMonitors", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connectSaved", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSavedMonitor", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resetDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "runDebugSimulation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startWorkoutCapture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setWorkoutCapturePaused", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getWorkoutCapture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishWorkoutCapture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnect", returnType: CAPPluginReturnPromise)
    ]

    private let heartRateService = CBUUID(string: "180D")
    private let heartRateMeasurement = CBUUID(string: "2A37")
    private var centralManager: CBCentralManager?
    private var discoveredPeripherals: [UUID: CBPeripheral] = [:]
    private var scanCall: CAPPluginCall?
    private var savedConnectCall: CAPPluginCall?
    private var connectCall: CAPPluginCall?
    private var connectingPeripheral: CBPeripheral?
    private var connectedPeripheral: CBPeripheral?
    private var scanTimeout: DispatchWorkItem?
    private var notificationReceiptCount = 0
    private var parsedSampleCount = 0
    private var parseFailureCount = 0
    private var emittedSampleCount = 0
    private var sampleSequence = 0
    private var diagnosticEvents: [[String: Any]] = []
    private var diagnosticEventsTruncated = false
    private var debugSimulationWorkItems: [DispatchWorkItem] = []
    private var workoutCaptureActive = false
    private var workoutCapturePaused = false
    private var workoutCaptureSamples: [[String: Any]] = []
    private let maximumWorkoutCaptureSamples = 18_000
    private let savedMonitorIdentifierKey = "externalHeartRateMonitorIdentifier"
    private let savedMonitorNameKey = "externalHeartRateMonitorName"

    @objc func scanForHeartRateMonitors(_ call: CAPPluginCall) {
        ensureCentralManager()

        guard centralManager?.state == .poweredOn else {
            scanCall = call
            return
        }

        beginScan(call)
    }

    @objc func connect(_ call: CAPPluginCall) {
        guard let deviceId = call.getString("deviceId"),
              let identifier = UUID(uuidString: deviceId),
              let peripheral = discoveredPeripherals[identifier] else {
            call.reject("Choose a heart-rate monitor from a fresh scan first.")
            return
        }

        ensureCentralManager()
        guard centralManager?.state == .poweredOn else {
            call.reject(bluetoothUnavailableMessage())
            return
        }

        connect(call, to: peripheral)
    }

    @objc func connectSaved(_ call: CAPPluginCall) {
        ensureCentralManager()
        guard centralManager?.state == .poweredOn else {
            savedConnectCall = call
            return
        }

        guard let identifierValue = UserDefaults.standard.string(forKey: savedMonitorIdentifierKey),
              let identifier = UUID(uuidString: identifierValue),
              let peripheral = centralManager?.retrievePeripherals(withIdentifiers: [identifier]).first else {
            call.reject("No saved external heart-rate monitor is available. Connect it from the cardio template first.")
            return
        }

        connect(call, to: peripheral)
    }

    @objc func getSavedMonitor(_ call: CAPPluginCall) {
        guard let deviceId = UserDefaults.standard.string(forKey: savedMonitorIdentifierKey) else {
            call.resolve(["configured": false])
            return
        }

        call.resolve([
            "configured": true,
            "deviceId": deviceId,
            "name": UserDefaults.standard.string(forKey: savedMonitorNameKey) ?? "External heart-rate monitor"
        ])
    }

    @objc func getDiagnostics(_ call: CAPPluginCall) {
        #if DEBUG
        let debugAvailable = true
        #else
        let debugAvailable = false
        #endif
        call.resolve([
            "native": [
                "emittedSamples": emittedSampleCount,
                "notificationReceipts": notificationReceiptCount,
                "parseFailures": parseFailureCount,
                "parsedSamples": parsedSampleCount
            ],
            "events": diagnosticEvents,
            "eventsTruncated": diagnosticEventsTruncated,
            "debugAvailable": debugAvailable
        ])
    }

    @objc func resetDiagnostics(_ call: CAPPluginCall) {
        notificationReceiptCount = 0
        parsedSampleCount = 0
        parseFailureCount = 0
        emittedSampleCount = 0
        sampleSequence = 0
        diagnosticEvents = []
        diagnosticEventsTruncated = false
        call.resolve(["reset": true])
    }

    @objc func runDebugSimulation(_ call: CAPPluginCall) {
        #if DEBUG
        guard let mode = call.getString("mode") else {
            call.reject("Choose a debug heart-rate simulation mode.")
            return
        }
        startDebugSimulation(mode)
        call.resolve(["started": true, "mode": mode])
        #else
        call.reject("Heart-rate simulation is unavailable in production builds.")
        #endif
    }

    @objc func startWorkoutCapture(_ call: CAPPluginCall) {
        workoutCaptureActive = true
        workoutCapturePaused = false
        workoutCaptureSamples = []
        call.resolve(workoutCapturePayload())
    }

    @objc func setWorkoutCapturePaused(_ call: CAPPluginCall) {
        guard workoutCaptureActive else {
            call.resolve(workoutCapturePayload())
            return
        }
        workoutCapturePaused = call.getBool("paused", false)
        call.resolve(workoutCapturePayload())
    }

    @objc func getWorkoutCapture(_ call: CAPPluginCall) {
        call.resolve(workoutCapturePayload())
    }

    @objc func finishWorkoutCapture(_ call: CAPPluginCall) {
        let payload = workoutCapturePayload()
        workoutCaptureActive = false
        workoutCapturePaused = false
        workoutCaptureSamples = []
        call.resolve(payload)
    }

    @objc func disconnect(_ call: CAPPluginCall) {
        scanTimeout?.cancel()
        cancelDebugSimulation()
        centralManager?.stopScan()

        if let connectedPeripheral {
            centralManager?.cancelPeripheralConnection(connectedPeripheral)
        }
        if let connectingPeripheral {
            centralManager?.cancelPeripheralConnection(connectingPeripheral)
        }

        if let connectCall {
            self.connectCall = nil
            connectCall.reject("Heart-rate monitor connection cancelled.")
        }
        if let savedConnectCall {
            self.savedConnectCall = nil
            savedConnectCall.reject("Heart-rate monitor connection cancelled.")
        }
        connectingPeripheral = nil
        connectedPeripheral = nil
        recordDiagnosticEvent("disconnectRequested")
        notifyListeners("connectionState", data: ["connected": false])
        call.resolve(["disconnected": true])
    }

    public func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard central.state == .poweredOn else {
            if let scanCall {
                self.scanCall = nil
                scanCall.reject(bluetoothUnavailableMessage())
            }
            if let savedConnectCall {
                self.savedConnectCall = nil
                savedConnectCall.reject(bluetoothUnavailableMessage())
            }
            return
        }

        if let scanCall {
            self.scanCall = nil
            beginScan(scanCall)
        }
        if let savedConnectCall {
            self.savedConnectCall = nil
            connectSaved(savedConnectCall)
        }
    }

    public func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        discoveredPeripherals[peripheral.identifier] = peripheral
    }

    public func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        connectingPeripheral = nil
        connectedPeripheral = peripheral
        peripheral.delegate = self
        peripheral.discoverServices([heartRateService])
    }

    public func centralManager(
        _ central: CBCentralManager,
        didFailToConnect peripheral: CBPeripheral,
        error: Error?
    ) {
        connectingPeripheral = nil
        rejectConnection(error?.localizedDescription ?? "The heart-rate monitor could not connect.")
    }

    public func centralManager(
        _ central: CBCentralManager,
        didDisconnectPeripheral peripheral: CBPeripheral,
        error: Error?
    ) {
        if connectingPeripheral?.identifier == peripheral.identifier {
            connectingPeripheral = nil
        }
        let wasConnected = connectedPeripheral?.identifier == peripheral.identifier
        connectedPeripheral = nil

        recordDiagnosticEvent(
            "disconnected",
            message: error?.localizedDescription ?? "Heart-rate monitor disconnected."
        )

        if connectCall != nil {
            rejectConnection(error?.localizedDescription ?? "The heart-rate monitor disconnected before it was ready.")
            return
        }

        if wasConnected {
            notifyListeners("connectionState", data: [
                "connected": false,
                "message": error?.localizedDescription ?? "Heart-rate monitor disconnected."
            ])
        }
    }

    public func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        if let error {
            rejectConnection(error.localizedDescription)
            return
        }

        guard let service = peripheral.services?.first(where: { $0.uuid == heartRateService }) else {
            rejectConnection("This device does not expose the Bluetooth heart-rate service.")
            return
        }

        peripheral.discoverCharacteristics([heartRateMeasurement], for: service)
    }

    public func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: Error?
    ) {
        if let error {
            rejectConnection(error.localizedDescription)
            return
        }

        guard let characteristic = service.characteristics?.first(where: {
            $0.uuid == heartRateMeasurement
        }) else {
            rejectConnection("This device does not expose Bluetooth heart-rate readings.")
            return
        }

        notifyListeners("connectionState", data: ["connected": true, "subscriptionState": "subscribing"])
        peripheral.setNotifyValue(true, for: characteristic)
        recordDiagnosticEvent("subscriptionRequested")
        saveMonitor(peripheral)
    }

    public func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        guard characteristic.uuid == heartRateMeasurement else {
            return
        }
        notificationReceiptCount += 1
        guard error == nil, let data = characteristic.value,
              let beatsPerMinute = parseHeartRate(data) else {
            parseFailureCount += 1
            recordDiagnosticEvent("parseFailure")
            return
        }
        parsedSampleCount += 1
        emittedSampleCount += 1
        sampleSequence += 1

        let sample: [String: Any] = [
            "beatsPerMinute": beatsPerMinute,
            "nativeSequence": sampleSequence,
            "sampledAt": timestamp(),
            "sourceName": peripheral.name ?? "External Bluetooth heart-rate monitor"
        ]
        recordWorkoutCaptureSample(sample)
        notifyListeners("heartRateSample", data: sample)
    }

    public func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard characteristic.uuid == heartRateMeasurement else { return }
        if let error {
            recordDiagnosticEvent("subscriptionFailed", message: error.localizedDescription)
            rejectConnection(error.localizedDescription)
            return
        }
        guard characteristic.isNotifying else {
            let message = "Heart-rate notification subscription was not enabled."
            recordDiagnosticEvent("subscriptionFailed", message: message)
            rejectConnection(message)
            return
        }
        recordDiagnosticEvent("subscriptionConfirmed")
        connectCall?.resolve([
            "connected": true,
            "deviceId": peripheral.identifier.uuidString,
            "name": peripheral.name ?? "Heart-rate monitor",
            "subscriptionState": "subscribed"
        ])
        connectCall = nil
        notifyListeners("connectionState", data: [
            "connected": true,
            "deviceId": peripheral.identifier.uuidString,
            "name": peripheral.name ?? "Heart-rate monitor",
            "subscriptionState": "subscribed"
        ])
    }

    private func recordDiagnosticEvent(_ type: String, message: String? = nil) {
        var event: [String: Any] = ["at": timestamp(), "type": type]
        if let message { event["message"] = message }
        if diagnosticEvents.count < 40 {
            diagnosticEvents.append(event)
        } else {
            diagnosticEventsTruncated = true
        }
        notifyListeners("diagnosticEvent", data: event)
    }

    private func timestamp() -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: Date())
    }

    #if DEBUG
    private func startDebugSimulation(_ mode: String) {
        cancelDebugSimulation()
        recordDiagnosticEvent("debugSimulationStarted", message: mode)

        switch mode {
        case "normal":
            scheduleDebugSample(after: 0, beatsPerMinute: 120)
            scheduleDebugSample(after: 1, beatsPerMinute: 121)
            scheduleDebugSample(after: 2, beatsPerMinute: 122)
        case "temporarySilence":
            scheduleDebugSample(after: 0, beatsPerMinute: 120)
            scheduleDebugSample(after: 6, beatsPerMinute: 121)
        case "prolongedSilence":
            scheduleDebugSample(after: 0, beatsPerMinute: 120)
            scheduleDebugSample(after: 11, beatsPerMinute: 121)
        case "subscriptionFailure":
            scheduleDebugEvent(after: 0) { [weak self] in
                guard let self else { return }
                self.recordDiagnosticEvent("subscriptionFailed", message: "Debug subscription failure")
                self.notifyListeners("connectionState", data: [
                    "connected": false,
                    "message": "Debug subscription failure"
                ])
            }
        case "disconnection":
            scheduleDebugSample(after: 0, beatsPerMinute: 120)
            scheduleDebugEvent(after: 2) { [weak self] in
                guard let self else { return }
                self.recordDiagnosticEvent("disconnected", message: "Debug formal disconnection")
                self.notifyListeners("connectionState", data: [
                    "connected": false,
                    "message": "Debug formal disconnection"
                ])
            }
        default:
            recordDiagnosticEvent("debugSimulationFailed", message: "Unknown mode: \(mode)")
        }
    }

    private func scheduleDebugSample(after delay: TimeInterval, beatsPerMinute: Int) {
        scheduleDebugEvent(after: delay) { [weak self] in
            self?.emitDebugHeartRateSample(beatsPerMinute)
        }
    }

    private func scheduleDebugEvent(after delay: TimeInterval, _ action: @escaping () -> Void) {
        let item = DispatchWorkItem(block: action)
        debugSimulationWorkItems.append(item)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: item)
    }

    private func cancelDebugSimulation() {
        debugSimulationWorkItems.forEach { $0.cancel() }
        debugSimulationWorkItems = []
    }

    private func emitDebugHeartRateSample(_ beatsPerMinute: Int) {
        notificationReceiptCount += 1
        parsedSampleCount += 1
        emittedSampleCount += 1
        sampleSequence += 1
        let sample: [String: Any] = [
            "beatsPerMinute": beatsPerMinute,
            "nativeSequence": sampleSequence,
            "sampledAt": timestamp(),
            "sourceName": "Debug external heart-rate source"
        ]
        recordWorkoutCaptureSample(sample)
        notifyListeners("heartRateSample", data: sample)
    }
    #else
    private func cancelDebugSimulation() {}
    #endif

    private func ensureCentralManager() {
        if centralManager == nil {
            centralManager = CBCentralManager(delegate: self, queue: .main)
        }
    }

    private func connect(_ call: CAPPluginCall, to peripheral: CBPeripheral) {
        scanTimeout?.cancel()
        centralManager?.stopScan()

        if connectedPeripheral?.identifier == peripheral.identifier {
            saveMonitor(peripheral)
            call.resolve([
                "connected": true,
                "deviceId": peripheral.identifier.uuidString,
                "name": peripheral.name ?? savedMonitorName()
            ])
            return
        }

        if let connectedPeripheral {
            centralManager?.cancelPeripheralConnection(connectedPeripheral)
        }
        if let connectingPeripheral,
           connectingPeripheral.identifier != peripheral.identifier {
            centralManager?.cancelPeripheralConnection(connectingPeripheral)
        }

        connectCall = call
        connectingPeripheral = peripheral
        centralManager?.connect(peripheral)
    }

    private func saveMonitor(_ peripheral: CBPeripheral) {
        UserDefaults.standard.set(peripheral.identifier.uuidString, forKey: savedMonitorIdentifierKey)
        UserDefaults.standard.set(peripheral.name ?? "External heart-rate monitor", forKey: savedMonitorNameKey)
    }

    private func recordWorkoutCaptureSample(_ sample: [String: Any]) {
        guard workoutCaptureActive, !workoutCapturePaused else { return }
        if workoutCaptureSamples.count >= maximumWorkoutCaptureSamples {
            workoutCaptureSamples.removeFirst()
        }
        workoutCaptureSamples.append(sample)
    }

    private func workoutCapturePayload() -> [String: Any] {
        [
            "active": workoutCaptureActive,
            "paused": workoutCapturePaused,
            "samples": workoutCaptureSamples
        ]
    }

    private func savedMonitorName() -> String {
        UserDefaults.standard.string(forKey: savedMonitorNameKey) ?? "External heart-rate monitor"
    }

    private func beginScan(_ call: CAPPluginCall) {
        discoveredPeripherals.removeAll()
        scanTimeout?.cancel()
        centralManager?.scanForPeripherals(withServices: [heartRateService])

        let timeout = DispatchWorkItem { [weak self] in
            guard let self else { return }
            let activeCall = self.scanCall ?? call
            self.centralManager?.stopScan()
            self.scanCall = nil
            activeCall.resolve(["devices": self.discoveredDevicePayloads()])
        }
        scanTimeout = timeout
        scanCall = call
        DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: timeout)
    }

    private func discoveredDevicePayloads() -> [[String: Any]] {
        discoveredPeripherals.values
            .map { peripheral in
                [
                    "deviceId": peripheral.identifier.uuidString,
                    "name": peripheral.name ?? "Unnamed heart-rate monitor"
                ]
            }
            .sorted { ($0["name"] as? String ?? "") < ($1["name"] as? String ?? "") }
    }

    private func rejectConnection(_ message: String) {
        connectCall?.reject(message)
        connectCall = nil
        connectingPeripheral = nil
        connectedPeripheral = nil
        notifyListeners("connectionState", data: ["connected": false, "message": message])
    }

    private func parseHeartRate(_ data: Data) -> Int? {
        let bytes = [UInt8](data)
        guard bytes.count >= 2 else { return nil }

        let isSixteenBit = bytes[0] & 0x01 != 0
        if isSixteenBit {
            guard bytes.count >= 3 else { return nil }
            return Int(UInt16(bytes[1]) | UInt16(bytes[2]) << 8)
        }

        return Int(bytes[1])
    }

    private func bluetoothUnavailableMessage() -> String {
        guard let state = centralManager?.state else {
            return "Bluetooth is still preparing. Try again in a moment."
        }

        switch state {
        case .unauthorized:
            return "Allow Bluetooth access for Workout in iPhone Settings, then try again."
        case .poweredOff:
            return "Turn on Bluetooth on this iPhone, then try again."
        case .unsupported:
            return "Bluetooth heart-rate monitors are unsupported on this iPhone."
        default:
            return "Bluetooth is still preparing. Try again in a moment."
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
        case "walkingOutdoor":
            configuration.activityType = .walking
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
