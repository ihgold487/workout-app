import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";

export async function exportJsonFile({ fileName, payload, title }) {
  const contents = JSON.stringify(payload, null, 2);

  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({
      data: contents,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      path: fileName,
    });
    const { uri } = await Filesystem.getUri({
      directory: Directory.Cache,
      path: fileName,
    });

    await Share.share({ files: [uri], title });
    return "shared";
  }

  const blob = new Blob([contents], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return "downloaded";
}
