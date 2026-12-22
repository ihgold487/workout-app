import Capacitor
import UIKit

class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()

        bridge?.registerPluginInstance(WorkoutIdleTimerPlugin())
        bridge?.registerPluginInstance(AppleHealthPlugin())
        bridge?.registerPluginInstance(OutdoorWorkoutPlugin())
        bridge?.registerPluginInstance(ExternalHeartRatePlugin())
        bridge?.registerPluginInstance(PickerHapticsPlugin())
        bridge?.registerPluginInstance(ProvisioningExpiryPlugin())
        bridge?.registerPluginInstance(CardioCompanionAppIconPlugin())
        bridge?.registerPluginInstance(SpotifyPlaybackPlugin())

        if #available(iOS 16.2, *) {
            bridge?.registerPluginInstance(RestTimerLiveActivityPlugin())
        }
    }
}
