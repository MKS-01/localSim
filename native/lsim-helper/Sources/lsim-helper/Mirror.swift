import CoreVideo
import Foundation
import IOSurface
import SimBridge

/// One simulator's screen on stdout and its input from stdin, until stdin closes.
/// Video uses scrcpy's framing, so lsimd reads a simulator and a phone with one parser.
final class Mirror {
    private let sim: LSSimulator
    private let work = DispatchQueue(label: "lsim.screen", qos: .userInteractive)
    private let out = DispatchQueue(label: "lsim.out", qos: .userInteractive)
    private var encoder: Encoder!
    private var picture: CVPixelBuffer?
    private var dirty = false
    private var lastEncode = DispatchTime(uptimeNanoseconds: 0)
    private var repeats = 0
    private var turns = 0
    private let input = DispatchQueue(label: "lsim.input", qos: .userInteractive)

    init(sim: LSSimulator, box: Int, bitrate: Int) {
        self.sim = sim
        writeAll(Data([0x68, 0x32, 0x36, 0x34]))  // "h264"
        encoder = Encoder(box: box, bitrate: bitrate) { [out] packet in
            // Blocks when lsimd falls behind, which makes the encoder skip pictures.
            out.sync { writeAll(Mirror.frame(packet)) }
        }
    }

    func run() -> Never {
        sim.start(
            on: work,
            onSurface: { [weak self] surface in
                guard let self else { return }
                var made: Unmanaged<CVPixelBuffer>?
                CVPixelBufferCreateWithIOSurface(
                    nil, unsafeBitCast(surface, to: IOSurfaceRef.self), nil, &made)
                self.picture = made?.takeRetainedValue()
                self.mark()
            },
            onDamage: { [weak self] in self?.mark() })

        // A still screen repeats: five times fast, so the last change of a burst is never left
        // in the encoder, then at 2 fps to spare the rig. Same rates as Android.
        let idle = DispatchSource.makeTimerSource(queue: work)
        idle.schedule(deadline: .now() + 0.1, repeating: 0.05)
        idle.setEventHandler { [weak self] in
            guard let self else { return }
            let turned = Mirror.turns(for: self.sim.uiOrientation)
            if turned != self.turns {
                self.turns = turned
                self.mark()
            } else if DispatchTime.now().uptimeNanoseconds - self.lastEncode.uptimeNanoseconds
                > (self.repeats < 5 ? 95_000_000 : 495_000_000)
            {
                self.repeats += 1
                self.mark(still: true)
            }
        }
        idle.resume()

        Thread.detachNewThread { [weak self] in
            while let line = readLine() { self?.input.async { self?.command(line) } }
            exit(0)  // lsimd closed the session, or went away
        }
        withExtendedLifetime(idle) { dispatchMain() }
    }

    /// Several changes waiting together become one picture.
    private func mark(still: Bool = false) {
        if !still { repeats = 0 }
        guard !dirty else { return }
        dirty = true
        work.async { [weak self] in
            guard let self else { return }
            self.dirty = false
            guard let picture = self.picture else { return }
            self.lastEncode = .now()
            self.encoder.encode(picture, quarterTurns: self.turns)
        }
    }

    /// The panel stays portrait when the device turns; this many clockwise turns right it.
    static func turns(for orientation: Int) -> Int {
        switch orientation {
        case 2: return 2
        case 3: return 1
        case 4: return 3
        default: return 0
        }
    }

    // Commands, one per line, already checked by lsimd:
    //   t d|m|u <x> <y>    touch, as fractions of the picture
    //   k <usage> <shift>  key press
    //   h                  Home        s   app switcher
    //   r portrait|landscape
    private func command(_ line: String) {
        let w = line.split(separator: " ")
        switch w.first {
        case "t" where w.count == 4:
            guard let x = Double(w[2]), let y = Double(w[3]), (0...1).contains(x),
                (0...1).contains(y)
            else { return }
            let p = panel(x, y)
            sim.touch(w[1] == "d" ? .down : w[1] == "u" ? .up : .move, x: p.0, y: p.1)
        case "k" where w.count == 3:
            guard let usage = UInt32(w[1]), usage < 256 else { return }
            let shift = w[2] == "1"
            if shift { sim.keyUsage(225, down: true) }
            sim.keyUsage(usage, down: true)
            sim.keyUsage(usage, down: false)
            if shift { sim.keyUsage(225, down: false) }
        case "h": home()
        case "s":
            home()
            usleep(120_000)
            home()
        case "r" where w.count == 2:
            if !sim.setDeviceOrientation(w[1] == "landscape" ? 3 : 1) {
                note("the simulator did not take the rotation")
            }
        default: return
        }
    }

    private func home() {
        sim.homeDown(true)
        usleep(40_000)
        sim.homeDown(false)
    }

    /// A point on the upright picture, back on the portrait panel.
    private func panel(_ x: Double, _ y: Double) -> (Double, Double) {
        switch work.sync(execute: { turns }) {
        case 1: return (y, 1 - x)
        case 2: return (1 - x, 1 - y)
        case 3: return (1 - y, x)
        default: return (x, y)
        }
    }

    /// scrcpy's 12-byte header: flags in the top bits, then a big-endian size.
    private static func frame(_ p: Encoder.Packet) -> Data {
        var head = Data(count: 12)
        func put(_ v: Int, at: Int) {
            withUnsafeBytes(of: UInt32(v).bigEndian) { head.replaceSubrange(at..<at + 4, with: $0) }
        }
        switch p {
        case .session(let w, let h):
            head[0] = 0x80
            put(w, at: 4)
            put(h, at: 8)
            return head
        case .config(let data):
            head[0] = 0x40
            put(data.count, at: 8)
            return head + data
        case .frame(let data, let key):
            head[0] = key ? 0x20 : 0
            put(data.count, at: 8)
            return head + data
        }
    }
}
