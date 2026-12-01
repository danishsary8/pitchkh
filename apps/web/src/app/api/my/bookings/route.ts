import { addDays, dateInPP } from "@pitchkh/shared";
import { fail, json, log } from "@/server/http";
import { getStore } from "@/server/store";
import { customerFromRequest } from "@/server/telegram";

export const dynamic = "force-dynamic";

/** GET /api/my/bookings → the Telegram customer's bookings from a week ago onwards. */
export async function GET(request: Request) {
  const me = customerFromRequest(request);
  if (!me) return fail(401, "not_in_telegram");
  try {
    const bookings = await getStore().listByCustomer(me.id, addDays(dateInPP(new Date()), -7));
    // Staff-only details stay on the server.
    return json({ bookings: bookings.map((b) => ({ ...b, telegramUserId: undefined, telegramUsername: undefined })) });
  } catch (error) {
    log("error", "my_list_failed", { error: String(error) });
    return fail(503, "unavailable");
  }
}
