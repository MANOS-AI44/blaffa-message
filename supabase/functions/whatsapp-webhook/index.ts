// Blaffa Message — Webhook WhatsApp Cloud API (réception + accusés)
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
  const url = new URL(req.url);

  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const expected = await getConfig("wa_verify_token");
    if (mode === "subscribe" && token && expected && token === expected) {
      return new Response(challenge ?? "", { status: 200 });
    }
    return new Response("forbidden", { status: 403 });
  }

  if (req.method !== "POST") return new Response("ok");

  let payload: any;
  try { payload = await req.json(); } catch { return new Response("bad request", { status: 400 }); }

  try {
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value ?? {};

        for (const st of value.statuses ?? []) {
          const mapped = st.status === "read" ? "read" : st.status === "delivered" ? "delivered" : st.status === "failed" ? "failed" : "sent";
          await supabase.from("messages").update({ status: mapped }).eq("external_id", st.id);
        }

        const names: Record<string, string> = {};
        for (const c of value.contacts ?? []) names[c.wa_id] = c.profile?.name ?? "";

        for (const m of value.messages ?? []) {
          const waId = m.from;
          const displayName = names[waId] || `+${waId}`;

          const { data: contact } = await supabase
            .from("contacts")
            .upsert(
              { channel: "whatsapp", external_id: waId, display_name: displayName, phone: `+${waId}` },
              { onConflict: "channel,external_id" }
            )
            .select()
            .single();
          if (!contact) continue;

          const { data: conv } = await supabase
            .from("conversations")
            .upsert({ contact_id: contact.id, channel: "whatsapp" }, { onConflict: "contact_id" })
            .select()
            .single();
          if (!conv) continue;

          let body: string | null = null;
          let mediaType: string | null = null;
          if (m.type === "text") body = m.text?.body ?? null;
          else if (m.type === "image") { mediaType = "photo"; body = m.image?.caption ?? null; }
          else if (m.type === "audio") mediaType = m.audio?.voice ? "voice" : "audio";
          else if (m.type === "video") { mediaType = "video"; body = m.video?.caption ?? null; }
          else if (m.type === "document") { mediaType = "document"; body = m.document?.filename ?? null; }
          else if (m.type === "sticker") mediaType = "sticker";
          else if (m.type === "button") body = m.button?.text ?? null;
          else if (m.type === "interactive") body = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
          if (!body && !mediaType) continue;

          await supabase.from("messages").insert({
            conversation_id: conv.id,
            direction: "in",
            body,
            media_type: mediaType,
            external_id: m.id,
            status: "received",
          });
        }
      }
    }
  } catch (e) {
    console.error("whatsapp webhook error", e);
  }

  return new Response("ok");
});
