import { supabase } from "./supabaseClient";

/* Part drawings for requests (private "rfq-files" bucket, own folder only). */

export const RFQ_BUCKET = "rfq-files";
export const RFQ_MAX_BYTES = 10 * 1024 * 1024;
export const RFQ_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const EXT = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export function validateRfqFile(file) {
  if (!file) return "";
  if (!RFQ_TYPES.includes(file.type)) return "Please upload a PDF, JPG or PNG file.";
  if (file.size > RFQ_MAX_BYTES) return "The file must be smaller than 10 MB.";
  return "";
}

export async function uploadRfqFile(file) {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) throw new Error("Your session has expired. Please log in again.");

  const path = `${user.id}/drawing-${Date.now()}.${EXT[file.type]}`;
  const { error } = await supabase.storage
    .from(RFQ_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error("Upload failed. Please try again.");
  return path;
}

export async function openRfqFile(path) {
  const { data, error } = await supabase.storage
    .from(RFQ_BUCKET)
    .createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new Error("Could not open this file.");
  window.open(data.signedUrl, "_blank", "noopener");
}
