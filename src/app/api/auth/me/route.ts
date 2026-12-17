import { route } from "@/lib/api";
import { IS_DEMO } from "@/lib/db";

export const GET = route(async (_req, { user }) => ({ user, demo: IS_DEMO }));
