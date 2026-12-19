import { Box, render, Text, useAnimation, useApp, useInput } from "ink";
import { useEffect, useState } from "react";
import { theme } from "../theme.ts";
import { Frame, SPINNER, width } from "./kit.tsx";

/** Every mml command, in the order a new user needs them. Help and the menu share it. */
export const COMMANDS = [
  { name: "open", args: "[--port 7410]", desc: "start the viewer and stream the rig" },
  {
    name: "pair",
    args: "[--rig <name>] [--as <name>] [--lan]",
    desc: "on your Mac: show the 6-digit pairing code",
  },
  {
    name: "pair --on-rig",
    args: "[--rig <name>] [--lan]",
    desc: "on the rig: open pairing and type the code",
  },
  { name: "doctor", args: "[--rig <ssh-alias>]", desc: "check the rig, change nothing" },
  { name: "rig setup", args: "[--rig <ssh-alias>]", desc: "install what can be automated" },
  {
    name: "scan",
    args: "[--rig <name>] [--write] [--user <name>]",
    desc: "find the rig on this network (Wi-Fi), add it to ssh",
  },
  {
    name: "pin",
    args: "[--rig <ssh-alias>] [--lan] [--as <name>] [--max-macs <n>]",
    desc: "swap certificates again (--lan: network too; --as: name this Mac)",
  },
  {
    name: "rig deploy",
    args: "[--source emulator|test-pattern] [--lan] [--max-macs <n>]",
    desc: "copy mmld to the rig and start it",
  },
] as const;

export type CommandName = (typeof COMMANDS)[number]["name"];

/** A new pair of Macs, in order. Pairing starts on the rig; the rest runs on your Mac. */
const FIRST_RUN = [
  ["rig", "mml pair --on-rig"],
  ["Mac", "mml pair"],
  ["Mac", "mml rig setup (again until it says Rig ready)"],
  ["Mac", "mml rig deploy"],
  ["Mac", "mml open"],
].map(([on, cmd], i) => `${i + 1}. ${on}  ${cmd}`);

export function plainUsage(): string {
  const rows = COMMANDS.map((c) => `  mml ${`${c.name} ${c.args}`.padEnd(44)} ${c.desc}`);
  return [
    "mml: drive a rig Mac's emulators and builds from this Mac",
    "",
    "  mml                                              pick a command from a menu",
    ...rows,
    "",
    "  --rig defaults to $MML_RIG, then rig-alpha (an alias in ~/.ssh/config).",
    "",
    "  First time? In this order:",
    ...FIRST_RUN.map((step) => `    ${step}`),
  ].join("\n");
}

/** mml --help in a terminal. */
export function Help() {
  return (
    <Frame command="help" right="drive a rig Mac's emulators and builds">
      <Box flexDirection="column" marginTop={1}>
        <Row name="" args="" desc="pick a command from a menu" />
        {COMMANDS.map((c) => (
          <Row key={c.name} name={c.name} args={c.args} desc={c.desc} />
        ))}
      </Box>
      <Box flexDirection="column" marginTop={1}>
        <Text color={theme.dim}>
          --rig defaults to $MML_RIG, then rig-alpha (an ~/.ssh/config alias).
        </Text>
      </Box>
      <Box flexDirection="column" marginTop={1}>
        <Text color={theme.text2}>First time? In this order:</Text>
        {FIRST_RUN.map((step) => (
          <Text key={step} color={theme.dim}>
            {step}
          </Text>
        ))}
      </Box>
    </Frame>
  );
}

function Row(p: { name: string; args: string; desc: string }) {
  return (
    <Box gap={1}>
      <Box width={18} flexShrink={0}>
        <Text>
          <Text color={theme.accent}>mml</Text> {p.name}
        </Text>
      </Box>
      <Box width={34} flexShrink={0}>
        <Text color={theme.dim} wrap="truncate-end">
          {p.args}
        </Text>
      </Box>
      <Text color={theme.text2} wrap="truncate-end">
        {p.desc}
      </Text>
    </Box>
  );
}

/** How far the link to the rig gets, for the menu's header. */
export type RigLink =
  | { state: "unpinned" }
  | { state: "connected"; rttMs: number }
  | { state: "no-daemon" }
  | { state: "offline" };

/** Glyph, colour, words, and the next step: never colour alone. */
function linkLook(rig: string, link: RigLink | null, frame: number) {
  if (!link)
    return {
      glyph: SPINNER[frame % SPINNER.length],
      color: theme.accent,
      text: "checking…",
      hint: "",
    };
  switch (link.state) {
    case "connected":
      return {
        glyph: "✓",
        color: theme.success,
        text: `connected · ${link.rttMs.toFixed(0)} ms`,
        hint: "",
      };
    case "no-daemon":
      return {
        glyph: "!",
        color: theme.warning,
        text: "rig is up, mmld is not running",
        hint: "Run rig deploy to start mmld.",
      };
    case "offline":
      return {
        glyph: "✕",
        color: theme.danger,
        text: "not connected",
        hint: `Can't reach ${rig} over the bridge: check the Thunderbolt cable and that it's awake, then run doctor.`,
      };
    case "unpinned":
      return {
        glyph: "!",
        color: theme.warning,
        text: "not pinned yet",
        hint: "First time? pair --on-rig on the rig, then pair here. mml --help lists the rest.",
      };
  }
}

export interface HomeProps {
  rig: string;
  pinned: boolean;
  /** null while the first check is running. */
  link: RigLink | null;
  frame: number;
  source: string;
  selected: number;
}

/** The menu bare `mml` opens: one row per command, the selected one marked in blue. */
export function HomeMenu(p: HomeProps) {
  const look = linkLook(p.rig, p.link, p.frame);
  return (
    <Box flexDirection="column" width={width()} gap={1}>
      <Frame command="" right="drive a rig Mac from this one">
        <Box gap={1}>
          <Text color={theme.dim}>rig</Text>
          <Text bold>{p.rig}</Text>
          <Text color={look.color}>
            {look.glyph} {look.text}
          </Text>
        </Box>
        <Box flexDirection="column" marginTop={1}>
          {COMMANDS.map((c, i) => {
            const on = i === p.selected;
            const desc = c.name === "rig deploy" ? `${c.desc} (source ${p.source})` : c.desc;
            return (
              <Box key={c.name} gap={1}>
                <Text color={theme.accent}>{on ? "›" : " "}</Text>
                <Box width={14} flexShrink={0}>
                  <Text color={on ? theme.accent : theme.text} bold={on}>
                    {c.name}
                  </Text>
                </Box>
                <Text color={on ? theme.text : theme.dim} wrap="truncate-end">
                  {desc}
                </Text>
              </Box>
            );
          })}
        </Box>
        {look.hint && (
          <Box marginTop={1}>
            <Text color={theme.text2}>{look.hint}</Text>
          </Box>
        )}
      </Frame>
      <Text color={theme.dim}>↑↓ move · enter run · q quit</Text>
    </Box>
  );
}

type LiveProps = Omit<HomeProps, "selected" | "link" | "frame"> & {
  check: () => Promise<RigLink>;
  first: number;
  pick: (c: CommandName) => void;
};

function Live(p: LiveProps) {
  const { exit } = useApp();
  const [selected, setSelected] = useState(p.first);
  const [link, setLink] = useState<RigLink | null>(null);
  const { frame } = useAnimation({ interval: 80, isActive: link === null });

  // Checked on open and every 3 s, so a Thunderbolt cable pulled or mmld stopping shows up here.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const next = await p.check();
      if (!alive) return;
      setLink(next);
      timer = setTimeout(tick, 3000);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [p.check]);

  useInput((input, key) => {
    const n = COMMANDS.length;
    if (key.upArrow || input === "k") setSelected((s) => (s + n - 1) % n);
    if (key.downArrow || input === "j") setSelected((s) => (s + 1) % n);
    if (key.return) {
      const c = COMMANDS[selected];
      if (c) p.pick(c.name);
      exit();
    }
    if (input === "q" || key.escape) exit();
  });
  return (
    <HomeMenu
      rig={p.rig}
      pinned={p.pinned}
      source={p.source}
      selected={selected}
      link={link}
      frame={frame}
    />
  );
}

/** Shows the menu; resolves with the picked command, or null when the user quits. */
export async function showHome(o: Omit<LiveProps, "first" | "pick">): Promise<CommandName | null> {
  let picked: CommandName | null = null;
  // A pinned rig starts on open; a new one on pair, the first setup step.
  const first = o.pinned ? 0 : 1;
  const app = render(<Live {...o} first={first} pick={(c) => (picked = c)} />);
  await app.waitUntilExit();
  return picked;
}
