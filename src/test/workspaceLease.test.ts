import { afterEach, describe, expect, it, vi } from "vitest";
import { bindWorkspaceAccount } from "../services/workspaceScope";
import { assertWorkspaceLease, hasWorkspaceLease, holdWorkspaceLease } from "../services/workspaceLease";

const original = Object.getOwnPropertyDescriptor(navigator, "locks");
afterEach(() => {
    if (original) Object.defineProperty(navigator, "locks", original);
    else Reflect.deleteProperty(navigator, "locks");
});

describe("workspace exclusivity", () => {
    it("does not permit adoption on browsers without Web Locks", () => {
        Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
        bindWorkspaceAccount("student");
        const listener = vi.fn();
        const release = holdWorkspaceLease("student", listener);
        expect(listener).toHaveBeenCalledWith("unsupported");
        expect(() => assertWorkspaceLease("student")).toThrow("exclusive StudyVault tab");
        release();
    });
    it("holds the exclusive lease until release and rejects a cooperating second tab", async () => {
        let held = false;
        const request = vi.fn(async (_name: string, _options: unknown, callback: (lock: { name: string } | null) => Promise<void>) => {
            if (held) { await callback(null); return; }
            held = true;
            try { await callback({ name: "workspace" }); }
            finally { held = false; }
        });
        Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
        bindWorkspaceAccount("student");
        const first = vi.fn();
        const second = vi.fn();
        const release = holdWorkspaceLease("student", first);
        const releaseSecond = holdWorkspaceLease("student", second);
        expect(first).toHaveBeenCalledWith("held");
        expect(second).toHaveBeenCalledWith("blocked");
        expect(hasWorkspaceLease()).toBe(true);
        expect(() => assertWorkspaceLease("student")).not.toThrow();
        expect(request).toHaveBeenCalledWith("studyvault-workspace-v3:student", { mode: "exclusive", ifAvailable: true }, expect.any(Function));
        releaseSecond();
        release();
        await Promise.resolve();
        expect(hasWorkspaceLease()).toBe(false);
    });
});
