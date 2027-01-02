/* Cloudflare Pages Function (free): POST /api/notify
   Sends a push notification with OneSignal to the staff devices only
   (devices tagged role=staff by the warehouse page).

   Secret on Cloudflare Pages (Settings > Environment variables, Encrypt):
   ONESIGNAL_REST_KEY = the REST API Key from OneSignal > Settings > API keys & IDs.
   The App ID is public and is set below. */

const APP_ID = "9654f159-8459-483a-a249-63a3e65de4aa";
const SITE = "https://jsk-creation.pages.dev";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").slice(0, max);

async function send(env, title, text, tag) {
  const r = await fetch("https://api.onesignal.com/notifications", {
    method: "POST",
    headers: {
      Authorization: `Key ${env.ONESIGNAL_REST_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      app_id: APP_ID,
      target_channel: "push",
      filters: [{ field: "tag", key: "role", relation: "=", value: "staff" }],
      headings: { en: title },
      contents: { en: text },
      url: `${SITE}/warehouse.html`,
      collapse_id: tag,
      priority: 10,
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("onesignal " + r.status + " " + JSON.stringify(body));
  return body;
}

export async function onRequestPost({ request, env }) {
  try {
    if (!env.ONESIGNAL_REST_KEY) return json({ error: "ONESIGNAL_REST_KEY not set" }, 500);
    const body = await request.json();
    let title;
    let text;
    let tag;
    if (body.type === "order") {
      const id = clean(body.id, 60);
      if (!id) return json({ error: "missing id" }, 400);
      const name = clean(body.name, 60) || "Customer";
      const total = Number(body.total) || 0;
      title = "Naya order aaya";
      text = `${name} — Rs ${total.toLocaleString("en-IN")}`;
      tag = "order-" + id;
    } else if (body.type === "stock") {
      // the warehouse sends this only at the moment an item goes from stock to 0
      const name = clean(body.name, 80) || "Item";
      title = "Out of stock";
      text = `${name} ka stock khatam ho gaya`;
      tag = "stock-" + clean(body.itemId, 60);
    } else {
      return json({ error: "bad type" }, 400);
    }
    const result = await send(env, title, text, tag);
    return json({ ok: true, id: result.id || null });
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
}
