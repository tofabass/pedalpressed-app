// Gets a picture out of the app. Tablets and phones open the share sheet (Save Image,
// AirDrop, Mail); computers download the file.

const cleanName = (name) => name.trim().replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "flower";

function download(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Photos save as JPEG. Cutouts need PNG, which can be see-through.
export async function savePicture(canvas, name, { isPhoto = false, toast } = {}) {
  const type = isPhoto ? "image/jpeg" : "image/png";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.94));
  if (!blob) {
    toast?.("That picture could not be saved");
    return;
  }
  const file = new File([blob], `${cleanName(name)}.${isPhoto ? "jpg" : "png"}`, { type });
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === "AbortError") return; // Closed the share sheet on purpose.
    }
  }
  download(file);
  toast?.(`Saved ${file.name}`);
}
