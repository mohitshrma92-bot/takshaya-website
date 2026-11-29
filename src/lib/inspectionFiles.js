import { supabase } from "./supabaseClient";

/* Condition photos for inspections (private "inspection-photos" bucket). */

const BUCKET = "inspection-photos";
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function validateInspectionPhoto(file) {
  if (!TYPES.includes(file.type)) return "Photos must be JPG, PNG or WebP.";
  if (file.size > 5 * 1024 * 1024) return "Each photo must be smaller than 5 MB.";
  return "";
}

export async function uploadInspectionPhoto(file) {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) throw new Error("Your session has expired. Please log in again.");

  const random = Math.random().toString(36).slice(2, 8);
  const path = `${user.id}/${Date.now()}-${random}.${EXT[file.type]}`;
  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw new Error("Photo upload failed. Please try again.");
  return path;
}

export async function getInspectionPhotoUrls(paths) {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 300);
  const urls = {};
  (data ?? []).forEach((i) => {
    if (i.signedUrl) urls[i.path] = i.signedUrl;
  });
  return urls;
}
