// Blaffa Message — Envoi des réponses vers Telegram / WhatsApp
import { createClient } from "jsr:@supabase/supabase-js@2";

const supabaseAdmin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function getConfig(key: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("app_config").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}

function json(status: number, obj: unknown) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });

  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) return json(401, { error: "non authentifié" });
  const agentId = userData.user.id;

  let input: any;
  try { input = await req.json(); } catch { return json(400, { error: "corps invalide" }); }
  const { conversation_id, body } = input ?? {};
  if (!conversation_id || !body || typeof body !== "string" || !body.trim()) {
    return json(400, { error: "conversation_id et body requis" });
  }

  const { data: conv } = await supabaseAdmin
    .from("conversations")
    .select("id, channel, contact_id, contacts(external_id)")
    .eq("id", conversation_id)
    .single();
  if (!conv) return json(404, { error: "conversation introuvable" });
  const externalId = (conv as any).contacts?.external_id;
  if (!externalId) return json(500, { error: "contact introuvable" });

  let sentExternalId: string | null = null;

  if (conv.channel === "telegram") {
    const token = await getConfig("tg_bot_token");
    if (!token) return json(500, { error: "Jeton Telegram non configuré" });
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: externalId, text: body }),
    });
    const data = await res.json();
    if (!data.ok) {
      await supabaseAdmin.from("messages").insert({ conversation_id, direction: "out", body, sent_by: agentId, status: "failed", error_detail: JSON.stringify(data) });
      return json(502, { error: "échec envoi Telegram", detail: data.description });
    }
    sentExternalId = String(data.result?.message_id ?? "");
  } else if (conv.channel === "whatsapp") {
    const token = await getConfig("wa_access_token");
    const phoneNumberId = await getConfig("wa_phone_number_id");
    if (!token || !phoneNumberId) return json(500, { error: "WhatsApp non configuré (jeton ou numéro manquant)" });
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ messaging_product: "whatsapp", to: externalId, type: "text", text: { body } }),
    });
    const data = await res.json();
    if (!res.ok) {
      await supabaseAdmin.from("messages").insert({ conversation_id, direction: "out", body, sent_by: agentId, status: "failed", error_detail: JSON.stringify(data) });
      return json(502, { error: "échec envoi WhatsApp", detail: data.error?.message });
    }
    sentExternalId = data.messages?.[0]?.id ?? null;
  } else {
    return json(400, { error: "canal inconnu" });
  }

  const { data: saved, error: sErr } = await supabaseAdmin
    .from("messages")
    .insert({ conversation_id, direction: "out", body, external_id: sentExternalId, sent_by: agentId, status: "sent" })
    .select()
    .single();
  if (sErr) console.error("save error", sErr);

  await supabaseAdmin.from("conversations").update({ unread_count: 0 }).eq("id", conversation_id);

  return json(200, { ok: true, message: saved });
});
