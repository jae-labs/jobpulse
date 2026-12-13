import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useExportAccountMutation } from "./use-queries";
import { getCurrentUserId } from "../lib/user-session";

const from = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase", () => ({
  supabase: { from },
  getAccountClient: vi.fn(async () => ({ from })),
}));
vi.mock("../lib/user-session", () => ({ getCurrentUserId: vi.fn() }));

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { mutations: { retry: false } } })
      }
    >
      {children}
    </QueryClientProvider>
  );
}

describe("account export isolation", () => {
  beforeEach(() => vi.clearAllMocks());
  it("does not download an export after the active account changes", async () => {
    const filters: Array<[string, string]> = [];
    from.mockImplementation(() => ({
      select: () => ({
        eq: (column: string, owner: string) => {
          filters.push([column, owner]);
          return {
            order: () => ({ range: async () => ({ data: [], error: null }) }),
          };
        },
      }),
    }));
    vi.mocked(getCurrentUserId)
      .mockResolvedValueOnce("owner-a")
      .mockResolvedValueOnce("owner-b");
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const { result } = renderHook(useExportAccountMutation, { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync()).rejects.toThrow(
        "Account changed during export",
      );
    });
    expect(filters).toHaveLength(6);
    expect(filters.at(-1)).toEqual(["invited_by", "owner-a"]);
    expect(
      filters
        .slice(0, 5)
        .every(
          ([column, owner]) => column === "user_id" && owner === "owner-a",
        ),
    ).toBe(true);
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
  });
  it("downloads a complete paginated account export and cleans up its object URL", async () => {
    const owner = "synthetic-owner";
    const rows = Array.from({ length: 501 }, (_, index) => ({ id: index + 1, user_id: owner }));
    const ranges: Array<[string, number, number]> = [];
    from.mockImplementation((table: string) => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            range: async (start: number, end: number) => {
              ranges.push([table, start, end]);
              return {
                data: table === "user_job_statuses" ? rows.slice(start, end + 1) : [],
                error: null,
              };
            },
          }),
        }),
      }),
    }));
    vi.mocked(getCurrentUserId).mockResolvedValue(owner);

    let download: { filename: string; href: string } | undefined;
    const url = "blob:https://example.invalid/synthetic-export";
    const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue(url);
    const revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      download = { filename: this.download, href: this.href };
    });
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { result } = renderHook(useExportAccountMutation, { wrapper });
      await act(async () => {
        await expect(result.current.mutateAsync()).resolves.toBe(true);
      });

      expect(download).toEqual({ filename: "jobpulse-account.json", href: url });
      expect(click).toHaveBeenCalledTimes(1);
      expect(ranges.filter(([table]) => table === "user_job_statuses")).toEqual([
        ["user_job_statuses", 0, 499],
        ["user_job_statuses", 500, 999],
      ]);
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      const exported = createObjectURL.mock.lastCall?.[0];
      expect(exported?.type).toBe("application/json");
      const content = await new Promise<string>((resolve, reject) => {
        if (!exported) return reject(new Error("No export was generated"));
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(exported);
      });
      const parsed = JSON.parse(content);
      expect(parsed.format_version).toBe(1);
      expect(parsed.records).toEqual({
        user_profiles: [],
        user_job_statuses: rows,
        user_job_evaluations: [],
        user_cvs: [],
        user_cover_letters: [],
        authorized_users: [],
      });
      expect(revokeObjectURL).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(url);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      click.mockRestore();
    }
  });

  it("fails closed when a private table cannot be exported", async () => {
    from.mockReturnValue({
      select: () => ({
        eq: () => ({
          order: () => ({
            range: async () => ({
              data: null,
              error: { message: "private error" },
            }),
          }),
        }),
      }),
    });
    vi.mocked(getCurrentUserId).mockResolvedValue("owner-a");
    const { result } = renderHook(useExportAccountMutation, { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync()).rejects.toThrow(
        "Account export failed",
      );
    });
    expect(from).toHaveBeenCalledTimes(1);
  });
});
