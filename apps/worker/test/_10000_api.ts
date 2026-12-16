import { describe, expect, it } from "vitest";

import { _00004_api as api, _00005_seed_alias as seed, outbox } from "./_00000_helpers";

describe("api with the admin token", () => {
    it("_10001_reports_info_and_rejects_bad_tokens", async () => {
        const info = await api<{ name: string; api_version: number }>("GET", "/api/info", undefined, null);
        expect(info.body).toMatchObject({ name: "mail-alias", api_version: 1 });
        expect((await api("GET", "/api/v1/me", undefined, "wrong")).status).toBe(401);
        expect((await api("GET", "/api/v1/me")).body).toMatchObject({ role: "admin", user: null, limits: null });
    });

    it("_10002_manages_domains_destinations_and_aliases", async () => {
        const alias = await seed("shop@one.test", "me@inbox.test");
        const list = await api<{ address: string; destination: string; enabled: boolean }[]>("GET", "/api/v1/aliases");
        expect(list.body.find((a) => a.address === "shop@one.test")).toMatchObject({ destination: "me@inbox.test", enabled: true });

        const off = await api<{ enabled: boolean; description: string }>("PATCH", `/api/v1/aliases/${alias.id}`, { enabled: false, description: "test" });
        expect(off.body).toMatchObject({ enabled: false, description: "test" });

        expect((await api("POST", "/api/v1/aliases", { address: "shop@one.test", destination: "me@inbox.test" })).status).toBe(409);
        expect((await api("POST", "/api/v1/aliases", { address: "Bad Name@one.test", destination: "me@inbox.test" })).status).toBe(400);
        expect((await api("POST", "/api/v1/aliases", { address: "x@nowhere.test", destination: "me@inbox.test" })).status).toBe(400);

        const domains = await api<{ id: string; name: string }[]>("GET", "/api/v1/domains");
        const one = domains.body.find((d) => d.name === "one.test")!;
        expect((await api("DELETE", `/api/v1/domains/${one.id}`)).status).toBe(409);
        expect((await api("DELETE", `/api/v1/aliases/${alias.id}`)).status).toBe(204);
        expect((await api("DELETE", `/api/v1/domains/${one.id}`)).status).toBe(204);
    });

    it("_10003_refuses_loops_between_domains_and_destinations", async () => {
        await api("POST", "/api/v1/domains", { name: "loop.test" });
        expect((await api("POST", "/api/v1/destinations", { email: "x@loop.test" })).status).toBe(400);
        await api("POST", "/api/v1/destinations", { email: "y@later.test" });
        expect((await api("POST", "/api/v1/domains", { name: "later.test" })).status).toBe(400);
    });

    it("_10004_creates_aliases_for_password_managers", async () => {
        await seed("first@keys.test", "keys@inbox.test");
        const created = await api<{ key: string; api_key: { start: string } }>("POST", "/api/v1/api-keys", {
            name: "Bitwarden",
            destination: "keys@inbox.test",
            domain: "keys.test",
            format: { format: "domain", prefix_format: "domain_without_extension" },
        });
        expect(created.status).toBe(201);
        const key = created.body.key;
        expect(key.startsWith(created.body.api_key.start)).toBe(true);

        const addy = await api<{ data: { email: string } }>("POST", "/api/addy/api/v1/aliases", { description: "Website: github.com." }, key);
        expect(addy.status).toBe(201);
        expect(addy.body.data.email).toBe("github@keys.test");

        const again = await api<{ data: { email: string } }>("POST", "/api/addy/api/v1/aliases", { description: "Website: github.com." }, key);
        expect(again.body.data.email).toMatch(/^github_[a-z0-9]{4}@keys\.test$/);

        const sl = await api<{ alias: string }>("POST", "/api/simplelogin/api/alias/random/new?hostname=shop.example", {}, null, {
            headers: { Authentication: key },
        });
        expect(sl.status).toBe(201);
        expect(sl.body.alias).toBe("shop@keys.test");

        const bad = await api<{ message: string }>("POST", "/api/addy/api/v1/aliases", {}, "ma_nope");
        expect(bad.status).toBe(401);
        expect(bad.body.message).toBe("Invalid API key");
    });

    it("_10005_proxies_only_the_email_routing_endpoints", async () => {
        const r = await api<{ success: boolean }>("GET", "/api/cloudflare/accounts/x/workers/scripts", undefined, "cf-token");
        expect(r.status).toBe(404);
        expect(r.body.success).toBe(false);
    });

    it("_10006_mails_destination_confirmations_for_accounts_only", async () => {
        const before = outbox.length;
        await api("POST", "/api/v1/destinations", { email: "trusted@inbox.test" });
        expect(outbox.length).toBe(before);
    });
});
