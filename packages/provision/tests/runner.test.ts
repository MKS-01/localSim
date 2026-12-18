import { describe, expect, test } from "bun:test";
import {
  doctor,
  type RigShell,
  RigUnreachable,
  type Step,
  setup,
  sshShell,
  systemScript,
} from "../src/index.ts";

/** Fake rig: a set of facts that checks read and fixes write. Records every command. */
function fakeRig(facts: Set<string>) {
  const ran: string[] = [];
  const sh: RigShell = {
    async run(command) {
      ran.push(command);
      return { code: 0, stdout: "", stderr: "" };
    },
  };
  return { sh, ran, facts };
}

function autoStep(
  id: string,
  facts: Set<string>,
  opts: { breaks?: boolean } = {},
): Step & {
  applied: number;
} {
  const step = {
    id,
    title: id,
    applied: 0,
    async check() {
      return { ok: facts.has(id), detail: facts.has(id) ? "present" : "absent" };
    },
    fix: {
      kind: "auto" as const,
      describe: `install ${id}`,
      async apply() {
        step.applied++;
        if (opts.breaks) throw new Error(`${id} exploded`);
        facts.add(id);
      },
    },
  };
  return step;
}

function manualStep(id: string, facts: Set<string>): Step & { prepared: number } {
  const step = {
    id,
    title: id,
    prepared: 0,
    async check() {
      return { ok: facts.has(id), detail: facts.has(id) ? "present" : "absent" };
    },
    fix: {
      kind: "manual" as const,
      instructions: [`do ${id} by hand`],
      async prepare() {
        step.prepared++;
      },
    },
  };
  return step;
}

describe("setup", () => {
  test("leaves passing steps alone", async () => {
    const { sh, facts } = fakeRig(new Set(["a", "b"]));
    const a = autoStep("a", facts);
    const b = autoStep("b", facts);
    const r = await setup(sh, [a, b]);
    expect(r.map((x) => x.outcome.status)).toEqual(["ok", "ok"]);
    expect(a.applied + b.applied).toBe(0);
  });

  test("applies a failing automated step and re-checks it", async () => {
    const { sh, facts } = fakeRig(new Set());
    const a = autoStep("a", facts);
    const r = await setup(sh, [a]);
    expect(r[0]?.outcome.status).toBe("fixed");
    expect(a.applied).toBe(1);
  });

  test("is idempotent: a second run changes nothing", async () => {
    const { sh, facts } = fakeRig(new Set());
    const a = autoStep("a", facts);
    await setup(sh, [a]);
    const second = await setup(sh, [a]);
    expect(second[0]?.outcome.status).toBe("ok");
    expect(a.applied).toBe(1);
  });

  test("never runs a manual step: it prepares, reports instructions and stops", async () => {
    const { sh, facts } = fakeRig(new Set());
    const m = manualStep("licences", facts);
    const after = autoStep("after", facts);
    const r = await setup(sh, [m, after]);
    expect(r[0]?.outcome).toMatchObject({
      status: "manual",
      instructions: ["do licences by hand"],
    });
    expect(m.prepared).toBe(1);
    expect(facts.has("licences")).toBe(false);
    expect(r[1]?.outcome.status).toBe("skipped");
    expect(after.applied).toBe(0);
  });

  test("stops after a failed fix and skips what depends on it", async () => {
    const { sh, facts } = fakeRig(new Set());
    const broken = autoStep("broken", facts, { breaks: true });
    const after = autoStep("after", facts);
    const r = await setup(sh, [broken, after]);
    expect(r[0]?.outcome).toMatchObject({ status: "failed", error: "broken exploded" });
    expect(r[1]?.outcome.status).toBe("skipped");
    expect(after.applied).toBe(0);
  });
});

describe("doctor", () => {
  test("checks every step and changes nothing", async () => {
    const { sh, facts } = fakeRig(new Set(["b"]));
    const a = autoStep("a", facts);
    const b = autoStep("b", facts);
    const m = manualStep("m", facts);
    const r = await doctor(sh, [a, m, b]);
    expect(r.map((x) => x.outcome.status)).toEqual(["failed", "manual", "ok"]);
    expect(a.applied).toBe(0);
    expect(m.prepared).toBe(0);
  });

  test("a check that throws reports as a failure instead of crashing", async () => {
    const { sh } = fakeRig(new Set());
    const boom: Step = {
      id: "boom",
      title: "boom",
      async check() {
        throw new Error("ssh dropped");
      },
      fix: { kind: "manual", instructions: [] },
    };
    const r = await doctor(sh, [boom]);
    expect(r[0]?.outcome.detail).toContain("ssh dropped");
  });
});

describe("unreachable rig", () => {
  test("ssh failing is reported as unreachable, not as every step missing", async () => {
    // A .invalid host never resolves, so ssh exits 255 at once with no network needed.
    const sh = sshShell("rig-nowhere.invalid");
    const step: Step = {
      id: "a",
      title: "a",
      async check(shell) {
        return { ok: (await shell.run("true")).code === 0, detail: "ran" };
      },
      fix: { kind: "manual", instructions: [] },
    };
    await expect(doctor(sh, [step])).rejects.toBeInstanceOf(RigUnreachable);
  });
});

describe("system script", () => {
  const script = systemScript();

  test("grants sudo only as _lsim, never as root", () => {
    expect(script).toContain('rule="$OWNER ALL=(_lsim) NOPASSWD: ALL"');
    expect(script).not.toMatch(/ALL=\(ALL\)|ALL=\(root\)/);
  });

  test("validates the sudoers rule before installing it", () => {
    expect(script.indexOf("visudo -cf")).toBeLessThan(script.indexOf("/etc/sudoers.d/lsim"));
  });

  test("passes bash's syntax check", () => {
    const r = Bun.spawnSync(["bash", "-n"], { stdin: new TextEncoder().encode(script) });
    expect(r.exitCode).toBe(0);
  });
});
