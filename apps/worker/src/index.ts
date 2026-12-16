// mail-alias Worker: the HTTP API and panel, incoming mail, and the daily timer.

import { _20037_handle_email, _20040_send_delivery_reports, _20041_cleanup } from "./jobs";
import { app } from "./routes";

export default {
    fetch: app.fetch,
    email: _20037_handle_email,
    scheduled: (_controller, env, ctx) => {
        ctx.waitUntil(_20041_cleanup(env));
        ctx.waitUntil(_20040_send_delivery_reports(env));
    },
} satisfies ExportedHandler<Env>;
