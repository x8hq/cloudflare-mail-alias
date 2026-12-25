import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import {
    _00001_last_mail_to as last_mail_to,
    _00002_link_in as link_in,
    _00003_request as request,
    _00004_api as api,
    _00005_seed_alias as seed,
    _00008_sign_up as sign_up,
} from "./_00000_helpers";

describe("accounts", () => {
    it("_10101_signs_up_and_gets_its_email_as_destination", async () => {
        const token = await sign_up("ann@people.test");
        const me = await api<{ role: string; limits: { aliases: number } }>("GET", "/api/v1/me", undefined, token);
        expect(me.body.role).toBe("user");
        expect(me.body.limits.aliases).toBe(3);
        const dest = await api<{ email: string; verified: boolean }[]>("GET", "/api/v1/destinations", undefined, token);
        expect(dest.body).toEqual([expect.objectContaining({ email: "ann@people.test", verified: true })]);
        const row = await env.DB.prepare("SELECT created_at, email_verified FROM user WHERE email = ?").bind("ann@people.test").first<{ created_at: string; email_verified: number }>();
        expect(row?.email_verified).toBe(1);
        expect(row?.created_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    });

    it("_10102_makes_admin_emails_admins_after_verification", async () => {
        const token = await sign_up("boss@admin.test");
        expect((await api<{ role: string }>("GET", "/api/v1/me", undefined, token)).body.role).toBe("admin");
    });

    it("_10103_keeps_accounts_to_shared_domains_and_limits", async () => {
        await seed("admin-only@private.test");
        await api("POST", "/api/v1/domains", { name: "shared.test", shared: true });
        const token = await sign_up("bea@people.test");
        const domains = await api<{ name: string }[]>("GET", "/api/v1/domains", undefined, token);
        expect(domains.body.map((d) => d.name)).toEqual(["shared.test"]);
        const make = (address: string) => api("POST", "/api/v1/aliases", { address, destination: "bea@people.test" }, token);
        expect((await make("x@private.test")).status).toBe(400);
        expect((await make("postmaster@shared.test")).status).toBe(400);
        expect((await make("b1@shared.test")).status).toBe(201);
        expect((await make("b2@shared.test")).status).toBe(201);
        expect((await make("b3@shared.test")).status).toBe(201);
        expect((await make("b4@shared.test")).status).toBe(403);
        // Other accounts see none of it.
        const other = await sign_up("cid@people.test");
        expect((await api<unknown[]>("GET", "/api/v1/aliases", undefined, other)).body).toEqual([]);
    });

    it("_10104_reserves_deleted_addresses_for_their_owner", async () => {
        await api("POST", "/api/v1/domains", { name: "retire.test", shared: true });
        const a = await sign_up("dan@people.test");
        const b = await sign_up("eve@people.test");
        const made = await api<{ id: string }>("POST", "/api/v1/aliases", { address: "old@retire.test", destination: "dan@people.test" }, a);
        await api("DELETE", `/api/v1/aliases/${made.body.id}`, undefined, a);
        expect((await api("POST", "/api/v1/aliases", { address: "old@retire.test", destination: "eve@people.test" }, b)).status).toBe(409);
        expect((await api("POST", "/api/v1/aliases", { address: "old@retire.test", destination: "dan@people.test" }, a)).status).toBe(201);
    });

    it("_10105_confirms_new_destinations_by_link", async () => {
        const token = await sign_up("fay@people.test");
        const made = await api<{ id: string; verified: boolean }>("POST", "/api/v1/destinations", { email: "fay@other.test" }, token);
        expect(made.body.verified).toBe(false);
        const link = new URL(link_in(last_mail_to("fay@other.test")));
        expect(link.pathname).toBe("/verify-destination");
        const ok = await api("POST", "/api/verify-destination", { token: link.searchParams.get("token") }, null);
        expect(ok.status).toBe(200);
        const list = await api<{ email: string; verified: boolean }[]>("GET", "/api/v1/destinations", undefined, token);
        expect(list.body.find((d) => d.email === "fay@other.test")?.verified).toBe(true);
    });

    it("_10106_hands_the_extension_its_own_session", async () => {
        const token = await sign_up("gus@people.test");
        const bad = await api("POST", "/api/v1/sessions", { redirect_uri: "https://evil.test/" }, token);
        expect(bad.status).toBe(400);
        const id = "mail-alias@x8hq";
        const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(id));
        const host = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
        const good = await api<{ token: string }>("POST", "/api/v1/sessions", { redirect_uri: `https://${host}.extensions.allizom.org/` }, token);
        expect(good.status).toBe(201);
        expect((await api("GET", "/api/v1/me", undefined, good.body.token)).status).toBe(200);
        expect((await api("DELETE", "/api/v1/session", undefined, good.body.token)).status).toBe(204);
        expect((await api("GET", "/api/v1/me", undefined, good.body.token)).status).toBe(401);
        expect((await api("GET", "/api/v1/me", undefined, token)).status).toBe(200);
    });

    it("_10109_checks_the_redirect_before_the_panel_offers_it", async () => {
        const token = await sign_up("jan@people.test");
        const check = async (redirect_uri: string) => (await api("POST", "/api/v1/sessions/check", { redirect_uri }, token)).status;
        expect(await check("javascript:alert(1)//")).toBe(400);
        expect(await check("https://evil.test/")).toBe(400);
        const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode("mail-alias@x8hq"));
        const host = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
        expect(await check(`https://${host}.extensions.allizom.org/`)).toBe(204);
    });

    it("_10107_lets_admins_ban_accounts", async () => {
        const token = await sign_up("hal@people.test");
        const users = await api<{ id: string; email: string }[]>("GET", "/api/v1/users");
        const hal = users.body.find((u) => u.email === "hal@people.test")!;
        expect((await api<{ banned: boolean }>("PATCH", `/api/v1/users/${hal.id}`, { banned: true })).body.banned).toBe(true);
        expect((await api("GET", "/api/v1/me", undefined, token)).status).toBe(401);
        expect((await api("GET", "/api/v1/users", undefined, await sign_up("ian@people.test"))).status).toBe(403);
    });

    it("_10108_closes_the_admin_plugin_endpoints", async () => {
        expect((await request("POST", "/api/auth/admin/impersonate-user", {})).status).toBe(404);
    });
});
