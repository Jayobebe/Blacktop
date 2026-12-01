// Official vehicle checks for the Garage: a plate (a VIN in the US) looked up in the country's own public
// register (providers.ts). Signed-in riders only, rationed per account. The plate goes to that register and
// nowhere else: it isn't stored and isn't logged.
//
//   { action: "status" }                  → { countries }   the registers this server can ask
//   { action: "check", country, plate }   → { vehicle }     null: the register doesn't have it
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanPlate, countriesAvailable, lookUp, type Country } from "./providers.ts";

const ALLOWED_ORIGINS = new Set([
  "https://blacktoplive.com",
  "https://convoy-comms.lovable.app",
  "https://8006f12b-bc88-412a-bd3c-677561cc727f.lovableproject.com",
  "https://id-preview--8006f12b-bc88-412a-bd3c-677561cc727f.lovable.app",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost",
  "http://localhost:8080",
  "http://localhost:5173",
]);

const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : "https://blacktoplive.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
});

const env = (name: string) => Deno.env.get(name) || undefined;

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get("origin") ?? ""), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { headers, status });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return reply({ error: "Unauthorized" }, 401);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  try {
    const { data: claims, error } = await supabase.auth.getClaims(authHeader.replace("Bearer ", ""));
    if (error || !claims?.claims) return reply({ error: "Unauthorized" }, 401);
  } catch {
    return reply({ error: "Unauthorized" }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "Invalid body" }, 400);
  }

  const countries = countriesAvailable(env);
  if (body.action === "status") return reply({ countries });
  if (body.action !== "check") return reply({ error: "Invalid action" }, 400);

  // Answers the app can show are all 200: the client library hides the body of anything else.
  const country = body.country as Country;
  if (!countries.includes(country)) return reply({ error: "unavailable" });
  const plate = cleanPlate(country, body.plate);
  if (!plate) return reply({ error: "bad_plate" });
  // A garage's worth: enough for a rider's own vehicles, no use for looking up everyone else's.
  const { data: allowed, error: rateErr } = await supabase.rpc("check_rate_limit", { _bucket: "vehicle_check", _max_requests: 12, _window_seconds: 86400 });
  if (rateErr || allowed === false) return reply({ error: "limited" });

  const answer = await lookUp(country, plate, env);
  if ("error" in answer) return reply({ error: "register_down" });
  return reply({ vehicle: answer.found });
});
