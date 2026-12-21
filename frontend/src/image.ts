/** Preserve the original raster bytes. Previews are derived by the server. */
export type ImageKind = "preview" | "photo" | "pruning";
export function isImage(value: string): boolean {
  return /^data:image\/(?:jpeg|png|webp);base64,/.test(value);
}
export async function imagePreview(
  file: File,
  _kind: ImageKind = "preview",
): Promise<string> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error("invalid_image");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 40_000_000
    )
      throw new Error("invalid_image");
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === "string" && isImage(reader.result)
          ? resolve(reader.result)
          : reject(new Error("invalid_image"));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
