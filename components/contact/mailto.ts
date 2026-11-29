// The "write to us directly" link shown when the contact form cannot send. Mail
// clients cut or refuse very long links, so the message is trimmed to fit.

export const MAILTO_MESSAGE_LIMIT = 1500;

export function buildMailto(
  to: string,
  fields: { name: string; organisation: string; message: string },
): { href: string; trimmed: boolean } {
  const trimmed = fields.message.length > MAILTO_MESSAGE_LIMIT;
  const body = `${fields.message.slice(0, MAILTO_MESSAGE_LIMIT)}\n\n${fields.name}\n${fields.organisation}`;
  const query = `subject=${encodeURIComponent("Enquiry from the website")}&body=${encodeURIComponent(body.toWellFormed())}`;
  return { href: `mailto:${encodeURIComponent(to).replace("%40", "@")}?${query}`, trimmed };
}
