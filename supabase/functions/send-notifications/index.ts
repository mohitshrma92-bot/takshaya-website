// Sends notification emails through Resend.
//
// A database webhook calls this function every time a row is added to the
// notifications table. It also retries emails that failed earlier. It runs on
// Supabase's servers, so the Resend key never reaches the website.
//
// Secrets to set (Edge Functions > Secrets):
//   RESEND_API_KEY   your Resend API key
//   FROM_EMAIL       e.g. Takshaya <no-reply@takshaya.com> (a sender verified in Resend)
//   WEBHOOK_SECRET   any long random text; the webhook sends the same text in
//                    an "x-webhook-secret" header
//   SITE_URL         optional, defaults to https://www.takshaya.com
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_ATTEMPTS = 8;
const RETRY_BATCH = 10;

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("FROM_EMAIL") ?? "Takshaya <no-reply@takshaya.com>";
const SITE = (Deno.env.get("SITE_URL") ?? "https://www.takshaya.com").replace(/\/$/, "");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";

type Row = {
  id: number;
  user_id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  emailed_at: string | null;
  attempts: number;
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function render(row: Row) {
  // Only site-relative links are used, never anything else.
  const url = row.link && row.link.startsWith("/") && !row.link.startsWith("//")
    ? SITE + row.link
    : SITE + "/dashboard";
  const body = row.body ?? "";

  const text = `${row.title}\n\n${body}\n\nOpen Takshaya: ${url}\n\n` +
    "You are receiving this because you have a Takshaya account.";

  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0e2340">
<h2 style="margin:0 0 12px">${escapeHtml(row.title)}</h2>
<p style="line-height:1.5">${escapeHtml(body)}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#0e2340;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open Takshaya</a></p>
<p style="color:#64748b;font-size:12px">You are receiving this because you have a Takshaya account.</p>
</div>`;

  return { subject: row.title, text, html };
}

async function markResult(id: number, attempts: number, ok: boolean, error?: string) {
  await supabase.from("notifications").update(
    ok
      ? { emailed_at: new Date().toISOString(), email_error: null, attempts: attempts + 1 }
      : { email_error: (error ?? "failed").slice(0, 300), attempts: attempts + 1 },
  ).eq("id", id);
}

async function sendOne(row: Row): Promise<boolean> {
  if (row.emailed_at || row.attempts >= MAX_ATTEMPTS) return false;

  // Users may turn emails off. Decisions about verification are always sent.
  if (!row.kind.startsWith("kyc_")) {
    const { data: pref } = await supabase
      .from("notification_preferences")
      .select("email_enabled")
      .eq("user_id", row.user_id)
      .maybeSingle();
    if (pref && pref.email_enabled === false) {
      await supabase.from("notifications").update({
        emailed_at: new Date().toISOString(),
        email_error: "skipped: user turned off emails",
      }).eq("id", row.id);
      return false;
    }
  }

  const { data, error } = await supabase.auth.admin.getUserById(row.user_id);
  const to = data?.user?.email;
  if (error || !to) {
    await markResult(row.id, row.attempts, false, "no email address for user");
    return false;
  }

  const { subject, text, html } = render(row);

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
    });
  } catch (err) {
    await markResult(row.id, row.attempts, false, `network: ${String(err)}`);
    return false;
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    await markResult(row.id, row.attempts, false, `resend ${response.status}: ${detail}`);
    return false;
  }

  await markResult(row.id, row.attempts, true);
  return true;
}

export async function handle(req: Request): Promise<Response> {
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!RESEND_API_KEY) {
    return new Response("RESEND_API_KEY is not set", { status: 500 });
  }

  const payload = await req.json().catch(() => ({}));
  const newId = payload?.record?.id;

  // The new notification first, then older ones that failed before.
  const rows: Row[] = [];

  if (typeof newId === "number") {
    const { data } = await supabase.from("notifications").select("*").eq("id", newId).maybeSingle();
    if (data) rows.push(data as Row);
  }

  const { data: retries } = await supabase
    .from("notifications")
    .select("*")
    .is("emailed_at", null)
    .lt("attempts", MAX_ATTEMPTS)
    .lt("created_at", new Date(Date.now() - 60_000).toISOString())
    .order("id")
    .limit(RETRY_BATCH);

  for (const r of (retries ?? []) as Row[]) {
    if (!rows.some((x) => x.id === r.id)) rows.push(r);
  }

  let sent = 0;
  for (const row of rows) {
    if (await sendOne(row)) sent += 1;
    // Resend allows only a few emails per second.
    await new Promise((resolve) => setTimeout(resolve, 600));
  }

  return new Response(JSON.stringify({ checked: rows.length, sent }), {
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(handle);
