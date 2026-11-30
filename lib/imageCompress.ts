/** Shrinks a photo/screenshot in the browser to a JPEG data URL small
 *  enough to store (≈ under 700KB). */
export async function compressImage(file: File, maxSide = 1400): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("ما قدرنا نقرأ الصورة"));
      i.src = url;
    });
    let side = maxSide;
    for (let attempt = 0; attempt < 5; attempt++) {
      const scale = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", attempt < 2 ? 0.78 : 0.65);
      if (data.length < 700_000) return data;
      side = Math.round(side * 0.75);
    }
    throw new Error("الصورة كبيرة — جرّب لقطة شاشة");
  } finally {
    URL.revokeObjectURL(url);
  }
}
