/**
 * Tests for the /manage_context argument parsing: the optional `auto`
 * argument that runs the context-autoselect subagent right away, the
 * `window` subcommand that shows/sets the context-window limit, and the
 * standalone `mc_window` configuration command.
 */
import { describe, expect, it, vi } from "vitest";
import type { ExtensionAPI, SessionEntry } from "@earendil-works/pi-coding-agent";
import { parseAutoArgs, registerCommands } from "../src/commands.ts";
import { loadState } from "../src/state.ts";
import { WindowConfigView } from "../src/window-view.ts";
import { customEntry, makeHarness } from "./helpers.ts";

type CommandHandler = (args: string, ctx: never) => Promise<void>;

/** Register the commands on a harness pi (appendEntry-backed) and return the /manage_context handler. */
function setup(entries: SessionEntry[] = []) {
	const { pi: basePi, ctx, notifies } = makeHarness(entries);
	const registerCommand = vi.fn();
	const pi = Object.assign(basePi, { registerCommand }) as unknown as ExtensionAPI;
	registerCommands(pi, () => []);
	const cmd = registerCommand.mock.calls.find((c) => c[0] === "manage_context")![1] as { handler: CommandHandler };
	const windowCmd = registerCommand.mock.calls.find((c) => c[0] === "mc_window")![1] as { handler: CommandHandler };
	return { handler: cmd.handler, windowHandler: windowCmd.handler, ctx, notifies, entries };
}

describe("parseAutoArgs (/manage_context auto)", () => {
	it("parses bare 'auto' with no focus", () => {
		expect(parseAutoArgs("auto")).toEqual({});
		expect(parseAutoArgs("  auto  ")).toEqual({});
	});

	it("parses 'auto' followed by a focus description", () => {
		expect(parseAutoArgs("auto fix the login bug")).toEqual({ focus: "fix the login bug" });
		expect(parseAutoArgs("auto   multiple   spaces ")).toEqual({ focus: "multiple   spaces" });
	});

	it("returns null for non-auto args (picker, model, model set)", () => {
		expect(parseAutoArgs("")).toBeNull();
		expect(parseAutoArgs("model")).toBeNull();
		expect(parseAutoArgs("anthropic/claude-haiku-4-5")).toBeNull();
		expect(parseAutoArgs("autocomplete")).toBeNull();
	});
});

describe("registerCommands", () => {
	it("registers /mc as an alias sharing the /manage_context definition", () => {
		const registerCommand = vi.fn();
		const pi = { registerCommand } as unknown as ExtensionAPI;

		registerCommands(pi, () => []);

		const names = registerCommand.mock.calls.map((c) => c[0]);
		expect(names).toContain("manage_context");
		expect(names).toContain("mc");
		expect(names).toContain("mc_window");
		const manageContext = registerCommand.mock.calls.find((c) => c[0] === "manage_context")![1];
		const mc = registerCommand.mock.calls.find((c) => c[0] === "mc")![1];
		expect(mc).toBe(manageContext);
	});
});

describe("/mc window subcommand", () => {
	it("'window off' persists a null windowConfig and notifies", async () => {
		const { handler, ctx, notifies } = setup();
		await handler("window off", ctx as never);
		expect(loadState(ctx).windowConfig).toEqual({ mode: null, window: null });
		expect(notifies.at(-1)).toContain("off");
	});

	it("'window tool 10' persists { mode: tool, window: 10 } and notifies", async () => {
		const { handler, ctx, notifies } = setup();
		await handler("window tool 10", ctx as never);
		expect(loadState(ctx).windowConfig).toEqual({ mode: "tool", window: 10 });
		expect(notifies.at(-1)).toContain("tool ≤ 10");
	});

	it("invalid args notify an error and persist nothing", async () => {
		const { handler, ctx, notifies, entries } = setup();
		await handler("window tool banana", ctx as never);
		expect(notifies.at(-1)).toContain("mc window:");
		expect(loadState(ctx).windowConfig).toBeUndefined();
		expect(entries).toHaveLength(0);
	});

	it("bare 'window' displays the current setting and persists nothing (no UI needed)", async () => {
		const { handler, ctx, notifies, entries } = setup();
		await handler("window", ctx as never);
		expect(notifies.at(-1)).toContain("Context window: off");
		expect(entries).toHaveLength(0);
	});

	it("bare 'window' shows a session-set window with its source", async () => {
		const entries: SessionEntry[] = [
			customEntry("s1", "manage-context", {
				version: 3,
				marks: {},
				readHookEnabled: false,
				windowConfig: { mode: "assistant", window: 5 },
			}),
		];
		const { handler, ctx, notifies } = setup(entries);
		await handler("window", ctx as never);
		expect(notifies.at(-1)).toContain("assistant ≤ 5");
		expect(notifies.at(-1)).toContain("set this session");
	});

	it("removed 'window edit' args notify an error and persist nothing", async () => {
		const { handler, ctx, notifies, entries } = setup();
		await handler("window edit", ctx as never);
		expect(notifies.at(-1)).toContain("mc window:");
		expect(entries).toHaveLength(0);
	});
});

describe("/mc_window command", () => {
	it("without a UI warns instead of opening a dialogue", async () => {
		const { windowHandler, ctx, notifies, entries } = setup();
		await windowHandler("", ctx as never);
		expect(notifies.at(-1)).toContain("mc_window needs an interactive terminal");
		expect(entries).toHaveLength(0);
	});

	it("opens the window configuration dialogue without arguments", async () => {
		const { windowHandler, ctx, notifies, entries } = setup();
		const custom = vi.fn().mockResolvedValue(undefined);
		Object.assign(ctx, { hasUI: true, ui: { ...ctx.ui, custom } });

		await windowHandler("", ctx as never);

		expect(custom).toHaveBeenCalledOnce();
		const factory = custom.mock.calls[0][0] as (
			tui: never,
			theme: never,
			keybindings: never,
			done: (result: void) => void,
		) => unknown;
		const view = factory({} as never, {} as never, {} as never, vi.fn());
		expect(view).toBeInstanceOf(WindowConfigView);
		expect(custom.mock.calls[0][1]).toEqual({ overlay: true, overlayOptions: { width: "100%", maxHeight: "100%" } });
		expect(notifies.at(-1)).toContain("Context window filtering off");
		expect(entries).toHaveLength(0);
	});
});
