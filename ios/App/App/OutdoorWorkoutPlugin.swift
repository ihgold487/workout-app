import Capacitor
import CoreLocation
import MapKit

@objc(OutdoorWorkoutPlugin)
public class OutdoorWorkoutPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate, MKMapViewDelegate {
    public let identifier = "OutdoorWorkoutPlugin"
    public let jsName = "OutdoorWorkout"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showMap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideMap", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMapFrame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setMapRoute", returnType: CAPPluginReturnPromise)
    ]

    private let locationManager = CLLocationManager()
    private var activityType = "run"
    private var isActive = false
    private var isPaused = false
    private var pauseIntervals: [[String: Any]] = []
    private var routePoints: [[String: Any]] = []
    private var startedAt: Date?
    private var shouldStartAfterAuthorization = false
    private var mapView: MKMapView?
    private var routePolyline: MKPolyline?
    private var mapFollowsUser = false
    private var recenterButton: UIButton?

    override public func load() {
        locationManager.delegate = self
        locationManager.activityType = .fitness
        locationManager.desiredAccuracy = kCLLocationAccuracyBest
        locationManager.distanceFilter = 10
        locationManager.pausesLocationUpdatesAutomatically = false
        locationManager.showsBackgroundLocationIndicator = true
        locationManager.allowsBackgroundLocationUpdates = true
    }

    @objc func start(_ call: CAPPluginCall) {
        activityType = call.getString("activityType") == "walk" ? "walk" : "run"
        if isActive {
            call.resolve(statePayload())
            return
        }

        switch locationManager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            beginTracking()
            call.resolve(statePayload())
        case .notDetermined:
            shouldStartAfterAuthorization = true
            locationManager.requestWhenInUseAuthorization()
            call.resolve([
                "active": false,
                "authorizationRequested": true
            ])
        case .denied, .restricted:
            call.reject("Allow precise location while using Workout before recording an outdoor activity.")
        @unknown default:
            call.reject("Location authorization could not be determined.")
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        guard isActive, !isPaused else {
            call.resolve(statePayload())
            return
        }

        isPaused = true
        pauseIntervals.append(["startedAt": isoString(Date())])
        locationManager.stopUpdatingLocation()
        let payload = statePayload()
        notifyListeners("state", data: payload)
        call.resolve(payload)
    }

    @objc func resume(_ call: CAPPluginCall) {
        guard isActive, isPaused else {
            call.resolve(statePayload())
            return
        }

        isPaused = false
        if var lastPause = pauseIntervals.popLast() {
            lastPause["endedAt"] = isoString(Date())
            pauseIntervals.append(lastPause)
        }
        locationManager.startUpdatingLocation()
        let payload = statePayload()
        notifyListeners("state", data: payload)
        call.resolve(payload)
    }

    @objc func finish(_ call: CAPPluginCall) {
        guard isActive else {
            call.resolve(statePayload())
            return
        }

        let finishedAt = Date()
        locationManager.stopUpdatingLocation()
        if isPaused, var lastPause = pauseIntervals.popLast(), lastPause["endedAt"] == nil {
            lastPause["endedAt"] = isoString(finishedAt)
            pauseIntervals.append(lastPause)
        }
        let payload = statePayload(endAt: finishedAt)
        isActive = false
        isPaused = false
        shouldStartAfterAuthorization = false
        startedAt = nil
        routePoints = []
        pauseIntervals = []
        notifyListeners("state", data: ["active": false])
        call.resolve(payload)
    }

    @objc func getState(_ call: CAPPluginCall) {
        call.resolve(statePayload())
    }

    @objc func showMap(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let hostView = self.bridge?.viewController?.view else {
                call.reject("The outdoor map could not be displayed.")
                return
            }

            let mapView = self.mapView ?? MKMapView(frame: .zero)
            if self.mapView == nil {
                mapView.delegate = self
                mapView.isPitchEnabled = false
                mapView.layer.cornerRadius = 14
                mapView.layer.borderColor = UIColor.separator.cgColor
                mapView.layer.borderWidth = 1
                mapView.clipsToBounds = true
                self.mapView = mapView

                let recenterButton = UIButton(type: .system)
                recenterButton.accessibilityLabel = "Recenter map"
                recenterButton.backgroundColor = UIColor.systemBackground.withAlphaComponent(0.94)
                recenterButton.layer.cornerRadius = 20
                recenterButton.layer.shadowColor = UIColor.black.cgColor
                recenterButton.layer.shadowOpacity = 0.18
                recenterButton.layer.shadowOffset = CGSize(width: 0, height: 1)
                recenterButton.layer.shadowRadius = 2
                recenterButton.setImage(UIImage(systemName: "location.fill"), for: .normal)
                recenterButton.tintColor = .systemBlue
                recenterButton.addTarget(self, action: #selector(self.recenterMap), for: .touchUpInside)
                recenterButton.autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin]
                mapView.addSubview(recenterButton)
                self.recenterButton = recenterButton
            }

            if mapView.superview == nil {
                hostView.addSubview(mapView)
            }

            let followsUser = call.getBool("followsUser", false)
            let interactive = call.getBool("interactive", true)
            if followsUser && self.locationManager.authorizationStatus == .notDetermined {
                // The pre-start map is intended to show the user's actual
                // position. Request while-in-use access here instead of
                // waiting until Start, so a first-use map is not blank.
                self.locationManager.requestWhenInUseAuthorization()
            }
            mapView.showsUserLocation = followsUser
            mapView.userTrackingMode = followsUser ? .follow : .none
            self.mapFollowsUser = followsUser
            mapView.isPitchEnabled = interactive
            mapView.isRotateEnabled = interactive
            mapView.isScrollEnabled = interactive
            mapView.isZoomEnabled = interactive
            self.applyMapFrame(from: call)
            call.resolve(["visible": true])
        }
    }

    @objc func hideMap(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.mapView?.removeFromSuperview()
            call.resolve(["visible": false])
        }
    }

    @objc func setMapFrame(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.applyMapFrame(from: call)
            call.resolve(["updated": self.mapView?.superview != nil])
        }
    }

    @objc func setMapRoute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let mapView = self.mapView else {
                call.resolve(["pointCount": 0])
                return
            }

            let coordinates = (call.getArray("routePoints") ?? []).compactMap { value -> CLLocationCoordinate2D? in
                guard
                    let point = value as? [String: Any],
                    let latitude = point["latitude"] as? Double,
                    let longitude = point["longitude"] as? Double,
                    CLLocationCoordinate2DIsValid(CLLocationCoordinate2D(latitude: latitude, longitude: longitude))
                else {
                    return nil
                }
                return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
            }

            if let previousRoute = self.routePolyline {
                mapView.removeOverlay(previousRoute)
                self.routePolyline = nil
            }

            if coordinates.count > 1 {
                let polyline = MKPolyline(coordinates: coordinates, count: coordinates.count)
                self.routePolyline = polyline
                mapView.addOverlay(polyline)
                if call.getBool("fitRoute", false) {
                    mapView.setVisibleMapRect(
                        polyline.boundingMapRect,
                        edgePadding: UIEdgeInsets(top: 42, left: 34, bottom: 42, right: 34),
                        animated: true
                    )
                }
            }

            call.resolve(["pointCount": coordinates.count])
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard shouldStartAfterAuthorization else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            shouldStartAfterAuthorization = false
            beginTracking()
        case .denied, .restricted:
            shouldStartAfterAuthorization = false
            notifyListeners("state", data: [
                "active": false,
                "authorizationDenied": true
            ])
        default:
            break
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard isActive, !isPaused else { return }
        for location in locations where
            location.timestamp >= (startedAt ?? .distantPast) &&
            location.horizontalAccuracy >= 0 &&
            location.horizontalAccuracy <= 65 &&
            location.speed >= 0.9 {
            let point = pointPayload(location)
            routePoints.append(point)
            notifyListeners("location", data: point)
        }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        notifyListeners("state", data: [
            "active": isActive,
            "error": error.localizedDescription,
            "paused": isPaused
        ])
    }

    public func mapView(_ mapView: MKMapView, rendererFor overlay: MKOverlay) -> MKOverlayRenderer {
        guard let polyline = overlay as? MKPolyline else {
            return MKOverlayRenderer(overlay: overlay)
        }
        let renderer = MKPolylineRenderer(polyline: polyline)
        renderer.strokeColor = UIColor(red: 0.11, green: 0.54, blue: 0.42, alpha: 1)
        renderer.lineWidth = 5
        renderer.lineCap = .round
        renderer.lineJoin = .round
        return renderer
    }

    public func mapView(_ mapView: MKMapView, didUpdate userLocation: MKUserLocation) {
        guard mapFollowsUser, let location = userLocation.location else { return }
        let ageSeconds = max(0, Date().timeIntervalSince(location.timestamp))
        let isRecentPreciseFix =
            location.horizontalAccuracy >= 0 &&
            location.horizontalAccuracy <= 30 &&
            ageSeconds <= 15
        notifyListeners("gpsReadiness", data: [
            "horizontalAccuracyMeters": location.horizontalAccuracy,
            "ready": isRecentPreciseFix,
            "sampledAt": isoString(location.timestamp)
        ])
    }

    private func beginTracking() {
        isActive = true
        isPaused = false
        routePoints = []
        pauseIntervals = []
        startedAt = Date()
        locationManager.startUpdatingLocation()
        notifyListeners("state", data: statePayload())
    }

    private func pointPayload(_ location: CLLocation) -> [String: Any] {
        var point: [String: Any] = [
            "horizontalAccuracyMeters": location.horizontalAccuracy,
            "latitude": location.coordinate.latitude,
            "longitude": location.coordinate.longitude,
            "sampledAt": isoString(location.timestamp)
        ]
        if location.verticalAccuracy >= 0 { point["verticalAccuracyMeters"] = location.verticalAccuracy }
        if location.altitude.isFinite { point["altitudeMeters"] = location.altitude }
        if location.speed >= 0 { point["speedMetersPerSecond"] = location.speed }
        if location.course >= 0 { point["courseDegrees"] = location.course }
        return point
    }

    private func applyMapFrame(from call: CAPPluginCall) {
        guard let mapView else { return }
        let x = CGFloat(call.getDouble("x") ?? 0)
        let y = CGFloat(call.getDouble("y") ?? 0)
        let width = CGFloat(call.getDouble("width") ?? 0)
        let height = CGFloat(call.getDouble("height") ?? 0)
        guard width > 0, height > 0 else { return }
        mapView.frame = CGRect(x: x, y: y, width: width, height: height).integral
        recenterButton?.frame = CGRect(
            x: mapView.bounds.width - 52,
            y: mapView.bounds.height - 52,
            width: 40,
            height: 40
        )
    }

    @objc private func recenterMap() {
        guard let mapView else { return }

        if mapFollowsUser && mapView.showsUserLocation {
            mapView.setUserTrackingMode(.follow, animated: true)
            return
        }

        if let routePolyline {
            mapView.setVisibleMapRect(
                routePolyline.boundingMapRect,
                edgePadding: UIEdgeInsets(top: 42, left: 34, bottom: 42, right: 34),
                animated: true
            )
            return
        }

        if mapView.showsUserLocation {
            mapView.setUserTrackingMode(.follow, animated: true)
        }
    }

    private func statePayload(endAt: Date? = nil) -> [String: Any] {
        var payload: [String: Any] = [
            "active": isActive,
            "activityType": activityType,
            "paused": isPaused,
            "pauseIntervals": pauseIntervals,
            "routePoints": routePoints
        ]
        if let startedAt { payload["startedAt"] = isoString(startedAt) }
        if let endAt { payload["endedAt"] = isoString(endAt) }
        return payload
    }

    private func isoString(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }
}
