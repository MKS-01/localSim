import { describe, expect, test } from "bun:test";
import {
  keycodeMessage,
  parseUsbPhones,
  serverCommand,
  textMessage,
  touchMessage,
  usbId,
} from "../src/index.ts";

const LIST = `List of devices attached
rig-serial-alpha       device usb:34603008X product:r0qxxx model:SM_S901E device:r0q transport_id:3
emulator-5554          device product:sdk_gphone64 model:sdk_gphone64_arm64 device:emu64a transport_id:1
192.168.1.9:5555       device product:x model:Y device:z transport_id:5
rig-serial-bravo       unauthorized usb:1-1 transport_id:7
`;

describe("usb phones", () => {
  test("lists only phones on a cable, and names them by a hash, never the serial", () => {
    const phones = parseUsbPhones(LIST);
    expect(phones.map((p) => [p.model, p.state])).toEqual([
      ["SM-S901E", "device"],
      ["Android phone", "unauthorized"],
    ]);
    const id = usbId("rig-serial-alpha");
    expect(id).toMatch(/^usb-[0-9a-f]{8}$/);
    expect(id).not.toContain("alpha");
    expect(usbId("rig-serial-alpha")).toBe(id);
  });
});

describe("scrcpy control messages", () => {
  test("touch, key and text are laid out as the server reads them", () => {
    const t = new DataView(
      touchMessage("down", 3, 540, 1170, { width: 1080, height: 2340 }).buffer,
    );
    expect([t.byteLength, t.getUint8(0), t.getUint8(1), Number(t.getBigInt64(2))]).toEqual([
      32, 2, 0, 3,
    ]);
    expect([
      t.getInt32(10),
      t.getInt32(14),
      t.getUint16(18),
      t.getUint16(20),
      t.getUint16(22),
    ]).toEqual([540, 1170, 1080, 2340, 0xffff]);
    expect(
      new DataView(touchMessage("up", 3, 0, 0, { width: 1, height: 1 }).buffer).getUint16(22),
    ).toBe(0);
    expect([...keycodeMessage("up", 4)]).toEqual([0, 1, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect([...textMessage("é")]).toEqual([1, 0, 0, 0, 2, 0xc3, 0xa9]);
  });

  test("the server is started with only values this code chose", () => {
    expect(serverCommand("0000abcd", 1600)).toMatch(
      /^CLASSPATH=\S+ app_process \/ \S+ 5\.1 scid=0000abcd /,
    );
    expect(serverCommand("0000abcd", 1600)).not.toMatch(/[;&|`$]/);
  });
});
