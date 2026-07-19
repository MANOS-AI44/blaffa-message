// Blaffa Message — Webhook Telegram (réception des messages clients)
import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

async function getConfig(key: string): Promise<string | null> {
  const { data } = await supabase.from("app_config").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("ok");

  const secret = await getConfig("tg_webhook_secret");
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return new Response("forbidden", { status: 403 });
  }

  let update: any;
  try { update = await req.json(); } catch { return new Response("bad request", { status: 400 }); }

  const msg = update.message ?? update.edited_message;
  if (!msg || !msg.chat) return new Response("ok");

  const chat = msg.chat;
  const from = msg.from ?? {};
  const displayName = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || `Client ${chat.id}`;

  const { data: contact, error: cErr } = await supabase
    .from("contacts")
    .upsert(
      { channel: "telegram", external_id: String(chat.id), display_name: displayName, username: from.username ?? null },
      { onConflict: "channel,external_id" }
    )
    .select()
    .single();
  if (cErr || !contact) { console.error("contact error", cErr); return new Response("ok"); }

  const { data: conv, error: vErr } = await supabase
    .from("conversations")
    .upsert({ contact_id: contact.id, channel: "telegram" }, { onConflict: "contact_id", ignoreDuplicates: false })
    .select()
    .single();
  if (vErr || !conv) { console.error("conversation error", vErr); return new Response("ok"); }

  let body: string | null = msg.text ?? msg.caption ?? null;
  let mediaType: string | null = null;
  if (msg.photo) mediaType = "photo";
  else if (msg.voice) mediaType = "voice";
  else if (msg.audio) mediaType = "audio";
  else if (msg.video) mediaType = "video";
  else if (msg.document) mediaType = "document";
  else if (msg.sticker) { mediaType = "sticker"; body = body ?? msg.sticker.emoji ?? null; }
  if (!body && !mediaType) return new Response("ok");

  const { error: mErr } = await supabase.from("messages").insert({
    conversation_id: conv.id,
    direction: "in",
    body,
    media_type: mediaType,
    external_id: String(msg.message_id),
    status: "received",
  });
  if (mErr) console.error("message error", mErr);

  return new Response("ok");
});
