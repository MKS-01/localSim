import { expect, test } from "bun:test";
import { parseAddresses, parseBrowse, parseLookup } from "../src/discovery.ts";

// Captured from macOS dns-sd, plus what a hostile neighbour could advertise.
const BROWSE = `Browsing for _lsim._tcp.local
Timestamp     A/R    Flags  if Domain               Service Type         Instance Name
22:21:35.128  Add        3  24 local.               _lsim._tcp.          lsim rig-test
22:21:35.128  Add        3   1 local.               _lsim._tcp.          lsim rig-test
22:21:35.128  Add        3  13 local.               _lsim._tcp.          lsim -rf
22:21:35.128  Add        3  13 local.               _lsim._tcp.          lsim Rig; reboot
22:21:35.128  Rmv        0  13 local.               _lsim._tcp.          lsim rig-gone`;

const lookup = (host: string, port: string, txt: string) =>
  `22:21:37.644  lsim\\032rig-test._lsim._tcp.local. can be reached at ${host}:${port} (interface 15)\n ${txt}\n`;

test("scanning believes only what lsimd would advertise", () => {
  expect(parseBrowse(BROWSE)).toEqual(["lsim rig-test"]);

  expect(parseLookup(lookup("rig-host.local.", "7412", "rig=rig-test v=1"))).toEqual({
    host: "rig-host.local.",
    port: 7412,
    rig: "rig-test",
  });
  // A wrong version, a bad callsign, a low port and a host that is really an option are refused.
  for (const bad of [
    lookup("rig-host.local.", "7412", "rig=rig-test v=2"),
    lookup("rig-host.local.", "7412", "rig=Rig;id v=1"),
    lookup("rig-host.local.", "80", "rig=rig-test v=1"),
    lookup("-h", "7412", "rig=rig-test v=1"),
  ]) {
    expect(parseLookup(bad)).toBeNull();
  }

  const addresses = `Timestamp  A/R  Flags  IF  Hostname  Address  TTL
22:21:40.190  Add  40000003  24  h.local.  0.0.0.0  1   No Such Record
22:21:40.190  Add  40000003   1  h.local.  127.0.0.1  4500
22:21:40.190  Add  40000003  23  h.local.  169.254.182.225  4500
22:21:40.190  Add  40000003  15  h.local.  192.168.31.219  4500
22:21:40.190  Add  40000003  15  h.local.  999.1.1.1  4500`;
  expect(parseAddresses(addresses)).toEqual(["192.168.31.219"]);
});
