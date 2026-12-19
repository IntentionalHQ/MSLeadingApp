"use client";
// Profile pictures (v25). A photo is cropped to a square from its centre and
// shrunk to 256 x 256 on the phone BEFORE it uploads, so a 12-megapixel
// camera shot becomes a ~30 KB JPEG. Never upload the original file.
import { supabase } from "@/lib/supabase";

export const AVATAR_PX = 256;   // sharp at the biggest size we show (96 px) on 2-3x phone screens
const QUALITY = 0.85;
const MAX_BYTES = 512 * 1024;   // same limit the storage bucket enforces

export function avatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

/** Load a picked file as something we can draw, upright (phones store rotation separately). */
async function load(file: File): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> {
  if ("createImageBitmap" in window) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { img: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close() };
    } catch { /* fall back to <img> below */ }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
}

/** Square-crop and shrink a picked photo to a small JPEG. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const { img, w, h, done } = await load(file);
  try {
    const side = Math.min(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
    let q = QUALITY;
    for (;;) {
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
      if (!blob) throw new Error("couldn't encode");
      if (blob.size <= MAX_BYTES || q <= 0.4) return blob;
      q -= 0.15; // practically never needed at 256 px, but never send something the bucket will refuse
    }
  } finally {
    done();
  }
}

const randomName = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Shrink a picked file for previewing; the same Blob is what gets uploaded. */
export async function preparePhoto(file: File): Promise<{ blob: Blob } | { error: string }> {
  if (!file.type.startsWith("image/")) return { error: "That isn't a photo." };
  try { return { blob: await shrinkPhoto(file) }; } catch { return { error: "Couldn't read that photo. Try a different one." }; }
}

/**
 * Upload an already-shrunk photo and set it as this person's photo; then
 * delete their old one. Returns the new path, or an error message.
 */
export async function saveProfilePhoto(userId: string, blob: Blob, oldPath: string | null): Promise<{ path: string } | { error: string }> {
  const path = `${userId}/${randomName()}.jpg`;
  const up = await supabase.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (up.error) return { error: "Couldn't upload. Check your connection and try again." };
  const { error } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", userId);
  if (error) {
    await supabase.storage.from("avatars").remove([path]);
    return { error: "Couldn't save your photo. Try again." };
  }
  if (oldPath) await supabase.storage.from("avatars").remove([oldPath]);
  announceProfileChange();
  return { path };
}

// Tells open screens (chat faces, @ picker) that someone's name or photo
// changed, so they reload without a page refresh.
export const PROFILE_CHANGED = "profile-changed";
export function announceProfileChange() {
  window.dispatchEvent(new Event(PROFILE_CHANGED));
}

export async function removeProfilePhoto(userId: string, oldPath: string | null): Promise<string | null> {
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", userId);
  if (error) return "Couldn't remove your photo. Try again.";
  if (oldPath) await supabase.storage.from("avatars").remove([oldPath]);
  announceProfileChange();
  return null;
}
