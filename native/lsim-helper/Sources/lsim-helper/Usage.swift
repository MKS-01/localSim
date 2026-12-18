import Darwin
import Foundation

/// Memory and CPU of each booted simulator: its launchd_sim and everything under it.
/// Resident sizes would count the shared iOS libraries once per process, so this sums
/// physical footprints instead.
func usage(_ udids: [String]) {
    var rows: [[String: Any]] = []
    for pid in pids() {
        guard name(pid) == "launchd_sim", let args = arguments(pid),
            let udid = udids.first(where: { args.contains($0) })
        else { continue }
        var mem: UInt64 = 0
        var cpu: UInt64 = 0
        for p in [pid] + children(pid) {
            var info = rusage_info_v4()
            let ok = withUnsafeMutablePointer(to: &info) {
                $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
                    proc_pid_rusage(p, RUSAGE_INFO_V4, $0) == 0
                }
            }
            guard ok else { continue }
            mem += info.ri_phys_footprint
            cpu += info.ri_user_time + info.ri_system_time
        }
        var bsd = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        let up =
            proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &bsd, size) == size
            ? max(0, Int(Date().timeIntervalSince1970) - Int(bsd.pbi_start_tvsec)) : 0
        var base = mach_timebase_info()
        mach_timebase_info(&base)
        rows.append([
            "udid": udid, "memBytes": mem, "upS": up,
            "cpuMs": cpu * UInt64(base.numer) / UInt64(base.denom) / 1_000_000,
        ])
    }
    if let json = try? JSONSerialization.data(withJSONObject: rows) { writeAll(json) }
}

private func pids() -> [pid_t] {
    var list = [pid_t](repeating: 0, count: 8192)
    let n = proc_listallpids(&list, Int32(list.count * MemoryLayout<pid_t>.size))
    return Array(list.prefix(Int(max(0, n))))
}

private func children(_ pid: pid_t) -> [pid_t] {
    var list = [pid_t](repeating: 0, count: 2048)
    let n = proc_listchildpids(pid, &list, Int32(list.count * MemoryLayout<pid_t>.size))
    return Array(list.prefix(Int(max(0, n))))
}

private func name(_ pid: pid_t) -> String {
    var buf = [CChar](repeating: 0, count: 64)
    proc_name(pid, &buf, 64)
    return String(cString: buf)
}

/// The argument block as text; only ever searched for a simulator's UDID.
private func arguments(_ pid: pid_t) -> String? {
    var mib = [CTL_KERN, KERN_PROCARGS2, pid]
    var size = 0
    guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > 0 else { return nil }
    var buf = [UInt8](repeating: 0, count: size)
    guard sysctl(&mib, 3, &buf, &size, nil, 0) == 0 else { return nil }
    return String(decoding: buf.prefix(size), as: UTF8.self)
}
