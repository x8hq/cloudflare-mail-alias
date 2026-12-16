import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { _20041_cleanup } from "../src/jobs";
import { _00003_request as request } from "./_00000_helpers";

describe("daily cleanup", () => {
    it("_20101_removes_unconfirmed_signups_after_a_day", async () => {
        await request("POST", "/api/auth/sign-up/email", { email: "late@people.test", password: "correct horse battery staple", name: "late" });
        const count = async () =>
            (await env.DB.prepare("SELECT count(*) AS n FROM user WHERE email = ?").bind("late@people.test").first<{ n: number }>())?.n;
        await _20041_cleanup(env, new Date());
        expect(await count()).toBe(1);
        await _20041_cleanup(env, new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
        expect(await count()).toBe(0);
    });
});
