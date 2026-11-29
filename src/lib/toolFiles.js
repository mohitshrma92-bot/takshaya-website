import { supabase } from "./supabaseClient";

/*
 * Photo upload for tool listings (private "tool-photos" bucket).
 * Files go in the signed-in user's own folder; the database rules
 * reject anything else.
 */

export const PHOTO_BUCKET = "tool-photos";
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export function validatePhoto(file) {
  if (!file) return "";
  if (!PHOTO_TYPES.includes(file.type)) return "Photos must be JPG, PNG or WebP.";
  if (file.size > PHOTO_MAX_BYTES) return "Each photo must be smaller than 5 MB.";
  return "";
}

export async function uploadToolPhoto(file) {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error("Your session has expired. Please log in again.");
  }

  const random = Math.random().toString(36).slice(2, 8);
  const path = `${user.id}/${Date.now()}-${random}.${EXT[file.type]}`;

  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error("Photo upload failed. Please try again.");
  }

  return { path, name: file.name };
}

/* Short-lived links so photos can be shown on screen. */
export async function getPhotoUrls(paths) {
  if (!paths.length) return {};

  const { data, error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(paths, 300);

  if (error || !data) return {};

  const urls = {};
  data.forEach((item) => {
    if (item.signedUrl) urls[item.path] = item.signedUrl;
  });
  return urls;
}
