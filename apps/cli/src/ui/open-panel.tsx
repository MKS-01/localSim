import type { Device } from "@localsim/protocol";
import { Box, render, Text, useApp, useInput } from "ink";
import { useEffect, useState } from "react";
import { theme } from "../theme.ts";
import { Frame, width } from "./kit.tsx";

/** What one poll of the rig found. */
export type LinkState =
  { linked: false } | { linked: true; rttMs: number; device: Device | null; running: number };

export interface OpenProps {
  rig: string;
  /** The link in use: "Thunderbolt", "Wi-Fi", "Ethernet" or "network". */
  via?: string;
  url: string;
  link: LinkState | null;
  viewers: number;
  note: string;
}

function Cell(p: { label: string; children: React.ReactNode }) {
  return (
    <Box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Text color={theme.dim}>{p.label}</Text>
      {p.children}
    </Box>
  );
}

/** lsim open: the viewer URL and a three-column status strip that updates as it runs. */
export function OpenPanel(p: OpenProps) {
  const link = p.link;
  return (
    <Box flexDirection="column" width={width()} gap={1}>
      <Frame command="open" right={`${p.rig} · q stops the viewer`}>
        <Text>
          <Text color={theme.dim}>viewer </Text>
          <Text color={theme.accent} underline>
            {p.url}
          </Text>
        </Text>
        <Box marginTop={1} gap={2}>
          <Cell label="RIG LINK">
            {link === null ? (
              <Text color={theme.dim}>checking…</Text>
            ) : link.linked ? (
              <Text>
                <Text color={theme.success}>✓</Text> {p.rig}
                {p.via ? ` · ${p.via}` : ""} · {link.rttMs.toFixed(0)} ms
              </Text>
            ) : (
              <Text>
                <Text color={theme.danger}>✕</Text> unreachable
              </Text>
            )}
          </Cell>
          <Cell label="DEVICE">
            {link?.linked && link.device ? (
              <Text wrap="truncate-end">
                <Text color={theme.android}>android</Text> {link.device.name}
                {link.device.api ? ` · ${link.device.api}` : ""}
              </Text>
            ) : (
              <Text color={theme.dim}>
                {link?.linked ? `none shown · ${link.running} running` : "—"}
              </Text>
            )}
          </Cell>
          <Cell label="VIEWERS">
            <Text>
              {p.viewers > 0 ? <Text color={theme.success}>✓ </Text> : null}
              {p.viewers} connected
            </Text>
          </Cell>
        </Box>
      </Frame>
      <Box justifyContent="space-between">
        <Text color={theme.success}>{p.note}</Text>
        <Text color={theme.dim}>o open in Chrome · c copy sign-in URL · q quit</Text>
      </Box>
    </Box>
  );
}

interface LiveOpts {
  rig: string;
  via?: string;
  url: string;
  probe(): Promise<LinkState>;
  viewers(): number;
  /** Opens a fresh single-use sign-in URL in Chrome. */
  openBrowser(): void;
  /** Copies a fresh single-use sign-in URL. */
  copyUrl(): void;
}

function Live(o: LiveOpts) {
  const { exit } = useApp();
  const [link, setLink] = useState<LinkState | null>(null);
  const [viewers, setViewers] = useState(0);
  const [note, setNote] = useState("Opened Chrome.");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const state = await o.probe();
      if (!alive) return;
      setLink(state);
      setViewers(o.viewers());
    };
    void tick();
    const timer = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [o]);

  useInput((input) => {
    if (input === "q") exit();
    if (input === "o") {
      o.openBrowser();
      setNote("Opened Chrome with a new sign-in URL.");
    }
    if (input === "c") {
      o.copyUrl();
      setNote("Copied a single-use sign-in URL.");
    }
  });

  return (
    <OpenPanel
      rig={o.rig}
      {...(o.via ? { via: o.via } : {})}
      url={o.url}
      link={link}
      viewers={viewers}
      note={note}
    />
  );
}

/** Shows the live panel until the user quits. */
export async function showOpen(o: LiveOpts): Promise<void> {
  const app = render(<Live {...o} />);
  await app.waitUntilExit();
}
