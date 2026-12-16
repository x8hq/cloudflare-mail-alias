// Shared by the tests: calling the Worker, a recording EMAIL binding, accounts.

import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";

import { app } from "../src/routes";

export const TOKEN = "test-admin-token";
export const PASSWORD = "correct horse battery staple";

export type sent_mail = { from: unknown; to: unknown; subject?: string; text?: string };

/** Everything the Worker sent through EMAIL, oldest first. */
export const outbox: sent_mail[] = [];

export const recording_email = {
    send: async (message: sent_mail) => {
        outbox.push(message);
        return { messageId: "test" };
    },
} as unknown as SendEmail;

export function _00001_last_mail_to(address: string): sent_mail | undefined {
    return outbox.findLast((m) => m.to === address);
}

export function _00002_link_in(mail: sent_mail | undefined): string {
    const link = mail?.text?.match(/https?:\/\/\S+/)?.[0];
    if (!link) throw new Error(`No link in email: ${JSON.stringify(mail)}`);
    return link;
}

const random_ip = () => Array.from(crypto.getRandomValues(new Uint8Array(4))).join(".");

type options = { env?: Partial<Env>; headers?: Record<string, string> };

export async function _00003_request(method: string, path: string, body?: unknown, o?: options) {
    const headers = new Headers(o?.headers);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (!headers.has("cf-connecting-ip")) headers.set("cf-connecting-ip", random_ip());
    const ctx = createExecutionContext();
    const response = await app.fetch(
        new Request(path.startsWith("http") ? path : `https://worker.test${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
            redirect: "manual",
        }),
        { ...env, EMAIL: recording_email, ...o?.env },
        ctx,
    );
    await waitOnExecutionContext(ctx);
    return response;
}

/** Calls the API, as the admin token by default. */
export async function _00004_api<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
    token: string | null = TOKEN,
    o?: options,
): Promise<{ status: number; body: T }> {
    const response = await _00003_request(method, path, body, {
        ...o,
        headers: { ...o?.headers, ...(token !== null && { Authorization: `Bearer ${token}` }) },
    });
    const text = await response.text();
    let parsed: unknown = null;
    try {
        parsed = text ? JSON.parse(text) : null;
    } catch {
        parsed = text;
    }
    return { status: response.status, body: parsed as T };
}

/** A domain, a destination and an alias on it, as the admin token. */
export async function _00005_seed_alias(address: string, destination = "me@inbox.test") {
    await _00004_api("POST", "/api/v1/domains", { name: address.split("@")[1] });
    await _00004_api("POST", "/api/v1/destinations", { email: destination });
    const r = await _00004_api<{ id: string; address: string }>("POST", "/api/v1/aliases", { address, destination });
    if (r.status !== 201) throw new Error(`seed failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
}

export async function _00006_sign_in(email: string): Promise<string> {
    const response = await _00003_request("POST", "/api/auth/sign-in/email", { email, password: PASSWORD });
    const token = response.headers.get("set-auth-token");
    if (!response.ok || !token) throw new Error(`Sign-in failed: ${response.status} ${await response.text()}`);
    return token;
}

/** Confirms an account email the way the panel's /verify-email page does. */
export async function _00007_confirm_email(email: string) {
    const link = new URL(_00002_link_in(_00001_last_mail_to(email)));
    const token = link.searchParams.get("token");
    if (link.pathname !== "/verify-email" || !token) throw new Error(`Not a verification link: ${link}`);
    return _00003_request("GET", `/api/auth/verify-email?token=${encodeURIComponent(token)}`);
}

/** Signs up, confirms and signs in; returns the session token. */
export async function _00008_sign_up(email: string): Promise<string> {
    const response = await _00003_request("POST", "/api/auth/sign-up/email", {
        email,
        password: PASSWORD,
        name: email.split("@")[0],
    });
    if (!response.ok) throw new Error(`Sign-up failed: ${response.status} ${await response.text()}`);
    await _00007_confirm_email(email);
    return _00006_sign_in(email);
}
