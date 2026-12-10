import { describe, expect, it } from "vitest";
import { ApiStatusError, apiErrorCode, mapLimit, withToken } from "./http";

describe("provider API calls", () => {
  it("refreshes the access token once after a 401", async () => {
    const asked: boolean[] = [];
    let calls = 0;
    const response = await withToken(
      (refresh) => {
        asked.push(refresh);
        return Promise.resolve(refresh ? "new" : "old");
      },
      (token) => {
        calls++;
        return token === "new" ? Promise.resolve(new Response("ok")) : Promise.reject(new ApiStatusError(401, null));
      },
    );
    expect(await response.text()).toBe("ok");
    expect(asked).toEqual([false, true]);
    expect(calls).toBe(2);
  });

  it("does not refresh in a loop when the provider keeps refusing", async () => {
    let calls = 0;
    await expect(
      withToken(
        () => Promise.resolve("token"),
        () => {
          calls++;
          return Promise.reject(new ApiStatusError(401, null));
        },
      ),
    ).rejects.toMatchObject({ status: 401 });
    expect(calls).toBe(2);
  });

  it("waits and retries when throttled, as long as the provider asks briefly", async () => {
    let calls = 0;
    const response = await withToken(
      () => Promise.resolve("token"),
      () =>
        ++calls < 3
          ? Promise.reject(new ApiStatusError(403, "userRateLimitExceeded", 0.01))
          : Promise.resolve(new Response("ok")),
    );
    expect(await response.text()).toBe("ok");
    expect(calls).toBe(3);
  });

  it("maps provider errors to codes the app explains", () => {
    expect(apiErrorCode(new ApiStatusError(401, null))).toBe("auth_failed");
    expect(apiErrorCode(new ApiStatusError(403, "insufficientPermissions"))).toBe("auth_failed");
    expect(apiErrorCode(new ApiStatusError(403, "rateLimitExceeded"))).toBe("rate_limited");
    expect(apiErrorCode(new ApiStatusError(429, null))).toBe("rate_limited");
    expect(apiErrorCode(new ApiStatusError(503, null))).toBe("server_error");
  });

  it("limits concurrency and keeps the order", async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running--;
      return n * 10;
    });
    expect(result).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBe(2);
  });
});
