import Foundation
import CoreMediaIO

let providerSource = BelkaProvider()
CMIOExtensionProvider.startService(provider: providerSource.provider)
CFRunLoopRun()
