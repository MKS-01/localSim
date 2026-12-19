// Native side of mac-mobile-lab: a simulator's screen, input and usage. mmld runs it as a
// subprocess; nothing links against it. Messages here never name a user, path or host.
import Foundation
import SimBridge

func note(_ text: String) {
    FileHandle.standardError.write(Data("mml-helper: \(text)\n".utf8))
}

func die(_ text: String) -> Never {
    note(text)
    exit(1)
}

func writeAll(_ data: Data) {
    data.withUnsafeBytes { raw in
        var at = 0
        while at < raw.count {
            let n = write(STDOUT_FILENO, raw.baseAddress! + at, raw.count - at)
            if n < 0 && errno == EINTR { continue }
            if n <= 0 { exit(0) }  // nobody is reading any more
            at += n
        }
    }
}

func option(_ name: String, _ fallback: Int) -> Int {
    let a = CommandLine.arguments
    guard let i = a.firstIndex(of: name), i + 1 < a.count else { return fallback }
    return Int(a[i + 1]) ?? fallback
}

signal(SIGPIPE, SIG_IGN)
let args = CommandLine.arguments
switch args.dropFirst().first {
case "sim" where args.count >= 3:
    let dir =
        ProcessInfo.processInfo.environment["DEVELOPER_DIR"]
        ?? "/Applications/Xcode.app/Contents/Developer"
    do {
        let sim = try LSSimulator.openUDID(args[2], developerDir: dir)
        let mirror = Mirror(
            sim: sim, box: option("--box", 1600), bitrate: option("--bitrate", 8_000_000))
        withExtendedLifetime(mirror) { mirror.run() }
    } catch {
        // Only our own words: CoreSimulator's can carry paths.
        let e = error as NSError
        die(e.domain == "mml" ? e.localizedDescription : "\(e.domain) error \(e.code)")
    }
case "usage":
    usage(Array(args.dropFirst(2)))
default:
    die("usage: mml-helper sim <udid> [--box n] [--bitrate n] | usage <udid>…")
}
