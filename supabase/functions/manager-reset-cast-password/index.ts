import { createClient } from "npm:@supabase/supabase-js@2.105.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://orrnahmane-design.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function generateTemporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return reply({ error: "Sign in first" }, 401);

  let body: { cast_member_id?: string };
  try { body = await request.json(); } catch { return reply({ error: "Invalid request" }, 400); }
  if (!body.cast_member_id || !/^[0-9a-f-]{36}$/i.test(body.cast_member_id)) return reply({ error: "Choose a valid player" }, 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return reply({ error: "Server configuration is incomplete" }, 500);

  const authClient = createClient(supabaseUrl, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  const user = authData.user;
  if (authError || !user) return reply({ error: "Session expired; sign in again" }, 401);

  const metadata = user.app_metadata ?? {};
  const roles: string[] = Array.isArray(metadata.roles) ? metadata.roles : [];
  if (!roles.includes("director") && !roles.includes("manager") && metadata.role !== "director" && metadata.role !== "manager") {
    return reply({ error: "Only directors and managers can reset access codes" }, 403);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: member, error: memberError } = await admin.from("cast_members").select("id, auth_user_id, username").eq("id", body.cast_member_id).single();
  if (memberError || !member?.auth_user_id) return reply({ error: "Player account not found" }, 404);

  const temporaryPassword = generateTemporaryPassword();
  const { error: updateError } = await admin.auth.admin.updateUserById(member.auth_user_id, { password: temporaryPassword });
  if (updateError) return reply({ error: "Could not reset the access code" }, 500);
  return reply({ success: true, username: member.username, temporary_password: temporaryPassword });
});