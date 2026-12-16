import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

import { _20037_handle_email, _20040_send_delivery_reports, LOOP_REASON, REJECT_REASON } from "../src/jobs";
import { ALIAS_HEADER } from "../src/parsing";
import { _00004_api as api, _00005_seed_alias as seed, _00008_sign_up as sign_up } from "./_00000_helpers";

type sent = { from: string; to: string; raw: string };

const CF = (domain: string) =>
    `Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=${domain}; spf=pass smtp.mailfrom=${domain}`;

function _20001_fake(from: string, to: string, raw: string) {
    const state = { rejected: null as string | null, forwarded: [] as string[] };
    const message = {
        from,
        to,
        raw: new Response(raw).body!,
        rawSize: raw.length,
        headers: new Headers(),
        setReject: (reason: string) => {
            state.rejected = reason;
        },
        forward: async (address: string) => {
            state.forwarded.push(address);
        },
        reply: async () => {},
    } as unknown as ForwardableEmailMessage;
    return { message, state };
}

async function _20002_deliver(from: string, to: string, raw: string, fail = false) {
    const out: sent[] = [];
    const email = {
        send: async (m: { from: string; to: string; raw: ReadableStream }) => {
            if (fail) throw Object.assign(new Error("boom"), { code: "E_TEST" });
            out.push({ from: m.from, to: m.to, raw: await new Response(m.raw).text() });
            return { messageId: "x" };
        },
    } as unknown as SendEmail;
    const { message, state } = _20001_fake(from, to, raw);
    const ctx = createExecutionContext();
    await _20037_handle_email(message, { ...env, EMAIL: email }, ctx);
    await waitOnExecutionContext(ctx);
    return { ...state, out };
}

describe("incoming mail", () => {
    it("_20010_rejects_unknown_addresses", async () => {
        const r = await _20002_deliver("bob@x.com", "nobody@mail1.test", "Subject: x\r\n\r\nhi");
        expect(r.rejected).toBe(REJECT_REASON);
    });

    it("_20011_resends_with_reverse_addresses_and_counts", async () => {
        const alias = await seed("shop@mail1.test", "me@inbox.test");
        const r = await _20002_deliver(
            "bob@x.com",
            "shop@mail1.test",
            `${CF("x.com")}\r\nFrom: Bob <bob@x.com>\r\nTo: shop@mail1.test\r\nSubject: Hi\r\n\r\nhello`,
        );
        expect(r.rejected).toBeNull();
        expect(r.out).toHaveLength(1);
        expect(r.out[0]!.to).toBe("me@inbox.test");
        expect(r.out[0]!.raw).toContain("<shop+bob=x.com@mail1.test>");
        expect(r.out[0]!.raw).toContain(`${ALIAS_HEADER}: shop@mail1.test`);
        expect(r.out[0]!.raw.endsWith("hello")).toBe(true);
        const row = await env.DB.prepare("SELECT forwarded_count FROM aliases WHERE id = ?").bind(alias.id).first<{ forwarded_count: number }>();
        expect(row?.forwarded_count).toBe(1);
    });

    it("_20012_sends_the_owners_reply_from_the_alias", async () => {
        await seed("reply@mail1.test", "me@inbox.test");
        await _20002_deliver("bob@x.com", "reply@mail1.test", `${CF("x.com")}\r\nFrom: bob@x.com\r\nTo: reply@mail1.test\r\n\r\nq`);
        const r = await _20002_deliver(
            "me@inbox.test",
            "reply+bob=x.com@mail1.test",
            `${CF("inbox.test")}\r\nFrom: me@inbox.test\r\nTo: reply+bob=x.com@mail1.test\r\nMessage-ID: <m1@inbox.test>\r\n\r\nanswer`,
        );
        expect(r.rejected).toBeNull();
        expect(r.out[0]).toMatchObject({ from: "reply@mail1.test", to: "bob@x.com" });
        expect(r.out[0]!.raw).not.toContain("inbox.test");
    });

    it("_20013_treats_spoofed_owner_mail_as_incoming", async () => {
        await seed("spoof@mail1.test", "me@inbox.test");
        const r = await _20002_deliver("me@inbox.test", "spoof+bob=x.com@mail1.test", "From: me@inbox.test\r\nTo: spoof+bob=x.com@mail1.test\r\n\r\nx");
        expect(r.out[0]?.to).toBe("me@inbox.test");
    });

    it("_20014_blocks_disabled_aliases_and_loops", async () => {
        const alias = await seed("off@mail1.test", "me@inbox.test");
        await api("PATCH", `/api/v1/aliases/${alias.id}`, { enabled: false });
        expect((await _20002_deliver("bob@x.com", "off@mail1.test", "From: bob@x.com\r\n\r\nx")).rejected).toBe(REJECT_REASON);
        await seed("loop@mail1.test", "me@inbox.test");
        const r = await _20002_deliver("bob@x.com", "loop@mail1.test", `From: bob@x.com\r\n${ALIAS_HEADER}: loop@mail1.test\r\n\r\nx`);
        expect(r.rejected).toBe(LOOP_REASON);
    });

    it("_20015_limits_accounts_to_their_contacts_and_daily_sends", async () => {
        await api("POST", "/api/v1/domains", { name: "mail2.test", shared: true });
        const token = await sign_up("kim@people.test");
        await api("POST", "/api/v1/aliases", { address: "kim@mail2.test", destination: "kim@people.test" }, token);
        const send = (to: string) =>
            _20002_deliver("kim@people.test", to, `${CF("people.test")}\r\nFrom: kim@people.test\r\nTo: ${to}\r\n\r\nx`);
        expect((await send("kim+stranger=y.com@mail2.test")).rejected).toContain("only reply");
        await _20002_deliver("bob@x.com", "kim@mail2.test", `${CF("x.com")}\r\nFrom: bob@x.com\r\nTo: kim@mail2.test\r\n\r\nq`);
        expect((await send("kim+bob=x.com@mail2.test")).rejected).toBeNull();
        expect((await send("kim+bob=x.com@mail2.test")).rejected).toBeNull();
        expect((await send("kim+bob=x.com@mail2.test")).rejected).toContain("sending limit");
    });

    it("_20016_forwards_unchanged_when_resending_fails_and_reports_it", async () => {
        await seed("fail@mail1.test", "report@inbox.test");
        const r = await _20002_deliver("bob@x.com", "fail@mail1.test", "From: bob@x.com\r\nSubject: Lost\r\n\r\nx", true);
        expect(r.forwarded).toEqual(["report@inbox.test"]);
        const sent: { to: string; subject: string }[] = [];
        const email = { send: async (m: { to: string; subject: string }) => void sent.push(m) } as unknown as SendEmail;
        await _20040_send_delivery_reports({ ...env, EMAIL: email }, new Date(Date.now() + 2000));
        expect(sent.find((m) => m.to === "report@inbox.test")?.subject).toBe("mail-alias: 1 message forwarded unchanged");
        sent.length = 0;
        await _20040_send_delivery_reports({ ...env, EMAIL: email }, new Date(Date.now() + 4000));
        expect(sent.find((m) => m.to === "report@inbox.test")).toBeUndefined();
    });
});
