// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "lsim-helper",
    platforms: [.macOS(.v14)],
    targets: [
        // Every private Apple API is behind this one Objective-C target.
        .target(name: "SimBridge"),
        .executableTarget(
            name: "lsim-helper",
            dependencies: ["SimBridge"],
            swiftSettings: [.swiftLanguageMode(.v5)]
        ),
    ]
)
