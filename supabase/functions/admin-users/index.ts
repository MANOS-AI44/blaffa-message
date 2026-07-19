// Blaffa Message — Création de comptes équipe (protégé par secret d'installation ou JWT admin)
import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function getConfig(key: string): Promise<string | null> {
  const { data } = await admin.from("app_config").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  let input: any;
  try { input = await req.json(); } catch { return new Response("bad request", { status: 400 }); }
  const { setup_secret, email, password, full_name, role } = input ?? {};

  let authorized = false;
  const expected = await getConfig("setup_secret");
  if (expected && setup_secret === expected) authorized = true;
  if (!authorized) {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: u } = await userClient.auth.getUser();
    if (u?.user) {
      const { data: p } = await admin.from("profiles").select("role").eq("id", u.user.id).single();
      if (p?.role === "admin") authorized = true;
    }
  }
  if (!authorized) return new Response(JSON.stringify({ error: "non autorisé" }), { status: 403 });

  if (!email || !password) return new Response(JSON.stringify({ error: "email et password requis" }), { status: 400 });

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: full_name ?? "" },
  });
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400 });

  if (role === "admin") {
    await admin.from("profiles").update({ role: "admin" }).eq("id", data.user.id);
  }

  return new Response(JSON.stringify({ ok: true, user_id: data.user.id }), { headers: { "Content-Type": "application/json" } });
});
