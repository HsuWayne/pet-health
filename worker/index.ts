// Cloudflare Worker: Hono handles /api/* and the calendar feeds, everything else is a static asset.
import { createApp } from "./app";

export default createApp();
