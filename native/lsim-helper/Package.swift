// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "lsim-helper",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "lsim-helper")
    ]
)
