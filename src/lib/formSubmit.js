/*
  Sends an enquiry form to the Takshaya inbox through FormSubmit, without leaving the page.
  FormSubmit must be activated once: the first submission sends a confirmation link to the inbox.
*/
const INBOX = "mohitdsharma99@gmail.com";

export async function sendEnquiry(formElement) {
  try {
    const response = await fetch(`https://formsubmit.co/ajax/${INBOX}`, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new FormData(formElement),
    });
    if (!response.ok) return { ok: false };
    const result = await response.json().catch(() => ({}));
    return { ok: result.success === true || result.success === "true" };
  } catch {
    return { ok: false };
  }
}
