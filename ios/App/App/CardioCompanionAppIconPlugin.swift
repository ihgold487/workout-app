import Capacitor
import UIKit

@objc(CardioCompanionAppIconPlugin)
public class CardioCompanionAppIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CardioCompanionAppIconPlugin"
    public let jsName = "CardioCompanionAppIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]

    @objc func set(_ call: CAPPluginCall) {
        let useCompanion = call.getBool("useCompanion") ?? false

        DispatchQueue.main.async {
            let application = UIApplication.shared
            guard application.supportsAlternateIcons else {
                call.resolve(["supported": false, "updated": false])
                return
            }

            let requestedIconName = useCompanion ? "CardioCompanionIcon" : nil
            guard application.alternateIconName != requestedIconName else {
                call.resolve(["supported": true, "updated": false])
                return
            }

            application.setAlternateIconName(requestedIconName) { error in
                if let error {
                    call.reject("Unable to update the app icon.", nil, error)
                    return
                }

                call.resolve(["supported": true, "updated": true])
            }
        }
    }
}
