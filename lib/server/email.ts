// SERVER ONLY. Sends app emails through Resend's API (same service that sends
// the sign-in codes). Needs RESEND_API_KEY in env vars. Returns false instead
// of throwing, so a failed email never blocks an approval.

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type EmailOpts = {
  to: string | string[];
  subject: string;
  lines: string[];          // plain sentences, one paragraph each
  button?: { label: string; url: string };
};

const fromAddress = () => process.env.EMAIL_FROM || "CHC Lead <signin@chclead.com>";

function render(opts: EmailOpts) {
  const paras = opts.lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("");
  const button = opts.button
    ? `<p style="margin:20px 0"><a href="${esc(opts.button.url)}" style="background:#3b82f6;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:600;display:inline-block">${esc(opts.button.label)}</a></p>`
    : "";
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:480px">${paras}${button}</div>`;
  const text = [...opts.lines, opts.button ? `${opts.button.label}: ${opts.button.url}` : ""].filter(Boolean).join("\n\n");
  return { from: fromAddress(), to: opts.to, subject: opts.subject, html, text };
}

/**
 * Sends one separate email per entry (nobody sees anyone else's address),
 * using Resend's batch endpoint, 100 at a time. Returns how many were accepted.
 */
export async function sendEmails(list: EmailOpts[]): Promise<number> {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.warn("RESEND_API_KEY is not set; emails not sent:", list[0]?.subject); return 0; }
  let sent = 0;
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk.map(render)),
      });
      if (res.ok) sent += chunk.length;
      else console.error("Resend refused the batch:", res.status, await res.text());
    } catch (e) {
      console.error("Batch email failed:", e);
    }
  }
  return sent;
}

export async function sendEmail(opts: EmailOpts): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.warn("RESEND_API_KEY is not set; email not sent:", opts.subject); return false; }
  const { from, html, text } = render(opts);

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: opts.to, subject: opts.subject, html, text }),
    });
    if (!res.ok) console.error("Resend refused the email:", res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.error("Email failed:", e);
    return false;
  }
}
